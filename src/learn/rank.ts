import type { CreativeMetrics } from "../metrics/index.js";
import type { AttributeScore, LearningBrief } from "./types.js";

/** Metrics summed per creative across platforms, with the concept's attributes attached. */
export interface CreativeStats {
  batchId: string;
  creativeId: string;
  attributes: Record<string, string>;
  impressions: number;
  hookViews: number;
  clicks: number;
  conversions: number;
  spend: number;
}

export function aggregateByCreative(rows: CreativeMetrics[], attributesOf: (batchId: string, creativeId: string) => Record<string, string> | undefined): CreativeStats[] {
  const map = new Map<string, CreativeStats>();
  for (const r of rows) {
    const attributes = attributesOf(r.batchId, r.creativeId);
    if (!attributes) continue;
    const key = `${r.batchId}/${r.creativeId}`;
    const s = map.get(key) ?? { batchId: r.batchId, creativeId: r.creativeId, attributes, impressions: 0, hookViews: 0, clicks: 0, conversions: 0, spend: 0 };
    s.impressions += r.impressions;
    s.hookViews += r.hookViews;
    s.clicks += r.clicks;
    s.conversions += r.conversions;
    s.spend += r.spend;
    map.set(key, s);
  }
  return [...map.values()];
}

/** Standard normal CDF (Abramowitz–Stegun approximation). */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const d = 0.3989423 * Math.exp((-z * z) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return z > 0 ? 1 - p : p;
}

/** Which metric judges which attribute: hooks are judged on stopping power, the rest on clicks (or sales once there are enough). */
export function metricFor(attribute: string, totalConversions: number): AttributeScore["metric"] {
  if (["hook", "hookCategory", "voice"].includes(attribute)) return "hook_rate";
  return totalConversions >= 50 ? "cvr" : "ctr";
}

interface RankOptions {
  minImpressions?: number;
  /** Pseudo-observations pulling small samples toward the baseline (empirical-Bayes shrinkage). */
  priorStrength?: number;
}

export function rankAttributes(stats: CreativeStats[], opts: RankOptions = {}): { scores: AttributeScore[]; baseline: LearningBrief["baseline"] } {
  const minImpressions = opts.minImpressions ?? 3000;
  const total = stats.reduce(
    (a, s) => ({ impressions: a.impressions + s.impressions, hookViews: a.hookViews + s.hookViews, clicks: a.clicks + s.clicks, conversions: a.conversions + s.conversions }),
    { impressions: 0, hookViews: 0, clicks: 0, conversions: 0 },
  );
  const baseline = {
    hookRate: total.impressions ? total.hookViews / total.impressions : 0,
    ctr: total.impressions ? total.clicks / total.impressions : 0,
    cvr: total.clicks ? total.conversions / total.clicks : 0,
    impressions: total.impressions,
  };

  const groups = new Map<string, CreativeStats[]>();
  for (const s of stats) for (const [attr, value] of Object.entries(s.attributes)) {
    const key = `${attr}\u0000${value}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }

  const scores: AttributeScore[] = [];
  for (const [key, members] of groups) {
    const [attribute, value] = key.split("\u0000") as [string, string];
    const metric = metricFor(attribute, total.conversions);
    const sum = (f: (s: CreativeStats) => number) => members.reduce((a, s) => a + f(s), 0);
    const [successes, trials, p0] =
      metric === "hook_rate"
        ? [sum((s) => s.hookViews), sum((s) => s.impressions), baseline.hookRate]
        : metric === "ctr"
          ? [sum((s) => s.clicks), sum((s) => s.impressions), baseline.ctr]
          : [sum((s) => s.conversions), sum((s) => s.clicks), baseline.cvr];
    const impressions = sum((s) => s.impressions);
    const k = opts.priorStrength ?? (metric === "cvr" ? 50 : 2000);
    const rate = trials + k > 0 ? (successes + k * p0) / (trials + k) : p0;
    const lift = p0 > 0 ? rate / p0 - 1 : 0;
    const se = Math.sqrt(Math.max(p0 * (1 - p0), 1e-9) / Math.max(1, trials));
    const pBetter = trials > 0 ? normalCdf((successes / trials - p0) / se) : 0.5;
    const verdict: AttributeScore["verdict"] =
      impressions < minImpressions ? "insufficient_data" : pBetter >= 0.9 ? "winner" : pBetter <= 0.1 ? "loser" : "inconclusive";
    scores.push({ attribute, value, metric, creatives: members.length, impressions, rate, baseline: p0, lift, pBetter, verdict });
  }
  scores.sort((a, b) => a.attribute.localeCompare(b.attribute) || b.lift - a.lift);
  return { scores, baseline };
}

/** Turn scores into sampling weights and a retire list for the next batch. */
export function buildBrief(stats: CreativeStats[], opts: RankOptions & { exploreShare?: number; now?: Date } = {}): LearningBrief {
  const { scores, baseline } = rankAttributes(stats, opts);
  const weights: LearningBrief["weights"] = {};
  const retire: LearningBrief["retire"] = {};
  const notes: string[] = [];
  for (const s of scores) {
    if (s.verdict === "insufficient_data") continue;
    (weights[s.attribute] ??= {})[s.value] = Math.min(2.5, Math.max(0.3, 1 + s.lift));
    if (s.verdict === "loser" && s.pBetter < 0.05) (retire[s.attribute] ??= []).push(s.value);
    if (s.verdict === "winner") notes.push(`Iterate on ${s.attribute}=${s.value}: ${s.metric} ${(s.rate * 100).toFixed(2)}% vs ${(s.baseline * 100).toFixed(2)}% baseline (${s.creatives} creatives).`);
    if (s.verdict === "loser") notes.push(`Retire ${s.attribute}=${s.value}: ${s.metric} ${(s.rate * 100).toFixed(2)}% vs ${(s.baseline * 100).toFixed(2)}% baseline.`);
  }
  if (notes.length === 0) notes.push("No attribute is a clear winner or loser yet; keep exploring and spend more per creative before judging.");
  const now = opts.now ?? new Date();
  return {
    id: `brief-${now.toISOString().replace(/[-:]/g, "").replace(/\..*/, "").replace("T", "-")}`,
    createdAt: now.toISOString(),
    approved: false,
    baseline,
    scores,
    weights,
    retire,
    exploreShare: opts.exploreShare ?? 0.4,
    notes,
  };
}
