/**
 * Method: hosted JSON rendering (Shotstack Edit API). Converts this repo's
 * RenderSpec into a Shotstack edit so rendering runs in the cloud instead of
 * on your machine — useful at volume or from serverless code.
 *
 *   SHOTSTACK_API_KEY=... PUBLIC_BASE_URL=https://cdn.example.com/batch \
 *     npx tsx examples/shotstack-render.ts data/batches/<batch>/creatives/<id>/render-spec.json
 *
 * Shotstack fetches assets by URL, so upload the batch folder to storage first
 * (S3, R2, GCS) and set PUBLIC_BASE_URL to where it is served. Use the "stage"
 * environment (free, watermarked) while testing; "v1" renders cost credits.
 * Render URLs expire after 24 h — download the result.
 */
import { readFile } from "node:fs/promises";
import { defaultHttp, poll, requestJson } from "../src/core/http.js";
import type { RenderSpec } from "../src/render/spec.js";

const EFFECTS: Record<string, string> = {
  punch_in: "zoomInFast",
  zoom_in: "zoomIn",
  zoom_out: "zoomOut",
  pan_left: "slideLeft",
  pan_right: "slideRight",
  static: "zoomInSlow",
};

export function toShotstackEdit(spec: RenderSpec, assetUrl: (relPath: string) => string) {
  const text = (value: string, size: number, start: number, length: number, y: number) => ({
    asset: { type: "rich-text", text: value, font: { family: "Inter", size, weight: 800, color: "#ffffff" } },
    start,
    length,
    position: "center",
    offset: { x: 0, y },
  });
  // Shotstack offsets are fractions of the frame from the centre (+y is up).
  const yOffset = (centerY: number) => Number(((spec.height / 2 - centerY) / spec.height).toFixed(3));

  return {
    timeline: {
      ...(spec.music ? { soundtrack: { src: assetUrl(spec.music.file), effect: "fadeOut", volume: spec.music.volume } } : {}),
      // First track is drawn on top.
      tracks: [
        { clips: spec.captions.map((p) => text(p.words.map((w) => w.word.toUpperCase()).join(" "), 80, p.start, Math.max(0.1, p.end - p.start), yOffset(1130))) },
        { clips: spec.overlays.map((o) => text(o.text, o.fontSize, o.start, Math.max(0.1, o.end - o.start), yOffset(o.centerY))) },
        { clips: spec.voice.map((v) => ({ asset: { type: "audio", src: assetUrl(v.file) }, start: v.start, length: v.duration })) },
        {
          clips: spec.scenes.map((s) =>
            s.kind === "video"
              ? { asset: { type: "video", src: assetUrl(s.file), volume: 0 }, start: s.start, length: s.duration, fit: "cover" }
              : { asset: { type: "image", src: assetUrl(s.file) }, start: s.start, length: s.duration, fit: "cover", effect: EFFECTS[s.motion] ?? "zoomIn" },
          ),
        },
      ],
    },
    output: { format: "mp4", size: { width: spec.width, height: spec.height }, fps: spec.fps },
  };
}

export async function renderOnShotstack(edit: unknown, apiKey: string, env: "stage" | "v1" = "stage"): Promise<string> {
  const base = `https://api.shotstack.io/edit/${env}`;
  const headers = { "x-api-key": apiKey, "content-type": "application/json" };
  const queued = await requestJson<{ response: { id: string } }>(defaultHttp, `${base}/render`, { method: "POST", headers, body: JSON.stringify(edit) });
  return poll(
    async () => {
      const s = await requestJson<{ response: { status: string; url?: string; error?: string } }>(defaultHttp, `${base}/render/${queued.response.id}`, { headers });
      if (s.response.status === "done" && s.response.url) return s.response.url;
      if (s.response.status === "failed") throw new Error(`Shotstack failed: ${s.response.error ?? "unknown"}`);
      return undefined;
    },
    { intervalMs: 5000, timeoutMs: 20 * 60_000, what: "Shotstack render" },
  );
}

if (process.argv[1]?.endsWith("shotstack-render.ts")) {
  const [specFile] = process.argv.slice(2);
  const { SHOTSTACK_API_KEY: key, PUBLIC_BASE_URL: baseUrl, SHOTSTACK_ENV } = process.env;
  if (!specFile || !key || !baseUrl) {
    console.error("Usage: SHOTSTACK_API_KEY=... PUBLIC_BASE_URL=... npx tsx examples/shotstack-render.ts <render-spec.json>");
    process.exit(2);
  }
  const spec = JSON.parse(await readFile(specFile, "utf8")) as RenderSpec;
  const edit = toShotstackEdit(spec, (p) => `${baseUrl.replace(/\/$/, "")}/${p.split("/").map(encodeURIComponent).join("/")}`);
  console.log(await renderOnShotstack(edit, key, SHOTSTACK_ENV === "v1" ? "v1" : "stage"));
}
