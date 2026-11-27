import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { test } from "node:test";
import { loadConfig } from "../src/config.js";
import { creativeTag, parseCreativeTag, writeJson } from "../src/core/store.js";
import { buildBrief } from "../src/learn/rank.js";
import { pullMetaMetrics, pullTikTokMetrics } from "../src/metrics/index.js";
import { learnStage } from "../src/pipeline/loop.js";
import { saveProduct } from "../src/pipeline/stages.js";
import { publishBlocker, publishStage, setReview } from "../src/publish/index.js";
import { InstagramPublisher } from "../src/publish/instagram.js";
import { MetaAdsPublisher } from "../src/publish/meta-ads.js";
import { TikTokAdsPublisher } from "../src/publish/tiktok-ads.js";
import { chunkPlan, TikTokOrganicPublisher } from "../src/publish/tiktok-organic.js";
import type { PublishInput } from "../src/publish/types.js";
import { YouTubePublisher } from "../src/publish/youtube.js";
import type { QaReport } from "../src/qa/checks.js";
import { startReviewServer } from "../src/review/server.js";
import type { Script } from "../src/script/schema.js";
import { fakeHttp, fixtureProduct, tempCtx } from "./helpers.js";

const ENV = {
  META_ACCESS_TOKEN: "meta-token",
  META_AD_ACCOUNT_ID: "act_123",
  META_PAGE_ID: "page1",
  META_ADSET_ID: "adset1",
  META_INSTAGRAM_USER_ID: "ig1",
  TIKTOK_ADS_ACCESS_TOKEN: "tt-ads",
  TIKTOK_ADVERTISER_ID: "adv1",
  TIKTOK_ADGROUP_ID: "ag1",
  TIKTOK_IDENTITY_ID: "id1",
  TIKTOK_ACCESS_TOKEN: "tt-creator",
  TIKTOK_PRIVACY_LEVEL: "SELF_ONLY",
  YOUTUBE_CLIENT_ID: "cid",
  YOUTUBE_CLIENT_SECRET: "secret",
  YOUTUBE_REFRESH_TOKEN: "refresh",
  IG_USER_ID: "17841",
  IG_ACCESS_TOKEN: "ig-token",
};

const script = {
  conceptId: "c01",
  hooks: [{ spoken: "Hook", onScreenText: "HOOK", visual: { kind: "product", imageIndex: 0, motion: "punch_in", brollPrompt: null } }],
  body: [],
  cta: { spoken: "Tap Shop now.", onScreenText: "SHOP NOW" },
  headline: "Glow Serum",
  primaryText: "Brightens dull skin in two weeks.",
  hashtags: ["serum", "skincare"],
  claims: [],
  source: "template",
  costUsd: 0,
  issues: [],
} as Script;

const qa = {
  creativeId: "c01-h1",
  status: "pass",
  checkedAt: "",
  media: { duration: 18 },
  checks: [],
  disclosure: { required: true, reasons: ["ai video"], tiktokIsAigc: true, youtubeContainsSyntheticMedia: true, manualSteps: ["TikTok Ads Manager: x", "Meta Ads Manager: y"] },
} as unknown as QaReport;

async function input(http: ReturnType<typeof fakeHttp>): Promise<PublishInput> {
  const ctx = await tempCtx();
  const video = path.join(ctx.ws.root, "video.mp4");
  const thumbnail = path.join(ctx.ws.root, "thumb.jpg");
  await writeFile(video, Buffer.alloc(2048, 1));
  await writeFile(thumbnail, Buffer.alloc(256, 2));
  return {
    config: loadConfig(ENV),
    http,
    batchId: "b1",
    creativeId: "c01-h1",
    tag: creativeTag("b1", "c01-h1"),
    video,
    thumbnail,
    script,
    product: fixtureProduct(),
    qa,
  };
}

test("creative tags round-trip through ad names", () => {
  assert.deepEqual(parseCreativeTag(`${creativeTag("20261127-x", "c03-h2")} Glow`), { batchId: "20261127-x", creativeId: "c03-h2" });
  assert.equal(parseCreativeTag("some other ad"), undefined);
});

