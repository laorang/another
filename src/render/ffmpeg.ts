import { existsSync } from "node:fs";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildAss } from "../assets/captions.js";
import { ffmpeg, filterSafePath } from "../core/exec.js";
import type { Motion } from "../script/schema.js";
import type { RenderSpec, Scene } from "./spec.js";

export interface RenderOptions {
  /** Directory all relative paths in the spec resolve against. */
  batchDir: string;
  /** Output file (absolute). */
  outFile: string;
  fontDir?: string;
  fontFamily?: string;
  loudnessLufs?: number;
  keepWork?: boolean;
}

export interface Renderer {
  readonly name: string;
  render(spec: RenderSpec, opts: RenderOptions): Promise<void>;
}

/** zoompan expressions; `on` is the output frame number, N the frame count. */
export function motionExpr(motion: Motion, frames: number): { z: string; x: string; y: string } {
  const N = Math.max(1, frames);
  const cx = "iw/2-(iw/zoom/2)";
  const cy = "ih/2-(ih/zoom/2)";
  switch (motion) {
    case "punch_in": // starts tight and snaps out: motion on the very first frame
      return { z: `if(lt(on,6),1.25-0.25*on/6,1+0.06*(on-6)/${N})`, x: cx, y: cy };
    case "zoom_in":
      return { z: `1+0.10*on/${N}`, x: cx, y: cy };
    case "zoom_out":
      return { z: `1.10-0.10*on/${N}`, x: cx, y: cy };
    case "pan_left":
      return { z: "1.12", x: `(iw-iw/zoom)*(1-on/${N})`, y: cy };
    case "pan_right":
      return { z: "1.12", x: `(iw-iw/zoom)*on/${N}`, y: cy };
    case "static":
      return { z: `1+0.02*on/${N}`, x: cx, y: cy };
  }
}

const SEGMENT_ENCODE = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "16", "-pix_fmt", "yuv420p", "-an"];

async function renderScene(scene: Scene, index: number, spec: RenderSpec, batchDir: string, workDir: string): Promise<string> {
  const out = path.join(workDir, `s${String(index).padStart(3, "0")}.mp4`);
  const frames = Math.max(1, Math.round(scene.duration * spec.fps));
  const src = path.resolve(batchDir, scene.file);
  const { width: W, height: H, fps } = spec;

  if (scene.kind === "image") {
    const m = motionExpr(scene.motion, frames);
    await ffmpeg([
      "-loop", "1", "-framerate", String(fps), "-i", src,
      "-vf", `zoompan=z='${m.z}':x='${m.x}':y='${m.y}':d=1:s=${W}x${H}:fps=${fps},format=yuv420p`,
      "-frames:v", String(frames), "-r", String(fps), ...SEGMENT_ENCODE, out,
    ]);
  } else {
    // Any aspect ratio: fit the clip over a blurred copy of itself.
    await ffmpeg([
      "-stream_loop", "-1", "-i", src,
      "-filter_complex",
      `[0:v]fps=${fps},split[a][b];` +
        `[a]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},gblur=sigma=30,eq=brightness=-0.12[bg];` +
        `[b]scale=1000:1150:force_original_aspect_ratio=decrease[fg];` +
        `[bg][fg]overlay=x=(W-w)/2:y=330+(1150-h)/2,format=yuv420p[v]`,
      "-map", "[v]", "-frames:v", String(frames), "-r", String(fps), ...SEGMENT_ENCODE, out,
    ]);
  }
  return out;
}

/**
 * Renders a RenderSpec with plain FFmpeg: camera moves on stills (zoompan),
 * b-roll clips, word-by-word captions and text overlays (libass), voice +
 * ducked music, loudness-normalised AAC, H.264 1080×1920 with faststart.
 */
export class FfmpegRenderer implements Renderer {
  readonly name = "ffmpeg";

