import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { buildAss, estimateWordTimings, paginate } from "../src/assets/captions.js";
import { alignmentToWords, speakable } from "../src/assets/tts.js";
import { readJson } from "../src/core/store.js";
import { createDemoProduct } from "../src/pipeline/demo.js";
import { planStage, produceStage, qaStage, scriptStage } from "../src/pipeline/stages.js";
import { disclosureFor, runChecks, overallStatus } from "../src/qa/checks.js";
import type { MediaInfo } from "../src/qa/probe.js";
import { motionExpr } from "../src/render/ffmpeg.js";
import { SAFE_UNION, contains, layoutText, wrapText } from "../src/render/layout.js";
import { buildRenderSpec, type RenderSpec, type SpokenSegment } from "../src/render/spec.js";
import type { Script } from "../src/script/schema.js";
import { fixtureProduct, tempCtx } from "./helpers.js";

test("word timings are ordered, inside the span, and pause after punctuation", () => {
  const w = estimateWordTimings("Stop scrolling. This serum works fast", 0.1, 2.1);
  assert.equal(w.length, 6);
  assert.ok(w[0]!.start >= 0.1 && w.at(-1)!.end <= 2.1 + 1e-9);
  for (let i = 1; i < w.length; i++) assert.ok(w[i]!.start >= w[i - 1]!.end - 1e-9);
  assert.ok(w[2]!.start - w[1]!.end > 0.05, "pause after the full stop");
});

test("captions paginate into short pages that break at sentence ends", () => {
  const words = estimateWordTimings("Why pay more? The Glow Serum brightens dull skin fast.", 0, 4);
  const pages = paginate(words);
  assert.ok(pages.every((p) => p.words.length <= 3));
  assert.equal(pages[0]!.words.map((w) => w.word).join(" "), "Why pay more?");
  for (let i = 1; i < pages.length; i++) assert.ok(pages[i]!.start >= pages[i - 1]!.start);
});

test("ASS output highlights the spoken word and escapes override braces", () => {
  const pages = paginate([
    { word: "{evil}", start: 0, end: 0.4 },
    { word: "glow", start: 0.4, end: 0.8 },
  ]);
  const ass = buildAss(pages, [{ start: 0, end: 1, lines: ["HOOK"], fontSize: 70, style: "hook", centerY: 430 }]);
  assert.match(ass, /PlayResX: 1080/);
  assert.match(ass, /\\c&H4DE1FF&\}GLOW/);
  assert.ok(!ass.includes("{EVIL}"), "user text must not open an override block");
});

test("ElevenLabs character alignment becomes word timings", () => {
  const words = alignmentToWords({
    characters: [..."Hi you"],
    character_start_times_seconds: [0, 0.1, 0.2, 0.3, 0.4, 0.5],
    character_end_times_seconds: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6],
  });
  assert.deepEqual(words, [
    { word: "Hi", start: 0, end: 0.2 },
    { word: "you", start: 0.3, end: 0.6 },
  ]);
  assert.equal(speakable("“Save 26%” → now"), "Save 26 percent to now");
});

test("text layout wraps, shrinks long text and stays inside the safe zone", () => {
  assert.deepEqual(wrapText("three reasons to try this serum", 70, 680), ["three reasons to", "try this serum"]);
  const long = layoutText("This is a much longer hook line that would never fit on two lines at full size", "hook");
  assert.ok(long.lines.length <= 3);
  assert.ok(long.fontSize < 70);
  for (const style of ["hook", "beat", "card", "cta", "price", "caption"] as const) {
    for (const text of ["SHOP NOW TODAY", "someone shopping for a vitamin c serum?", "SUPERCALIFRAGILISTICEXPIALIDOCIOUS"]) {
      assert.ok(contains(SAFE_UNION, layoutText(text, style).box), `${style}: ${text}`);
    }
  }
});

test("zoompan motion expressions are defined for every motion", () => {
  for (const m of ["punch_in", "zoom_in", "zoom_out", "pan_left", "pan_right", "static"] as const) {
    const e = motionExpr(m, 90);
    assert.ok(e.z && e.x && e.y, m);
  }
});

function clip(duration: number, text: string) {
  return { path: "x.wav", duration, words: estimateWordTimings(text, 0, duration), provider: "test", costUsd: 0, realistic: false };
}

