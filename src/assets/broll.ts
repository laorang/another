import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { PRICES } from "../config.js";
import { defaultHttp, poll, request, requestJson, type HttpClient } from "../core/http.js";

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
  });
  const url = out.video?.url;
  if (!url) throw new Error(`fal ${model} returned no video URL`);
  const res = await request(http, url, { timeoutMs: 300_000 });
  await mkdir(path.dirname(outFile), { recursive: true });
  await writeFile(outFile, Buffer.from(await res.arrayBuffer()));
  return { file: outFile, costUsd: req.seconds * PRICES.falVideoPerSecond };
}
