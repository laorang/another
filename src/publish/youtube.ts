import { readFile } from "node:fs/promises";
import type { Config } from "../config.js";
import { request, requestJson, type HttpClient } from "../core/http.js";
import { shortProductName } from "../hooks/select.js";
import { caption, type PublishInput, type PublishResult, type Publisher } from "./types.js";

export async function youtubeAccessToken(http: HttpClient, c: Config): Promise<string> {
  const res = await requestJson<{ access_token: string }>(http, "https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: c.youtube.clientId!,
      client_secret: c.youtube.clientSecret!,
      refresh_token: c.youtube.refreshToken!,
      grant_type: "refresh_token",
    }).toString(),
  });
  return res.access_token;
}

/**
 * YouTube Data API resumable upload. A vertical video under 3 minutes is
 * classified as a Short automatically. `containsSyntheticMedia` is set from
 * QA's disclosure decision. Uploads from unverified API projects are forced
 * to private until the project passes Google's audit.
 */
export class YouTubePublisher implements Publisher {
  readonly platform = "youtube" as const;

  missingConfig(c: Config): string[] {
    return [
      !c.youtube.clientId && "YOUTUBE_CLIENT_ID",
      !c.youtube.clientSecret && "YOUTUBE_CLIENT_SECRET",
      !c.youtube.refreshToken && "YOUTUBE_REFRESH_TOKEN",
    ].filter((x): x is string => !!x);
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    const { config, http, script, product } = input;
    const token = await youtubeAccessToken(http, config);
    const bytes = await readFile(input.video);
    const title = `${script.headline || shortProductName(product.name)} #Shorts`.slice(0, 100);

    const init = await request(http, "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(bytes.length),
        "X-Upload-Content-Type": "video/mp4",
      },
      body: JSON.stringify({
        snippet: {
          title,
          description: `${caption(script, 4500)}\n\n${product.url}`,
          tags: script.hashtags.slice(0, 15),
          categoryId: "22",
        },
        status: {
          privacyStatus: config.youtube.privacyStatus,
          selfDeclaredMadeForKids: false,
          containsSyntheticMedia: input.qa.disclosure.youtubeContainsSyntheticMedia,
        },
      }),
    });
    const uploadUrl = init.headers.get("location");
    if (!uploadUrl) throw new Error("YouTube did not return an upload URL");

    const res = await request(http, uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "video/mp4", "Content-Length": String(bytes.length) },
      body: bytes,
      timeoutMs: 900_000,
      retries: 1,
    });
    const video = (await res.json()) as { id: string };
    return {
      platform: this.platform,
      status: "published",
      ids: { video: video.id },
      url: `https://youtube.com/shorts/${video.id}`,
      at: new Date().toISOString(),
      notes: config.youtube.privacyStatus === "public" ? [] : [`Uploaded as ${config.youtube.privacyStatus}.`],
    };
  }
}
