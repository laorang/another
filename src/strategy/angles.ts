import { z } from "zod";
import type { Config } from "../config.js";
import { AWARENESS } from "../hooks/library.js";
import { shortProductName } from "../hooks/select.js";
import type { ProductRecord } from "../ingest/types.js";
import type { LlmClient } from "../llm/client.js";
import { slugify } from "../core/store.js";
import { buildFacts, factIdFor, factsAsText } from "./facts.js";
import type { Angle } from "./types.js";

export interface StrategyResult {
  angles: Angle[];
  imageNotes: string[];
  suggestedCategory?: string;
  suggestedAlternative?: string;
  source: "claude" | "template";
  costUsd: number;
}

const LlmAnglesSchema = z.object({
  angles: z.array(
    z.object({
      name: z.string(),
      audience: z.string(),
      pain: z.string().nullable(),
      result: z.string(),
      awareness: z.enum(AWARENESS),
      factIds: z.array(z.string()),
    }),
  ),
  imageNotes: z.array(z.string()),
  category: z.string(),
  alternative: z.string().nullable(),
});

const SYSTEM = `You are a direct-response creative strategist planning short vertical video ads (TikTok, Instagram Reels, YouTube Shorts, Meta Reels ads) for an ecommerce product.

Your job: find the distinct selling angles worth testing. An angle is a different reason a different person would buy, not a rewording. Good angle sets differ in audience, pain or desired result, and cover different awareness levels (unaware, problem, solution, product, most aware).

Rules:
- Use only the numbered facts you are given. Every angle cites the fact IDs that support it.
- Mine customer reviews for the exact words buyers use; reuse their phrasing for pains and results.
- "pain" must fit the sentence "If {pain}, watch this." in the viewer's words, lowercase, specific (e.g. "your serum leaves your face sticky"), or null if the facts show no real problem for this angle.
- "result" must fit "This is what {result} looks like." (e.g. "brighter skin without irritation").
- "audience" must fit "If you're {audience}, you need to see this." (e.g. "someone with sensitive skin").
- Never invent statistics, ingredients, results or endorsements.
- imageNotes: one short note per product image, in order: what it shows and whether it works as the opening shot (clear product, not text-heavy).
- category: what a shopper would call this product, lowercase, 1–4 words (e.g. "vitamin c serum").
- alternative: what shoppers use instead, as a category, never a brand (e.g. "drugstore serums"), or null.`;

export async function generateAngles(
  product: ProductRecord,
  llm: LlmClient | undefined,
  config: Config,
): Promise<StrategyResult> {
  if (!llm) return templateAngles(product);

  const facts = buildFacts(product);
  const images = product.images.filter((u) => /^https?:/.test(u)).slice(0, 8);
  const { data, costUsd } = await llm.generate({
    schema: LlmAnglesSchema,
    system: SYSTEM,
    images: images.map((url) => ({ type: "url" as const, url })),
    prompt: `Product: ${product.name}
${images.length} product images are attached, in order (image 0 first).

Facts:
${factsAsText(facts)}

Return 4 to 6 distinct angles, ordered from most to least promising.`,
    effort: config.llm.strategyEffort,
  });

  const known = new Set(facts.map((f) => f.id));
  const seen = new Set<string>();
  const angles: Angle[] = [];
  for (const a of data.angles) {
    const id = uniqueId(slugify(a.name, 40) || "angle", seen);
    angles.push({ ...a, id, factIds: a.factIds.filter((f) => known.has(f)) });
  }
  return {
    angles,
    imageNotes: data.imageNotes,
    suggestedCategory: data.category,
    suggestedAlternative: data.alternative ?? undefined,
    source: "claude",
    costUsd,
  };
}

function uniqueId(base: string, seen: Set<string>): string {
  let id = base;
  for (let i = 2; seen.has(id); i++) id = `${base}-${i}`;
  seen.add(id);
  return id;
}

/**
 * Offline fallback: one angle per benefit bullet, plus review and value angles
 * when the data supports them. No pains are invented, so problem hooks are
 * simply not used in this mode.
 */
export function templateAngles(product: ProductRecord): StrategyResult {
  const facts = buildFacts(product);
  const category = product.merchandising.category ?? product.specs["Type"]?.toLowerCase() ?? "product";
  const seen = new Set<string>();
  const angles: Angle[] = [];

  for (const benefit of product.benefits.slice(0, 4)) {
    const result = benefit.replace(/[.!]+$/, "");
    angles.push({
      id: uniqueId(slugify(result, 40) || "benefit", seen),
      name: result,
      audience: `someone shopping for a ${category}`,
      pain: null,
      result: result[0]!.toLowerCase() + result.slice(1),
      awareness: "solution",
      factIds: [factIdFor(facts, benefit)].filter((x): x is string => !!x),
    });
  }

  if (product.reviews.length >= 2 || product.rating) {
    const ratingFact = facts.find((f) => f.kind === "rating");
    angles.push({
      id: uniqueId("what-customers-say", seen),
      name: "What customers say",
      audience: `someone comparing ${category} options`,
      pain: null,
      result: `a ${category} customers actually rate`,
      awareness: "product",
      factIds: [ratingFact?.id, ...facts.filter((f) => f.kind === "review").slice(0, 3).map((f) => f.id)].filter(
        (x): x is string => !!x,
      ),
    });
  }

  const onSale = product.compareAtPrice != null && product.price != null && product.compareAtPrice > product.price;
  if (onSale || product.merchandising.offer) {
    angles.push({
      id: uniqueId("value", seen),
      name: "Value",
      audience: `someone who wants the ${shortProductName(product.name)} for less`,
      pain: null,
      result: `the ${shortProductName(product.name)} for less`,
      awareness: "most",
      factIds: facts.filter((f) => f.kind === "price" || f.kind === "merchandising").map((f) => f.id),
    });
  }

  if (angles.length === 0) {
    angles.push({
      id: "product",
      name: shortProductName(product.name),
      audience: `someone shopping for a ${category}`,
      pain: null,
      result: `the ${shortProductName(product.name)}`,
      awareness: "solution",
      factIds: ["F1"],
    });
  }

  return {
    angles,
    imageNotes: [],
    suggestedCategory: product.merchandising.category,
    suggestedAlternative: product.merchandising.alternative,
    source: "template",
    costUsd: 0,
  };
}
