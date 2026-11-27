import { REGULATED_RULE, regulatedCategory } from "../compliance/categories.js";
import type { ProductRecord } from "../ingest/types.js";
import { GOAL_TARGETS, PROFILES, type Goal } from "../platforms/profiles.js";
import { SAFE_UNION, contains } from "../render/layout.js";
import type { RenderSpec } from "../render/spec.js";
import type { Script } from "../script/schema.js";
import type { MediaInfo } from "./probe.js";

export interface Check {
  id: string;
  status: "pass" | "warn" | "fail";
  message: string;
}

export interface Disclosure {
  /** Label the post/ad as AI-generated (TikTok AIGC label, Meta "AI info", YouTube altered/synthetic). */
  required: boolean;
  reasons: string[];
  tiktokIsAigc: boolean;
  youtubeContainsSyntheticMedia: boolean;
  /** Ads platforms where the label is set in Ads Manager rather than through the API. */
  manualSteps: string[];
}

export interface QaReport {
  creativeId: string;
  status: "pass" | "warn" | "fail";
  checkedAt: string;
  media: MediaInfo;
  checks: Check[];
  disclosure: Disclosure;
}


export function disclosureFor(spec: RenderSpec): Disclosure {
  const reasons: string[] = [];
  if (spec.disclosure.aiVideo) reasons.push("contains AI-generated video (image-to-video b-roll)");
  if (spec.disclosure.realisticAiVoice) reasons.push("voiceover is a realistic synthetic voice");
  const required = reasons.length > 0;
  return {
    required,
    reasons,
    tiktokIsAigc: required,
    // YouTube asks for disclosure of realistic altered or synthetic visuals.
    youtubeContainsSyntheticMedia: spec.disclosure.aiVideo,
    manualSteps: required
      ? [
          "TikTok Ads Manager: turn on the AI-generated content disclaimer for this ad before activating it.",
          "Meta Ads Manager: check the ad shows the AI info label; add the disclosure if Meta did not apply it.",
        ]
      : [],
  };
}

