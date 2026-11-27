import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { loadConfig, type Config } from "../src/config.js";
import type { HttpClient } from "../src/core/http.js";
import { Workspace } from "../src/core/store.js";
import { ProductRecordSchema, type ProductRecord } from "../src/ingest/types.js";
import type { Ctx } from "../src/pipeline/stages.js";

export function fixtureProduct(overrides: Partial<ProductRecord> = {}): ProductRecord {
  return ProductRecordSchema.parse({
    url: "https://shop.example.com/products/glow-serum",
    source: "json-ld",
    fetchedAt: new Date().toISOString(),
    name: "Glow Serum – 30ml",
    brand: "Lumen Lab",
    description:
      "A lightweight vitamin C serum that brightens dull skin in two weeks. It is fragrance-free and made for sensitive skin, and it absorbs in seconds without a sticky finish.",
    benefits: ["Brightens dull skin in two weeks", "Fragrance-free and safe for sensitive skin", "Absorbs in seconds with no sticky feel"],
    price: 29,
    compareAtPrice: 39,
    currency: "USD",
    inStock: true,
    images: ["https://cdn.example.com/1.jpg", "https://cdn.example.com/2.jpg", "https://cdn.example.com/3.jpg"],
    specs: { Size: "30 ml", Type: "Serum" },
    rating: { value: 4.7, count: 312 },
    reviews: [
      { author: "Ann", rating: 5, body: "My skin looks brighter and it never stings." },
      { author: "Bo", rating: 5, body: "No irritation at all, even on my sensitive skin." },
      { author: "Cy", rating: 4, body: "Absorbs fast and layers well under sunscreen." },
    ],
    claims: { allowed: [], forbidden: ["anti-aging"] },
    merchandising: { category: "vitamin c serum", alternative: "drugstore serums" },
    quality: { score: 100, ready: true, issues: [] },
    ...overrides,
  });
}

export async function tempCtx(env: Record<string, string> = {}): Promise<Ctx & { config: Config }> {
  const dir = await mkdtemp(path.join(tmpdir(), "vvs-test-"));
  const config = loadConfig({ VVS_DATA_DIR: dir, VVS_LLM: "template", VVS_TTS: "flite", VVS_BROLL: "none", VVS_MUSIC_DIR: path.join(dir, "no-music"), ...env });
  return { ws: new Workspace(dir), config, log: () => {} };
}

export interface RecordedCall {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

/** A fake fetch: routes are matched in order by substring or regex; each returns JSON or a Response. */
export function fakeHttp(routes: [string | RegExp, (call: RecordedCall) => unknown][]): HttpClient & { calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const fn = (async (url: string, init?: RequestInit) => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => (headers[k] = v));
    const call: RecordedCall = { url, method: init?.method ?? "GET", headers, body: init?.body };
    calls.push(call);
    const route = routes.find(([m]) => (typeof m === "string" ? url.includes(m) : m.test(url)));
    if (!route) return new Response(JSON.stringify({ error: `no fake route for ${url}` }), { status: 404 });
    const out = route[1](call);
    if (out instanceof Response) return out;
    return new Response(JSON.stringify(out), { status: 200, headers: { "content-type": "application/json" } });
  }) as HttpClient & { calls: RecordedCall[] };
  fn.calls = calls;
  return fn;
}
