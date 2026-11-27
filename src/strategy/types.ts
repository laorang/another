import { z } from "zod";
import { AWARENESS, FORMATS } from "../hooks/library.js";
import { GOALS } from "../platforms/profiles.js";

export const AngleSchema = z.object({
  id: z.string(),
  /** One line, e.g. "Fragrance-free brightening for sensitive skin". */
  name: z.string(),
  /** Who this angle speaks to, in the viewer's words, e.g. "people with sensitive skin". */
  audience: z.string(),
  /** The specific problem, phrased to fit "If {pain}, watch this." */
  pain: z.string().nullable(),
  /** The outcome they want, phrased to fit "This is what {result} looks like." */
  result: z.string(),
  awareness: z.enum(AWARENESS),
  /** Fact IDs (F1, F2, ...) that support this angle. */
  factIds: z.array(z.string()),
});
export type Angle = z.infer<typeof AngleSchema>;

export const ConceptSchema = z.object({
  id: z.string(),
  angleId: z.string(),
  format: z.enum(FORMATS),
  hookId: z.string(),
  /** Target length in seconds; scripts aim for roughly 2.6 spoken words per second. */
  targetSec: z.number(),
  voice: z.string(),
  /** "exploit" iterates on attributes the learning brief marked as winners. */
  mode: z.enum(["explore", "exploit"]),
  /** Flat attributes used to join metrics back for learning. */
  attributes: z.record(z.string(), z.string()),
});
export type Concept = z.infer<typeof ConceptSchema>;

export const BatchSchema = z.object({
  id: z.string(),
  productId: z.string(),
  createdAt: z.string(),
  /** What the batch is for; decides formats, lengths and the platforms QA checks against. */
  goal: z.enum(GOALS).default("ads"),
  /** How the angles were produced: by Claude or the offline fallback. */
  strategySource: z.enum(["claude", "template"]),
  angles: z.array(AngleSchema),
  /** Optional per-image notes (from Claude vision) used to pick shots. */
  imageNotes: z.array(z.string()),
  /** Used only when the product record has no human-set category/alternative. */
  suggestedCategory: z.string().nullable(),
  suggestedAlternative: z.string().nullable(),
  concepts: z.array(ConceptSchema),
  briefId: z.string().nullable(),
});
export type Batch = z.infer<typeof BatchSchema>;