test("render spec lays segments end to end, splits long shots and maps b-roll", () => {
  const visual = { kind: "product" as const, imageIndex: 0, motion: "punch_in" as const, brollPrompt: null };
  const segments: SpokenSegment[] = [
    { role: "hook", text: "Hook line here.", onScreenText: "HOOK", visual, clip: clip(1.5, "Hook line here."), clipFile: "h.wav" },
    { role: "benefit", text: "A long benefit line that takes a while to say out loud.", onScreenText: null, visual: { ...visual, imageIndex: 1, motion: "zoom_in" }, clip: clip(5, "A long benefit line that takes a while to say out loud."), clipFile: "b.wav" },
    { role: "demo", text: "B-roll beat.", onScreenText: "WOW", visual: { ...visual, kind: "broll", brollPrompt: "push in" }, clip: clip(2, "B-roll beat."), clipFile: "c.wav" },
    { role: "cta", text: "Tap Shop now.", onScreenText: "SHOP NOW", visual, clip: clip(1.2, "Tap Shop now."), clipFile: "d.wav" },
  ];
  const frames = new Map([0, 1, 2].map((i) => [i, { frame: `f${i}.png`, card: `c${i}.png` }]));
  const spec = buildRenderSpec({
    script: { conceptId: "c01" } as Script,
    hookIndex: 0,
    segments,
    batchId: "b",
    creativeId: "c01-h1",
    frames,
    broll: new Map([[2, "broll.mp4"]]),
    music: undefined,
    priceText: "$29",
  });
  const expected = 0.05 + 1.5 + 0.12 + 5 + 0.12 + 2 + 0.12 + 1.2 + 0.9;
  assert.ok(Math.abs(spec.duration - expected) < 0.01);
  assert.equal(spec.voice[0]!.start, 0.05);
  const sumScenes = spec.scenes.reduce((a, s) => a + s.duration, 0);
  assert.ok(Math.abs(sumScenes - spec.duration) < 0.01, "scenes cover the whole timeline");
  assert.equal(spec.scenes.filter((s) => s.kind === "video").length, 1);
  assert.ok(spec.scenes.filter((s) => s.file === "f1.png" || s.file === "f2.png").length >= 2, "the 5 s beat is split into two shots");
  assert.ok(spec.overlays.some((o) => o.style === "price" && o.text === "$29"));
  assert.ok(spec.disclosure.aiVideo && !spec.disclosure.realisticAiVoice);
  assert.equal(disclosureFor(spec).youtubeContainsSyntheticMedia, true);
});

function media(overrides: Partial<MediaInfo> = {}): MediaInfo {
  return {
    width: 1080, height: 1920, fps: 30, duration: 20, videoCodec: "h264", pixelFormat: "yuv420p", audioCodec: "aac",
    sampleRate: 48000, sizeBytes: 1, loudness: -14.2, truePeak: -1.6, blackSpans: [], silentSpans: [], ...overrides,
  };
}

test("QA checks flag wrong format, loudness, unsafe text and failed claims", () => {
  const spec = {
    voice: [{ file: "a", start: 0.05, duration: 1 }],
    overlays: [{ start: 0, end: 1, text: "HOOK", lines: ["HOOK"], fontSize: 70, style: "hook", centerY: 430, box: { x: 300, y: 380, w: 300, h: 100 } }],
    captions: [{ start: 0, end: 1, words: [] }],
    disclosure: { aiVoice: true, realisticAiVoice: false, aiVideo: false },
  } as unknown as RenderSpec;
  const script = { issues: [] } as unknown as Script;
  const product = fixtureProduct();
  const good = runChecks({ creativeId: "x", media: media(), spec, script, product });
  assert.equal(overallStatus(good), "pass", JSON.stringify(good.filter((c) => c.status !== "pass")));

  const bad = runChecks({
    creativeId: "x",
    media: media({ width: 1920, height: 1080, loudness: -25, duration: 75 }),
    spec: { ...spec, overlays: [{ ...spec.overlays[0]!, box: { x: 300, y: 1600, w: 300, h: 100 } }] },
    script: { issues: [{ severity: "fail", code: "wrong_price", message: "bad price" }] } as unknown as Script,
    product: fixtureProduct({ fetchedAt: new Date(Date.now() - 10 * 86_400_000).toISOString() }),
  });
  const byId = Object.fromEntries(bad.map((c) => [c.id, c.status]));
  assert.equal(byId.format, "fail");
  assert.equal(byId.loudness, "fail");
  assert.equal(byId.duration, "fail");
  assert.equal(byId.safe_zone, "fail");
  assert.equal(byId.claims, "fail");
  assert.equal(byId.price_fresh, "warn");
});

test("end to end offline: demo product → plan → script → render (ffmpeg) → QA", { timeout: 300_000 }, async () => {
  const ctx = { ...(await tempCtx({ VVS_HOOKS_PER_CONCEPT: "2" })), allowLocalFiles: true };
  const productId = await createDemoProduct(ctx);
  const batch = await planStage(ctx, productId, { concepts: 1 });
  await scriptStage(ctx, batch.id);
  const produced = await produceStage(ctx, batch.id);
  assert.deepEqual(produced, ["c01-h1", "c01-h2"]);
  const reports = await qaStage(ctx, batch.id);
  for (const r of reports) {
    assert.notEqual(r.status, "fail", JSON.stringify(r.checks.filter((c) => c.status === "fail")));
    assert.equal(r.media.width, 1080);
    assert.equal(r.media.height, 1920);
    assert.equal(r.media.audioCodec, "aac");
  }
  const dir = ctx.ws.creativeDir(batch.id, "c01-h1");
  assert.ok(existsSync(path.join(dir, "thumb.jpg")));
  const spec = await readJson<RenderSpec>(path.join(dir, "render-spec.json"));
  assert.ok(spec.captions.length > 0);
  // Re-running skips finished work.
  const again = await produceStage(ctx, batch.id);
  assert.deepEqual(again, produced);
  assert.ok((await readFile(path.join(dir, "video.mp4"))).length > 100_000);
});
