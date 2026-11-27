import type { CaptionPage } from "../assets/captions.js";
import { paginate } from "../assets/captions.js";
import type { SpeechClip } from "../assets/tts.js";
import type { Motion, Script, Visual } from "../script/schema.js";
import { CANVAS, layoutText, type Rect, type TextStyleName } from "./layout.js";

export interface Scene {
  start: number;
  duration: number;
  kind: "image" | "video";
  /** Relative to the batch directory. */
  file: string;
  motion: Motion;
}

export interface Overlay {
  start: number;
  end: number;
  text: string;
  lines: string[];
  fontSize: number;
  style: TextStyleName;
  centerY: number;
  box: Rect;
}

export interface VoiceTrack {
  /** Relative to the batch directory. */
  file: string;
  start: number;
  duration: number;
}

/**
 * Renderer-independent description of one video. The FFmpeg and Remotion
 * renderers both consume this, so templates stay consistent across them.
 */
export interface RenderSpec {
  version: 1;
  width: number;
  height: number;
  fps: number;
  duration: number;
  scenes: Scene[];
  voice: VoiceTrack[];
  /** Relative to the batch directory (the track is copied into the batch's assets). */
  music: { file: string; volume: number } | null;
  captions: CaptionPage[];
  overlays: Overlay[];
  disclosure: { aiVoice: boolean; realisticAiVoice: boolean; aiVideo: boolean };
  meta: { batchId: string; creativeId: string; conceptId: string; hookIndex: number };
}

export interface SpokenSegment {
  role: "hook" | "cta" | Script["body"][number]["role"];
  text: string;
  onScreenText: string | null;
  visual: Visual;
  clip: SpeechClip;
  /** Clip path relative to the batch directory. */
  clipFile: string;
}

export interface SpecInputs {
  script: Script;
  hookIndex: number;
  segments: SpokenSegment[];
  batchId: string;
  creativeId: string;
  /** Per image index: composed frame + card frame (relative to batch dir). */
  frames: Map<number, { frame: string; card: string }>;
  /** b-roll clip per segment index (relative to batch dir), when generated. */
  broll: Map<number, string>;
  music: string | undefined;
  priceText: string | undefined;
}

const GAP = 0.12;
const LEAD_IN = 0.05;
const END_HOLD = 0.9;
const MAX_SHOT = 3.0;
const MOTION_ALTERNATES: Record<Motion, Motion> = {
  punch_in: "zoom_in",
  zoom_in: "pan_right",
  zoom_out: "pan_left",
  pan_left: "zoom_in",
  pan_right: "zoom_out",
  static: "zoom_in",
};

export function buildRenderSpec(input: SpecInputs): RenderSpec {
  const { segments, frames } = input;
  const imageIndexes = [...frames.keys()].sort((a, b) => a - b);
  const frameFor = (idx: number, card: boolean) => {
    const f = frames.get(idx) ?? frames.get(imageIndexes[0]!);
    if (!f) throw new Error("No frames available");
    return card ? f.card : f.frame;
  };
  const nextImage = (idx: number) => imageIndexes[(imageIndexes.indexOf(idx) + 1) % imageIndexes.length] ?? idx;

  const scenes: Scene[] = [];
  const voice: VoiceTrack[] = [];
  const overlays: Overlay[] = [];
  const words: { word: string; start: number; end: number }[] = [];
  let t = 0;

  segments.forEach((seg, i) => {
    const isLast = i === segments.length - 1;
    const voiceStart = t + (i === 0 ? LEAD_IN : 0);
    const segDuration = (i === 0 ? LEAD_IN : 0) + seg.clip.duration + (isLast ? END_HOLD : GAP);
    voice.push({ file: seg.clipFile, start: round(voiceStart), duration: round(seg.clip.duration) });
    for (const w of seg.clip.words) words.push({ word: w.word, start: round(voiceStart + w.start), end: round(voiceStart + w.end) });

    // Visuals: b-roll clip, or the photo with a camera move. Long beats are split
    // into shots of at most MAX_SHOT seconds on the next image to keep pacing up.
    const broll = input.broll.get(i);
    if (broll) {
      scenes.push({ start: round(t), duration: round(segDuration), kind: "video", file: broll, motion: "static" });
    } else {
      const card = seg.visual.kind === "card";
      const shots = card ? 1 : Math.max(1, Math.ceil(segDuration / MAX_SHOT));
      let idx = frames.has(seg.visual.imageIndex) ? seg.visual.imageIndex : imageIndexes[0]!;
      let motion = seg.visual.motion;
      for (let s = 0; s < shots; s++) {
        const start = t + (segDuration / shots) * s;
        scenes.push({ start: round(start), duration: round(segDuration / shots), kind: "image", file: frameFor(idx, card), motion });
        idx = nextImage(idx);
        motion = MOTION_ALTERNATES[motion];
      }
    }

    const style: TextStyleName | undefined =
      seg.role === "hook" ? "hook" : seg.role === "cta" ? "cta" : seg.onScreenText ? (seg.visual.kind === "card" ? "card" : "beat") : undefined;
    if (style && seg.onScreenText) {
      const { lines, fontSize, box } = layoutText(seg.onScreenText, style);
      const end = seg.role === "hook" ? Math.max(t + segDuration, 1.6) : t + segDuration;
      overlays.push({ start: round(t), end: round(end), text: seg.onScreenText, lines, fontSize, style, centerY: box.y + box.h / 2, box });
    }
    if (seg.role === "cta" && input.priceText) {
      const { lines, fontSize, box } = layoutText(input.priceText, "price");
      overlays.push({ start: round(t), end: round(t + segDuration), text: input.priceText, lines, fontSize, style: "price", centerY: box.y + box.h / 2, box });
    }
    t += segDuration;
  });

  // Keep the last scene flush with the end so no frame is dropped by rounding.
  const duration = round(t);
  const last = scenes[scenes.length - 1];
  if (last) last.duration = round(duration - last.start);

  return {
    version: 1,
    width: CANVAS.width,
    height: CANVAS.height,
    fps: CANVAS.fps,
    duration,
    scenes,
    voice,
    music: input.music ? { file: input.music, volume: 0.22 } : null,
    captions: paginate(words),
    overlays,
    disclosure: {
      aiVoice: true,
      realisticAiVoice: segments.some((s) => s.clip.realistic),
      aiVideo: input.broll.size > 0,
    },
    meta: {
      batchId: input.batchId,
      creativeId: input.creativeId,
      conceptId: input.script.conceptId,
      hookIndex: input.hookIndex,
    },
  };
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}
