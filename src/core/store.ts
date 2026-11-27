import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import type { z } from "zod";

/**
 * Everything the pipeline produces lives under one data directory as plain
 * JSON and media files, so any step can be inspected, edited by hand, or re-run:
 *
 *   products/<productId>.json
 *   batches/<batchId>/batch.json            angles + concept matrix
 *   batches/<batchId>/assets/...            shared images, frames, b-roll
 *   batches/<batchId>/creatives/<id>/       script, audio, render spec, video,
 *                                           qa.json, review.json, publish.json
 *   metrics/snapshots/<time>-<platform>.json
 *   learning/<briefId>.json
 */
export class Workspace {
  constructor(readonly root: string) {}

  productPath(productId: string) {
    return path.join(this.root, "products", `${productId}.json`);
  }
  batchDir(batchId: string) {
    return path.join(this.root, "batches", batchId);
  }
  batchFile(batchId: string) {
    return path.join(this.batchDir(batchId), "batch.json");
  }
  assetsDir(batchId: string) {
    return path.join(this.batchDir(batchId), "assets");
  }
  creativesDir(batchId: string) {
    return path.join(this.batchDir(batchId), "creatives");
  }
  creativeDir(batchId: string, creativeId: string) {
    return path.join(this.creativesDir(batchId), creativeId);
  }
  metricsDir() {
    return path.join(this.root, "metrics", "snapshots");
  }
  learningDir() {
    return path.join(this.root, "learning");
  }

  async listBatches(): Promise<string[]> {
    return listDirs(path.join(this.root, "batches"));
  }
  async listCreatives(batchId: string): Promise<string[]> {
    return listDirs(this.creativesDir(batchId));
  }
}

async function listDirs(dir: string): Promise<string[]> {
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  return entries.filter((e) => e.isDirectory()).map((e) => e.name).sort();
}

export async function readJson<T>(file: string, schema?: z.ZodType<T>): Promise<T> {
  const data = JSON.parse(await readFile(file, "utf8"));
  return schema ? schema.parse(data) : (data as T);
}

export async function readJsonIfExists<T>(file: string, schema?: z.ZodType<T>): Promise<T | undefined> {
  return existsSync(file) ? readJson(file, schema) : undefined;
}

/** Write atomically (temp file + rename) so a crash never leaves half a JSON file. */
export async function writeJson(file: string, data: unknown): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(data, null, 2) + "\n");
  await rename(tmp, file);
}

export function slugify(s: string, max = 60): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, max)
    .replace(/-$/, "");
}

export function shortHash(...parts: string[]): string {
  return createHash("sha256").update(parts.join("\u0000")).digest("hex").slice(0, 10);
}

/** Tag embedded in ad names so metrics can be joined back to creatives. */
export function creativeTag(batchId: string, creativeId: string): string {
  return `[vvs:${batchId}:${creativeId}]`;
}

export function parseCreativeTag(name: string | undefined): { batchId: string; creativeId: string } | undefined {
  const m = name?.match(/\[vvs:([^:\]]+):([^\]]+)\]/);
  return m ? { batchId: m[1]!, creativeId: m[2]! } : undefined;
}

/** Deterministic pseudo-random generator (mulberry32) so batches are reproducible. */
export function seededRandom(seed: string): () => number {
  let a = parseInt(shortHash(seed).slice(0, 8), 16) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
