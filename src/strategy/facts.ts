import { formatPrice } from "../hooks/select.js";
import type { ProductRecord } from "../ingest/types.js";

export interface Fact {
  id: string;
  text: string;
  kind: "identity" | "price" | "benefit" | "description" | "spec" | "rating" | "review" | "approved" | "merchandising";
}

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 12);
}

/**
 * The numbered fact list every later step must cite. Scripts may only make
 * claims backed by one of these, and QA checks that they did.
 */
export function buildFacts(product: ProductRecord): Fact[] {
  const out: Omit<Fact, "id">[] = [];
  out.push({ kind: "identity", text: `Product name: ${product.name}` });
  if (product.brand) out.push({ kind: "identity", text: `Brand: ${product.brand}` });

  const price = formatPrice(product.price, product.currency);
  const compareAt = formatPrice(product.compareAtPrice, product.currency);
  if (price) {
    out.push({
      kind: "price",
      text:
        compareAt && product.compareAtPrice! > product.price!
          ? `Price: ${price} (compare-at price ${compareAt}, ${Math.round((1 - product.price! / product.compareAtPrice!) * 100)}% off)`
          : `Price: ${price}`,
    });
  }

  for (const b of product.benefits) out.push({ kind: "benefit", text: b });
  for (const s of sentences(product.description).slice(0, 12)) out.push({ kind: "description", text: s });
  for (const [k, v] of Object.entries(product.specs)) out.push({ kind: "spec", text: `${k}: ${v}` });
  if (product.rating) {
    out.push({
      kind: "rating",
      text:
        product.rating.count != null
          ? `Rated ${product.rating.value} out of 5 from ${product.rating.count} reviews`
          : `Rated ${product.rating.value} out of 5`,
    });
  }
  for (const r of product.reviews.slice(0, 12)) {
    const stars = r.rating != null ? ` (${r.rating}★)` : "";
    out.push({ kind: "review", text: `Customer review${stars}: “${r.body.slice(0, 300)}”` });
  }
  for (const c of product.claims.allowed) out.push({ kind: "approved", text: `Approved claim: ${c}` });

  const m = product.merchandising;
  if (m.offer) out.push({ kind: "merchandising", text: `Current offer: ${m.offer.text}${m.offer.endsAt ? ` (ends ${m.offer.endsAt})` : ""}` });
  if (m.guarantee) out.push({ kind: "merchandising", text: `Guarantee: ${m.guarantee}` });
  if (m.isNew) out.push({ kind: "merchandising", text: "The product is newly launched." });

  return out.map((f, i) => ({ ...f, id: `F${i + 1}` }));
}

export function factsAsText(facts: Fact[]): string {
  return facts.map((f) => `${f.id}: ${f.text}`).join("\n");
}

/** The fact a given benefit bullet became, for the offline script writer. */
export function factIdFor(facts: Fact[], text: string): string | undefined {
  return facts.find((f) => f.text === text || f.text.includes(text))?.id;
}
