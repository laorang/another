import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ingestProduct } from "./ingest/index.js";

const OUT_DIR = "data/products";

function slugFor(url: string, name: string): string {
  const host = new URL(url).hostname.replace(/^www\./, "");
  const slug = `${host}-${name}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return slug.slice(0, 80);
}

async function main() {
  const urls = process.argv.slice(2);
  if (urls.length === 0) {
    console.error("Usage: npm run ingest -- <product-url> [more-urls...]");
    process.exit(2);
  }

  await mkdir(OUT_DIR, { recursive: true });
  let failed = 0;

  for (const url of urls) {
    try {
      const record = await ingestProduct(url);
      const file = path.join(OUT_DIR, `${slugFor(record.url, record.name)}.json`);
      await writeFile(file, JSON.stringify(record, null, 2) + "\n");

      const price = record.price != null ? `${record.price} ${record.currency ?? ""}`.trim() : "no price";
      console.log(`${record.quality.ready ? "READY    " : "NOT READY"} ${record.quality.score}/100  ${record.name} (${price})`);
      console.log(`  ${record.images.length} images, ${record.benefits.length} benefits, ${record.reviews.length} reviews, via ${record.source}`);
      for (const issue of record.quality.issues) console.log(`  - ${issue}`);
      console.log(`  -> ${file}`);
    } catch (err) {
      failed++;
      // fetch() hides the real reason (DNS, TLS, proxy) in `cause`.
      const cause = err instanceof Error && err.cause instanceof Error ? ` (${err.cause.message})` : "";
      console.error(`FAILED    ${url}: ${err instanceof Error ? err.message : err}${cause}`);
    }
  }
  process.exit(failed ? 1 : 0);
}

main();