  async render(spec: RenderSpec, opts: RenderOptions): Promise<void> {
    const outDir = path.dirname(opts.outFile);
    const workDir = path.join(outDir, "work");
    await rm(workDir, { recursive: true, force: true });
    await mkdir(workDir, { recursive: true });

    // 1. One encoded segment per scene, then a lossless concat.
    const segments: string[] = [];
    for (const [i, scene] of spec.scenes.entries()) segments.push(await renderScene(scene, i, spec, opts.batchDir, workDir));
    await writeFile(path.join(workDir, "list.txt"), segments.map((s) => `file '${path.basename(s)}'`).join("\n") + "\n");
    await ffmpeg(["-f", "concat", "-safe", "0", "-i", "list.txt", "-c", "copy", "video.mp4"], { cwd: workDir });

    // 2. Captions + overlays as one ASS file, burned in by libass.
    await writeFile(
      path.join(workDir, "captions.ass"),
      buildAss(
        spec.captions,
        spec.overlays.map((o) => ({ start: o.start, end: o.end, lines: o.lines, fontSize: o.fontSize, style: o.style, centerY: o.centerY })),
        { font: opts.fontFamily ?? "Inter", textColor: "#FFFFFF", highlightColor: "#FFE14D", boxColor: "#000000", boxAlpha: 0x50 },
      ),
    );
    let subtitles = "subtitles=captions.ass";
    if (opts.fontDir && existsSync(opts.fontDir)) {
      const rel = path.relative(workDir, path.resolve(opts.fontDir));
      if (filterSafePath(rel)) subtitles += `:fontsdir=${rel}`;
    }

    // 3. Audio: voice clips placed on the timeline, optional ducked music, loudness normalised.
    const inputs = ["-i", "video.mp4"];
    const filters: string[] = [];
    const voiceLabels: string[] = [];
    spec.voice.forEach((v, i) => {
      inputs.push("-i", path.resolve(opts.batchDir, v.file));
      const delay = Math.round(v.start * 1000);
      filters.push(`[${i + 1}:a]aresample=48000,adelay=${delay}:all=1[v${i}]`);
      voiceLabels.push(`[v${i}]`);
    });
    filters.push(`${voiceLabels.join("")}amix=inputs=${voiceLabels.length}:normalize=0:dropout_transition=0,apad=whole_dur=${spec.duration}[voice]`);

    let mixLabel = "[voice]";
    if (spec.music) {
      const musicIndex = spec.voice.length + 1;
      inputs.push("-stream_loop", "-1", "-i", path.resolve(opts.batchDir, spec.music.file));
      const fadeStart = Math.max(0, spec.duration - 1.2).toFixed(2);
      filters.push(`[voice]asplit=2[voicemix][voicekey]`);
      filters.push(`[${musicIndex}:a]aresample=48000,volume=${spec.music.volume},afade=t=out:st=${fadeStart}:d=1.2[music]`);
      filters.push(`[music][voicekey]sidechaincompress=threshold=0.02:ratio=8:attack=15:release=350[ducked]`);
      filters.push(`[voicemix][ducked]amix=inputs=2:normalize=0:duration=first[mix]`);
      mixLabel = "[mix]";
    }
    const lufs = opts.loudnessLufs ?? -14;
    filters.push(`${mixLabel}loudnorm=I=${lufs}:TP=-1.5:LRA=11,aresample=48000[aout]`);
    filters.push(`[0:v]${subtitles},format=yuv420p[vout]`);

    await ffmpeg(
      [
        ...inputs,
        "-filter_complex", filters.join(";"),
        "-map", "[vout]", "-map", "[aout]",
        "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-profile:v", "high", "-pix_fmt", "yuv420p", "-r", String(spec.fps),
        "-c:a", "aac", "-b:a", "192k", "-ar", "48000",
        "-t", spec.duration.toFixed(3),
        "-movflags", "+faststart",
        opts.outFile,
      ],
      { cwd: workDir },
    );

    if (!opts.keepWork) await rm(workDir, { recursive: true, force: true });
  }
}

/** A cover frame for review pages and ad thumbnails. */
export async function extractThumbnail(video: string, out: string, at = 0.6): Promise<void> {
  await ffmpeg(["-ss", String(at), "-i", video, "-frames:v", "1", "-q:v", "3", out]);
}
