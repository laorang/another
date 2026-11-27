import { spawn } from "node:child_process";

export class CommandError extends Error {
  constructor(
    message: string,
    readonly command: string,
    readonly code: number | null,
    readonly stderr: string,
  ) {
    super(message);
  }
}

export interface RunResult {
  stdout: string;
  stderr: string;
}

/**
 * Run a binary without a shell (arguments are passed as an array, so file
 * names and text never get interpreted). Rejects on non-zero exit or timeout.
 */
export function run(
  bin: string,
  args: string[],
  opts: { timeoutMs?: number; cwd?: string; input?: string } = {},
): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd: opts.cwd, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => {
      stderr += d;
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000);
    });

    const timer = opts.timeoutMs
      ? setTimeout(() => {
          child.kill("SIGKILL");
          reject(new CommandError(`${bin} timed out after ${opts.timeoutMs} ms`, bin, null, stderr));
        }, opts.timeoutMs)
      : undefined;

    child.on("error", (err) => {
      clearTimeout(timer);
      reject(new CommandError(`${bin} failed to start: ${err.message}`, bin, null, stderr));
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else {
        const tail = stderr.trim().split("\n").slice(-6).join("\n");
        reject(new CommandError(`${bin} exited with code ${code}:\n${tail}`, bin, code, stderr));
      }
    });

    if (opts.input != null) child.stdin.end(opts.input);
    else child.stdin.end();
  });
}

/**
 * Run ffmpeg. Pass `cwd` and use relative file names inside filter graphs:
 * that sidesteps filtergraph escaping of paths entirely.
 */
export const ffmpeg = (args: string[], opts: { timeoutMs?: number; cwd?: string } = {}) =>
  run("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { timeoutMs: opts.timeoutMs ?? 600_000, cwd: opts.cwd });

/** True when a path can be used inside an ffmpeg filter option without escaping. */
export function filterSafePath(p: string): boolean {
  return !/[\\':\[\],;=\s]/.test(p);
}

export async function ffprobeJson(file: string): Promise<any> {
  const { stdout } = await run(
    "ffprobe",
    ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file],
    { timeoutMs: 60_000 },
  );
  return JSON.parse(stdout);
}

export async function mediaDuration(file: string): Promise<number> {
  const info = await ffprobeJson(file);
  const d = Number(info?.format?.duration);
  if (!Number.isFinite(d)) throw new Error(`Could not read duration of ${file}`);
  return d;
}
