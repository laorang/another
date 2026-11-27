/**
 * What each platform rewards and requires, from docs/RESEARCH.md (November
 * 2026). Payout thresholds and policies change often: re-check the linked
 * sources before relying on a number.
 */

export const GOALS = ["ads", "organic", "rewards"] as const;
/**
 * ads: paid tests on Meta and TikTok (short, product-first).
 * organic: posts on TikTok, Shorts, Reels and Facebook that sell through shop tags.
 * rewards: over-one-minute originals that qualify for creator payouts.
 */
export type Goal = (typeof GOALS)[number];

export type ProfileId = "meta-ads" | "tiktok-ads" | "tiktok" | "youtube" | "instagram" | "facebook" | "snapchat" | "pinterest";

export interface PlatformProfile {
  id: ProfileId;
  name: string;
  kind: "ads" | "organic";
  /** Seconds: hard minimum, sweet-spot start, sweet-spot end, hard maximum. */
  duration: { min: number; sweetMin: number; sweetMax: number; max: number };
  /** A creator payout program and the length it requires, if any. */
  payout?: { program: string; minDuration: number; notes: string };
  captionMax: number;
  hashtagsMax: number;
  /** How the AI label is applied on this platform. */
  aiLabel: string;
  notes: string[];
}

export const PROFILES: Record<ProfileId, PlatformProfile> = {
  "tiktok-ads": {
    id: "tiktok-ads",
    name: "TikTok ads / TikTok Shop",
    kind: "ads",
    duration: { min: 5, sweetMin: 9, sweetMax: 34, max: 60 },
    captionMax: 100,
    hashtagsMax: 0,
    aiLabel: "AI-generated content disclaimer toggle in Ads Manager",
    notes: [
      "TikTok Shop videos: product on screen within 1–2 seconds; 21–34 s is the reported conversion sweet spot.",
      "Beauty, Personal Care and Health: no AI-generated product-effect or product-use imagery (from Oct 19, 2026).",
    ],
  },
  "meta-ads": {
    id: "meta-ads",
    name: "Meta ads (Facebook + Instagram Reels)",
    kind: "ads",
    duration: { min: 1, sweetMin: 9, sweetMax: 30, max: 90 },
    captionMax: 125,
    hashtagsMax: 0,
    aiLabel: "Meta applies “AI info”; check the ad preview and add the disclosure if missing",
    notes: ["Distinct concepts beat variations of one idea under Andromeda-era delivery."],
  },
  tiktok: {
    id: "tiktok",
    name: "TikTok (organic)",
    kind: "organic",
    duration: { min: 3, sweetMin: 15, sweetMax: 60, max: 600 },
    payout: {
      program: "TikTok Creator Rewards",
      minDuration: 61,
      notes: "10K followers, 100K views in 30 days; only original videos over one minute earn.",
    },
    captionMax: 2200,
    hashtagsMax: 5,
    aiLabel: "is_aigc on the post (and C2PA auto-labels)",
    notes: ["Commercial content disclosure: brand_organic_toggle for your own products."],
  },
  youtube: {
    id: "youtube",
    name: "YouTube Shorts",
    kind: "organic",
    duration: { min: 3, sweetMin: 15, sweetMax: 45, max: 180 },
    payout: {
      program: "YouTube Shorts revenue share",
      minDuration: 1,
      notes: "1K subscribers + 10M Shorts views in 90 days; templated or mass-produced AI videos are not monetizable.",
    },
    captionMax: 5000,
    hashtagsMax: 15,
    aiLabel: "status.containsSyntheticMedia on upload",
    notes: ["Shopping product tags available to Partner Program channels in eligible countries."],
  },
  instagram: {
    id: "instagram",
    name: "Instagram Reels",
    kind: "organic",
    duration: { min: 3, sweetMin: 9, sweetMax: 30, max: 90 },
    captionMax: 2200,
    hashtagsMax: 5,
    aiLabel: "“AI info” label in the app",
    notes: ["No general per-view pay; sell through shop tags, affiliate and ads."],
  },
  facebook: {
    id: "facebook",
    name: "Facebook Reels",
    kind: "organic",
    duration: { min: 10, sweetMin: 15, sweetMax: 45, max: 90 },
    payout: {
      program: "Facebook Content Monetization (invite-only)",
      minDuration: 10,
      notes: "Captions-only edits, speed changes, stitched or narrated reposts count as unoriginal (Mar 2026).",
    },
    captionMax: 2200,
    hashtagsMax: 5,
    aiLabel: "“AI info” label",
    notes: [],
  },
  snapchat: {
    id: "snapchat",
    name: "Snapchat Spotlight",
    kind: "organic",
    duration: { min: 5, sweetMin: 30, sweetMax: 90, max: 180 },
    payout: {
      program: "Snapchat Monetization Program (invite-only)",
      minDuration: 60,
      notes: "Sources say 30 s or 60 s minimum; 100 h Spotlight view time per 28 days since May 7, 2026.",
    },
    captionMax: 250,
    hashtagsMax: 3,
    aiLabel: "Label realistic AI content",
    notes: [],
  },
  pinterest: {
    id: "pinterest",
    name: "Pinterest video pins",
    kind: "organic",
    duration: { min: 4, sweetMin: 15, sweetMax: 60, max: 900 },
    captionMax: 500,
    hashtagsMax: 0,
    aiLabel: "Label realistic AI content",
    notes: ["No creator payouts; earns through product pins and affiliate links."],
  },
};

/** Platforms each goal is planned and checked for. */
export const GOAL_TARGETS: Record<Goal, ProfileId[]> = {
  ads: ["meta-ads", "tiktok-ads"],
  organic: ["tiktok", "youtube", "instagram", "facebook"],
  rewards: ["tiktok", "youtube", "facebook", "snapchat"],
};

export function profilesFor(goal: Goal): PlatformProfile[] {
  return GOAL_TARGETS[goal].map((id) => PROFILES[id]);
}

export function targetsTikTok(goal: Goal): boolean {
  return GOAL_TARGETS[goal].some((id) => id === "tiktok" || id === "tiktok-ads");
}
