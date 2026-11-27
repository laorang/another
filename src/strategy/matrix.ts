import { seededRandom } from "../core/store.js";
import { FORMATS, type Format, type HookPattern } from "../hooks/library.js";
import { eligibleHooks } from "../hooks/select.js";
import type { ProductRecord } from "../ingest/types.js";
import type { LearningBrief } from "../learn/types.js";
import type { Angle, Concept } from "./types.js";

/** Rough target lengths per body format; the script writer budgets words from these. */
export const FORMAT_SECONDS: Record<Format, number> = {
  demo: 15,
  offer: 15,
  comparison: 20,
  review_montage: 25,
  listicle: 30,
  problem_solution: 30,
};

export function formatEligible(format: Format, product: ProductRecord, angle: Angle): boolean {
  switch (format) {
    case "problem_solution":
      return angle.pain != null;
    case "listicle":
      return product.benefits.length >= 3;
    case "demo":
      return product.images.length >= 2;
    case "review_montage":
      return product.reviews.length >= 2 || (product.rating?.count ?? 0) >= 10;
    case "offer":
      return (
        !!product.merchandising.offer ||
        (product.compareAtPrice != null && product.price != null && product.compareAtPrice > product.price)
      );
    case "comparison":
      return !!product.merchandising.alternative;
  }
}

export interface MatrixOptions {
  count: number;
  voiceSlots: string[];
  syntheticVoice: boolean;
  seed: string;
  brief?: LearningBrief;
}

interface Candidate {
  angle: Angle;
  format: Format;
  hook: HookPattern;
  base: number;
  attributes: Record<string, string>;
}

/**
 * Build a concept matrix that maximises diversity of angle, format and hook
 * type. Near-identical variants get grouped by ad delivery systems, so every
 * repeat of an attribute value is penalised. With an approved learning brief,
 * part of the batch exploits winning values and the rest explores.
 */
export function buildConceptMatrix(product: ProductRecord, angles: Angle[], opts: MatrixOptions): Concept[] {
  const rand = seededRandom(opts.seed);
  const brief = opts.brief?.approved ? opts.brief : undefined;
  const retired = (attr: string, value: string) => brief?.retire[attr]?.includes(value) ?? false;
  const weight = (attr: string, value: string) => brief?.weights[attr]?.[value] ?? 1;

  const candidates: Candidate[] = [];
  for (const angle of angles) {
    const hooks = eligibleHooks(product, angle, { syntheticVoice: opts.syntheticVoice });
    for (const format of FORMATS) {
      if (!formatEligible(format, product, angle)) continue;
      for (const hook of hooks) {
        if (!hook.formats.includes(format)) continue;
        const attributes = {
          angle: angle.id,
          format,
          hook: hook.id,
          hookCategory: hook.category,
          awareness: angle.awareness,
          length: String(FORMAT_SECONDS[format]),
        };
        if (Object.entries(attributes).some(([k, v]) => retired(k, v))) continue;
        const awarenessFit = hook.awareness.includes(angle.awareness) ? 1.5 : 1;
        candidates.push({ angle, format, hook, base: awarenessFit, attributes });
      }
    }
  }
  if (candidates.length === 0) return [];

  const exploitSlots = brief ? Math.round(opts.count * (1 - brief.exploreShare)) : 0;
  const used = { angle: new Map<string, number>(), format: new Map<string, number>(), hook: new Map<string, number>(), hookCategory: new Map<string, number>() };
  const chosen = new Set<Candidate>();
  const concepts: Concept[] = [];
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

  for (let slot = 0; slot < opts.count; slot++) {
    const mode = slot < exploitSlots ? "exploit" : "explore";
    let best: Candidate | undefined;
    let bestScore = -Infinity;
    for (const c of candidates) {
      if (chosen.has(c)) continue;
      const diversity =
        0.75 ** (used.angle.get(c.angle.id) ?? 0) *
        0.8 ** (used.format.get(c.format) ?? 0) *
        0.5 ** (used.hook.get(c.hook.id) ?? 0) *
        0.7 ** (used.hookCategory.get(c.hook.category) ?? 0);
      const learned = Object.entries(c.attributes).reduce((acc, [k, v]) => acc * weight(k, v), 1);
      // Exploit favours learned winners; explore favours values the brief has no data on.
      const untested = Object.entries(c.attributes).some(([k, v]) => brief && brief.weights[k]?.[v] == null);
      const modeFactor = mode === "exploit" ? learned : untested ? 1.3 : 1;
      const score = c.base * diversity * modeFactor * (0.9 + 0.2 * rand());
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (!best) break;
    chosen.add(best);
    bump(used.angle, best.angle.id);
    bump(used.format, best.format);
    bump(used.hook, best.hook.id);
    bump(used.hookCategory, best.hook.category);

    const voice = opts.voiceSlots[slot % Math.max(1, opts.voiceSlots.length)] ?? "female";
    concepts.push({
      id: `c${String(slot + 1).padStart(2, "0")}`,
      angleId: best.angle.id,
      format: best.format,
      hookId: best.hook.id,
      targetSec: FORMAT_SECONDS[best.format],
      voice,
      mode,
      attributes: { ...best.attributes, voice },
    });
  }
  return concepts;
}
