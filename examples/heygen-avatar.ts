/**
 * Method: hosted AI avatar video (HeyGen API v2). A stock avatar reads your
 * script in a vertical 1080×1920 frame; good for multilingual variants.
 *
 *   HEYGEN_API_KEY=... npx tsx examples/heygen-avatar.ts <avatar_id> <voice_id> "script text"
 *
 * List avatar and voice IDs with GET /v2/avatars and GET /v2/voices.
 * HeyGen's docs show two status endpoints (v1 video_status.get and
 * v2 videos/{id}); this uses v1. Free-plan exports are watermarked/720p.
 * Same rules as examples/avatar-presenter.ts: no first-person product claims,
 * label as AI, licensed avatars only.
 */
import { defaultHttp, poll, requestJson } from "../src/core/http.js";

export async function heygenVideo(apiKey: string, avatarId: string, voiceId: string, script: string): Promise<string> {
  const headers = { "X-Api-Key": apiKey, "content-type": "application/json" };
  const created = await requestJson<{ data: { video_id: string } }>(defaultHttp, "https://api.heygen.com/v2/video/generate", {
    method: "POST",
    headers,
    body: JSON.stringify({
      video_inputs: [
        {
          character: { type: "avatar", avatar_id: avatarId, avatar_style: "normal" },
          voice: { type: "text", input_text: script, voice_id: voiceId },
        },
      ],
      dimension: { width: 1080, height: 1920 },
    }),
  });
  const id = created.data.video_id;
  return poll(
    async () => {
      const s = await requestJson<{ data: { status: string; video_url?: string; error?: unknown } }>(
        defaultHttp,
        `https://api.heygen.com/v1/video_status.get?video_id=${encodeURIComponent(id)}`,
        { headers },
      );
      if (s.data.status === "completed" && s.data.video_url) return s.data.video_url;
      if (s.data.status === "failed") throw new Error(`HeyGen failed: ${JSON.stringify(s.data.error)}`);
      return undefined;
    },
    { intervalMs: 10_000, timeoutMs: 30 * 60_000, what: "HeyGen video" },
  );
}

if (process.argv[1]?.endsWith("heygen-avatar.ts")) {
  const [avatarId, voiceId, script] = process.argv.slice(2);
  if (!avatarId || !voiceId || !script || !process.env.HEYGEN_API_KEY) {
    console.error('Usage: HEYGEN_API_KEY=... npx tsx examples/heygen-avatar.ts <avatar_id> <voice_id> "script"');
    process.exit(2);
  }
  console.log(await heygenVideo(process.env.HEYGEN_API_KEY, avatarId, voiceId, script));
}
