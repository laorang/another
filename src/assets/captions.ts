import { CANVAS, TEXT_STYLES, type TextStyleName } from "../render/layout.js";

export interface WordTiming {
  word: string;
  start: number;
  end: number;
}

export interface CaptionPage {
  start: number;
  end: number;
  words: WordTiming[];
}

/**
 * Group words into short caption "pages" (TikTok style: 1–3 words on screen,
 * the spoken word highlighted). Breaks early after sentence punctuation.
 */
export function paginate(words: WordTiming[], opts: { maxWords?: number; maxChars?: number } = {}): CaptionPage[] {
  const maxWords = opts.maxWords ?? 3;
  const maxChars = opts.maxChars ?? 16;
  const pages: CaptionPage[] = [];
  let current: WordTiming[] = [];
  const flush = () => {
    if (current.length) pages.push({ start: current[0]!.start, end: current[current.length - 1]!.end, words: current });
    current = [];
  };
  for (const w of words) {
    const text = [...current.map((c) => c.word), w.word].join(" ");
    if (current.length && (current.length >= maxWords || text.length > maxChars)) flush();
    current.push(w);
    if (/[.!?]$/.test(w.word)) flush();
  }
  flush();
  // Hold each page until the next one starts so captions don't flicker off between words.
  for (let i = 0; i < pages.length - 1; i++) {
    const next = pages[i + 1]!;
    if (next.start - pages[i]!.end < 0.6) pages[i]!.end = next.start;
  }
  return pages;
}

/** Evenly spread words across a clip, weighting long words and pauses after punctuation. */
export function estimateWordTimings(text: string, start: number, end: number): WordTiming[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0 || end <= start) return [];
  const weights = words.map((w) => {
    const letters = w.replace(/[^\p{L}\p{N}]/gu, "").length;
    const pause = /[.!?]$/.test(w) ? 3 : /[,;:]$/.test(w) ? 1.5 : 0;
    return { speak: Math.max(1, letters) + 1, pause };
  });
  const total = weights.reduce((a, w) => a + w.speak + w.pause, 0);
  const unit = (end - start) / total;
  let t = start;
  return words.map((word, i) => {
    const w = weights[i]!;
    const s = t;
    const e = s + w.speak * unit;
    t = e + w.pause * unit;
    return { word, start: round(s), end: round(e) };
  });
}

const round = (n: number) => Math.round(n * 1000) / 1000;

// ---------------------------------------------------------------------------
// ASS subtitle file (used by the FFmpeg renderer via libass)
// ---------------------------------------------------------------------------

export interface AssOverlay {
  start: number;
  end: number;
  lines: string[];
  fontSize: number;
  style: TextStyleName;
  centerY: number;
  /** Fade in over 80 ms (default). Turn off for still images, where only frame 0 exists. */
  fade?: boolean;
}

function assTime(t: number): string {
  const cs = Math.max(0, Math.round(t * 100));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}.${String(cs % 100).padStart(2, "0")}`;
}

/** Escape text for an ASS Dialogue line (braces start override blocks). */
function assText(s: string): string {
  return s.replace(/\\/g, "＼").replace(/\{/g, "(").replace(/\}/g, ")").replace(/\n/g, " ");
}

function bgr(hex: string): string {
  const h = hex.replace("#", "");
  return `${h.slice(4, 6)}${h.slice(2, 4)}${h.slice(0, 2)}`.toUpperCase();
}

/** Style colours are &HAABBGGRR (alpha 00 = opaque). */
function assColor(hex: string, alpha = 0): string {
  return `&H${alpha.toString(16).padStart(2, "0").toUpperCase()}${bgr(hex)}`;
}

/** Inline override colours (\c) are &HBBGGRR&. */
function assInlineColor(hex: string): string {
  return `&H${bgr(hex)}&`;
}

export interface AssTheme {
  font: string;
  textColor: string;
  highlightColor: string;
  boxColor: string;
  boxAlpha: number;
}

export const DEFAULT_THEME: AssTheme = {
  font: "Inter",
  textColor: "#FFFFFF",
  highlightColor: "#FFE14D",
  boxColor: "#000000",
  boxAlpha: 0x50,
};

export function buildAss(captions: CaptionPage[], overlays: AssOverlay[], theme: AssTheme = DEFAULT_THEME): string {
  const white = assColor(theme.textColor);
  const black = assColor("#000000");
  const box = assColor(theme.boxColor, theme.boxAlpha);
  const hi = assInlineColor(theme.highlightColor);
  const base = assInlineColor(theme.textColor);
  // With BorderStyle 3, libass paints the box in OutlineColour.
  const styles = [
    `Style: Caption,${theme.font},${TEXT_STYLES.caption.fontSize},${white},${white},${black},&H64000000,1,0,0,0,100,100,0,0,1,7,0,5,0,0,0,1`,
    `Style: Box,${theme.font},60,${white},${white},${box},&H00000000,1,0,0,0,100,100,0,0,3,18,0,5,0,0,0,1`,
    `Style: Plain,${theme.font},60,${white},${white},${black},&H64000000,1,0,0,0,100,100,0,0,1,6,2,5,0,0,0,1`,
  ];

  const events: string[] = [];
  for (const o of overlays) {
    const styleName = TEXT_STYLES[o.style].box ? "Box" : "Plain";
    const text = o.lines.map(assText).join("\\N");
    events.push(
      `Dialogue: 1,${assTime(o.start)},${assTime(o.end)},${styleName},,0,0,0,,{\\pos(${CANVAS.width / 2},${o.centerY})\\fs${o.fontSize}${o.fade === false ? "" : "\\fad(80,0)"}}${text}`,
    );
  }

  const capY = TEXT_STYLES.caption.centerY;
  for (const page of captions) {
    // One event per word: the full page with the spoken word highlighted.
    page.words.forEach((w, i) => {
      const start = i === 0 ? page.start : w.start;
      const end = i === page.words.length - 1 ? page.end : page.words[i + 1]!.start;
      if (end <= start) return;
      const text = page.words
        .map((x, j) => (j === i ? `{\\c${hi}}${assText(x.word.toUpperCase())}{\\c${base}}` : assText(x.word.toUpperCase())))
        .join(" ");
      events.push(`Dialogue: 0,${assTime(start)},${assTime(end)},Caption,,0,0,0,,{\\pos(${CANVAS.width / 2},${capY})}${text}`);
    });
  }

  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${CANVAS.width}
PlayResY: ${CANVAS.height}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${styles.join("\n")}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join("\n")}
`;
}
