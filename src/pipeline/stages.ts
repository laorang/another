import { existsSync } from "node:fs";
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { generateBroll, FalClient } from "../assets/broll.js";
import { pickMusic } from "../assets/music.js";
import { prepareImages } from "../assets/images.js";
import { createTts, type SpeechClip, type TtsProvider } from "../assets/tts.js";
import type { Config } from "../config.js";
import { Workspace, readJson, readJsonIfExists, shortHash, slugify, writeJson } from "../core/store.js";
import type { HttpClient } from "../core/http.js";
import { regulatedCategory } from "../compliance/categories.js";
import { formatPrice, shortProductName } from "../hooks/select.js";
import { targetsTikTok, type Goal } from "../platforms/profiles.js";
import { ingestProduct } from "../ingest/index.js";
import { ProductRecordSchema, type ProductRecord } from "../ingest/types.js";
import { latestApprovedBrief } from "../learn/store.js";
import { ClaudeClient, type LlmClient } from "../llm/client.js";
import { disclosureFor, overallStatus, runChecks, type QaReport } from "../qa/checks.js";
import { probeMedia } from "../qa/probe.js";
import { visionCheck } from "../qa/vision.js";
import { extractThumbnail, FfmpegRenderer, type Renderer } from "../render/ffmpeg.js";
import { RemotionRenderer } from "../render/remotion/render.js";
import { carouselSlides, renderCarousel } from "../render/carousel.js";
import { buildRenderSpec, type RenderSpec, type SpokenSegment } from "../render/spec.js";
import { writeScript } from "../script/generate.js";
import { ScriptSchema, type Script } from "../script/schema.js";
import { generateAngles } from "../strategy/angles.js";
import { buildFacts } from "../strategy/facts.js";
import { buildConceptMatrix, factSeconds } from "../strategy/matrix.js";
import { BatchSchema, type Batch } from "../strategy/types.js";

export interface Ctx {
  ws: Workspace;
  config: Config;
  llm?: LlmClient;
  http?: HttpClient;
  log: (msg: string) => void;
  /** Allow file:// product images (demo fixtures only). */
  allowLocalFiles?: boolean;
}

export function createContext(config: Config, log: (msg: string) => void = console.log): Ctx {
  return {
    ws: new Workspace(config.dataDir),
    config,
    llm: config.llm.provider === "claude" ? new ClaudeClient(config.llm.model) : undefined,
    log,
  };
}

export interface CostEntry {
  stage: string;
  provider: string;
  usd: number;
  detail?: string;
}

// ---------------------------------------------------------------------------
// Products
// ---------------------------------------------------------------------------

export function productIdFor(record: Pick<ProductRecord, "url" | "name">): string {
  const host = new URL(record.url).hostname.replace(/^www\./, "");
  return slugify(`${host}-${shortProductName(record.name)}`, 70);
}

/** Save a product, keeping the human-edited claims and merchandising fields of an existing record. */
export async function saveProduct(ws: Workspace, record: ProductRecord): Promise<string> {
  const id = productIdFor(record);
  const file = ws.productPath(id);
  const existing = await readJsonIfExists(file, ProductRecordSchema).catch(() => undefined);
  const merged: ProductRecord = existing ? { ...record, claims: existing.claims, merchandising: existing.merchandising } : record;
  await writeJson(file, merged);
  return id;
}

export async function loadProduct(ws: Workspace, productId: string): Promise<ProductRecord> {
  return readJson(ws.productPath(productId), ProductRecordSchema);
}

export async function ingestStage(ctx: Ctx, url: string): Promise<{ productId: string; product: ProductRecord }> {
  const product = await ingestProduct(url);
  const productId = await saveProduct(ctx.ws, product);
  ctx.log(`${product.quality.ready ? "READY" : "NOT READY"} ${product.quality.score}/100 ${product.name} -> ${productId}`);
  for (const issue of product.quality.issues) ctx.log(`  - ${issue}`);
  return { productId, product: await loadProduct(ctx.ws, productId) };
}

/** Product as the strategy sees it: human merchandising first, Claude's suggestions second. */
export function effectiveProduct(product: ProductRecord, batch: Pick<Batch, "suggestedCategory" | "suggestedAlternative">): ProductRecord {
  return {
    ...product,
    merchandising: {
      ...product.merchandising,
      category: product.merchandising.category ?? batch.suggestedCategory ?? undefined,
      alternative: product.merchandising.alternative ?? batch.suggestedAlternative ?? undefined,
    },
  };
}

