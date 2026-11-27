import { readFile } from "node:fs/promises";
import type { Config } from "../config.js";
import { poll, request, requestJson, type HttpClient } from "../core/http.js";
import { caption, type PublishInput, type PublishResult, type Publisher } from "./types.js";

const BASE = "https://open.tiktokapis.com/v2/post/publish";

interface V2Response<T> {
  data: T;
  error: { code: string; message: string; log_id?: string };
}

async function v2<T>(http: HttpClient, token: string, endpoint: string, body: unknown): Promise<T> {
  const res = await requestJson<V2Response<T>>(http, `${BASE}${endpoint}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "content-type": "application/json; charset=UTF-8" },
    body: JSON.stringify(body),
  });
  if (res.error && res.error.code !== "ok") throw new Error(`TikTok ${endpoint} failed: ${res.error.code} ${res.error.message}`);
  return res.data;
}

const MB = 1024 * 1024;

/** TikTok chunk rules: one chunk up to 64 MB, otherwise 10 MB chunks with the remainder merged into the last. */
export function chunkPlan(size: number): { chunkSize: number; count: number } {
  if (size <= 64 * MB) return { chunkSize: size, count: 1 };
  const chunkSize = 10 * MB;
  return { chunkSize, count: Math.floor(size / chunkSize) };
}

/**
 * TikTok Content Posting API (Direct Post): query creator info, init a
 * FILE_UPLOAD, PUT the bytes, then poll the publish status. Unaudited apps
 * can only post SELF_ONLY (private) until TikTok approves the app.
 */
export class TikTokOrganicPublisher implements Publisher {
  readonly platform = "tiktok" as const;

  missingConfig(c: Config): string[] {
    return [
      !c.tiktokOrganic.accessToken && "TIKTOK_ACCESS_TOKEN (creator token with video.publish scope)",
      !c.tiktokOrganic.privacyLevel && "TIKTOK_PRIVACY_LEVEL (choose explicitly; TikTok forbids a hidden default)",
    ].filter((x): x is string => !!x);
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    const { config, http } = input;
    const token = config.tiktokOrganic.accessToken!;
    const privacy = config.tiktokOrganic.privacyLevel!;

    const creator = await v2<{ privacy_level_options?: string[]; max_video_post_duration_sec?: number }>(http, token, "/creator_info/query/", {});
    if (creator.privacy_level_options && !creator.privacy_level_options.includes(privacy)) {
      throw new Error(`TIKTOK_PRIVACY_LEVEL=${privacy} is not allowed for this creator (options: ${creator.privacy_level_options.join(", ")})`);
    }
    if (creator.max_video_post_duration_sec && input.qa.media.duration > creator.max_video_post_duration_sec) {
      throw new Error(`Video is longer than this creator may post (${creator.max_video_post_duration_sec} s)`);
    }

    const bytes = await readFile(input.video);
    const { chunkSize, count } = chunkPlan(bytes.length);
    const init = await v2<{ publish_id: string; upload_url: string }>(http, token, "/video/init/", {
      post_info: {
        title: caption(input.script, 2200),
        privacy_level: privacy,
        disable_comment: false,
        disable_duet: false,
        disable_stitch: false,
        video_cover_timestamp_ms: 600,
        // Promoting your own products: TikTok's commercial content disclosure.
        brand_organic_toggle: true,
        // AI-generated content label (documented on the post APIs; verify for video in the current reference).
        is_aigc: input.qa.disclosure.tiktokIsAigc,
      },
      source_info: { source: "FILE_UPLOAD", video_size: bytes.length, chunk_size: chunkSize, total_chunk_count: count },
    });

    for (let i = 0; i < count; i++) {
      const start = i * chunkSize;
      const end = i === count - 1 ? bytes.length : start + chunkSize;
      await request(http, init.upload_url, {
        method: "PUT",
        headers: {
          "Content-Type": "video/mp4",
          "Content-Length": String(end - start),
          "Content-Range": `bytes ${start}-${end - 1}/${bytes.length}`,
        },
        body: bytes.subarray(start, end),
        timeoutMs: 600_000,
        retries: 2,
      });
    }

    const final = await poll(
      async () => {
        const s = await v2<{ status: string; fail_reason?: string; publicaly_available_post_id?: string[] }>(http, token, "/status/fetch/", {
          publish_id: init.publish_id,
        });
        if (s.status === "PUBLISH_COMPLETE") return s;
        if (s.status === "FAILED") throw new Error(`TikTok publish failed: ${s.fail_reason ?? "unknown reason"}`);
        return undefined;
      },
      { intervalMs: 5000, timeoutMs: 15 * 60_000, what: "TikTok publish" },
    );

    return {
      platform: this.platform,
      status: "published",
      ids: { publish: init.publish_id, post: final.publicaly_available_post_id?.[0] ?? "" },
      at: new Date().toISOString(),
      notes: privacy === "SELF_ONLY" ? ["Posted as private (SELF_ONLY)."] : [],
    };
  }
}