test("Meta ads: upload, wait, thumbnail, creative, paused ad", async () => {
  const http = fakeHttp([
    ["/act_123/advideos", () => ({ id: "v1" })],
    ["/v1?fields=status", () => ({ status: { video_status: "ready" } })],
    ["/act_123/adimages", () => ({ images: { "c01-h1.jpg": { hash: "h1" } } })],
    ["/act_123/adcreatives", () => ({ id: "cr1" })],
    ["/act_123/ads", () => ({ id: "ad1" })],
  ]);
  const res = await new MetaAdsPublisher().publish(await input(http));
  assert.deepEqual(res.ids, { video: "v1", imageHash: "h1", creative: "cr1", ad: "ad1" });
  assert.equal(res.status, "created_paused");
  const adCall = http.calls.find((c) => c.url.endsWith("/ads"))!;
  const fd = adCall.body as FormData;
  assert.equal(fd.get("status"), "PAUSED");
  assert.match(String(fd.get("name")), /^\[vvs:b1:c01-h1\]/);
  const spec = JSON.parse(String((http.calls.find((c) => c.url.endsWith("/adcreatives"))!.body as FormData).get("object_story_spec")));
  assert.equal(spec.video_data.call_to_action.value.link, "https://shop.example.com/products/glow-serum");
  assert.equal(spec.instagram_user_id, "ig1");
  assert.ok(http.calls.every((c) => c.url.startsWith("https://graph.facebook.com/v26.0/")));
  assert.ok(res.notes.some((n) => n.startsWith("Meta")));
});

test("TikTok ads: signed uploads and a disabled SINGLE_VIDEO ad", async () => {
  const http = fakeHttp([
    ["/file/video/ad/upload/", () => ({ code: 0, message: "OK", data: [{ video_id: "tv1" }] })],
    ["/file/image/ad/upload/", () => ({ code: 0, message: "OK", data: { image_id: "ti1" } })],
    ["/ad/create/", (c) => ({ code: 0, message: "OK", data: { ad_ids: ["tad1"] }, echo: c.body })],
  ]);
  const res = await new TikTokAdsPublisher().publish(await input(http));
  assert.deepEqual(res.ids, { video: "tv1", image: "ti1", ad: "tad1" });
  const upload = http.calls[0]!.body as FormData;
  assert.match(String(upload.get("video_signature")), /^[0-9a-f]{32}$/);
  assert.equal(http.calls[0]!.headers["access-token"], "tt-ads");
  const body = JSON.parse(String(http.calls[2]!.body));
  assert.equal(body.operation_status, "DISABLE");
  assert.equal(body.creatives[0].ad_format, "SINGLE_VIDEO");
});

test("TikTok ads: API errors inside HTTP 200 are raised", async () => {
  const http = fakeHttp([["/file/video/ad/upload/", () => ({ code: 40002, message: "invalid advertiser", data: {} })]]);
  await assert.rejects(new TikTokAdsPublisher().publish(await input(http)), /invalid advertiser/);
});

test("TikTok organic: creator info, init with disclosures, chunked PUT, status poll", async () => {
  let polls = 0;
  const http = fakeHttp([
    ["/creator_info/query/", () => ({ data: { privacy_level_options: ["SELF_ONLY", "PUBLIC_TO_EVERYONE"], max_video_post_duration_sec: 600 }, error: { code: "ok", message: "" } })],
    ["/video/init/", () => ({ data: { publish_id: "p1", upload_url: "https://upload.tiktok.example/u1" }, error: { code: "ok", message: "" } })],
    ["upload.tiktok.example", () => new Response(null, { status: 201 })],
    ["/status/fetch/", () => ({ data: polls++ < 1 ? { status: "PROCESSING_UPLOAD" } : { status: "PUBLISH_COMPLETE", publicaly_available_post_id: ["777"] }, error: { code: "ok", message: "" } })],
  ]);
  const res = await new TikTokOrganicPublisher().publish(await input(http));
  assert.equal(res.ids.post, "777");
  const init = JSON.parse(String(http.calls.find((c) => c.url.includes("/video/init/"))!.body));
  assert.equal(init.post_info.privacy_level, "SELF_ONLY");
  assert.equal(init.post_info.brand_organic_toggle, true);
  assert.equal(init.post_info.is_aigc, true);
  assert.equal(init.source_info.total_chunk_count, 1);
  const put = http.calls.find((c) => c.method === "PUT")!;
  assert.equal(put.headers["content-range"], "bytes 0-2047/2048");
  assert.deepEqual(chunkPlan(200 * 1024 * 1024), { chunkSize: 10 * 1024 * 1024, count: 20 });
});

test("TikTok organic: rejects a privacy level the creator can't use", async () => {
  const http = fakeHttp([["/creator_info/query/", () => ({ data: { privacy_level_options: ["PUBLIC_TO_EVERYONE"] }, error: { code: "ok", message: "" } })]]);
  await assert.rejects(new TikTokOrganicPublisher().publish(await input(http)), /not allowed/);
});

