/**
 * Method: product URL → finished AI-avatar ad, fully hosted (Creatify API).
 * Useful as a benchmark concept next to this pipeline's own videos: put both
 * in the same test ad set and let the learning loop compare them.
 *
 *   CREATIFY_API_ID=... CREATIFY_API_KEY=... npx tsx examples/creatify-link-to-video.ts https://shop.example.com/products/x
 *
 * Flow (docs.creatify.ai): POST /api/links/ (scrapes the page) →
 * POST /api/link_to_videos/ → poll GET /api/link_to_videos/{id}/ until done,
 * then download `video_output`. About 5 credits per 30 s of video.
 * Request fields beyond `link` vary by API version — check the reference.
 * Downloaded videos still go through this repo's QA and review before publishing.
 */
import { defaultHttp, poll, requestJson } from "../src/core/http.js";

const BASE = "https://api.creatify.ai/api";

export async function linkToVideo(url: string, auth: { id: string; key: string }): Promise<string> {
  const headers = { "X-API-ID": auth.id, "X-API-KEY": auth.key, "content-type": "application/json" };
  const link = await requestJson<{ id: string }>(defaultHttp, `${BASE}/links/`, { method: "POST", headers, body: JSON.stringify({ url }) });
  const job = await requestJson<{ id: string }>(defaultHttp, `${BASE}/link_to_videos/`, {
    method: "POST",
    headers,
    body: JSON.stringify({ link: link.id, aspect_ratio: "9x16", video_length: 30, language: "en" }),
  });
  return poll(
    async () => {
      const s = await requestJson<{ status: string; video_output?: string; failed_reason?: string }>(defaultHttp, `${BASE}/link_to_videos/${job.id}/`, { headers });
      if (s.status === "done" && s.video_output) return s.video_output;
      if (s.status === "failed") throw new Error(`Creatify failed: ${s.failed_reason ?? "unknown"}`);
      return undefined;
    },
    { intervalMs: 15_000, timeoutMs: 45 * 60_000, what: "Creatify video" },
  );
}

if (process.argv[1]?.endsWith("creatify-link-to-video.ts")) {
  const [url] = process.argv.slice(2);
  const { CREATIFY_API_ID: id, CREATIFY_API_KEY: key } = process.env;
  if (!url || !id || !key) {
    console.error("Usage: CREATIFY_API_ID=... CREATIFY_API_KEY=... npx tsx examples/creatify-link-to-video.ts <product-url>");
    process.exit(2);
  }
  console.log(await linkToVideo(url, { id, key }));
}
