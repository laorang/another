import { z } from "zod";

export const ReviewSchema = z.object({
  author: z.string().optional(),
  rating: z.number().optional(),
  body: z.string(),
});

export const ProductRecordSchema = z.object({
  url: z.string().url(),
  /** Which extractor produced the record. */
  source: z.enum(["shopify-json", "json-ld", "html-meta"]),
  fetchedAt: z.string(),
  name: z.string(),
  brand: z.string().optional(),
  description: z.string(),
  /** Short benefit/feature statements taken verbatim from the page (bullets). */
  benefits: z.array(z.string()),
  price: z.number().optional(),
  compareAtPrice: z.number().optional(),
  currency: z.string().optional(),
  inStock: z.boolean().optional(),
  images: z.array(z.string().url()),
  specs: z.record(z.string(), z.string()),
  rating: z.object({ value: z.number(), count: z.number().optional() }).optional(),
  reviews: z.array(ReviewSchema),
  /**
   * Filled in by a human, never by extraction. Later stages may only make
   * claims that are on the page or in `allowed`, and none in `forbidden`.
   */
  claims: z.object({ allowed: z.array(z.string()), forbidden: z.array(z.string()) }),
  quality: z.object({
    score: z.number(),
    /** False means: fix the product page before generating videos. */
    ready: z.boolean(),
    issues: z.array(z.string()),
  }),
});

export type Review = z.infer<typeof ReviewSchema>;
export type ProductRecord = z.infer<typeof ProductRecordSchema>;

/** What an extractor returns before scoring and stamping. */
export type ExtractedProduct = Omit<ProductRecord, "url" | "fetchedAt" | "claims" | "quality">;
