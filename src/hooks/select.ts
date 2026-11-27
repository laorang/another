import type { ProductRecord } from "../ingest/types.js";
import type { Angle } from "../strategy/types.js";
import { HOOKS, type HookPattern, type HookRequirement } from "./library.js";

export type HookVars = Record<string, string | undefined>;

const CURRENCY_SYMBOLS: Record<string, string> = { USD: "$", EUR: "€", GBP: "£", JPY: "¥", AUD: "A$", CAD: "C$" };

export function formatPrice(amount: number | undefined, currency: string | undefined): string | undefined {
  if (amount == null) return undefined;
  const symbol = currency ? CURRENCY_SYMBOLS[currency.toUpperCase()] : "$";
  const value = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  return symbol ? `${symbol}${value}` : `${value} ${currency}`;
}

/** "Glow Serum – 30ml | Example" -> "Glow Serum" */
export function shortProductName(name: string): string {
  return name.split(/\s[|–—-]\s/)[0]!.trim();
}

function lowerFirst(s: string): string {
  return s && /^[A-Z][a-z]/.test(s) ? s[0]!.toLowerCase() + s.slice(1) : s;
}

function stripEndPunct(s: string): string {
  return s.replace(/[.!;:,\s]+$/, "");
}

/** "Brightens dull skin" looks like a verb phrase; "Fragrance-free formula" doesn't. */
function verbPhrase(benefit: string | undefined): string | undefined {
  if (!benefit) return undefined;
  const [first, ...rest] = benefit.split(/\s+/);
  if (!first || rest.length === 0) return undefined;
  return /^[a-z]+s$/i.test(first) && !/(ss|us|is)$/i.test(first) ? benefit : undefined;
}

/** "brightens dull skin" -> "brighten dull skin" (for "to {benefitBase}"). */
function baseForm(phrase: string | undefined): string | undefined {
  if (!phrase) return undefined;
  const [first, ...rest] = phrase.split(/\s+/);
  const base = first!.replace(/ies$/i, "y").replace(/(ss|sh|ch|x|z)es$/i, "$1").replace(/([^s])s$/i, "$1");
  return [base, ...rest].join(" ");
}

/** The best short, high-rated review to quote verbatim. */
export function pickReviewQuote(product: ProductRecord, maxLen = 90): string | undefined {
  return product.reviews
    .filter((r) => r.body.length >= 12 && r.body.length <= maxLen && (r.rating == null || r.rating >= 4))
    .sort((a, b) => (b.rating ?? 4) - (a.rating ?? 4) || a.body.length - b.body.length)[0]?.body;
}

export function hookVars(product: ProductRecord, angle?: Angle): HookVars {
  const m = product.merchandising;
  const benefits = product.benefits.map((b) => lowerFirst(stripEndPunct(b)));
  const savings =
    product.compareAtPrice != null && product.price != null && product.compareAtPrice > product.price
      ? `${Math.round((1 - product.price / product.compareAtPrice) * 100)}%`
      : undefined;
  return {
    product: shortProductName(product.name),
    brand: product.brand,
    category: m.category ?? product.specs["Type"]?.toLowerCase(),
    benefit: benefits[0],
    benefit2: benefits[1],
    benefit3: benefits[2],
    /** Only set when the first benefit reads as a verb phrase ("that {benefitVerb}"). */
    benefitVerb: verbPhrase(benefits[0]),
    benefitBase: baseForm(verbPhrase(benefits[0])),
    pain: angle?.pain ?? undefined,
    audience: angle?.audience,
    result: angle?.result,
    price: formatPrice(product.price, product.currency),
    compareAt: savings ? formatPrice(product.compareAtPrice, product.currency) : undefined,
    savings,
    rating: product.rating ? String(product.rating.value) : undefined,
    reviewCount: product.rating?.count != null ? product.rating.count.toLocaleString("en-US") : undefined,
    reviewQuote: pickReviewQuote(product),
    offer: m.offer?.text,
    offerEnds: m.offer?.endsAt,
    guarantee: m.guarantee,
    alternative: m.alternative,
  };
}

/** Fill `{placeholders}`; returns undefined if any placeholder has no value. */
export function fillTemplate(template: string, vars: HookVars): string | undefined {
  let missing = false;
  const out = template.replace(/\{(\w+)\}/g, (_, key: string) => {
    const v = vars[key];
    if (!v) missing = true;
    return v ?? "";
  });
  return missing ? undefined : out.replace(/\s+/g, " ").trim();
}

function requirementMet(req: HookRequirement, product: ProductRecord): boolean {
  const m = product.merchandising;
  switch (req) {
    case "isNew":
      return m.isNew === true;
    case "offer":
      return !!m.offer?.text;
    case "offerDeadline":
      return !!m.offer?.endsAt && new Date(m.offer.endsAt).getTime() > Date.now();
    case "compareAtPrice":
      return product.compareAtPrice != null && product.price != null && product.compareAtPrice > product.price;
    case "reviews":
      return product.reviews.length >= 1;
    case "rating":
      return product.rating != null && (product.rating.count ?? 0) >= 10;
  }
}

export interface HookFilter {
  /** True when the voiceover is synthetic; first-person hooks are then excluded. */
  syntheticVoice: boolean;
  /** Include hooks that need filmed footage (default false: the pipeline can't film). */
  allowFootage?: boolean;
}

/** Hooks this product can truthfully use, with at least one template that fills. */
export function eligibleHooks(product: ProductRecord, angle: Angle | undefined, filter: HookFilter): HookPattern[] {
  const vars = hookVars(product, angle);
  return HOOKS.filter((h) => {
    if (!filter.allowFootage && !h.automatable) return false;
    if (filter.syntheticVoice && h.voice === "first_person") return false;
    if (!h.requires.every((r) => requirementMet(r, product))) return false;
    return h.templates.some((t) => fillTemplate(t, vars) !== undefined);
  });
}

/** Filled spoken and on-screen lines for a hook, in template order. */
export function renderHook(hook: HookPattern, vars: HookVars): { spoken: string[]; onScreen: string[] } {
  const spoken = hook.templates.map((t) => fillTemplate(t, vars)).filter((s): s is string => !!s);
  const onScreen = hook.onScreen
    .map((t) => fillTemplate(t, vars))
    .filter((s): s is string => !!s)
    .map((s) => (s.length <= 42 ? s : s.slice(0, 40).replace(/\s+\S*$/, "") + "…"));
  return { spoken, onScreen };
}
