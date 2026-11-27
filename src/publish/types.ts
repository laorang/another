import type { Config } from "../config.js";
import type { HttpClient } from "../core/http.js";
import type { ProductRecord } from "../ingest/types.js";
import type { QaReport } from "../qa/checks.js";
import type { Script } from "../script/schema.js";

export const PLATFORMS = ["meta-ads", "tiktok-ads", "tiktok", "youtube", "instagram"] as const;
export type Platform = (typeof PLATFORMS)[number];

export interface PublishInput {
  config: Config;
  http: HttpClient;
  batchId: string;
  creativeId: string;
  /** Embedded in ad names so metrics can be joined back: [vvs:<batch>:<creative>]. */
  tag: string;
  video: string;
  thumbnail: string;
  script: Script;
  product: ProductRecord;
  qa: QaReport;
}

export interface PublishResult {
  platform: Platform;
  status: "created_paused" | "published" | "processing" | "failed";
  /** Platform object IDs (video, creative, ad, post, ...). */
  ids: Record<string, string>;
  url?: string;
  at: string;
  notes: string[];
}

export interface Publisher {
  readonly platform: Platform;
  /** Missing settings, as human-readable messages; empty when ready. */
  missingConfig(config: Config): string[];
  publish(input: PublishInput): Promise<PublishResult>;
}

/** Caption for organic posts: primary text + hashtags, trimmed to a limit. */
export function caption(script: Script, max = 2200): string {
  const tags = script.hashtags.map((h) => `#${h}`).join(" ");
  const text = `${script.primaryText}${tags ? `\n\n${tags}` : ""}`;
  return text.length <= max ? text : text.slice(0, max - 1) + "…";
}
