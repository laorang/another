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
  /**
   * Also filled in by a human. Hooks that promise newness, a sale or a
   * deadline are only used when the matching fact is recorded here, so the
   * system never invents scarcity or offers.
   */
  merchandising: z
    .object({
      /** The product is genuinely new (enables "newness" hooks). */
      isNew: z.boolean().optional(),
      /** A real, current offer, e.g. "20% off your first order". */
      offer: z.object({ text: z.string(), endsAt: z.string().optional() }).optional(),
      /** A guarantee you actually honour, e.g. "30-day money-back guarantee". */
      guarantee: z.string().optional(),
      /** Plain-language category used in hooks, e.g. "vitamin C serum". */
      category: z.string().optional(),
      /** What shoppers use instead, for comparison hooks, e.g. "drugstore serums". */
      alternative: z.string().optional(),
      /**
       * Overrides automatic detection of TikTok Shop's regulated categories
       * (no AI product-effect imagery). "none" turns the restriction off.
       */
      regulatedCategory: z.enum(["beauty_personal_care", "health", "none"]).optional(),
    })
    .default({}),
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
export type ExtractedProduct = Omit<ProductRecord, "url" | "fetchedAt" | "claims" | "merchandising" | "quality">;
