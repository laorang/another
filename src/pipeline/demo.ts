import { mkdir } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ffmpeg } from "../core/exec.js";
import { ProductRecordSchema, type ProductRecord } from "../ingest/types.js";
import { scoreQuality } from "../ingest/quality.js";
import { saveProduct, type Ctx } from "./stages.js";

/** Draw simple product photos (a serum bottle on coloured backgrounds) with ffmpeg. */
async function drawFixtureImages(dir: string): Promise<string[]> {
  await mkdir(dir, { recursive: true });
  const looks = [
    { bg: "0xF4E1D2", body: "0xE9A23B", cap: "0x2B2B2B", label: "0xFFFFFF", w: 1200, h: 1200 },
    { bg: "0xD9EAF7", body: "0xF0B04C", cap: "0x3A3A3A", label: "0xFFF8EE", w: 1080, h: 1350 },
    { bg: "0xE8F3E1", body: "0xE39A35", cap: "0x222222", label: "0xFFFFFF", w: 1600, h: 1000 },
    { bg: "0xF7E4EC", body: "0xEFA845", cap: "0x2F2F2F", label: "0xFFFDF8", w: 1000, h: 1250 },
  ];
  const files: string[] = [];
  for (const [i, l] of looks.entries()) {
    const file = path.join(dir, `serum-${i}.png`);
    const bw = Math.round(l.w * 0.22);
    const bh = Math.round(l.h * 0.5);
    const bx = Math.round(l.w / 2 - bw / 2);
    const by = Math.round(l.h * 0.32);
    const draw = [
      `drawbox=x=${bx}:y=${by}:w=${bw}:h=${bh}:color=${l.body}:t=fill`,
      `drawbox=x=${bx + bw * 0.3}:y=${by - bh * 0.22}:w=${bw * 0.4}:h=${bh * 0.22}:color=${l.cap}:t=fill`,
      `drawbox=x=${bx + bw * 0.12}:y=${by + bh * 0.35}:w=${bw * 0.76}:h=${bh * 0.3}:color=${l.label}:t=fill`,
      `drawbox=x=${bx + bw * 0.2}:y=${by + bh * 0.45}:w=${bw * 0.6}:h=${bh * 0.04}:color=${l.cap}:t=fill`,
      `drawbox=x=${bx + bw * 0.25}:y=${by + bh * 0.53}:w=${bw * 0.5}:h=${bh * 0.03}:color=${l.body}:t=fill`,
      `drawbox=x=0:y=${by + bh}:w=${l.w}:h=${l.h - by - bh}:color=black@0.06:t=fill`,
    ].join(",");
    await ffmpeg(["-f", "lavfi", "-i", `color=c=${l.bg}:s=${l.w}x${l.h}:d=1`, "-vf", draw, "-frames:v", "1", file]);
    files.push(file);
  }
  return files;
}

export async function createDemoProduct(ctx: Ctx): Promise<string> {
  const images = await drawFixtureImages(path.resolve(ctx.ws.root, "demo-fixtures"));
  const base = {
    url: "https://demo.example.com/products/glow-serum",
    source: "json-ld" as const,
    fetchedAt: new Date().toISOString(),
    name: "Glow Serum",
    brand: "Lumen Lab",
    description:
      "A lightweight vitamin C serum that brightens dull skin in two weeks. It is fragrance-free and made for sensitive skin, and it absorbs in seconds without a sticky finish.",
    benefits: ["Brightens dull skin in two weeks", "Fragrance-free and safe for sensitive skin", "Absorbs in seconds with no sticky feel"],
    price: 29,
    compareAtPrice: 39,
    currency: "USD",
    inStock: true,
    images: images.map((f) => pathToFileURL(f).toString()),
    specs: { Size: "30 ml", Type: "Serum" },
    rating: { value: 4.7, count: 312 },
    reviews: [
      { author: "Ann", rating: 5, body: "My skin looks brighter and it never stings." },
      { author: "Bo", rating: 5, body: "No irritation at all, even on my sensitive skin." },
      { author: "Cy", rating: 4, body: "Absorbs fast and layers well under sunscreen." },
    ],
    claims: { allowed: [], forbidden: ["anti-aging"] },
    merchandising: { category: "vitamin c serum", alternative: "drugstore serums" },
  };
  const record: ProductRecord = ProductRecordSchema.parse({ ...base, quality: scoreQuality(base) });
  return saveProduct(ctx.ws, record);
}
