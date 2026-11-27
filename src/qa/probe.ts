import { stat } from "node:fs/promises";
import { ffprobeJson, run } from "../core/exec.js";

export interface MediaInfo {
  width: number;
  height: number;
  fps: number;
  duration: number;
  videoCodec: string;
  pixelFormat: string;
  audioCodec: string | null;
  sampleRate: number | null;
  sizeBytes: number;
  /** Integrated loudness (LUFS) and true peak (dBTP), when audio exists. */
  loudness: number | null;
  truePeak: number | null;
  /** Spans of near-black video longer than 0.5 s. */
  blackSpans: [number, number][];
  /** Spans of silence longer than 1.5 s. */
  silentSpans: [number, number][];
}

function parseRate(r: string | undefined): number {
  if (!r) return 0;
  const [a, b] = r.split("/").map(Number);
  return b ? a! / b : Number(a) || 0;
}

export async function probeMedia(file: string): Promise<MediaInfo> {
  const info = await ffprobeJson(file);
  const v = info.streams.find((s: any) => s.codec_type === "video") ?? {};
  const a = info.streams.find((s: any) => s.codec_type === "audio");
  const duration = Number(info.format?.duration) || 0;

  const { stderr } = await run(
    "ffmpeg",
    [
      "-hide_banner", "-nostats", "-i", file,
      "-filter_complex", "[0:v]blackdetect=d=0.5:pix_th=0.08[vo];" + (a ? "[0:a]ebur128=peak=true,silencedetect=n=-45dB:d=1.5[ao]" : ""),
      "-map", "[vo]", ...(a ? ["-map", "[ao]"] : []),
      "-f", "null", "-",
    ],
    { timeoutMs: 300_000 },
  );

  const summary = stderr.slice(stderr.lastIndexOf("Summary:"));
  const loud = summary.match(/I:\s+(-?[\d.]+) LUFS/);
  const peak = summary.match(/Peak:\s+(-?[\d.]+|-inf) dBFS/);
  const blackSpans = [...stderr.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])] as [number, number]);
  const silenceStarts = [...stderr.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1]));
  const silenceEnds = [...stderr.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  const silentSpans = silenceStarts.map((s, i) => [s, silenceEnds[i] ?? duration] as [number, number]);

  return {
    width: Number(v.width) || 0,
    height: Number(v.height) || 0,
    fps: parseRate(v.avg_frame_rate ?? v.r_frame_rate),
    duration,
    videoCodec: v.codec_name ?? "",
    pixelFormat: v.pix_fmt ?? "",
    audioCodec: a?.codec_name ?? null,
    sampleRate: a ? Number(a.sample_rate) : null,
    sizeBytes: (await stat(file)).size,
    loudness: loud ? Number(loud[1]) : null,
    truePeak: peak && peak[1] !== "-inf" ? Number(peak[1]) : null,
    blackSpans,
    silentSpans,
  };
}
