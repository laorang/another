/** Canvas, platform safe zones and text measurement shared by all renderers and QA. */

export const CANVAS = { width: 1080, height: 1920, fps: 30 } as const;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Areas not covered by each app's buttons, captions and progress bars.
 * Exact numbers differ between sources and app versions; these are
 * deliberately conservative. Re-check against each platform's current spec.
 */
export const SAFE_ZONES: Record<string, Rect> = {
  /** Right-side action rail (~140 px) and caption/username block at the bottom. */
  tiktok: { x: 60, y: 160, w: 840, h: 1100 },
  /** Keep text out of the top ~14% and bottom ~35%. */
  reels: { x: 60, y: 270, w: 960, h: 978 },
  /** Title and subscribe row at the bottom, action column on the right. */
  shorts: { x: 60, y: 200, w: 860, h: 1080 },
};

export function intersect(rects: Rect[]): Rect {
  const x = Math.max(...rects.map((r) => r.x));
  const y = Math.max(...rects.map((r) => r.y));
  const right = Math.min(...rects.map((r) => r.x + r.w));
  const bottom = Math.min(...rects.map((r) => r.y + r.h));
  return { x, y, w: Math.max(0, right - x), h: Math.max(0, bottom - y) };
}

/** Text that must be readable on every platform goes inside this rectangle. */
export const SAFE_UNION = intersect(Object.values(SAFE_ZONES));

export function contains(outer: Rect, inner: Rect): boolean {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}

/**
 * Text styles used for overlays; sizes in pixels at 1080×1920. Text is centred
 * horizontally, and the safe area's right edge (TikTok's action rail) limits
 * centred text to about 720 px wide, so widths stay under that.
 */
export const TEXT_STYLES = {
  hook: { fontSize: 70, maxWidth: 680, centerY: 430, box: true },
  beat: { fontSize: 58, maxWidth: 680, centerY: 400, box: true },
  card: { fontSize: 86, maxWidth: 700, centerY: 760, box: false },
  cta: { fontSize: 80, maxWidth: 680, centerY: 960, box: true },
  price: { fontSize: 96, maxWidth: 700, centerY: 400, box: false },
  caption: { fontSize: 80, maxWidth: 700, centerY: 1130, box: false },
} as const;
export type TextStyleName = keyof typeof TEXT_STYLES;

/** Measured on Inter Bold uppercase: average advance ≈ 0.5 × font size. Slightly padded. */
const CHAR_WIDTH = 0.53;
const LINE_HEIGHT = 1.18;
const BOX_PAD = 18;

/** Greedy word wrap to a pixel width; long single words are kept whole. */
export function wrapText(text: string, fontSize: number, maxWidth: number): string[] {
  const maxChars = Math.max(4, Math.floor(maxWidth / (fontSize * CHAR_WIDTH)));
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (!line) line = word;
    else if ((line + " " + word).length <= maxChars) line += " " + word;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

/** Estimated bounding box of centred text (including any background box). */
export function textBox(lines: string[], fontSize: number, centerX: number, centerY: number, box: boolean): Rect {
  const longest = Math.max(0, ...lines.map((l) => l.length));
  const pad = box ? BOX_PAD : fontSize * 0.08;
  const w = longest * fontSize * CHAR_WIDTH + pad * 2;
  const h = lines.length * fontSize * LINE_HEIGHT + pad * 2;
  return { x: Math.round(centerX - w / 2), y: Math.round(centerY - h / 2), w: Math.round(w), h: Math.round(h) };
}

export function layoutText(text: string, style: TextStyleName, centerY?: number): { lines: string[]; box: Rect; fontSize: number } {
  const s = TEXT_STYLES[style];
  const cy = centerY ?? s.centerY;
  let fontSize: number = s.fontSize;
  let lines = wrapText(text, fontSize, s.maxWidth);
  let box = textBox(lines, fontSize, CANVAS.width / 2, cy, s.box);
  // Shrink long text (or a single long word) instead of letting it spill outside the safe zone.
  while ((lines.length > 3 || !contains(SAFE_UNION, box)) && fontSize > 36) {
    fontSize -= 4;
    lines = wrapText(text, fontSize, s.maxWidth);
    box = textBox(lines, fontSize, CANVAS.width / 2, cy, s.box);
  }
  return { lines, fontSize, box };
}
