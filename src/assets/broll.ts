import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { defaultHttp, poll, request, requestJson, type HttpClient } from "../core/http.js";

/**
 * Image-to-video models on fal that suit product b-roll (docs/RESEARCH.md).
 * Prices are approximate USD per generated second; check fal's model pages.
 */
export const FAL_PRESETS = {
  "kling-v3": {
    model: "fal-ai/kling-video/v3/turbo/standard/image-to-video",
    pricePerSecond: 0.09,
    note: "Most often favoured for keeping the product's shape and label stable.",
  },
  "kling-v3-pro": {
    model: "fal-ai/kling-video/v3/turbo/pro/image-to-video",
    pricePerSecond: 0.14,
    note: "Higher quality Kling tier.",
  },
  "seedance-2": {
    model: "bytedance/seedance-2.0/image-to-video",
    pricePerSecond: 0.3,
    note: "Strong physics and lifestyle motion; its reference-to-video endpoint takes up to 9 product images.",
  },
} as const;
export type FalPreset = keyof typeof FAL_PRESETS;

/**
 * fal.ai queue API: submit to https://queue.fal.run/{model}, poll the returned
 * status_url until COMPLETED, then read response_url. One client works for
 * every model fal hosts (Kling, Veo, Seedance, Wan, ...); only the input differs.
 */
export class FalClient {
  constructor(
    private readonly key: string,
    private readonly http: HttpClient = defaultHttp,
    private readonly pollMs = 4000,
  ) {}

  private get headers() {
    return { Authorization: `Key ${this.key}`, "content-type": "application/json" };
  }

  async run<T>(model: string, input: Record<string, unknown>, timeoutMs = 15 * 60_000): Promise<T> {
    const submitted = await requestJson<{ request_id: string; status_url: string; response_url: string }>(
      this.http,
      `https://queue.fal.run/${model}`,
      { method: "POST", headers: this.headers, body: JSON.stringify(input) },
    );
    await poll(
      async () => {
        const s = await requestJson<{ status: string; error?: string }>(this.http, submitted.status_url, { headers: this.headers });
        if (s.status === "COMPLETED") return true;
        if (s.status === "FAILED" || s.status === "ERROR") throw new Error(`fal request ${submitted.request_id} failed: ${s.error ?? s.status}`);
        return undefined;
      },
      { intervalMs: this.pollMs, timeoutMs, what: `fal ${model}` },
    );
    return requestJson<T>(this.http, submitted.response_url, { headers: this.headers });
  }
}

export interface BrollRequest {
  /** A public product image URL, or a local file sent as a data URI. */
  imageUrl?: string;
  imageFile?: string;
  prompt: string;
  seconds: number;
  /** Model-specific fields merged into the request (VVS_FAL_EXTRA_INPUT). */
  extraInput?: Record<string, unknown>;
  pricePerSecond?: number;
}

const PRODUCT_SAFETY =
  "Keep the product's shape, proportions, colours, label and any printed text exactly as in the photo. No new text, no logos, no hands, no morphing.";

/**
 * Animate a real product photo into a short b-roll clip. The photo anchors the
 * product's appearance; the prompt only asks for camera and light movement.
 */
export async function generateBroll(
  fal: FalClient,
  model: string,
  req: BrollRequest,
  outFile: string,
  http: HttpClient = defaultHttp,
): Promise<{ file: string; costUsd: number }> {
  let imageUrl = req.imageUrl;
  if (!imageUrl && req.imageFile) {
    imageUrl = `data:image/png;base64,${(await readFile(req.imageFile)).toString("base64")}`;
  }
  if (!imageUrl) throw new Error("b-roll needs an image");

  const out = await fal.run<{ video?: { url?: string } }>(model, {
    prompt: `${req.prompt}. ${PRODUCT_SAFETY}`,
    image_url: imageUrl,
    duration: String(req.seconds),
    ...(req.extraInput ?? {}),
  });
  const url = out.video?.url;
  if (!url) throw new Error(`fal ${model} returned no video URL`);
  const res = await request(http, url, { timeoutMs: 300_000 });
  await mkdir(path.dirname(outFile), { recursive: true });
  await writeFile(outFile, Buffer.from(await res.arrayBuffer()));
  return { file: outFile, costUsd: req.seconds * (req.pricePerSecond ?? FAL_PRESETS["kling-v3"].pricePerSecond) };
}
