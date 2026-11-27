import { existsSync } from "node:fs";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ffmpeg } from "../core/exec.js";
import { defaultHttp, request, type HttpClient } from "../core/http.js";

/** Frames are composed at 2× so camera moves (zoompan) stay smooth. */
export const FRAME_SCALE = 2;

export interface PreparedImage {
  index: number;
  /** Paths relative to the batch directory. */
  source: string;
  frame: string;
  card: string;
}

/**
 * Download product images and compose two 9:16 frames per image:
 * the product fitted over a blurred copy of itself, and a darker "card"
 * variant for text-heavy beats. Works for any source aspect ratio.
 */
export async function prepareImages(
  urls: string[],
  batchDir: string,
  opts: { http?: HttpClient; allowLocalFiles?: boolean } = {},
): Promise<PreparedImage[]> {
  const http = opts.http ?? defaultHttp;
  const dir = path.join(batchDir, "assets", "images");
  await mkdir(dir, { recursive: true });
  const out: PreparedImage[] = [];

  for (const [index, url] of urls.entries()) {
    const raw = path.join(dir, `src-${index}`);
    const source = path.join(dir, `img-${index}.png`);
    const frame = path.join(dir, `frame-${index}.png`);
    const card = path.join(dir, `card-${index}.png`);
    const rel = (p: string) => path.relative(batchDir, p);

    if (!existsSync(frame) || !existsSync(card)) {
      try {
        if (url.startsWith("file:")) {
          if (!opts.allowLocalFiles) throw new Error("local image paths are only allowed in demo mode");
          await copyFile(fileURLToPath(url), raw);
        } else if (/^https?:/.test(url)) {
          const res = await request(http, url, { timeoutMs: 60_000, retries: 2 });
          await writeFile(raw, Buffer.from(await res.arrayBuffer()));
        } else {
          throw new Error(`unsupported image URL ${url}`);
        }
        // Normalise any input format (jpg, webp, avif, ...) to a PNG of sane size.
        await ffmpeg(["-i", raw, "-vf", "scale='min(2000,iw)':-2,format=rgb24", "-frames:v", "1", source]);
        await composeFrame(source, frame, -0.12);
        await composeFrame(source, card, -0.38);
      } catch (err) {
        console.warn(`  ! skipped image ${index} (${url}): ${err instanceof Error ? err.message : err}`);
        continue;
      }
    }
    out.push({ index, source: rel(source), frame: rel(frame), card: rel(card) });
  }
  if (out.length === 0) throw new Error("No usable product images");
  return out;
}

/** Product fitted inside the upper-middle area over a blurred, darkened copy. */
export async function composeFrame(src: string, out: string, brightness: number): Promise<void> {
  const W = 1080 * FRAME_SCALE;
  const H = 1920 * FRAME_SCALE;
  const boxW = 1000 * FRAME_SCALE;
  const boxH = 1150 * FRAME_SCALE;
  const top = 330 * FRAME_SCALE;
  await ffmpeg([
    "-i",
    src,
    "-filter_complex",
    `[0:v]split[a][b];` +
      `[a]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},gblur=sigma=${30 * FRAME_SCALE},eq=brightness=${brightness}:saturation=1.1[bg];` +
      `[b]scale=${boxW}:${boxH}:force_original_aspect_ratio=decrease[fg];` +
      `[bg][fg]overlay=x=(W-w)/2:y=${top}+(${boxH}-h)/2,format=rgb24`,
    "-frames:v",
    "1",
    out,
  ]);
}
