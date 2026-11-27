import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { readJson } from "../core/store.js";
import { buildBrief, aggregateByCreative } from "../learn/rank.js";
import { saveBrief } from "../learn/store.js";
import type { LearningBrief } from "../learn/types.js";
import { pullMetaMetrics, pullTikTokMetrics, saveSnapshot, type CreativeMetrics, type MetricsSnapshot } from "../metrics/index.js";
import { loadBatch, type Ctx } from "./stages.js";

export type MetricsPlatform = MetricsSnapshot["platform"];

export async function metricsStage(ctx: Ctx, platforms: MetricsPlatform[], since: string, until: string): Promise<CreativeMetrics[]> {
  const all: CreativeMetrics[] = [];
  for (const platform of platforms) {
    const rows =
      platform === "meta-ads"
        ? await pullMetaMetrics(ctx.config, ctx.ws, since, until, ctx.http)
        : await pullTikTokMetrics(ctx.config, ctx.ws, since, until, ctx.http);
    const file = await saveSnapshot(ctx.ws, { platform, pulledAt: new Date().toISOString(), since, until, rows });
    ctx.log(`  ${platform}: ${rows.length} creatives -> ${file}`);
    all.push(...rows);
  }
  return all;
}

/** Latest snapshot row per (platform, creative): snapshots cover cumulative ranges. */
export async function latestMetrics(ctx: Ctx): Promise<CreativeMetrics[]> {
  const dir = ctx.ws.metricsDir();
  if (!existsSync(dir)) return [];
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  const latest = new Map<string, CreativeMetrics>();
  for (const f of files) {
    const snap = await readJson<MetricsSnapshot>(path.join(dir, f));
    for (const r of snap.rows) latest.set(`${r.platform}/${r.batchId}/${r.creativeId}`, r);
  }
  return [...latest.values()];
}

export async function learnStage(ctx: Ctx, opts: { minImpressions?: number; exploreShare?: number } = {}): Promise<{ brief: LearningBrief; file: string }> {
  const rows = await latestMetrics(ctx);
  const batches = new Map<string, Awaited<ReturnType<typeof loadBatch>> | null>();
  const attributesOf = (batchId: string, creativeId: string) => {
    const batch = batches.get(batchId);
    const conceptId = creativeId.replace(/-h\d+$/, "");
    const concept = batch?.concepts.find((c) => c.id === conceptId);
    return concept ? { ...concept.attributes, hookVariant: creativeId } : undefined;
  };
  for (const r of rows) {
    if (!batches.has(r.batchId)) batches.set(r.batchId, await loadBatch(ctx.ws, r.batchId).catch(() => null));
  }
  const stats = aggregateByCreative(rows, attributesOf).map((s) => {
    const { hookVariant: _drop, ...attributes } = s.attributes;
    return { ...s, attributes };
  });
  const brief = buildBrief(stats, opts);
  const file = await saveBrief(ctx.ws, brief);
  return { brief, file };
}
