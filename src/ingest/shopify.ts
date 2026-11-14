import type { ExtractedProduct } from "./types.js";
import { absoluteUrl, clean, parseDescriptionHtml, toNumber } from "./text.js";

/** Shopify serves product data at `/products/<handle>.json` on most stores. */
export function shopifyJsonUrl(pageUrl: string): string | undefined {
  const u = new URL(pageUrl);
  const m = u.pathname.match(/^(.*\/products\/[^/]+?)(?:\.json)?\/?$/);
  return m ? `${u.origin}${m[1]}.json` : undefined;
}

export function extractFromShopifyJson(json: unknown, pageUrl: string): ExtractedProduct | undefined {
  const p = (json as { product?: Record<string, any> } | null)?.product;
  if (!p || typeof p.title !== "string") return undefined;

  const { text, bullets } = parseDescriptionHtml(String(p.body_html ?? ""));
  const variants: Record<string, any>[] = Array.isArray(p.variants) ? p.variants : [];
  const first = variants[0];

  const specs: Record<string, string> = {};
  if (p.product_type) specs["Type"] = clean(p.product_type);
  for (const opt of Array.isArray(p.options) ? p.options : []) {
    const values = Array.isArray(opt?.values) ? opt.values.join(", ") : "";
    if (opt?.name && values && values !== "Default Title") specs[clean(opt.name)] = values;
  }

  const images = (Array.isArray(p.images) ? p.images : [])
    .map((i: any) => absoluteUrl(i?.src, pageUrl))
    .filter((s: string | undefined): s is string => !!s);

  // The public product JSON does not reliably expose stock, so leave it unset
  // unless the store includes the `available` flag.
  const availability = variants.map((v) => v.available).filter((a) => typeof a === "boolean");

  return {
    source: "shopify-json",
    name: clean(p.title),
    brand: clean(p.vendor) || undefined,
    description: text,
    benefits: bullets,
    price: toNumber(first?.price),
    compareAtPrice: toNumber(first?.compare_at_price),
    currency: first?.price_currency ? String(first.price_currency) : undefined,
    inStock: availability.length ? availability.some(Boolean) : undefined,
    images: [...new Set<string>(images)],
    specs,
    reviews: [],
  };
}
