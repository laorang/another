import { existsSync } from "node:fs";
import path from "node:path";
import { defaultHttp } from "../core/http.js";
import { creativeTag, readJson, readJsonIfExists, writeJson } from "../core/store.js";
import { loadProduct, loadScript, type Ctx } from "../pipeline/stages.js";
import type { QaReport } from "../qa/checks.js";
import type { RenderSpec } from "../render/spec.js";
import { InstagramPublisher } from "./instagram.js";
import { MetaAdsPublisher } from "./meta-ads.js";
import { TikTokAdsPublisher } from "./tiktok-ads.js";
import { TikTokOrganicPublisher } from "./tiktok-organic.js";
import type { Platform, PublishResult, Publisher } from "./types.js";
import { YouTubePublisher } from "./youtube.js";

export const PUBLISHERS: Record<Platform, Publisher> = {
  "meta-ads": new MetaAdsPublisher(),
  "tiktok-ads": new TikTokAdsPublisher(),
  tiktok: new TikTokOrganicPublisher(),
  youtube: new YouTubePublisher(),
  instagram: new InstagramPublisher(),
};

export interface ReviewRecord {
  status: "approved" | "rejected";
  note: string;
  at: string;
}

export type PublishLog = Partial<Record<Platform, PublishResult>>;

export async function setReview(ctx: Ctx, batchId: string, creativeId: string, status: ReviewRecord["status"], note = ""): Promise<void> {
  const dir = ctx.ws.creativeDir(batchId, creativeId);
  if (!existsSync(path.join(dir, "video.mp4"))) throw new Error(`No video for ${batchId}/${creativeId}`);
  await writeJson(path.join(dir, "review.json"), { status, note, at: new Date().toISOString() } satisfies ReviewRecord);
}

/** Why a creative may not be published yet, or undefined if it may. */
export async function publishBlocker(ctx: Ctx, batchId: string, creativeId: string): Promise<string | undefined> {
  const dir = ctx.ws.creativeDir(batchId, creativeId);
  const qa = await readJsonIfExists<QaReport>(path.join(dir, "qa.json"));
  if (!qa) return "not QA-checked yet (run qa)";
  if (qa.status === "fail") return `QA failed: ${qa.checks.filter((c) => c.status === "fail").map((c) => c.id).join(", ")}`;
  const review = await readJsonIfExists<ReviewRecord>(path.join(dir, "review.json"));
  if (review?.status !== "approved") return review ? "rejected in review" : "not approved in review yet";
  return undefined;
}

export async function publishStage(
  ctx: Ctx,
  batchId: string,
  platforms: Platform[],
  opts: { dryRun?: boolean; force?: boolean; only?: string[] } = {},
): Promise<void> {
  for (const p of platforms) {
    const missing = PUBLISHERS[p].missingConfig(ctx.config);
    if (missing.length && !opts.dryRun) throw new Error(`${p} is not configured. Missing: ${missing.join(", ")}`);
  }

  for (const creativeId of await ctx.ws.listCreatives(batchId)) {
    if (opts.only && !opts.only.includes(creativeId)) continue;
    const blocker = await publishBlocker(ctx, batchId, creativeId);
    if (blocker) {
      ctx.log(`  skip ${creativeId}: ${blocker}`);
      continue;
    }
    const dir = ctx.ws.creativeDir(batchId, creativeId);
    const logFile = path.join(dir, "publish.json");
    const log = (await readJsonIfExists<PublishLog>(logFile)) ?? {};
    const spec = await readJson<RenderSpec>(path.join(dir, "render-spec.json"));
    const qa = await readJson<QaReport>(path.join(dir, "qa.json"));
    const script = await loadScript(ctx.ws, batchId, spec.meta.conceptId);
    const hook = script.hooks[spec.meta.hookIndex];
    const batch = await readJson<{ productId: string }>(ctx.ws.batchFile(batchId));
    const product = await loadProduct(ctx.ws, batch.productId);

    for (const platform of platforms) {
      const prev = log[platform];
      if (prev && prev.status !== "failed" && !opts.force) {
        ctx.log(`  ${creativeId} → ${platform}: already ${prev.status}`);
        continue;
      }
      if (opts.dryRun) {
        ctx.log(`  [dry run] ${creativeId} → ${platform}: "${hook?.spoken}" | ${script.headline}${qa.disclosure.required ? " | AI label: yes" : ""}`);
        continue;
      }
      try {
        const result = await PUBLISHERS[platform].publish({
          config: ctx.config,
          http: ctx.http ?? defaultHttp,
          batchId,
          creativeId,
          tag: creativeTag(batchId, creativeId),
          video: path.join(dir, "video.mp4"),
          thumbnail: path.join(dir, "thumb.jpg"),
          script,
          product,
          qa,
        });
        log[platform] = result;
        ctx.log(`  ${creativeId} → ${platform}: ${result.status} ${JSON.stringify(result.ids)}`);
        for (const n of result.notes) ctx.log(`    ! ${n}`);
      } catch (err) {
        log[platform] = { platform, status: "failed", ids: {}, at: new Date().toISOString(), notes: [err instanceof Error ? err.message : String(err)] };
        ctx.log(`  ${creativeId} → ${platform}: FAILED ${err instanceof Error ? err.message : err}`);
      }
      await writeJson(logFile, log);
    }
  }
}
