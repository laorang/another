import { formatPrice } from "../hooks/select.js";
import type { ProductRecord } from "../ingest/types.js";
import type { Fact } from "../strategy/facts.js";
import type { Issue, ScriptDraft } from "./schema.js";

/**
 * Phrases that commonly get ads rejected or are deceptive unless the facts
 * explicitly support them. "fail" blocks the video; "warn" needs a human look.
 */
const RISKY: { pattern: RegExp; severity: Issue["severity"]; why: string; unlessFact?: RegExp }[] = [
  { pattern: /\bcures?\b|\bcured\b|\bheals?\b|\btreats?\b/i, severity: "fail", why: "medical claim" },
  { pattern: /\bclinically (proven|tested)\b/i, severity: "fail", why: "clinical claim", unlessFact: /clinical/i },
  { pattern: /\bFDA\b|\bdoctor[s']* (recommended|approved)\b|\bdermatologist[s']* (recommended|approved)\b/i, severity: "fail", why: "authority endorsement", unlessFact: /FDA|doctor|dermatologist/i },
  { pattern: /\bguarantee[sd]?\b|\brisk[- ]free\b|\bmoney[- ]back\b/i, severity: "fail", why: "guarantee", unlessFact: /guarantee|money[- ]back|refund/i },
  { pattern: /\bpermanent(ly)?\b|\bforever\b|\bmiracle\b|\binstant(ly)?\b/i, severity: "warn", why: "absolute or miracle wording" },
  { pattern: /#1\b|\bnumber one\b|\bbest[- ]selling\b|\bbestseller\b/i, severity: "fail", why: "ranking claim", unlessFact: /#1|best[- ]sell|number one/i },
  { pattern: /\bbest\b|\bperfect\b|\bonly\b/i, severity: "warn", why: "superlative that may need substantiation" },
  { pattern: /\b(sold out|selling fast|limited stock|only \d+ left)\b/i, severity: "fail", why: "scarcity claim", unlessFact: /limited|sold out|left in stock/i },
  { pattern: /\b(lose|losing) (weight|\d+ ?(lbs?|pounds|kg))\b/i, severity: "fail", why: "weight-loss claim" },
];

const LIST_WORDS = /^(reasons?|things?|ways?|steps?|tips?|signs?|secrets?|mistakes?|minutes?)\b/i;

/** Every spoken and on-screen line of a draft, with where it lives. */
export function scriptLines(draft: ScriptDraft): { where: string; text: string; spoken: boolean }[] {
  const lines: { where: string; text: string; spoken: boolean }[] = [];
  draft.hooks.forEach((h, i) => {
    lines.push({ where: `hook ${i + 1} (spoken)`, text: h.spoken, spoken: true });
    lines.push({ where: `hook ${i + 1} (on screen)`, text: h.onScreenText, spoken: false });
  });
  draft.body.forEach((b, i) => {
    lines.push({ where: `beat ${i + 1} (spoken)`, text: b.voiceover, spoken: true });
    if (b.onScreenText) lines.push({ where: `beat ${i + 1} (on screen)`, text: b.onScreenText, spoken: false });
  });
  lines.push({ where: "cta (spoken)", text: draft.cta.spoken, spoken: true });
  lines.push({ where: "cta (on screen)", text: draft.cta.onScreenText, spoken: false });
  lines.push({ where: "headline", text: draft.headline, spoken: false });
  lines.push({ where: "primary text", text: draft.primaryText, spoken: false });
  return lines;
}

function normalizeNumber(n: string): string {
  return n.replace(/,/g, "").replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
}

/** Numbers that appear anywhere in the product facts (and derived prices). */
function allowedNumbers(product: ProductRecord, facts: Fact[]): Set<string> {
  const corpus = facts.map((f) => f.text).join(" ");
  const nums = new Set<string>();
  for (const m of corpus.matchAll(/\d[\d,]*(?:\.\d+)?/g)) nums.add(normalizeNumber(m[0]));
  for (const v of [product.price, product.compareAtPrice, product.rating?.value, product.rating?.count]) {
    if (v != null) nums.add(normalizeNumber(String(v)));
  }
  if (product.price != null && product.compareAtPrice != null && product.compareAtPrice > product.price) {
    nums.add(String(Math.round((1 - product.price / product.compareAtPrice) * 100)));
    nums.add(normalizeNumber((product.compareAtPrice - product.price).toFixed(2)));
  }
  return nums;
}

/** Strip quoted text and return the quotes separately. */
function splitQuotes(text: string): { rest: string; quotes: string[] } {
  const quotes: string[] = [];
  const rest = text.replace(/[“"]([^”"]{3,})[”"]/g, (_, q: string) => {
    quotes.push(q);
    return " ";
  });
  return { rest, quotes };
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export interface ClaimCheckOptions {
  /** Synthetic voiceover: first-person experience claims become fabricated testimonials. */
  syntheticVoice: boolean;
  imageCount: number;
}

/** Check a draft against the facts. Returns issues; any "fail" blocks the video. */
export function checkScript(draft: ScriptDraft, product: ProductRecord, facts: Fact[], opts: ClaimCheckOptions): Issue[] {
  const issues: Issue[] = [];
  const factIds = new Set(facts.map((f) => f.id));
  const corpus = facts.map((f) => f.text).join("\n");
  const numbers = allowedNumbers(product, facts);
  const reviewBodies = product.reviews.map((r) => squash(r.body));

  for (const claim of draft.claims) {
    const unknown = claim.factIds.filter((id) => !factIds.has(id));
    if (claim.factIds.length === 0 || unknown.length === claim.factIds.length) {
      issues.push({ severity: "fail", code: "unsupported_claim", message: `Claim has no valid fact reference: "${claim.text}"` });
    }
  }

  for (const { where, text, spoken } of scriptLines(draft)) {
    const { rest, quotes } = splitQuotes(text);

    for (const q of quotes) {
      const isReview = reviewBodies.some((body) => body.includes(squash(q)));
      const isFact = squash(corpus).includes(squash(q));
      if (!isReview && !isFact && squash(q).split(" ").length > 3) {
        issues.push({ severity: "fail", code: "unverified_quote", message: `${where}: quote not found in reviews or facts: “${q}”` });
      }
    }

    // Numbers must come from the facts (list counters like "3 reasons" are fine).
    const bareCounter = /^\s*\d{1,2}\s*[.):]?\s*$/.test(rest);
    for (const m of rest.matchAll(/(\d[\d,]*(?:\.\d+)?)(%?)(\s*\S+)?/g)) {
      const value = normalizeNumber(m[1]!);
      const next = (m[3] ?? "").trim();
      const atLineStart = rest.slice(0, m.index).trim() === "";
      const isCounter =
        Number(value) <= 10 && !m[2] && (bareCounter || LIST_WORDS.test(next) || (atLineStart && /^[.):]/.test(next)));
      if (!isCounter && !numbers.has(value)) {
        issues.push({ severity: "fail", code: "unsupported_number", message: `${where}: "${m[0].trim()}" is not in the product facts` });
      }
    }

    // Prices must match the real price exactly.
    for (const m of rest.matchAll(/[$€£¥]\s?\d[\d,]*(?:\.\d+)?/g)) {
      const amount = normalizeNumber(m[0].replace(/[^\d.,]/g, ""));
      const ok = [product.price, product.compareAtPrice]
        .filter((p): p is number => p != null)
        .some((p) => normalizeNumber(String(p)) === amount || normalizeNumber(p.toFixed(2)) === amount);
      if (!ok) {
        issues.push({
          severity: "fail",
          code: "wrong_price",
          message: `${where}: price ${m[0]} does not match ${formatPrice(product.price, product.currency) ?? "the product price"}`,
        });
      }
    }

    for (const r of RISKY) {
      if (r.pattern.test(rest) && !(r.unlessFact && r.unlessFact.test(corpus))) {
        issues.push({ severity: r.severity, code: "risky_wording", message: `${where}: ${r.why}: "${rest.match(r.pattern)![0]}"` });
      }
    }

    for (const phrase of product.claims.forbidden) {
      if (phrase && text.toLowerCase().includes(phrase.toLowerCase())) {
        issues.push({ severity: "fail", code: "forbidden_claim", message: `${where}: uses forbidden claim "${phrase}"` });
      }
    }

    if (opts.syntheticVoice && spoken && /\b(I|I'm|I've|I'd|I'll|me|my|mine|myself)\b/.test(rest)) {
      issues.push({
        severity: "fail",
        code: "first_person_synthetic",
        message: `${where}: first-person experience in a synthetic voice reads as a fabricated testimonial`,
      });
    }
  }

  const visuals = [...draft.hooks.map((h) => h.visual), ...draft.body.map((b) => b.visual)];
  for (const v of visuals) {
    if (v.imageIndex < 0 || v.imageIndex >= opts.imageCount) {
      issues.push({ severity: "fail", code: "bad_image_index", message: `Visual references image ${v.imageIndex}, but there are ${opts.imageCount}` });
    }
  }
  if (draft.hooks.length === 0) issues.push({ severity: "fail", code: "no_hooks", message: "Script has no hook variants" });
  if (draft.headline.length > 40) issues.push({ severity: "warn", code: "long_headline", message: `Headline is ${draft.headline.length} characters (aim for ≤ 40)` });
  for (const h of draft.hooks) {
    if (h.onScreenText.split(/\s+/).length > 7) {
      issues.push({ severity: "warn", code: "long_hook_text", message: `Hook text is long for mute viewing: "${h.onScreenText}"` });
    }
  }

  // De-duplicate identical messages.
  return issues.filter((x, i, all) => all.findIndex((y) => y.message === x.message) === i);
}
