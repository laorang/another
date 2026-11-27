import path from "node:path";
import { parseArgs } from "node:util";
import { loadConfig } from "./config.js";
import { readJsonIfExists } from "./core/store.js";
import { approveBrief, listBriefs } from "./learn/store.js";
import { createDemoProduct } from "./pipeline/demo.js";
import { learnStage, metricsStage, type MetricsPlatform } from "./pipeline/loop.js";
import { GOALS, type Goal } from "./platforms/profiles.js";
import {
  carouselStage,
  createContext,
  createRenderer,
  ingestStage,
  loadBatch,
  planStage,
  produceStage,
  qaStage,
  scriptStage,
  type CostEntry,
} from "./pipeline/stages.js";
import { PLATFORMS, type Platform } from "./publish/types.js";
import { publishStage, setReview, type PublishLog, type ReviewRecord } from "./publish/index.js";
import type { QaReport } from "./qa/checks.js";
import { startReviewServer } from "./review/server.js";

const HELP = `Vertical video system — automated short-form product videos

Usage: npm run vvs -- <command> [options]

  make <url|productId>        ingest → plan → scripts → render → QA in one go
      --goal ads|organic|rewards --concepts N --hooks N --renderer ffmpeg|remotion
  ingest <url...>             scrape product pages into data/products/
  plan <productId>            angles + concept matrix  [--goal ads|organic|rewards] [--concepts N] [--force]
                              ads: 15–30 s paid tests · organic: 15–35 s shop-tagged posts
                              rewards: 61–75 s originals for TikTok Creator Rewards / Snapchat
  script <batchId>            write scripts            [--force]
  render <batchId>            voice, b-roll, render    [--renderer ffmpeg|remotion] [--force] [--only c01-h1,...]
  qa <batchId>                automated checks         [--no-vision]
  carousel <batchId>          photo-mode slides (TikTok / Instagram carousels) from the scripts
  review                      open the review page     [--port 4317]
  approve <batchId> <creativeId...>   mark creatives approved
  reject <batchId> <creativeId> --note "why"
  publish <batchId> --to meta-ads,tiktok-ads,tiktok,youtube,instagram  [--dry-run] [--force]
  metrics --platforms meta-ads,tiktok-ads [--since YYYY-MM-DD] [--until YYYY-MM-DD]
  learn                       rank attributes, write a learning brief  [--approve <briefId>]
  status [batchId]            what exists and what's blocked
  demo                        offline end-to-end run with a fixture product

Settings come from environment variables or .env (see .env.example).`;

