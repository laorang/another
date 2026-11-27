import { readFile } from "node:fs/promises";
import type { Config } from "../config.js";
import { poll, request, requestJson } from "../core/http.js";
import { caption, type PublishInput, type PublishResult, type Publisher } from "./types.js";

/**
 * Instagram Reels via the Graph API resumable upload: create a REELS container
 * with upload_type=resumable, POST the bytes to rupload.facebook.com, wait for
 * the container to finish processing, then media_publish. No public video
 * hosting needed.
 */
export class InstagramPublisher implements Publisher {
  readonly platform = "instagram" as const;

  missingConfig(c: Config): string[] {
    return [!c.instagram.userId && "IG_USER_ID", !c.instagram.accessToken && "IG_ACCESS_TOKEN"].filter((x): x is string => !!x);
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    const { config, http, script } = input;
    const token = config.instagram.accessToken!;
    const base = `https://graph.facebook.com/${config.meta.apiVersion}`;
    const bytes = await readFile(input.video);

    const container = await requestJson<{ id: string; uri?: string }>(http, `${base}/${config.instagram.userId}/media`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        media_type: "REELS",
        upload_type: "resumable",
        caption: caption(script, 2200),
        share_to_feed: "true",
        access_token: token,
      }).toString(),
    });

    await request(http, container.uri ?? `https://rupload.facebook.com/ig-api-upload/${config.meta.apiVersion}/${container.id}`, {
      method: "POST",
      headers: { Authorization: `OAuth ${token}`, offset: "0", file_size: String(bytes.length) },
      body: bytes,
      timeoutMs: 900_000,
      retries: 1,
    });

    await poll(
      async () => {
        const s = await requestJson<{ status_code?: string; status?: string }>(
          http,
          `${base}/${container.id}?fields=status_code,status&access_token=${encodeURIComponent(token)}`,
        );
        if (s.status_code === "FINISHED") return true;
        if (s.status_code === "ERROR" || s.status_code === "EXPIRED") throw new Error(`Instagram processing failed: ${s.status ?? s.status_code}`);
        return undefined;
      },
      { intervalMs: 5000, timeoutMs: 15 * 60_000, what: "Instagram processing" },
    );

    const published = await requestJson<{ id: string }>(http, `${base}/${config.instagram.userId}/media_publish`, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ creation_id: container.id, access_token: token }).toString(),
    });
    return {
      platform: this.platform,
      status: "published",
      ids: { container: container.id, media: published.id },
      at: new Date().toISOString(),
      notes: input.qa.disclosure.required ? ["Check the Reel shows the AI info label; add it in the app if missing."] : [],
    };
  }
}
