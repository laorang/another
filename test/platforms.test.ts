import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { FAL_PRESETS, FalClient, generateBroll } from "../src/assets/broll.js";
import { regulatedCategory } from "../src/compliance/categories.js";
import { loadConfig } from "../src/config.js";
import { GOAL_TARGETS, PROFILES } from "../src/platforms/profiles.js";
import { brollAllowance } from "../src/pipeline/stages.js";
import { runChecks } from "../src/qa/checks.js";
import type { MediaInfo } from "../src/qa/probe.js";
import { carouselSlides, renderCarousel } from "../src/render/carousel.js";
import { composeFrame } from "../src/assets/images.js";
import { ffmpeg } from "../src/core/exec.js";
import type { RenderSpec } from "../src/render/spec.js";
import type { Script } from "../src/script/schema.js";
import { templateAngles } from "../src/strategy/angles.js";
import { buildConceptMatrix, factSeconds } from "../src/strategy/matrix.js";
import { fakeHttp, fixtureProduct, tempCtx } from "./helpers.js";

test("every goal targets known profiles and payout programs state their minimum length", () => {
  for (const ids of Object.values(GOAL_TARGETS)) for (const id of ids) assert.ok(PROFILES[id], id);
  assert.equal(PROFILES.tiktok.payout?.minDuration, 61);
  for (const p of Object.values(PROFILES)) {
    assert.ok(p.duration.min <= p.duration.sweetMin && p.duration.sweetMin <= p.duration.sweetMax && p.duration.sweetMax <= p.duration.max, p.id);
  }
});

test("regulated categories are detected, with a human override", () => {
  assert.equal(regulatedCategory(fixtureProduct()), "beauty_personal_care", "a vitamin C serum is skincare, not a supplement");
  assert.equal(regulatedCategory(fixtureProduct({ name: "Daily Vitamin D Gummies", merchandising: { category: "supplement" } })), "health");
  assert.equal(regulatedCategory(fixtureProduct({ name: "Steel Travel Mug", description: "Keeps coffee hot for 12 hours.", specs: {}, merchandising: { category: "travel mug" } })), undefined);
  assert.equal(regulatedCategory(fixtureProduct({ merchandising: { regulatedCategory: "none" } })), undefined);
});

test("AI b-roll is switched off for regulated products whenever TikTok is a target", () => {
  const config = loadConfig({ VVS_BROLL: "fal", VVS_BROLL_MAX_PER_VIDEO: "2" });
  const serum = fixtureProduct();
  const mug = fixtureProduct({ name: "Steel Travel Mug", description: "Keeps coffee hot for 12 hours.", specs: {}, merchandising: { category: "travel mug" } });
  assert.equal(brollAllowance(config, serum, "ads"), 0);
  assert.equal(brollAllowance(config, serum, "organic"), 0);
  assert.equal(brollAllowance(config, mug, "ads"), 2);
  assert.equal(brollAllowance(loadConfig({ VVS_BROLL: "none" }), mug, "ads"), 0);
});

test("goals change formats and lengths: rewards plans only over-one-minute deep dives", () => {
  const product = fixtureProduct();
  const { angles } = templateAngles(product);
  const rewards = buildConceptMatrix(product, angles, { count: 4, goal: "rewards", voiceSlots: ["female"], syntheticVoice: true, seed: "r" });
  assert.ok(rewards.length > 0);
  assert.ok(rewards.every((c) => c.format === "deep_dive" && c.targetSec > 60));
  const organic = buildConceptMatrix(product, angles, { count: 6, goal: "organic", voiceSlots: ["female"], syntheticVoice: true, seed: "o" });
  assert.ok(organic.every((c) => c.format !== "deep_dive"));
  assert.ok(Math.max(...organic.map((c) => c.targetSec)) >= 30);
  assert.ok(factSeconds(product) > 20 && factSeconds(product) < 61, "the fixture is too thin for a one-minute video");
});

function media(duration: number): MediaInfo {
  return { width: 1080, height: 1920, fps: 30, duration, videoCodec: "h264", pixelFormat: "yuv420p", audioCodec: "aac", sampleRate: 48000, sizeBytes: 1, loudness: -14, truePeak: -2, blackSpans: [], silentSpans: [] };
}

const spec = (aiVideo: boolean) =>
  ({
    voice: [{ file: "a", start: 0.05, duration: 1 }],
    overlays: [{ start: 0, end: 1, text: "HOOK", lines: ["HOOK"], fontSize: 70, style: "hook", centerY: 430, box: { x: 300, y: 380, w: 300, h: 100 } }],
    captions: [{ start: 0, end: 1, words: [] }],
    disclosure: { aiVoice: true, realisticAiVoice: false, aiVideo },
  }) as unknown as RenderSpec;

test("QA enforces payout lengths for the rewards goal and the TikTok Shop AI rule", () => {
  const script = { issues: [] } as unknown as Script;
  const byId = (checks: { id: string; status: string }[]) => Object.fromEntries(checks.map((c) => [c.id, c.status]));

  const short = byId(runChecks({ creativeId: "x", media: media(40), spec: spec(false), script, product: fixtureProduct(), goal: "rewards" }));
  assert.equal(short.payout_length, "fail");
  const long = byId(runChecks({ creativeId: "x", media: media(66), spec: spec(false), script, product: fixtureProduct(), goal: "rewards" }));
  assert.equal(long.payout_length, "pass");
  assert.equal(long.duration, "pass");

  const aiSerum = byId(runChecks({ creativeId: "x", media: media(20), spec: spec(true), script, product: fixtureProduct(), goal: "ads" }));
  assert.equal(aiSerum.tiktok_shop_ai, "fail");
  const aiMug = byId(
    runChecks({ creativeId: "x", media: media(20), spec: spec(true), script, product: fixtureProduct({ merchandising: { regulatedCategory: "none" } }), goal: "ads" }),
  );
  assert.equal(aiMug.tiktok_shop_ai, undefined);
});

