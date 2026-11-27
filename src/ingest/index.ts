import { extractFromHtml } from "./html.js";
import { scoreQuality } from "./quality.js";
import { extractFromShopifyJson, shopifyJsonUrl } from "./shopify.js";
import { ProductRecordSchema, type ExtractedProduct, type ProductRecord } from "./types.js";

export type Fetcher = (url: string) => Promise<{ ok: boolean; status: number; text: string }>;

const USER_AGENT = "Mozilla/5.0 (compatible; product-ingest/0.1)";

export const httpFetcher: Fetcher = async (url) => {
  const res = await fetch(url, {
    headers: { "user-agent": USER_AGENT, accept: "text/html,application/json;q=0.9,*/*;q=0.8" },
    redirect: "follow",
    signal: AbortSignal.timeout(20_000),
  });
  return { ok: res.ok, status: res.status, text: await res.text() };
};

function assertHttpUrl(raw: string): string {
  const u = new URL(raw);
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error(`Unsupported URL protocol: ${u.protocol}`);
  u.hash = "";
  return u.toString();
}

/**
 * Turn a product page URL into a structured, scored product record.
 * Reads the page HTML (schema.org JSON-LD, Open Graph) and, on Shopify
 * stores, the product JSON endpoint; the two are merged field by field.
 */
export async function ingestProduct(rawUrl: string, fetcher: Fetcher = httpFetcher): Promise<ProductRecord> {
  const url = assertHttpUrl(rawUrl);

  const page = await fetcher(url);
  const fromHtml = page.ok ? extractFromHtml(page.text, url) : undefined;

  let fromShopify: ExtractedProduct | undefined;
  const jsonUrl = shopifyJsonUrl(url);
  if (jsonUrl) {
    try {
      const res = await fetcher(jsonUrl);
      if (res.ok) fromShopify = extractFromShopifyJson(JSON.parse(res.text), url);
    } catch {
      // Not a Shopify store, or the endpoint is disabled: the HTML result stands.
    }
  }

  const extracted = merge(fromShopify, fromHtml);
  if (!extracted) {
    throw new Error(
      page.ok ? `No product data found at ${url}` : `Could not fetch ${url} (HTTP ${page.status})`,
    );
  }

  return ProductRecordSchema.parse({
    ...extracted,
    url,
    fetchedAt: new Date().toISOString(),
    claims: { allowed: [], forbidden: [] },
    merchandising: {},
    quality: scoreQuality(extracted),
  });
}

/** Shopify JSON wins on catalog fields; HTML supplies reviews, rating and anything missing. */
function merge(primary?: ExtractedProduct, secondary?: ExtractedProduct): ExtractedProduct | undefined {
  if (!primary || !secondary) return primary ?? secondary;
  return {
    ...primary,
    brand: primary.brand ?? secondary.brand,
    description: primary.description.length >= secondary.description.length ? primary.description : secondary.description,
    benefits: primary.benefits.length ? primary.benefits : secondary.benefits,
    price: primary.price ?? secondary.price,
    currency: primary.currency ?? secondary.currency,
    inStock: primary.inStock ?? secondary.inStock,
    images: [...new Set([...primary.images, ...secondary.images])],
    specs: { ...secondary.specs, ...primary.specs },
    rating: primary.rating ?? secondary.rating,
    reviews: primary.reviews.length ? primary.reviews : secondary.reviews,
  };
}

export type { ProductRecord } from "./types.js";