// ---------------------------------------------------------------------------
// Plan: angles + concept matrix
// ---------------------------------------------------------------------------

export async function planStage(
  ctx: Ctx,
  productId: string,
  opts: { concepts?: number; force?: boolean; goal?: Goal } = {},
): Promise<Batch> {
  const goal = opts.goal ?? "ads";
  const product = await loadProduct(ctx.ws, productId);
  if (!product.quality.ready && !opts.force) {
    throw new Error(`Product ${productId} is not ready (${product.quality.issues.join("; ")}). Fix the page or pass --force.`);
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..*/, "").replace("T", "-");
  const batchId = `${stamp}-${productId.slice(0, 40)}`;

  ctx.log(`Planning ${batchId}`);
  const strategy = await generateAngles(product, ctx.llm, ctx.config);
  const partial = { suggestedCategory: strategy.suggestedCategory ?? null, suggestedAlternative: strategy.suggestedAlternative ?? null };
  const brief = await latestApprovedBrief(ctx.ws);
  const concepts = buildConceptMatrix(effectiveProduct(product, partial), strategy.angles, {
    count: opts.concepts ?? ctx.config.conceptsPerBatch,
    goal,
    voiceSlots: ctx.config.voiceSlots,
    syntheticVoice: true,
    seed: batchId,
    brief,
  });
  if (concepts.length === 0) throw new Error("No eligible concepts: the product needs more facts (benefits, reviews or images).");

  const batch: Batch = BatchSchema.parse({
    id: batchId,
    productId,
    createdAt: new Date().toISOString(),
    goal,
    strategySource: strategy.source,
    angles: strategy.angles,
    imageNotes: strategy.imageNotes,
    suggestedCategory: partial.suggestedCategory,
    suggestedAlternative: partial.suggestedAlternative,
    concepts,
    briefId: brief?.id ?? null,
  });
  await writeJson(ctx.ws.batchFile(batchId), batch);
  await writeJson(path.join(ctx.ws.batchDir(batchId), "costs.json"), [{ stage: "plan", provider: strategy.source, usd: strategy.costUsd }]);
  ctx.log(`  goal ${goal}: ${strategy.angles.length} angles, ${concepts.length} concepts (${strategy.source})`);
  if (goal === "rewards" && factSeconds(product) < 61) {
    ctx.log(
      `  ! the product facts only fill about ${factSeconds(product)} s of narration; payout programs need over 60 s. ` +
        "Add description, benefits, reviews or approved claims to the product record, or QA will block short videos.",
    );
  }
  const regulated = regulatedCategory(product);
  if (regulated && targetsTikTok(goal)) {
    ctx.log(`  ${regulated.replace(/_/g, " ")} product: AI b-roll is off for this batch (TikTok Shop rule on AI product-effect imagery)`);
  }
  for (const c of concepts) ctx.log(`  ${c.id} ${c.format.padEnd(16)} hook=${c.hookId.padEnd(20)} angle=${c.angleId} (${c.mode})`);
  return batch;
}

export async function loadBatch(ws: Workspace, batchId: string): Promise<Batch> {
  return readJson(ws.batchFile(batchId), BatchSchema);
}

// ---------------------------------------------------------------------------
// Scripts
// ---------------------------------------------------------------------------

const scriptPath = (ws: Workspace, batchId: string, conceptId: string) => path.join(ws.batchDir(batchId), "scripts", `${conceptId}.json`);

/** AI b-roll budget for a batch: off without a provider, and off for regulated categories on TikTok. */
export function brollAllowance(config: Config, product: ProductRecord, goal: Goal): number {
  if (config.broll.provider === "none") return 0;
  if (regulatedCategory(product) && targetsTikTok(goal)) return 0;
  return config.broll.maxPerVideo;
}

export async function scriptStage(ctx: Ctx, batchId: string, opts: { force?: boolean } = {}): Promise<Script[]> {
  const batch = await loadBatch(ctx.ws, batchId);
  const product = effectiveProduct(await loadProduct(ctx.ws, batch.productId), batch);
  const scriptCtx = {
    product,
    batch,
    facts: buildFacts(product),
    syntheticVoice: true,
    hooksPerConcept: ctx.config.hooksPerConcept,
    maxBroll: brollAllowance(ctx.config, product, batch.goal),
  };
  const scripts: Script[] = [];
  for (const concept of batch.concepts) {
    const file = scriptPath(ctx.ws, batchId, concept.id);
    if (existsSync(file) && !opts.force) {
      scripts.push(await readJson(file, ScriptSchema));
      continue;
    }
    const script = await writeScript(scriptCtx, concept, ctx.llm, ctx.config);
    await writeJson(file, script);
    const fails = script.issues.filter((i) => i.severity === "fail").length;
    ctx.log(`  script ${concept.id}: ${script.hooks.length} hooks, ${script.body.length} beats${fails ? `, ${fails} claim problem(s)` : ""}`);
    scripts.push(script);
  }
  return scripts;
}

