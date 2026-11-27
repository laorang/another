import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { PRICES, type Config } from "../config.js";
import { ffmpeg, mediaDuration, run } from "../core/exec.js";
import { defaultHttp, requestJson, type HttpClient } from "../core/http.js";
import { estimateWordTimings, type WordTiming } from "./captions.js";

export interface SpeechClip {
  /** WAV, 48 kHz mono. */
  path: string;
  duration: number;
  words: WordTiming[];
  provider: string;
  costUsd: number;
  /** A voice that could pass for a real human (affects AI-disclosure labels). */
  realistic: boolean;
}

export interface TtsProvider {
  readonly name: string;
  synthesize(text: string, voice: string, outPath: string): Promise<SpeechClip>;
}

/** Make text friendlier to read aloud: symbols spoken as words, quotes dropped. */
export function speakable(text: string): string {
  return text
    .replace(/[“”"]/g, "")
    .replace(/(\d)\s?%/g, "$1 percent")
    .replace(/★/g, " stars ")
    .replace(/&/g, " and ")
    .replace(/→/g, " to ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Find where speech starts and ends inside a clip (ignores leading/trailing silence). */
export async function speechBounds(file: string, duration: number): Promise<[number, number]> {
  const { stderr } = await run("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "silencedetect=n=-40dB:d=0.08", "-f", "null", "-"], {
    timeoutMs: 60_000,
  });
  let start = 0;
  let end = duration;
  const starts = [...stderr.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Number(m[1]));
  const ends = [...stderr.matchAll(/silence_end: ([\d.]+)/g)].map((m) => Number(m[1]));
  if (starts[0] != null && starts[0] <= 0.02 && ends[0] != null) start = ends[0];
  const lastStart = starts[starts.length - 1];
  if (lastStart != null && lastStart > start && (ends.length < starts.length || duration - lastStart < 0.6)) end = lastStart;
  return [Math.max(0, start), Math.max(start + 0.1, end)];
}

/**
 * Offline voice via ffmpeg's built-in flite synthesiser. Robotic, but it needs
 * no account or network, so the whole pipeline can run anywhere. Word timings
 * are estimated across the detected speech span.
 */
export class FliteTts implements TtsProvider {
  readonly name = "flite";
  constructor(private readonly tempo = 1.12) {}

  async synthesize(text: string, voice: string, outPath: string): Promise<SpeechClip> {
    const dir = path.dirname(outPath);
    await mkdir(dir, { recursive: true });
    const base = path.basename(outPath, ".wav");
    const textFile = `${base}.txt`;
    await writeFile(path.join(dir, textFile), speakable(text));
    const safeVoice = /^[a-z0-9]+$/.test(voice) ? voice : "slt";
    await ffmpeg(
      ["-f", "lavfi", "-i", `flite=textfile=${textFile}:voice=${safeVoice}`, "-af", `atempo=${this.tempo},aresample=48000`, "-ac", "1", `${base}.wav`],
      { cwd: dir, timeoutMs: 120_000 },
    );
    const duration = await mediaDuration(outPath);
    const [s, e] = await speechBounds(outPath, duration);
    return { path: outPath, duration, words: estimateWordTimings(text, s, e), provider: this.name, costUsd: 0, realistic: false };
  }
}

interface Alignment {
  characters: string[];
  character_start_times_seconds: number[];
  character_end_times_seconds: number[];
}

/** Turn ElevenLabs character-level timings into word timings. */
export function alignmentToWords(al: Alignment): WordTiming[] {
  const words: WordTiming[] = [];
  let word = "";
  let start = 0;
  let end = 0;
  al.characters.forEach((ch, i) => {
    if (/\s/.test(ch)) {
      if (word) words.push({ word, start, end });
      word = "";
      return;
    }
    if (!word) start = al.character_start_times_seconds[i] ?? end;
    word += ch;
    end = al.character_end_times_seconds[i] ?? start;
  });
  if (word) words.push({ word, start, end });
  return words;
}

/**
 * ElevenLabs text-to-speech with character timestamps
 * (POST /v1/text-to-speech/{voice_id}/with-timestamps), so captions line up exactly.
 */
export class ElevenLabsTts implements TtsProvider {
  readonly name = "elevenlabs";
  constructor(
    private readonly apiKey: string,
    private readonly modelId: string,
    private readonly http: HttpClient = defaultHttp,
  ) {}

  async synthesize(text: string, voice: string, outPath: string): Promise<SpeechClip> {
    if (!voice) throw new Error("No ElevenLabs voice id configured (set ELEVENLABS_VOICE_ID or ELEVENLABS_VOICE_FEMALE/MALE).");
    const spoken = speakable(text);
    const res = await requestJson<{ audio_base64: string; alignment?: Alignment; normalized_alignment?: Alignment }>(
      this.http,
      `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}/with-timestamps?output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: { "xi-api-key": this.apiKey, "content-type": "application/json" },
        body: JSON.stringify({ text: spoken, model_id: this.modelId }),
      },
    );
    const dir = path.dirname(outPath);
    await mkdir(dir, { recursive: true });
    const mp3 = outPath.replace(/\.wav$/, ".mp3");
    await writeFile(mp3, Buffer.from(res.audio_base64, "base64"));
    await ffmpeg(["-i", path.basename(mp3), "-ar", "48000", "-ac", "1", path.basename(outPath)], { cwd: dir, timeoutMs: 120_000 });
    const duration = await mediaDuration(outPath);
    const alignment = res.alignment ?? res.normalized_alignment;
    const words = alignment ? alignmentToWords(alignment) : estimateWordTimings(spoken, 0, duration);
    return {
      path: outPath,
      duration,
      words,
      provider: this.name,
      costUsd: (spoken.length / 1000) * PRICES.elevenlabsPer1kChars,
      realistic: true,
    };
  }
}

export function createTts(config: Config, http?: HttpClient): TtsProvider {
  if (config.tts.provider === "elevenlabs") {
    const key = process.env.ELEVENLABS_API_KEY;
    if (!key) throw new Error("VVS_TTS=elevenlabs but ELEVENLABS_API_KEY is not set");
    return new ElevenLabsTts(key, config.tts.elevenModel, http);
  }
  return new FliteTts(config.tts.fliteTempo);
}
