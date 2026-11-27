import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildAss, type AssOverlay } from "../assets/captions.js";
import { ffmpeg, filterSafePath } from "../core/exec.js";
import type { Script } from "../script/schema.js";
import { layoutText, type TextStyleName } from "./layout.js";

export interface Slide {
  text: string;
  style: Extract<TextStyleName, "hook" | "card" | "cta">;
  imageIndex: number;
  /** Darker "card" background for text-heavy slides. */
  card: boolean;
  price?: string;
}

function shorten(text: string, maxWords: number): string {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  return words.length <= maxWords ? text.trim() : words.slice(0, maxWords).join(" ").replace(/[,;:]$/, "") + "…";
}

/**
 * Turn a video script into photo-mode slides: the hook, one slide per beat,
 * and a CTA slide. Slides must read on mute, so body slides carry the spoken
 * line (shortened), not just the short overlay.
 */
export function carouselSlides(script: Script, opts: { priceText?: string; maxSlides?: number } = {}): Slide[] {
  const max = Math.max(3, opts.maxSlides ?? 10);
  const hook = script.hooks[0];
  const slides: Slide[] = [];
  if (hook) slides.push({ text: hook.onScreenText, style: "hook", imageIndex: hook.visual.imageIndex, card: false });
  for (const beat of script.body) {
    slides.push({ text: shorten(beat.voiceover, 16), style: "card", imageIndex: beat.visual.imageIndex, card: true });
  }
  const cta: Slide = { text: script.cta.onScreenText, style: "cta", imageIndex: hook?.visual.imageIndex ?? 0, card: false, price: opts.priceText };
  const body = slides.slice(0, max - 1);
  return [...body, cta];
}

/** Render slides as 1080×1920 PNGs over the batch's composed product frames. */
export async function renderCarousel(
  slides: Slide[],
  frames: Map<number, { frame: string; card: string }>,
  outDir: string,
  opts: { fontDir?: string; fontFamily?: string } = {},
): Promise<string[]> {
  await mkdir(outDir, { recursive: true });
  const fallback = [...frames.values()][0];
  if (!fallback) throw new Error("No product frames to build slides on");
  const files: string[] = [];

  for (const [i, slide] of slides.entries()) {
    const f = frames.get(slide.imageIndex) ?? fallback;
    const layout = layoutText(slide.text, slide.style);
    const overlays: AssOverlay[] = [
      { start: 0, end: 5, lines: layout.lines, fontSize: layout.fontSize, style: slide.style, centerY: layout.box.y + layout.box.h / 2, fade: false },
    ];
    if (slide.price) {
      const p = layoutText(slide.price, "price");
      overlays.push({ start: 0, end: 5, lines: p.lines, fontSize: p.fontSize, style: "price", centerY: p.box.y + p.box.h / 2, fade: false });
    }
    const n = String(i + 1).padStart(2, "0");
    const assName = `slide-${n}.ass`;
    await writeFile(path.join(outDir, assName), buildAss([], overlays, { font: opts.fontFamily ?? "Inter", textColor: "#FFFFFF", highlightColor: "#FFE14D", boxColor: "#000000", boxAlpha: 0x50 }));

    let subtitles = `subtitles=${assName}`;
    if (opts.fontDir && existsSync(opts.fontDir)) {
      const rel = path.relative(outDir, path.resolve(opts.fontDir));
      if (filterSafePath(rel)) subtitles += `:fontsdir=${rel}`;
    }
    const out = `slide-${n}.png`;
    await ffmpeg(["-loop", "1", "-i", slide.card ? f.card : f.frame, "-vf", `scale=1080:1920,${subtitles}`, "-frames:v", "1", out], { cwd: outDir });
    files.push(path.join(outDir, out));
  }
  return files;
}