test("YouTube: refresh token, resumable session with synthetic-media flag, upload", async () => {
  const http = fakeHttp([
    ["oauth2.googleapis.com/token", () => ({ access_token: "ya29" })],
    ["uploadType=resumable", () => new Response("", { status: 200, headers: { location: "https://upload.youtube.example/s1" } })],
    ["upload.youtube.example", () => ({ id: "yt1" })],
  ]);
  const res = await new YouTubePublisher().publish(await input(http));
  assert.equal(res.ids.video, "yt1");
  assert.equal(res.url, "https://youtube.com/shorts/yt1");
  const meta = JSON.parse(String(http.calls[1]!.body));
  assert.equal(meta.status.containsSyntheticMedia, true);
  assert.equal(meta.status.privacyStatus, "private");
  assert.match(meta.snippet.title, /#Shorts$/);
  assert.equal(http.calls[1]!.headers.authorization, "Bearer ya29");
});

test("Instagram: resumable REELS container, byte upload, publish", async () => {
  const http = fakeHttp([
    [/\/17841\/media$/, () => ({ id: "cont1", uri: "https://rupload.facebook.com/ig-api-upload/v26.0/cont1" })],
    ["rupload.facebook.com", () => ({ success: true })],
    ["/cont1?fields=status_code", () => ({ status_code: "FINISHED" })],
    ["/17841/media_publish", () => ({ id: "m1" })],
  ]);
  const res = await new InstagramPublisher().publish(await input(http));
  assert.deepEqual(res.ids, { container: "cont1", media: "m1" });
  const create = new URLSearchParams(String(http.calls[0]!.body));
  assert.equal(create.get("media_type"), "REELS");
  assert.equal(create.get("upload_type"), "resumable");
  const up = http.calls[1]!;
  assert.equal(up.headers.authorization, "OAuth ig-token");
  assert.equal(up.headers.file_size, "2048");
});

test("publishing is blocked until QA passes and a human approves", async () => {
  const ctx = await tempCtx(ENV);
  const dir = ctx.ws.creativeDir("b1", "c01-h1");
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "video.mp4"), Buffer.alloc(10));
  assert.match((await publishBlocker(ctx, "b1", "c01-h1"))!, /not QA-checked/);
  await writeJson(path.join(dir, "qa.json"), { ...qa, status: "fail", checks: [{ id: "claims", status: "fail", message: "x" }] });
  assert.match((await publishBlocker(ctx, "b1", "c01-h1"))!, /QA failed: claims/);
  await writeJson(path.join(dir, "qa.json"), qa);
  assert.match((await publishBlocker(ctx, "b1", "c01-h1"))!, /not approved/);
  await setReview(ctx, "b1", "c01-h1", "approved");
  assert.equal(await publishBlocker(ctx, "b1", "c01-h1"), undefined);
  // An unconfigured platform fails fast before any upload.
  const bare = { ...ctx, config: loadConfig({ VVS_DATA_DIR: ctx.ws.root }) };
  await assert.rejects(publishStage(bare, "b1", ["meta-ads"]), /META_ACCESS_TOKEN/);
});

test("metrics: Meta insights and TikTok reports normalise and join to creatives", async () => {
  const ctx = await tempCtx(ENV);
  const dir = ctx.ws.creativeDir("b1", "c01-h1");
  await writeJson(path.join(dir, "publish.json"), { "meta-ads": { platform: "meta-ads", status: "created_paused", ids: { ad: "ad1" }, at: "", notes: [] } });
  const meta = fakeHttp([
    [
      "/insights",
      () => ({
        data: [
          {
            ad_id: "ad1",
            ad_name: "renamed by a human",
            impressions: "10000",
            spend: "50.5",
            inline_link_clicks: "120",
            actions: [{ action_type: "video_view", value: "3100" }, { action_type: "purchase", value: "4" }, { action_type: "omni_purchase", value: "5" }],
            action_values: [{ action_type: "omni_purchase", value: "145" }],
            video_thruplay_watched_actions: [{ action_type: "video_view", value: "900" }],
          },
          { ad_id: "other", ad_name: "not ours", impressions: "5" },
        ],
      }),
    ],
  ]);
  const rows = await pullMetaMetrics(loadConfig(ENV), ctx.ws, "2026-11-01", "2026-11-27", meta);
  assert.deepEqual(rows, [
    { platform: "meta-ads", batchId: "b1", creativeId: "c01-h1", adId: "ad1", impressions: 10000, spend: 50.5, hookViews: 3100, holdViews: 900, clicks: 120, conversions: 5, revenue: 145 },
  ]);
  assert.match(meta.calls[0]!.url, /level=ad/);

  const tt = fakeHttp([
    [
      "/report/integrated/get/",
      () => ({
        code: 0,
        message: "OK",
        data: {
          list: [{ dimensions: { ad_id: "t9" }, metrics: { ad_name: "[vvs:b1:c02-h1] x", impressions: "2000", spend: "10", clicks: "30", video_watched_2s: "700", video_watched_6s: "300", conversion: "2" } }],
          page_info: { total_page: 1 },
        },
      }),
    ],
  ]);
  const trows = await pullTikTokMetrics(loadConfig(ENV), ctx.ws, "2026-11-01", "2026-11-27", tt);
  assert.equal(trows[0]!.creativeId, "c02-h1", "falls back to the tag in the ad name");
  assert.equal(trows[0]!.hookViews, 700);
});