test("fal presets set model, price and extra input", async () => {
  const c = loadConfig({ VVS_FAL_PRESET: "seedance-2", VVS_FAL_EXTRA_INPUT: '{"resolution":"1080p"}' });
  assert.equal(c.broll.falModel, FAL_PRESETS["seedance-2"].model);
  assert.equal(c.broll.pricePerSecond, 0.3);
  assert.deepEqual(c.broll.extraInput, { resolution: "1080p" });
  assert.throws(() => loadConfig({ VVS_FAL_EXTRA_INPUT: "not json" }), /JSON object/);

  const http = fakeHttp([
    ["queue.fal.run/bytedance", () => ({ request_id: "r1", status_url: "https://queue.fal.run/x/requests/r1/status", response_url: "https://queue.fal.run/x/requests/r1" })],
    ["/requests/r1/status", () => ({ status: "COMPLETED" })],
    ["/requests/r1", () => ({ video: { url: "https://cdn.fal.example/v.mp4" } })],
    ["cdn.fal.example", () => new Response(new Uint8Array([1, 2, 3]))],
  ]);
  const ctx = await tempCtx();
  const out = path.join(ctx.ws.root, "b.mp4");
  const res = await generateBroll(new FalClient("k", http, 1), c.broll.falModel, { imageUrl: "https://cdn.example.com/1.jpg", prompt: "slow push-in", seconds: 5, extraInput: c.broll.extraInput, pricePerSecond: c.broll.pricePerSecond }, out, http);
  assert.ok(existsSync(out));
  assert.equal(res.costUsd, 1.5);
  const submitted = JSON.parse(String(http.calls[0]!.body));
  assert.equal(submitted.resolution, "1080p");
  assert.equal(submitted.image_url, "https://cdn.example.com/1.jpg");
  assert.match(submitted.prompt, /Keep the product's shape/);
  assert.equal(http.calls[0]!.headers.authorization, "Key k");
});

test("carousel slides: hook first, CTA with price last, readable body text", async () => {
  const script = {
    hooks: [{ spoken: "x", onScreenText: "3 REASONS", visual: { kind: "product", imageIndex: 0, motion: "punch_in", brollPrompt: null } }],
    body: [
      { role: "benefit", voiceover: "One: Brightens dull skin in two weeks.", onScreenText: "1", visual: { kind: "product", imageIndex: 1, motion: "zoom_in", brollPrompt: null } },
      { role: "benefit", voiceover: "Two: Fragrance-free and safe for sensitive skin, so you can use it every single day, morning and night, under makeup or sunscreen.", onScreenText: "2", visual: { kind: "product", imageIndex: 0, motion: "zoom_in", brollPrompt: null } },
    ],
    cta: { spoken: "Tap Shop now.", onScreenText: "SHOP NOW" },
  } as unknown as Script;
  const slides = carouselSlides(script, { priceText: "$29" });
  assert.deepEqual(slides.map((s) => s.style), ["hook", "card", "card", "cta"]);
  assert.equal(slides.at(-1)!.price, "$29");
  assert.ok(slides[2]!.text.endsWith("…"), "long lines are shortened");

  const ctx = await tempCtx();
  const src = path.join(ctx.ws.root, "src.png");
  await ffmpeg(["-f", "lavfi", "-i", "color=c=0xE9A23B:s=800x800:d=1", "-frames:v", "1", src]);
  const frame = path.join(ctx.ws.root, "frame.png");
  const card = path.join(ctx.ws.root, "card.png");
  await composeFrame(src, frame, -0.12);
  await composeFrame(src, card, -0.38);
  const frames = new Map([[0, { frame, card }], [1, { frame, card }]]);
  const files = await renderCarousel(slides, frames, path.join(ctx.ws.root, "carousel"));
  assert.equal(files.length, 4);
  assert.ok(files.every((f) => existsSync(f)));
});

test("Shotstack example converts a render spec into an edit with all tracks", async () => {
  const { toShotstackEdit } = await import("../examples/shotstack-render.js");
  const spec = {
    width: 1080, height: 1920, fps: 30, duration: 3,
    scenes: [{ start: 0, duration: 3, kind: "image", file: "assets/images/frame-0.png", motion: "punch_in" }],
    voice: [{ file: "assets/voice/c01/h0.wav", start: 0.05, duration: 2 }],
    music: { file: "assets/music/track.mp3", volume: 0.22 },
    captions: [{ start: 0, end: 1, words: [{ word: "watch", start: 0, end: 0.5 }, { word: "this", start: 0.5, end: 1 }] }],
    overlays: [{ start: 0, end: 1.5, text: "HOOK", lines: ["HOOK"], fontSize: 70, style: "hook", centerY: 430, box: { x: 0, y: 0, w: 1, h: 1 } }],
  } as unknown as RenderSpec;
  const edit = toShotstackEdit(spec, (p: string) => `https://cdn.example.com/${p}`) as any;
  assert.equal(edit.output.size.height, 1920);
  assert.equal(edit.timeline.soundtrack.src, "https://cdn.example.com/assets/music/track.mp3");
  assert.equal(edit.timeline.tracks[0].clips[0].asset.text, "WATCH THIS");
  assert.equal(edit.timeline.tracks[3].clips[0].effect, "zoomInFast");
  assert.ok(edit.timeline.tracks[1].clips[0].offset.y > 0, "a hook near the top has a positive y offset");
});
