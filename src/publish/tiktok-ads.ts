import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Config } from "../config.js";
import { requestJson, type HttpClient } from "../core/http.js";
import type { PublishInput, PublishResult, Publisher } from "./types.js";

const BASE = "https://business-api.tiktok.com/open_api/v1.3";

interface TikTokResponse<T> {
  code: number;
  message: string;
  request_id?: string;
  data: T;
}

/** TikTok Business API wraps errors in HTTP 200 with a non-zero `code`. */
export async function tiktokCall<T>(http: HttpClient, token: string, endpoint: string, init: RequestInit & { timeoutMs?: number }): Promise<T> {
  const res = await requestJson<TikTokResponse<T>>(http, `${BASE}${endpoint}`, {
    ...init,
    headers: { "Access-Token": token, ...(init.headers ?? {}) },
  });
  if (res.code !== 0) throw new Error(`TikTok ${endpoint} failed (${res.code}): ${res.message}`);
  return res.data;
}

async function upload(http: HttpClient, token: string, endpoint: string, fields: Record<string, string>, fileField: string, file: string, sigField: string, type: string) {
  const bytes = await readFile(file);
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, v);
  fd.append(sigField, createHash("md5").update(bytes).digest("hex"));
  fd.append(fileField, new Blob([bytes], { type }), path.basename(file));
  return tiktokCall<any>(http, token, endpoint, { method: "POST", body: fd, timeoutMs: 600_000 });
}

/**
 * TikTok Marketing API: upload video + cover image, then create a
 * SINGLE_VIDEO ad in a testing ad group with operation_status DISABLE.
 * The AI-generated content disclaimer is switched on in Ads Manager
 * (no documented API field was found for it at the time of writing).
 */
export class TikTokAdsPublisher implements Publisher {
  readonly platform = "tiktok-ads" as const;

  missingConfig(c: Config): string[] {
    const t = c.tiktokAds;
    return [
      !t.accessToken && "TIKTOK_ADS_ACCESS_TOKEN",
      !t.advertiserId && "TIKTOK_ADVERTISER_ID",
      !t.adgroupId && "TIKTOK_ADGROUP_ID (a dedicated testing ad group)",
      !t.identityId && "TIKTOK_IDENTITY_ID",
    ].filter((x): x is string => !!x);
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    const { config, http, script, product } = input;
    const t = config.tiktokAds;
    const token = t.accessToken!;

    const videoData = await upload(
      http, token, "/file/video/ad/upload/",
      { advertiser_id: t.advertiserId!, upload_type: "UPLOAD_BY_FILE", file_name: `${input.creativeId}.mp4` },
      "video_file", input.video, "video_signature", "video/mp4",
    );
    const videoId: string | undefined = Array.isArray(videoData) ? videoData[0]?.video_id : videoData?.video_id;
    if (!videoId) throw new Error("TikTok returned no video_id");

    const imageData = await upload(
      http, token, "/file/image/ad/upload/",
      { advertiser_id: t.advertiserId!, upload_type: "UPLOAD_BY_FILE" },
      "image_file", input.thumbnail, "image_signature", "image/jpeg",
    );
    const imageId: string | undefined = imageData?.image_id ?? imageData?.id;
    if (!imageId) throw new Error("TikTok returned no image_id");

    const created = await tiktokCall<{ ad_ids?: string[] }>(http, token, "/ad/create/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        advertiser_id: t.advertiserId,
        adgroup_id: t.adgroupId,
        operation_status: "DISABLE",
        creatives: [
          {
            ad_name: `${input.tag} ${script.headline}`.slice(0, 512),
            ad_format: "SINGLE_VIDEO",
            video_id: videoId,
            image_ids: [imageId],
            ad_text: script.primaryText.slice(0, 100),
            call_to_action: "SHOP_NOW",
            landing_page_url: product.url,
            identity_id: t.identityId,
            identity_type: t.identityType,
          },
        ],
      }),
    });

    const notes = input.qa.disclosure.required ? input.qa.disclosure.manualSteps.filter((s) => s.startsWith("TikTok")) : [];
    return {
      platform: this.platform,
      status: "created_paused",
      ids: { video: videoId, image: imageId, ad: created.ad_ids?.[0] ?? "" },
      at: new Date().toISOString(),
      notes,
    };
  }
}
