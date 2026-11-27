import { existsSync } from "node:fs";
import { rename, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ffmpeg } from "../../core/exec.js";
import type { RenderOptions, Renderer } from "../ffmpeg.js";
import type { RenderSpec } from "../spec.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/** Chrome binaries Remotion can drive. Remotion downloads its own if none is given. */
const KNOWN_BROWSERS = [
  "/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell",
];

/**
 * Renders the same RenderSpec with Remotion (React). Slower to start than
 * FFmpeg (bundling + headless Chrome) but easier to extend with rich
 * animation. Remotion is source-available: companies above its size limit
 * need a company licence — check remotion.dev/license before production use.
 */
export class RemotionRenderer implements Renderer {
  readonly name = "remotion";
  private bundles = new Map<string, string>();

  constructor(private readonly browserExecutable?: string) {}

  private browser(): string | undefined {
    return this.browserExecutable ?? KNOWN_BROWSERS.find((p) => existsSync(p));
  }

  private async serveUrl(batchDir: string): Promise<string> {
    const cached = this.bundles.get(batchDir);
    if (cached) return cached;
    const { bundle } = await import("@remotion/bundler");
    const url = await bundle({ entryPoint: path.join(HERE, "Root.tsx"), publicDir: batchDir });
    this.bundles.set(batchDir, url);
    return url;
  }

  async render(spec: RenderSpec, opts: RenderOptions): Promise<void> {
    const { renderMedia, selectComposition } = await import("@remotion/renderer");
    const serveUrl = await this.serveUrl(opts.batchDir);
    const browserExecutable = this.browser();
    const chrome = browserExecutable ? { browserExecutable, chromeMode: "headless-shell" as const } : {};
    const inputProps = { spec };
    const composition = await selectComposition({ serveUrl, id: "ProductAd", inputProps, ...chrome });
    const raw = opts.outFile.replace(/\.mp4$/, ".remotion.mp4");
    await renderMedia({ composition, serveUrl, codec: "h264", outputLocation: raw, inputProps, ...chrome });

    // Same loudness target and container flags as the FFmpeg renderer.
    const lufs = opts.loudnessLufs ?? -14;
    await ffmpeg([
      "-i", raw,
      "-c:v", "copy",
      "-af", `loudnorm=I=${lufs}:TP=-1.5:LRA=11,aresample=48000`,
      "-c:a", "aac", "-b:a", "192k",
      "-movflags", "+faststart",
      opts.outFile + ".tmp.mp4",
    ]);
    await rename(opts.outFile + ".tmp.mp4", opts.outFile);
    await rm(raw, { force: true });
  }
}
