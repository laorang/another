import { existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import { shortHash } from "../core/store.js";

const AUDIO = /\.(mp3|wav|m4a|aac|ogg|flac)$/i;

/**
 * Pick a background track from a local folder of tracks you have rights to
 * use in ads (each platform's commercial music library, or licensed stock).
 * Trending consumer audio is generally not cleared for business use.
 * Selection is deterministic per creative so re-renders match.
 */
export async function pickMusic(musicDir: string, key: string): Promise<string | undefined> {
  if (!existsSync(musicDir)) return undefined;
  const tracks = (await readdir(musicDir)).filter((f) => AUDIO.test(f)).sort();
  if (tracks.length === 0) return undefined;
  const i = parseInt(shortHash(key).slice(0, 6), 16) % tracks.length;
  return path.resolve(musicDir, tracks[i]!);
}
