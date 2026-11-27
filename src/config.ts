import { FAL_PRESETS, type FalPreset } from "./assets/broll.js";

/**
 * All runtime settings come from environment variables (or a `.env` file the
 * CLI loads). Nothing here has side effects, so tests can build configs freely.
 */

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface Config {
  dataDir: string;
  llm: {
    /** "claude" calls the Claude API; "template" uses the offline template writer. */
    provider: "claude" | "template";
    model: string;
    strategyEffort: Effort;
    scriptEffort: Effort;
    qaEffort: Effort;
  };
  tts: {
    provider: "flite" | "elevenlabs";
    /** Voice per concept voice slot, e.g. {female: "<id>", male: "<id>"}. */
    voices: Record<string, string>;
    elevenModel: string;
    /** Speed-up applied to offline voices so pacing fits short-form video. */
    fliteTempo: number;
  };
  broll: {
    provider: "none" | "fal";
    preset: string;
    falModel: string;
    /** Approximate USD per generated second, for the per-video cost cap. */
    pricePerSecond: number;
    /** Extra model-specific input fields (JSON), merged into every request. */
    extraInput: Record<string, unknown>;
    maxPerVideo: number;
    clipSeconds: number;
  };
  render: {
    renderer: "ffmpeg" | "remotion";
    browserExecutable?: string;
    fontFamily: string;
    fontDir: string;
    musicDir: string;
    /** Integrated loudness target. Platforms normalise to roughly -14 LUFS. */
    loudnessLufs: number;
  };
  hooksPerConcept: number;
  conceptsPerBatch: number;
  maxCostPerVideoUsd: number;
  /** Which voices the matrix rotates through. The first is the default. */
  voiceSlots: string[];
  meta: {
    accessToken?: string;
    apiVersion: string;
    adAccountId?: string;
    pageId?: string;
    adsetId?: string;
    instagramUserId?: string;
  };
  tiktokAds: {
    accessToken?: string;
    advertiserId?: string;
    adgroupId?: string;
    identityId?: string;
    identityType: string;
  };
  tiktokOrganic: {
    accessToken?: string;
    /** Must be one of the creator's privacy_level_options; TikTok forbids a hidden default. */
    privacyLevel?: string;
  };
  youtube: {
    clientId?: string;
    clientSecret?: string;
    refreshToken?: string;
    privacyStatus: "private" | "unlisted" | "public";
  };
  instagram: {
    userId?: string;
    accessToken?: string;
  };
}

type Env = Record<string, string | undefined>;

const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];

function effort(v: string | undefined, fallback: Effort): Effort {
  return v && (EFFORTS as string[]).includes(v) ? (v as Effort) : fallback;
}

