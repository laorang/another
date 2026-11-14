import type { ExtractedProduct, ProductRecord } from "./types.js";

/** Below this the product page is too thin to generate good videos from. */
export const READY_THRESHOLD = 60;

/**
 * Score how much usable material the product page gives the video pipeline.
 * Name and at least one image are hard requirements; the rest add points.
 */
export function scoreQuality(p: ExtractedProduct): ProductRecord["quality"] {
  const issues: string[] = [];
  let score = 0;

  const check = (ok: boolean, points: number, issue: string) => {
    if (ok) score += points;
    else issues.push(issue);
  };

  check(p.images.length >= 1, 15, "No product images found");
  check(p.images.length >= 3, 15, "Fewer than 3 images: videos need several angles of the product");
  check(p.price != null, 15, "No price found");
  check(p.description.length >= 150, 15, "Description is missing or under 150 characters");
  check(p.benefits.length >= 3, 15, "Fewer than 3 benefit bullet points on the page");
  check(p.reviews.length >= 3, 10, "Fewer than 3 review texts: hooks and proof points will be weaker");
  check(p.rating != null, 5, "No aggregate rating");
  check(Object.keys(p.specs).length >= 1, 5, "No specs found");
  check(!!p.brand, 5, "No brand found");

  if (p.inStock === false) issues.push("Product is out of stock");

  const hasBasics = p.name.length > 0 && p.images.length >= 1;
  return { score, ready: hasBasics && p.inStock !== false && score >= READY_THRESHOLD, issues };
}