export async function loadScript(ws: Workspace, batchId: string, conceptId: string): Promise<Script> {
  return readJson(scriptPath(ws, batchId, conceptId), ScriptSchema);
}

// ---------------------------------------------------------------------------
// Produce: voice, b-roll, music, render spec, video
// ---------------------------------------------------------------------------

export function creativeIdFor(conceptId: string, hookIndex: number): string {
  return `${conceptId}-h${hookIndex + 1}`;
}

export function createRenderer(config: Config, name = config.render.renderer): Renderer {
  return name === "remotion" ? new RemotionRenderer(config.render.browserExecutable) : new FfmpegRenderer();
}

async function speak(tts: TtsProvider, text: string, voice: string, file: string): Promise<SpeechClip> {
  const meta = `${file}.json`;
  const key = shortHash(tts.name, voice, text);
  const cached = await readJsonIfExists<SpeechClip & { key: string }>(meta);
  if (cached && cached.key === key && existsSync(file)) return cached;
  const clip = await tts.synthesize(text, voice, file);
  await writeJson(meta, { ...clip, key });
  return clip;
}

export async function produceStage(
  ctx: Ctx,
  batchId: string,
  opts: { renderer?: Renderer; force?: boolean; only?: string[] } = {},
): Promise<string[]> {
  const { ws, config } = ctx;
  const batch = await loadBatch(ws, batchId);
  const product = effectiveProduct(await loadProduct(ws, batch.productId), batch);
  const batchDir = ws.batchDir(batchId);
  const tts = createTts(config, ctx.http);
  const renderer = opts.renderer ?? createRenderer(config);
  const allowBroll = brollAllowance(config, product, batch.goal) > 0;
  const fal = allowBroll && config.broll.provider === "fal" && process.env.FAL_KEY ? new FalClient(process.env.FAL_KEY, ctx.http) : undefined;

  ctx.log(`Preparing ${product.images.length} product images`);
  const prepared = await prepareImages(product.images, batchDir, { http: ctx.http, allowLocalFiles: ctx.allowLocalFiles });
  const frames = new Map(prepared.map((p) => [p.index, { frame: p.frame, card: p.card }]));
  const produced: string[] = [];

  for (const concept of batch.concepts) {
    const script = await loadScript(ws, batchId, concept.id);
    const voice = config.tts.voices[concept.voice] ?? Object.values(config.tts.voices)[0] ?? "slt";
    const voiceDir = path.join(ws.assetsDir(batchId), "voice", concept.id);
    const rel = (p: string) => path.relative(batchDir, p);
    const conceptCosts: CostEntry[] = [];

    // Body and CTA are shared by every hook variant of a concept: synthesise once.
    const bodyClips: SpeechClip[] = [];
    for (const [k, beat] of script.body.entries()) bodyClips.push(await speak(tts, beat.voiceover, voice, path.join(voiceDir, `b${k}.wav`)));
    const ctaClip = await speak(tts, script.cta.spoken, voice, path.join(voiceDir, "cta.wav"));
    for (const c of [...bodyClips, ctaClip]) if (c.costUsd) conceptCosts.push({ stage: "voice", provider: c.provider, usd: c.costUsd });

    // B-roll for body beats, shared across hook variants, within the per-video budget.
    const brollByBeat = new Map<number, string>();
    let brollSpend = 0;
    for (const [k, beat] of script.body.entries()) {
      if (beat.visual.kind !== "broll" || !beat.visual.brollPrompt) continue;
      const out = path.join(ws.assetsDir(batchId), "broll", `${concept.id}-b${k}.mp4`);
      if (!allowBroll) continue;
      if (existsSync(out)) {
        brollByBeat.set(k, rel(out));
        continue;
      }
      if (!fal) continue;
      const estimate = config.broll.clipSeconds * config.broll.pricePerSecond;
      if (script.costUsd + brollSpend + estimate > config.maxCostPerVideoUsd) {
        ctx.log(`  ${concept.id}: skipping b-roll for beat ${k + 1} (cost cap $${config.maxCostPerVideoUsd})`);
        continue;
      }
      const img = prepared.find((p) => p.index === beat.visual.imageIndex) ?? prepared[0]!;
      const sourceUrl = product.images[img.index];
      try {
        const res = await generateBroll(
          fal,
          config.broll.falModel,
          {
            imageUrl: sourceUrl && /^https?:/.test(sourceUrl) ? sourceUrl : undefined,
            imageFile: path.join(batchDir, img.source),
            prompt: beat.visual.brollPrompt,
            seconds: config.broll.clipSeconds,
            extraInput: config.broll.extraInput,
            pricePerSecond: config.broll.pricePerSecond,
          },
          out,
          ctx.http,
        );
        brollSpend += res.costUsd;
        conceptCosts.push({ stage: "broll", provider: `fal:${config.broll.falModel}`, usd: res.costUsd });
        brollByBeat.set(k, rel(out));
      } catch (err) {
        ctx.log(`  ${concept.id}: b-roll for beat ${k + 1} failed, using the photo instead (${err instanceof Error ? err.message : err})`);
      }
    }

    // Music: copy the chosen licensed track into the batch so both renderers can read it.
    const track = await pickMusic(config.render.musicDir, concept.id);
    let musicRel: string | undefined;
    if (track) {
      const dest = path.join(ws.assetsDir(batchId), "music", path.basename(track).replace(/[^\w.-]+/g, "_"));
      if (!existsSync(dest)) {
        await mkdir(path.dirname(dest), { recursive: true });
        await copyFile(track, dest);
      }
      musicRel = rel(dest);
    }

    for (const [h, hook] of script.hooks.entries()) {
      const creativeId = creativeIdFor(concept.id, h);
      if (opts.only && !opts.only.includes(creativeId)) continue;
      const dir = ws.creativeDir(batchId, creativeId);
      const video = path.join(dir, "video.mp4");
      if (existsSync(video) && !opts.force) {
        produced.push(creativeId);
        continue;
      }
      await mkdir(dir, { recursive: true });
      const hookClip = await speak(tts, hook.spoken, voice, path.join(voiceDir, `h${h}.wav`));

      const segments: SpokenSegment[] = [
        { role: "hook", text: hook.spoken, onScreenText: hook.onScreenText, visual: hook.visual, clip: hookClip, clipFile: rel(hookClip.path) },
        ...script.body.map((b, k) => ({
          role: b.role,
          text: b.voiceover,
          onScreenText: b.onScreenText,
          visual: b.visual,
          clip: bodyClips[k]!,
          clipFile: rel(bodyClips[k]!.path),
        })),
        {
          role: "cta" as const,
          text: script.cta.spoken,
          onScreenText: script.cta.onScreenText,
          visual: { kind: "product" as const, imageIndex: prepared[0]!.index, motion: "zoom_in" as const, brollPrompt: null },
          clip: ctaClip,
          clipFile: rel(ctaClip.path),
        },
      ];
      // Segment index = beat index + 1 (segment 0 is the hook).
      const broll = new Map([...brollByBeat].map(([k, file]) => [k + 1, file]));
      // A clip dropped in as creatives/<id>/hook.mp4 (e.g. an AI presenter made from
      // this hook's voice clip) replaces the hook visual. Treated as AI video for labels.
      const hookOverride = path.join(dir, "hook.mp4");
      if (existsSync(hookOverride)) broll.set(0, rel(hookOverride));
      const spec = buildRenderSpec({
        script,
        hookIndex: h,
        segments,
        batchId,
        creativeId,
        frames,
        broll,
        music: musicRel,
        priceText: formatPrice(product.price, product.currency),
      });
      await writeJson(path.join(dir, "render-spec.json"), spec);

      ctx.log(`  rendering ${creativeId} (${spec.duration.toFixed(1)} s, ${renderer.name})`);
      await renderer.render(spec, {
        batchDir,
        outFile: video,
        fontDir: config.render.fontDir,
        fontFamily: config.render.fontFamily,
        loudnessLufs: config.render.loudnessLufs,
      });
      await extractThumbnail(video, path.join(dir, "thumb.jpg"));

      const costs: CostEntry[] = [
        { stage: "script", provider: script.source, usd: script.costUsd / script.hooks.length },
        ...conceptCosts.map((c) => ({ ...c, usd: c.usd / script.hooks.length })),
        ...(hookClip.costUsd ? [{ stage: "voice", provider: hookClip.provider, usd: hookClip.costUsd }] : []),
      ];
      await writeJson(path.join(dir, "costs.json"), costs);
      produced.push(creativeId);
    }
  }
  return produced;
}

