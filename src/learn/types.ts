import { z } from "zod";

export const AttributeScoreSchema = z.object({
  attribute: z.string(),
  value: z.string(),
  metric: z.enum(["hook_rate", "ctr", "cvr"]),
  creatives: z.number(),
  impressions: z.number(),
  rate: z.number(),
  baseline: z.number(),
  /** Relative lift of the shrunk rate over the account baseline. */
  lift: z.number(),
  /** Approximate probability the true rate beats the baseline. */
  pBetter: z.number(),
  verdict: z.enum(["winner", "loser", "inconclusive", "insufficient_data"]),
});
export type AttributeScore = z.infer<typeof AttributeScoreSchema>;

export const LearningBriefSchema = z.object({
  id: z.string(),
  createdAt: z.string(),
  /** Briefs only steer new batches after a human approves them. */
  approved: z.boolean(),
  baseline: z.object({ hookRate: z.number(), ctr: z.number(), cvr: z.number(), impressions: z.number() }),
  scores: z.array(AttributeScoreSchema),
  /** Multipliers the concept matrix applies when sampling, per attribute value. */
  weights: z.record(z.string(), z.record(z.string(), z.number())),
  /** Attribute values not to use again. */
  retire: z.record(z.string(), z.array(z.string())),
  /** Share of new concepts reserved for untested combinations. */
  exploreShare: z.number(),
  notes: z.array(z.string()),
});
export type LearningBrief = z.infer<typeof LearningBriefSchema>;