test("learning: winners get weight, clear losers are retired, small samples stay undecided", () => {
  const mk = (creativeId: string, hook: string, impressions: number, hookViews: number, clicks: number) => ({
    batchId: "b",
    creativeId,
    attributes: { hook, format: "demo" },
    impressions,
    hookViews,
    clicks,
    conversions: 0,
    spend: 0,
  });
  const brief = buildBrief([
    mk("a", "social_proof_number", 40000, 16000, 600),
    mk("b", "price_anchor", 40000, 6000, 500),
    mk("c", "pov", 40000, 11000, 550),
    mk("d", "listicle", 500, 300, 5),
  ]);
  const byHook = Object.fromEntries(brief.scores.filter((s) => s.attribute === "hook").map((s) => [s.value, s.verdict]));
  assert.equal(byHook.social_proof_number, "winner");
  assert.equal(byHook.price_anchor, "loser");
  assert.equal(byHook.listicle, "insufficient_data");
  assert.ok(brief.retire.hook?.includes("price_anchor"));
  assert.ok((brief.weights.hook?.social_proof_number ?? 0) > 1);
  assert.equal(brief.approved, false);
});

test("learnStage builds a brief from saved snapshots and batch attributes", async () => {
  const ctx = await tempCtx();
  const product = fixtureProduct();
  const productId = await saveProduct(ctx.ws, product);
  await writeJson(ctx.ws.batchFile("b1"), {
    id: "b1", productId, createdAt: "", strategySource: "template", angles: [], imageNotes: [], suggestedCategory: null, suggestedAlternative: null, briefId: null,
    concepts: [{ id: "c01", angleId: "a", format: "demo", hookId: "pov", targetSec: 15, voice: "female", mode: "explore", attributes: { hook: "pov", format: "demo" } }],
  });
  await writeJson(path.join(ctx.ws.metricsDir(), "2026-11-27T00-00-00-000Z-meta-ads.json"), {
    platform: "meta-ads", pulledAt: "", since: "", until: "",
    rows: [{ platform: "meta-ads", batchId: "b1", creativeId: "c01-h1", adId: "1", impressions: 5000, spend: 1, hookViews: 1500, holdViews: 1, clicks: 50, conversions: 0, revenue: 0 }],
  });
  const { brief } = await learnStage(ctx);
  assert.ok(brief.scores.some((s) => s.attribute === "hook" && s.value === "pov"));
  assert.equal(brief.baseline.impressions, 5000);
});

test("review server lists batches, serves media with ranges and records approvals", async () => {
  const ctx = await tempCtx();
  const dir = ctx.ws.creativeDir("b1", "c01-h1");
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "video.mp4"), Buffer.alloc(1000, 7));
  await writeJson(path.join(dir, "qa.json"), qa);
  const server = startReviewServer(ctx, 0);
  await new Promise((r) => server.once("listening", r));
  const port = (server.address() as { port: number }).port;
  try {
    const home = await (await fetch(`http://127.0.0.1:${port}/`)).text();
    assert.match(home, /b1/);
    const batchPage = await (await fetch(`http://127.0.0.1:${port}/batch/b1`)).text();
    assert.match(batchPage, /c01-h1/);
    const ranged = await fetch(`http://127.0.0.1:${port}/media/b1/c01-h1/video.mp4`, { headers: { range: "bytes=0-99" } });
    assert.equal(ranged.status, 206);
    assert.equal((await ranged.arrayBuffer()).byteLength, 100);
    const bad = await fetch(`http://127.0.0.1:${port}/media/b1/..%2F..%2Fetc/passwd`);
    assert.ok(bad.status >= 400);
    const post = await fetch(`http://127.0.0.1:${port}/review`, {
      method: "POST",
      body: new URLSearchParams({ batch: "b1", creative: "c01-h1", status: "approved", note: "good" }),
      redirect: "manual",
    });
    assert.equal(post.status, 303);
    assert.equal(await publishBlocker(ctx, "b1", "c01-h1"), undefined);
  } finally {
    server.close();
  }
});
