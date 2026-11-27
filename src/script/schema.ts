import { z } from "zod";

export const MOTIONS = ["punch_in", "zoom_in", "zoom_out", "pan_left", "pan_right", "static"] as const;
export type Motion = (typeof MOTIONS)[number];

export const VisualSchema = z.object({
  /** product: a product photo with motion; broll: AI image-to-video from a product photo; card: text over the blurred product. */
  kind: z.enum(["product", "broll", "card"]),
  imageIndex: z.number().int(),
  motion: z.enum(MOTIONS),
  /** Camera/motion prompt for image-to-video; only for kind "broll". */
  brollPrompt: z.string().nullable(),
});
export type Visual = z.infer<typeof VisualSchema>;

export const BEAT_ROLES = ["problem", "agitate", "solution", "benefit", "demo", "proof", "offer"] as const;

export const BeatSchema = z.object({
  role: z.enum(BEAT_ROLES),
  voiceover: z.string(),
  /** Short overlay (≤ 6 words) or null; captions already show every spoken word. */
  onScreenText: z.string().nullable(),
  visual: VisualSchema,
});
export type Beat = z.infer<typeof BeatSchema>;

export const HookVariantSchema = z.object({
  spoken: z.string(),
  onScreenText: z.string(),
  visual: VisualSchema,
});
export type HookVariant = z.infer<typeof HookVariantSchema>;

export const ClaimSchema = z.object({
  text: z.string(),
  factIds: z.array(z.string()),
});

/** What the writer (Claude or the template writer) produces for one concept. */
export const ScriptDraftSchema = z.object({
  hooks: z.array(HookVariantSchema),
  body: z.array(BeatSchema),
  cta: z.object({ spoken: z.string(), onScreenText: z.string() }),
  /** Ad headline, ≤ 40 characters. */
  headline: z.string(),
  /** Ad primary text / post caption. */
  primaryText: z.string(),
  hashtags: z.array(z.string()),
  claims: z.array(ClaimSchema),
});
export type ScriptDraft = z.infer<typeof ScriptDraftSchema>;

export const IssueSchema = z.object({
  severity: z.enum(["fail", "warn"]),
  code: z.string(),
  message: z.string(),
});
export type Issue = z.infer<typeof IssueSchema>;

export const ScriptSchema = ScriptDraftSchema.extend({
  conceptId: z.string(),
  source: z.enum(["claude", "template"]),
  costUsd: z.number(),
  issues: z.array(IssueSchema),
});
export type Script = z.infer<typeof ScriptSchema>;