function num(v: string | undefined, fallback: number): number {
  const n = v == null || v === "" ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function oneOf<T extends string>(v: string | undefined, allowed: readonly T[], fallback: T): T {
  return v && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
}

function json(v: string | undefined): Record<string, unknown> {
  if (!v) return {};
  try {
    const parsed = JSON.parse(v);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    throw new Error("VVS_FAL_EXTRA_INPUT must be a JSON object");
  }
}

export function loadConfig(env: Env = process.env): Config {
  const hasClaudeCredentials = !!(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_PROFILE);
  const llmProvider = oneOf(env.VVS_LLM, ["claude", "template"] as const, hasClaudeCredentials ? "claude" : "template");
  const ttsProvider = oneOf(env.VVS_TTS, ["flite", "elevenlabs"] as const, env.ELEVENLABS_API_KEY ? "elevenlabs" : "flite");

  const voices: Record<string, string> =
    ttsProvider === "elevenlabs"
      ? {
          female: env.ELEVENLABS_VOICE_FEMALE ?? env.ELEVENLABS_VOICE_ID ?? "",
          male: env.ELEVENLABS_VOICE_MALE ?? env.ELEVENLABS_VOICE_ID ?? "",
        }
      : { female: "slt", male: "rms" };

  return {
    dataDir: env.VVS_DATA_DIR ?? "data",
    llm: {
      provider: llmProvider,
      model: env.VVS_LLM_MODEL ?? "claude-opus-5-5",
      strategyEffort: effort(env.VVS_STRATEGY_EFFORT, "high"),
      scriptEffort: effort(env.VVS_SCRIPT_EFFORT, "medium"),
      qaEffort: effort(env.VVS_QA_EFFORT, "low"),
    },
    tts: {
      provider: ttsProvider,
      voices,
      elevenModel: env.ELEVENLABS_MODEL_ID ?? "eleven_multilingual_v2",
      fliteTempo: num(env.VVS_FLITE_TEMPO, 1.12),
    },
    broll: (() => {
      const preset = oneOf(env.VVS_FAL_PRESET, Object.keys(FAL_PRESETS) as FalPreset[], "kling-v3");
      return {
        provider: oneOf(env.VVS_BROLL, ["none", "fal"] as const, env.FAL_KEY ? "fal" : "none"),
        preset,
        falModel: env.VVS_FAL_I2V_MODEL ?? FAL_PRESETS[preset].model,
        pricePerSecond: num(env.VVS_BROLL_PRICE_PER_SECOND, FAL_PRESETS[preset].pricePerSecond),
        extraInput: json(env.VVS_FAL_EXTRA_INPUT),
        maxPerVideo: num(env.VVS_BROLL_MAX_PER_VIDEO, 2),
        clipSeconds: num(env.VVS_BROLL_SECONDS, 5),
      };
    })(),
    render: {
      renderer: oneOf(env.VVS_RENDERER, ["ffmpeg", "remotion"] as const, "ffmpeg"),
      browserExecutable: env.VVS_BROWSER_EXECUTABLE || undefined,
      fontFamily: env.VVS_FONT_FAMILY ?? "Inter",
      fontDir: env.VVS_FONT_DIR ?? "assets/fonts",
      musicDir: env.VVS_MUSIC_DIR ?? "assets/music",
      loudnessLufs: num(env.VVS_LOUDNESS_LUFS, -14),
    },
    hooksPerConcept: Math.max(1, Math.min(3, num(env.VVS_HOOKS_PER_CONCEPT, 3))),
    conceptsPerBatch: Math.max(1, num(env.VVS_CONCEPTS_PER_BATCH, 12)),
    maxCostPerVideoUsd: num(env.VVS_MAX_COST_PER_VIDEO_USD, 3),
    voiceSlots: (env.VVS_VOICE_SLOTS ?? "female,male").split(",").map((s) => s.trim()).filter(Boolean),
    meta: {
      accessToken: env.META_ACCESS_TOKEN,
      apiVersion: env.META_API_VERSION ?? "v26.0",
      adAccountId: env.META_AD_ACCOUNT_ID?.replace(/^act_/, ""),
      pageId: env.META_PAGE_ID,
      adsetId: env.META_ADSET_ID,
      instagramUserId: env.META_INSTAGRAM_USER_ID,
    },
    tiktokAds: {
      accessToken: env.TIKTOK_ADS_ACCESS_TOKEN,
      advertiserId: env.TIKTOK_ADVERTISER_ID,
      adgroupId: env.TIKTOK_ADGROUP_ID,
      identityId: env.TIKTOK_IDENTITY_ID,
      identityType: env.TIKTOK_IDENTITY_TYPE ?? "CUSTOMIZED_USER",
    },
    tiktokOrganic: {
      accessToken: env.TIKTOK_ACCESS_TOKEN,
      privacyLevel: env.TIKTOK_PRIVACY_LEVEL,
    },
    youtube: {
      clientId: env.YOUTUBE_CLIENT_ID,
      clientSecret: env.YOUTUBE_CLIENT_SECRET,
      refreshToken: env.YOUTUBE_REFRESH_TOKEN,
      privacyStatus: oneOf(env.YOUTUBE_PRIVACY, ["private", "unlisted", "public"] as const, "private"),
    },
    instagram: {
      userId: env.IG_USER_ID,
      accessToken: env.IG_ACCESS_TOKEN,
    },
  };
}

/** Prices used for cost tracking. Check current rate cards; these change often. */
export const PRICES = {
  /** USD per million tokens. */
  claude: {
    "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
    "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 },
    "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  } as Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }>,
  /** USD per 1,000 characters (approximate; depends on plan). */
  elevenlabsPer1kChars: 0.3,
};
