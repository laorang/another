import * as cheerio from "cheerio";
import type { ExtractedProduct, Review } from "./types.js";
import { absoluteUrl, clean, parseDescriptionHtml, toNumber } from "./text.js";

type Json = Record<string, any>;

const asArray = <T>(v: T | T[] | undefined | null): T[] => (v == null ? [] : Array.isArray(v) ? v : [v]);

const isType = (node: Json, type: string) => asArray(node["@type"]).some((t) => String(t).toLowerCase() === type);

/** Find schema.org Product nodes in all JSON-LD blocks, including @graph wrappers. */
function findProductNodes($: cheerio.CheerioAPI): Json[] {
  const found: Json[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    let data: unknown;
    try {
      data = JSON.parse($(el).text());
    } catch {
      return; // Broken JSON-LD is common; skip the block.
    }
    const queue = asArray(data as Json);
    while (queue.length) {
      const node = queue.shift();
      if (!node || typeof node !== "object") continue;
      if (isType(node, "product")) found.push(node);
      queue.push(...asArray(node["@graph"]));
    }
  });
  return found;
}

function imageUrls(image: unknown, base: string): string[] {
  return asArray(image as any)
    .map((i) => absoluteUrl(typeof i === "string" ? i : (i?.url ?? i?.contentUrl), base))
    .filter((s): s is string => !!s);
}

function fromJsonLd(node: Json, pageUrl: string): ExtractedProduct | undefined {
  const name = clean(node.name);
  if (!name) return undefined;

  // `offers` may be an Offer, an AggregateOffer, or a list of either.
  const offers = asArray<Json>(node.offers).flatMap((o) => (o?.offers ? asArray<Json>(o.offers) : [o]));
  const offer = offers.find((o) => o && (o.price != null || o.lowPrice != null));
  const availability = offers.map((o) => String(o?.availability ?? "")).filter(Boolean);

  const { text, bullets } = parseDescriptionHtml(String(node.description ?? ""));

  const specs: Record<string, string> = {};
  for (const key of ["sku", "mpn", "gtin13", "gtin", "color", "material", "size"]) {
    if (typeof node[key] === "string" && node[key]) specs[key] = clean(node[key]);
  }
  for (const prop of asArray<Json>(node.additionalProperty)) {
    if (prop?.name && prop?.value != null) specs[clean(prop.name)] = clean(String(prop.value));
  }

  const reviews: Review[] = asArray<Json>(node.review)
    .map((r) => ({
      author: clean(typeof r?.author === "string" ? r.author : r?.author?.name) || undefined,
      rating: toNumber(r?.reviewRating?.ratingValue),
      body: clean(r?.reviewBody ?? r?.description),
    }))
    .filter((r) => r.body);

  const ratingValue = toNumber(node.aggregateRating?.ratingValue);

  return {
    source: "json-ld",
    name,
    brand: clean(typeof node.brand === "string" ? node.brand : node.brand?.name) || undefined,
    description: text,
    benefits: bullets,
    price: toNumber(offer?.price ?? offer?.lowPrice),
    currency: offer?.priceCurrency ? String(offer.priceCurrency) : undefined,
    inStock: availability.length ? availability.some((a) => /InStock|PreOrder|LimitedAvailability/i.test(a)) : undefined,
    images: [...new Set(imageUrls(node.image, pageUrl))],
    specs,
    rating:
      ratingValue != null
        ? { value: ratingValue, count: toNumber(node.aggregateRating?.reviewCount ?? node.aggregateRating?.ratingCount) }
        : undefined,
    reviews,
  };
}

function fromMeta($: cheerio.CheerioAPI, pageUrl: string): ExtractedProduct | undefined {
  const meta = (key: string) =>
    clean($(`meta[property="${key}"]`).attr("content") ?? $(`meta[name="${key}"]`).attr("content"));

  const name = meta("og:title") || clean($("h1").first().text()) || clean($("title").text());
  if (!name) return undefined;

  const images = $('meta[property="og:image"], meta[property="og:image:secure_url"]')
    .map((_, el) => absoluteUrl($(el).attr("content"), pageUrl))
    .get()
    .filter((s): s is string => !!s);
  const availability = meta("product:availability") || meta("og:availability");

  return {
    source: "html-meta",
    name,
    brand: meta("product:brand") || meta("og:brand") || undefined,
    description: meta("og:description") || meta("description"),
    benefits: [],
    price: toNumber(meta("product:price:amount") || meta("og:price:amount")),
    currency: meta("product:price:currency") || meta("og:price:currency") || undefined,
    inStock: availability ? /in.?stock|available/i.test(availability) && !/out/i.test(availability) : undefined,
    images: [...new Set(images)],
    specs: {},
    reviews: [],
  };
}

/** Bullet lists near the product title often hold the benefit statements. */
function pageBullets($: cheerio.CheerioAPI): string[] {
  const scope = $('[class*="product"], [id*="product"], main').first();
  const bullets = scope
    .find("li")
    .filter((_, el) => $(el).find("a, button, input, img").length === 0)
    .map((_, el) => clean($(el).text()))
    .get()
    .filter((b) => b.length >= 15 && b.length <= 200);
  return [...new Set(bullets)].slice(0, 12);
}

/**
 * Extract a product from page HTML. Prefers schema.org JSON-LD and fills any
 * gaps (images, description, price) from Open Graph meta tags.
 */
export function extractFromHtml(html: string, pageUrl: string): ExtractedProduct | undefined {
  const $ = cheerio.load(html);
  const meta = fromMeta($, pageUrl);
  const ld = findProductNodes($)
    .map((n) => fromJsonLd(n, pageUrl))
    .find((p) => p);

  const base = ld ?? meta;
  if (!base) return undefined;

  const merged: ExtractedProduct = { ...base };
  if (ld && meta) {
    merged.description ||= meta.description;
    merged.price ??= meta.price;
    merged.currency ??= meta.currency;
    merged.brand ??= meta.brand;
    merged.inStock ??= meta.inStock;
    merged.images = [...new Set([...ld.images, ...meta.images])];
  }
  if (merged.benefits.length === 0) merged.benefits = pageBullets($);
  return merged;
}