// ---------------------------------------------------------------------------
// Carousels (TikTok photo mode, Instagram carousels)
// ---------------------------------------------------------------------------

export async function carouselStage(ctx: Ctx, batchId: string): Promise<string[]> {
  const { ws, config } = ctx;
  const batch = await loadBatch(ws, batchId);
  const product = effectiveProduct(await loadProduct(ws, batch.productId), batch);
  const batchDir = ws.batchDir(batchId);
  const prepared = await prepareImages(product.images, batchDir, { http: ctx.http, allowLocalFiles: ctx.allowLocalFiles });
  const frames = new Map(prepared.map((p) => [p.index, { frame: path.join(batchDir, p.frame), card: path.join(batchDir, p.card) }]));
  const dirs: string[] = [];
  for (const concept of batch.concepts) {
    const script = await loadScript(ws, batchId, concept.id);
    const fails = script.issues.filter((i) => i.severity === "fail");
    if (fails.length) {
      ctx.log(`  skip carousel ${concept.id}: script has claim problems (${fails.map((f) => f.code).join(", ")})`);
      continue;
    }
    const outDir = path.join(batchDir, "carousels", concept.id);
    const slides = carouselSlides(script, { priceText: formatPrice(product.price, product.currency) });
    const files = await renderCarousel(slides, frames, outDir, { fontDir: config.render.fontDir, fontFamily: config.render.fontFamily });
    const tags = script.hashtags.map((h) => `#${h}`).join(" ");
    await writeJson(path.join(outDir, "post.json"), { caption: `${script.primaryText}${tags ? `\n\n${tags}` : ""}`, slides: files.map((f) => path.basename(f)) });
    ctx.log(`  carousel ${concept.id}: ${files.length} slides -> ${outDir}`);
    dirs.push(outDir);
  }
  return dirs;
}

