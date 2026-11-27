import type { ProductRecord } from "../ingest/types.js";

export type RegulatedCategory = "beauty_personal_care" | "health";

const HEALTH = /\b(supplements?|vitamins?(?! c serum)|capsules?|gummies|probiotics?|protein powder|collagen powder|weight[- ]loss|sleep aid|pain relief|cbd|melatonin|medical|medicine|pharmacy|immune|nutrition)\b/i;
const BEAUTY =
  /\b(serums?|skin ?care|moisturi[sz]er|creams?|lotions?|cleansers?|toners?|sunscreen|spf|shampoo|conditioner|hair ?(care|oil|mask)|makeup|mascara|lipstick|foundation|concealer|blush|eyeliner|nail polish|deodorant|perfume|fragrance|cosmetics?|beauty|face masks?|exfoliat\w*|retinol|teeth whitening|toothpaste|razors?|personal care)\b/i;

/**
 * Detect TikTok Shop's regulated categories. From October 19, 2026 TikTok
 * Shop does not allow AI-generated content showing core product effects or
 * product-use imagery in Beauty & Personal Care and Health short videos.
 * A human can override detection with `merchandising.regulatedCategory`.
 */
export function regulatedCategory(product: ProductRecord): RegulatedCategory | undefined {
  const override = product.merchandising.regulatedCategory;
  if (override === "none") return undefined;
  if (override) return override;
  const text = [product.merchandising.category, product.specs["Type"], product.name, product.description.slice(0, 400)].filter(Boolean).join(" ");
  if (HEALTH.test(text)) return "health";
  if (BEAUTY.test(text)) return "beauty_personal_care";
  return undefined;
}

export const REGULATED_RULE =
  "TikTok Shop (from Oct 19, 2026): no AI-generated imagery showing core product effects or product use in Beauty & Personal Care and Health videos — no AI humans or hands showing efficacy, no AI experts, no AI demonstrations on the body.";