function list(v: string | undefined): string[] {
  return (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

async function main() {
  try {
    process.loadEnvFile();
  } catch {
    // No .env file: environment variables only.
  }

  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      concepts: { type: "string" },
      goal: { type: "string" },
      hooks: { type: "string" },
      renderer: { type: "string" },
      force: { type: "boolean" },
      only: { type: "string" },
      "no-vision": { type: "boolean" },
      port: { type: "string" },
      note: { type: "string" },
      to: { type: "string" },
      "dry-run": { type: "boolean" },
      platforms: { type: "string" },
      since: { type: "string" },
      until: { type: "string" },
      approve: { type: "string" },
      help: { type: "boolean", short: "h" },
    },
  });
  const [command, ...args] = positionals;
  if (!command || values.help) {
    console.log(HELP);
    return;
  }

  const env: Record<string, string | undefined> = { ...process.env };
  if (values.hooks) env.VVS_HOOKS_PER_CONCEPT = values.hooks;
  const config = loadConfig(env);
  const ctx = createContext(config);
  const renderer = values.renderer ? createRenderer(config, values.renderer === "remotion" ? "remotion" : "ffmpeg") : undefined;
  const concepts = values.concepts ? Number(values.concepts) : undefined;
  const only = values.only ? list(values.only) : undefined;
  if (values.goal && !(GOALS as readonly string[]).includes(values.goal)) throw new Error(`--goal must be one of: ${GOALS.join(", ")}`);
  const goal = values.goal as Goal | undefined;
  console.log(`[llm: ${config.llm.provider}${config.llm.provider === "claude" ? ` ${config.llm.model}` : ""} | voice: ${config.tts.provider} | b-roll: ${config.broll.provider} | renderer: ${renderer?.name ?? config.render.renderer}]`);

  switch (command) {
    case "ingest":
      for (const url of args) await ingestStage(ctx, url);
      break;

    case "plan":
      await planStage(ctx, need(args[0], "productId"), { concepts, force: values.force, goal });
      break;

    case "carousel":
      await carouselStage(ctx, need(args[0], "batchId"));
      break;

    case "script":
      await scriptStage(ctx, need(args[0], "batchId"), { force: values.force });
      break;

    case "render":
      await produceStage(ctx, need(args[0], "batchId"), { renderer, force: values.force, only });
      break;

    case "qa":
      await qaStage(ctx, need(args[0], "batchId"), { vision: !values["no-vision"] });
      break;

    case "make": {
      const target = need(args[0], "url or productId");
      const productId = /^https?:/.test(target) ? (await ingestStage(ctx, target)).productId : target;
      const batch = await planStage(ctx, productId, { concepts, force: values.force, goal });
      await scriptStage(ctx, batch.id);
      await produceStage(ctx, batch.id, { renderer });
      await qaStage(ctx, batch.id, { vision: !values["no-vision"] });
      console.log(`\nDone. Review with: npm run vvs -- review   (batch ${batch.id})`);
      break;
    }

    case "demo": {
      const demoCtx = { ...ctx, allowLocalFiles: true };
      const productId = await createDemoProduct(demoCtx);
      const batch = await planStage(demoCtx, productId, { concepts: concepts ?? 3, goal });
      await scriptStage(demoCtx, batch.id);
      await produceStage(demoCtx, batch.id, { renderer });
      await qaStage(demoCtx, batch.id, { vision: !values["no-vision"] });
      console.log(`\nDemo videos: ${path.resolve(ctx.ws.creativesDir(batch.id))}/*/video.mp4`);
      break;
    }

    case "review": {
      const port = Number(values.port ?? 4317);
      startReviewServer(ctx, port);
      console.log(`Review page: http://127.0.0.1:${port}  (Ctrl+C to stop)`);
      return;
    }

    case "approve":
      for (const creativeId of args.slice(1)) await setReview(ctx, need(args[0], "batchId"), creativeId, "approved", values.note ?? "");
      break;

    case "reject":
      await setReview(ctx, need(args[0], "batchId"), need(args[1], "creativeId"), "rejected", values.note ?? "");
      break;

    case "publish": {
      const targets = list(values.to);
      const bad = targets.filter((t) => !(PLATFORMS as readonly string[]).includes(t));
      if (!targets.length || bad.length) throw new Error(`--to must list platforms from: ${PLATFORMS.join(", ")}`);
      await publishStage(ctx, need(args[0], "batchId"), targets as Platform[], { dryRun: values["dry-run"], force: values.force, only });
      break;
    }

    case "metrics": {
      const platforms = list(values.platforms ?? "meta-ads,tiktok-ads") as MetricsPlatform[];
      const until = values.until ?? isoDay(new Date());
      const since = values.since ?? isoDay(new Date(Date.now() - 30 * 86_400_000));
      await metricsStage(ctx, platforms, since, until);
      break;
    }

    case "learn": {
      if (values.approve) {
        const brief = await approveBrief(ctx.ws, values.approve);
        console.log(`Approved ${brief.id}; new batches will use it.`);
        break;
      }
      const { brief, file } = await learnStage(ctx);
      console.log(`Brief ${brief.id} (${file})`);
      console.log(`Baseline: hook rate ${(brief.baseline.hookRate * 100).toFixed(1)}%, CTR ${(brief.baseline.ctr * 100).toFixed(2)}%, ${brief.baseline.impressions} impressions`);
      for (const n of brief.notes) console.log(`  - ${n}`);
      console.log(`Approve with: npm run vvs -- learn --approve ${brief.id}`);
      const pending = (await listBriefs(ctx.ws)).filter((b) => !b.approved).length;
      if (pending > 1) console.log(`(${pending} unapproved briefs in ${ctx.ws.learningDir()})`);
      break;
    }

    case "status": {
      const batches = args[0] ? [args[0]] : await ctx.ws.listBatches();
      for (const batchId of batches) {
        const batch = await loadBatch(ctx.ws, batchId);
        console.log(`\n${batchId}  (${batch.concepts.length} concepts, product ${batch.productId})`);
        for (const creativeId of await ctx.ws.listCreatives(batchId)) {
          const dir = ctx.ws.creativeDir(batchId, creativeId);
          const qa = await readJsonIfExists<QaReport>(path.join(dir, "qa.json"));
          const review = await readJsonIfExists<ReviewRecord>(path.join(dir, "review.json"));
          const pub = await readJsonIfExists<PublishLog>(path.join(dir, "publish.json"));
          const costs = (await readJsonIfExists<CostEntry[]>(path.join(dir, "costs.json"))) ?? [];
          const usd = costs.reduce((a, c) => a + c.usd, 0);
          console.log(
            `  ${creativeId.padEnd(8)} qa=${(qa?.status ?? "-").padEnd(4)} review=${(review?.status ?? "-").padEnd(8)} $${usd.toFixed(2)}  ${Object.values(pub ?? {}).map((p) => `${p!.platform}:${p!.status}`).join(" ")}`,
          );
        }
      }
      break;
    }

    default:
      console.log(HELP);
      process.exitCode = 2;
  }
}

function need(v: string | undefined, what: string): string {
  if (!v) throw new Error(`Missing ${what}. Run with --help for usage.`);
  return v;
}

main().catch((err) => {
  console.error(`Error: ${err instanceof Error ? err.message : err}`);
  process.exitCode = 1;
});