// ---------------------------------------------------------------------------
// QA
// ---------------------------------------------------------------------------

export async function qaStage(ctx: Ctx, batchId: string, opts: { vision?: boolean } = {}): Promise<QaReport[]> {
  const { ws } = ctx;
  const batch = await loadBatch(ws, batchId);
  const product = await loadProduct(ws, batch.productId);
  const reports: QaReport[] = [];
  for (const creativeId of await ws.listCreatives(batchId)) {
    const dir = ws.creativeDir(batchId, creativeId);
    const video = path.join(dir, "video.mp4");
    if (!existsSync(video)) continue;
    const spec = await readJson<RenderSpec>(path.join(dir, "render-spec.json"));
    const script = await loadScript(ws, batchId, spec.meta.conceptId);
    const media = await probeMedia(video);
    const checks = runChecks({ creativeId, media, spec, script, product, goal: batch.goal });

    if (ctx.llm && opts.vision !== false) {
      try {
        const hook = script.hooks[spec.meta.hookIndex];
        const v = await visionCheck(video, media.duration, { hookText: hook?.onScreenText ?? "", productName: product.name }, ctx.llm, ctx.config);
        checks.push(v.check);
        const costs = (await readJsonIfExists<CostEntry[]>(path.join(dir, "costs.json"))) ?? [];
        await writeJson(path.join(dir, "costs.json"), [...costs.filter((c) => c.stage !== "qa"), { stage: "qa", provider: "claude", usd: v.costUsd }]);
      } catch (err) {
        checks.push({ id: "vision", status: "warn", message: `vision check failed: ${err instanceof Error ? err.message : err}` });
      }
    }

    const report: QaReport = {
      creativeId,
      status: overallStatus(checks),
      checkedAt: new Date().toISOString(),
      media,
      checks,
      disclosure: disclosureFor(spec),
    };
    await writeJson(path.join(dir, "qa.json"), report);
    ctx.log(`  QA ${creativeId}: ${report.status.toUpperCase()}${report.status === "pass" ? "" : " — " + checks.filter((c) => c.status !== "pass").map((c) => `${c.id}: ${c.message}`).join(" | ")}`);
    reports.push(report);
  }
  return reports;
}

export async function listAllCreatives(ws: Workspace): Promise<{ batchId: string; creativeId: string }[]> {
  const out: { batchId: string; creativeId: string }[] = [];
  for (const batchId of await ws.listBatches()) for (const creativeId of await ws.listCreatives(batchId)) out.push({ batchId, creativeId });
  return out;
}

export async function hasVideo(ws: Workspace, batchId: string, creativeId: string): Promise<boolean> {
  return existsSync(path.join(ws.creativeDir(batchId, creativeId), "video.mp4"));
}

