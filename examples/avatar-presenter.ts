/**
 * Method: AI presenter (talking avatar) clip from one image + your voiceover,
 * using Kling AI Avatar v2 on fal (about $0.056/s standard, $0.115/s pro;
 * OmniHuman is an alternative at about $0.14–$0.16/s).
 *
 *   FAL_KEY=... npx tsx examples/avatar-presenter.ts avatar.png voice.wav out.mp4
 *
 * Rules before you use this in an ad (docs/RESEARCH.md):
 * - Use an avatar image you have rights to (a licensed stock avatar or a real
 *   person who consented). Never a lookalike of a real person.
 * - The presenter must not claim to have used the product: an AI person saying
 *   "I tried this" is a fake testimonial (FTC rule, in force since Oct 2024).
 * - Label it as AI-generated on every platform; EU AI Act Article 50 applies.
 * - Not for TikTok Shop Beauty / Personal Care / Health videos showing effects.
 *
 * Field names follow fal's model page for Kling AI Avatar; verify them there,
 * since model inputs change between versions.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { FalClient } from "../src/assets/broll.js";
import { defaultHttp, request } from "../src/core/http.js";

const MIME: Record<string, string> = { ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".wav": "audio/wav", ".mp3": "audio/mpeg" };

async function dataUri(file: string): Promise<string> {
  const mime = MIME[path.extname(file).toLowerCase()];
  if (!mime) throw new Error(`Unsupported file type: ${file}`);
  return `data:${mime};base64,${(await readFile(file)).toString("base64")}`;
}

export async function avatarClip(fal: FalClient, image: string, audio: string, out: string, model = "fal-ai/kling-video/ai-avatar/v2/standard") {
  const res = await fal.run<{ video?: { url?: string } }>(model, {
    image_url: await dataUri(image),
    audio_url: await dataUri(audio),
    prompt: "Natural, friendly delivery to camera, subtle hand movement, vertical framing.",
  });
  if (!res.video?.url) throw new Error("No video returned");
  const video = await request(defaultHttp, res.video.url, { timeoutMs: 300_000 });
  await writeFile(out, Buffer.from(await video.arrayBuffer()));
  return out;
}

if (process.argv[1]?.endsWith("avatar-presenter.ts")) {
  const [image, audio, out = "avatar.mp4"] = process.argv.slice(2);
  if (!image || !audio || !process.env.FAL_KEY) {
    console.error("Usage: FAL_KEY=... npx tsx examples/avatar-presenter.ts avatar.png voice.wav [out.mp4]");
    process.exit(2);
  }
  console.log(await avatarClip(new FalClient(process.env.FAL_KEY), image, audio, out));
}
