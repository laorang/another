import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import type { Config } from "../config.js";
import { ffmpeg } from "../core/exec.js";
import type { LlmClient } from "../llm/client.js";
import type { Check } from "./checks.js";

const VisionSchema = z.object({
  productLooksIntact: z.boolean(),
  textReadable: z.boolean(),
  problems: z.array(z.string()),
});

const SYSTEM = `You review frames from a short vertical product ad before it is published.
Report only concrete, visible problems:
- the product looks distorted, melted, duplicated, or its label/text is garbled (common with AI-generated video);
- on-screen text is cut off, misspelled, unreadable, or covered by other text;
- anything that would get an ad rejected (nudity, violence, misleading before/after imagery).
Do not comment on style or taste.`;

/** Sample frames (hook, middle, end) and ask Claude to look for visual defects. */
export async function visionCheck(
  video: string,
  duration: number,
  script: { hookText: string; productName: string },
  llm: LlmClient,
  config: Config,
): Promise<{ check: Check; costUsd: number }> {
  const dir = path.join(path.dirname(video), "qa-frames");
  await mkdir(dir, { recursive: true });
  const times = [0.4, duration * 0.5, Math.max(0, duration - 0.6)];
  const images = [];
  for (const [i, t] of times.entries()) {
    const out = path.join(dir, `f${i}.jpg`);
    await ffmpeg(["-ss", t.toFixed(2), "-i", video, "-frames:v", "1", "-vf", "scale=540:-2", "-q:v", "4", out]);
    images.push({ type: "base64" as const, mediaType: "image/jpeg" as const, data: (await readFile(out)).toString("base64") });
  }
  const { data, costUsd } = await llm.generate({
    schema: VisionSchema,
    system: SYSTEM,
    images,
    prompt: `Frames at ${times.map((t) => t.toFixed(1)).join(", ")} seconds of an ad for "${script.productName}". The hook text should read: "${script.hookText}".`,
    effort: config.llm.qaEffort,
    maxTokens: 4000,
  });
  const ok = data.productLooksIntact && data.textReadable && data.problems.length === 0;
  return {
    check: {
      id: "vision",
      status: !data.productLooksIntact ? "fail" : ok ? "pass" : "warn",
      message: ok ? "no visual defects found" : data.problems.join("; ") || "possible visual defect",
    },
    costUsd,
  };
}