export function runChecks(input: {
  creativeId: string;
  media: MediaInfo;
  spec: RenderSpec;
  script: Script;
  product: ProductRecord;
  /** Decides which platforms' length and payout rules apply (default "ads"). */
  goal?: Goal;
  now?: Date;
}): Check[] {
  const { media, spec, script, product } = input;
  const goal = input.goal ?? "ads";
  const targets = GOAL_TARGETS[goal].map((id) => PROFILES[id]);
  const checks: Check[] = [];
  const add = (id: string, status: Check["status"], message: string) => checks.push({ id, status, message });

  // Container and codecs every platform accepts.
  add(
    "format",
    media.width === 1080 && media.height === 1920 ? "pass" : media.width * 16 === media.height * 9 ? "warn" : "fail",
    `${media.width}×${media.height}${media.width === 1080 && media.height === 1920 ? "" : " (expected 1080×1920, 9:16)"}`,
  );
  add("fps", media.fps >= 23.9 && media.fps <= 60 ? "pass" : "fail", `${media.fps.toFixed(2)} fps`);
  add(
    "codec",
    media.videoCodec === "h264" && media.pixelFormat === "yuv420p" && media.audioCodec === "aac" ? "pass" : "fail",
    `${media.videoCodec}/${media.pixelFormat}, audio ${media.audioCodec ?? "missing"}`,
  );

  // Length against each target platform's window (docs/RESEARCH.md).
  const d = media.duration;
  const disallowed = targets.filter((p) => d > p.duration.max || d < p.duration.min).map((p) => p.name);
  // Payout videos are deliberately longer than the platforms' usual sweet spot; only hard limits apply to them.
  const offSweetSpot = goal === "rewards" ? [] : targets.filter((p) => d < p.duration.sweetMin || d > p.duration.sweetMax).map((p) => p.name);
  add(
    "duration",
    disallowed.length ? "fail" : offSweetSpot.length ? "warn" : "pass",
    `${d.toFixed(1)} s${disallowed.length ? ` — outside the allowed length for ${disallowed.join(", ")}` : offSweetSpot.length ? ` — outside the usual range for ${offSweetSpot.join(", ")}` : ` — fits ${targets.map((p) => p.name).join(", ")}`}`,
  );

  // Payout programs only pay above a minimum length.
  if (goal === "rewards") {
    const short = targets.filter((p) => p.payout && d < p.payout.minDuration);
    add(
      "payout_length",
      short.length ? "fail" : "pass",
      short.length
        ? `${d.toFixed(1)} s is too short for ${short.map((p) => `${p.payout!.program} (needs ≥ ${p.payout!.minDuration} s)`).join(", ")}`
        : "long enough for every targeted payout program",
    );
  }

  // TikTok Shop: no AI product-effect imagery for Beauty, Personal Care and Health.
  const regulated = regulatedCategory(product);
  if (regulated && spec.disclosure.aiVideo && targets.some((p) => p.id === "tiktok" || p.id === "tiktok-ads")) {
    add("tiktok_shop_ai", "fail", `${regulated.replace(/_/g, " ")} product with AI-generated video on a TikTok target. ${REGULATED_RULE}`);
  }

  // Loudness: platforms normalise to about -14 LUFS; clipping is never fine.
  if (media.loudness == null) add("loudness", "fail", "no measurable audio");
  else {
    const off = Math.abs(media.loudness + 14);
    add("loudness", off <= 2 ? "pass" : off <= 4 ? "warn" : "fail", `${media.loudness.toFixed(1)} LUFS integrated (target -14)`);
  }
  if (media.truePeak != null && media.truePeak > -0.5) add("true_peak", "fail", `true peak ${media.truePeak.toFixed(1)} dBTP clips`);

  if (media.blackSpans.length) add("black_frames", "warn", `black video at ${media.blackSpans.map(([a, b]) => `${a.toFixed(1)}–${b.toFixed(1)} s`).join(", ")}`);
  if (media.silentSpans.some(([a, b]) => b - a > 2)) add("silence", "warn", `silence over 2 s at ${media.silentSpans.map(([a, b]) => `${a.toFixed(1)}–${b.toFixed(1)} s`).join(", ")}`);

  // Hook timing: something on screen and spoken in the first half second.
  const firstVoice = spec.voice[0]?.start ?? Infinity;
  const hookText = spec.overlays.find((o) => o.style === "hook");
  add(
    "hook_timing",
    firstVoice <= 0.5 && hookText && hookText.start <= 0.1 ? "pass" : "fail",
    `voice starts at ${Number.isFinite(firstVoice) ? firstVoice.toFixed(2) : "never"} s, hook text at ${hookText ? hookText.start.toFixed(2) : "none"} s`,
  );
  add("captions", spec.captions.length > 0 ? "pass" : "fail", `${spec.captions.length} caption pages`);

  // Every overlay inside the area no platform UI covers.
  const outside = spec.overlays.filter((o) => !contains(SAFE_UNION, o.box));
  add(
    "safe_zone",
    outside.length ? "fail" : "pass",
    outside.length ? `outside the safe area: ${outside.map((o) => `"${o.text}"`).join(", ")}` : "all text inside the safe area",
  );

  // Script-level claim checks from the writer step.
  const fails = script.issues.filter((i) => i.severity === "fail");
  const warns = script.issues.filter((i) => i.severity === "warn");
  add("claims", fails.length ? "fail" : warns.length ? "warn" : "pass", fails.length || warns.length ? [...fails, ...warns].map((i) => i.message).join("; ") : "all claims backed by product facts");

  // Price freshness: prices change; re-ingest before publishing old renders.
  const ageDays = ((input.now ?? new Date()).getTime() - new Date(product.fetchedAt).getTime()) / 86_400_000;
  add("price_fresh", ageDays <= 3 ? "pass" : "warn", `product data is ${ageDays.toFixed(1)} days old${ageDays > 3 ? " — re-run ingest to confirm price and stock" : ""}`);
  if (product.inStock === false) add("in_stock", "fail", "product is out of stock");

  return checks;
}

export function overallStatus(checks: Check[]): QaReport["status"] {
  return checks.some((c) => c.status === "fail") ? "fail" : checks.some((c) => c.status === "warn") ? "warn" : "pass";
}
