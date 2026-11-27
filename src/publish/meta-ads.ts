import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Config } from "../config.js";
import { poll, requestJson } from "../core/http.js";
import type { PublishInput, PublishResult, Publisher } from "./types.js";

const graph = (config: Config) => `https://graph.facebook.com/${config.meta.apiVersion}`;

async function fileBlob(file: string, type: string): Promise<Blob> {
  return new Blob([await readFile(file)], { type });
}

function form(fields: Record<string, string | Blob>, files: Record<string, string> = {}): FormData {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v === "string") fd.append(k, v);
    else fd.append(k, v, files[k] ?? k);
  }
  return fd;
}

/**
 * Meta Marketing API: upload the video and a thumbnail to the ad account,
 * create a video ad creative (Facebook Page + optional Instagram account) and
 * an ad inside a testing ad set — always PAUSED, for a human to switch on.
 */
export class MetaAdsPublisher implements Publisher {
  readonly platform = "meta-ads" as const;

  missingConfig(c: Config): string[] {
    const m = c.meta;
    return [
      !m.accessToken && "META_ACCESS_TOKEN",
      !m.adAccountId && "META_AD_ACCOUNT_ID",
      !m.pageId && "META_PAGE_ID",
      !m.adsetId && "META_ADSET_ID (a dedicated testing ad set)",
    ].filter((x): x is string => !!x);
  }

  async publish(input: PublishInput): Promise<PublishResult> {
    const { config, http, script, product } = input;
    const token = config.meta.accessToken!;
    const act = `act_${config.meta.adAccountId}`;
    const base = graph(config);
    const notes: string[] = [];

    const video = await requestJson<{ id: string }>(http, `${base}/${act}/advideos`, {
      method: "POST",
      body: form(
        { access_token: token, name: `${input.tag} ${script.headline}`.slice(0, 250), source: await fileBlob(input.video, "video/mp4") },
        { source: path.basename(input.video) },
      ),
      timeoutMs: 600_000,
    });

    await poll(
      async () => {
        const s = await requestJson<{ status?: { video_status?: string } }>(
          http,
          `${base}/${video.id}?fields=status&access_token=${encodeURIComponent(token)}`,
        );
        const st = s.status?.video_status;
        if (st === "ready") return true;
        if (st === "error") throw new Error(`Meta could not process video ${video.id}`);
        return undefined;
      },
      { intervalMs: 5000, timeoutMs: 20 * 60_000, what: "Meta video processing" },
    );

    const images = await requestJson<{ images: Record<string, { hash: string }> }>(http, `${base}/${act}/adimages`, {
      method: "POST",
      body: form({ access_token: token, filename: await fileBlob(input.thumbnail, "image/jpeg") }, { filename: `${input.creativeId}.jpg` }),
    });
    const imageHash = Object.values(images.images)[0]?.hash;
    if (!imageHash) throw new Error("Meta returned no image hash for the thumbnail");

    const objectStorySpec = {
      page_id: config.meta.pageId,
      ...(config.meta.instagramUserId ? { instagram_user_id: config.meta.instagramUserId } : {}),
      video_data: {
        video_id: video.id,
        image_hash: imageHash,
        message: script.primaryText,
        title: script.headline,
        call_to_action: { type: "SHOP_NOW", value: { link: product.url } },
      },
    };
    const creative = await requestJson<{ id: string }>(http, `${base}/${act}/adcreatives`, {
      method: "POST",
      body: form({ access_token: token, name: `${input.tag} creative`, object_story_spec: JSON.stringify(objectStorySpec) }),
    });

    const ad = await requestJson<{ id: string }>(http, `${base}/${act}/ads`, {
      method: "POST",
      body: form({
        access_token: token,
        name: `${input.tag} ${script.headline}`.slice(0, 400),
        adset_id: config.meta.adsetId!,
        creative: JSON.stringify({ creative_id: creative.id }),
        status: "PAUSED",
      }),
    });

    if (input.qa.disclosure.required) notes.push(...input.qa.disclosure.manualSteps.filter((s) => s.startsWith("Meta")));
    return {
      platform: this.platform,
      status: "created_paused",
      ids: { video: video.id, imageHash, creative: creative.id, ad: ad.id },
      at: new Date().toISOString(),
      notes,
    };
  }
}

