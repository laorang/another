import assert from "node:assert/strict";
import { test } from "node:test";
import { extractFromHtml } from "../src/ingest/html.js";
import { ingestProduct, type Fetcher } from "../src/ingest/index.js";
import { scoreQuality } from "../src/ingest/quality.js";
import { extractFromShopifyJson, shopifyJsonUrl } from "../src/ingest/shopify.js";

const PAGE_URL = "https://shop.example.com/products/glow-serum?variant=1";

const richHtml = `<!doctype html><html><head>
<title>Glow Serum – Example</title>
<meta property="og:title" content="Glow Serum">
<meta property="og:image" content="//cdn.example.com/og.jpg">
<meta property="product:price:amount" content="29.00">
<script type="application/ld+json">{ broken json </script>
<script type="application/ld+json">
{"@context":"https://schema.org","@graph":[
 {"@type":"WebSite","name":"Example"},
 {"@type":"Product","name":"Glow Serum","brand":{"@type":"Brand","name":"Example"},
  "description":"A lightweight vitamin C serum that brightens dull skin in two weeks. Suitable for sensitive skin and made without fragrance, alcohol or parabens of any kind.",
  "image":["https://cdn.example.com/1.jpg","/2.jpg",{"@type":"ImageObject","url":"https://cdn.example.com/3.jpg"}],
  "sku":"GS-30",
  "offers":{"@type":"AggregateOffer","offers":[{"@type":"Offer","price":"29.00","priceCurrency":"USD","availability":"https://schema.org/InStock"}]},
  "aggregateRating":{"@type":"AggregateRating","ratingValue":"4.7","reviewCount":"312"},
  "review":[
   {"@type":"Review","author":{"@type":"Person","name":"Ann"},"reviewRating":{"ratingValue":5},"reviewBody":"My skin looks brighter."},
   {"@type":"Review","author":"Bo","reviewBody":"No irritation at all."},
   {"@type":"Review","reviewBody":"Absorbs fast."}]}
]}
</script></head><body><main>
<h1>Glow Serum</h1>
<ul><li><a href="/">Home</a></li>
<li>Brightens dull skin in two weeks</li>
<li>Fragrance-free and safe for sensitive skin</li>
<li>Absorbs in seconds with no sticky feel</li></ul>
</main></body></html>`;

const shopifyJson = {
  product: {
    title: "Glow Serum",
    vendor: "Example",
    product_type: "Skincare",
    body_html: "<p>Short text.</p><ul><li>Brightens skin</li><li>Fragrance-free</li><li>Fast absorbing</li></ul>",
    options: [{ name: "Size", values: ["30ml", "50ml"] }],
    variants: [{ price: "29.00", compare_at_price: "39.00", price_currency: "USD" }],
    images: [{ src: "https://cdn.example.com/1.jpg" }, { src: "https://cdn.example.com/s2.jpg" }],
  },
};

test("extracts a product from JSON-LD inside @graph, skipping broken blocks", () => {
  const p = extractFromHtml(richHtml, PAGE_URL);
  assert.ok(p);
  assert.equal(p.source, "json-ld");
  assert.equal(p.name, "Glow Serum");
  assert.equal(p.brand, "Example");
  assert.equal(p.price, 29);
  assert.equal(p.currency, "USD");
  assert.equal(p.inStock, true);
  assert.deepEqual(p.rating, { value: 4.7, count: 312 });
  assert.equal(p.reviews.length, 3);
  assert.equal(p.reviews[0]?.author, "Ann");
  assert.deepEqual(p.images, [
    "https://cdn.example.com/1.jpg",
    "https://shop.example.com/2.jpg",
    "https://cdn.example.com/3.jpg",
    "https://cdn.example.com/og.jpg",
  ]);
  // Navigation links are not benefits.
  assert.deepEqual(p.benefits, [
    "Brightens dull skin in two weeks",
    "Fragrance-free and safe for sensitive skin",
    "Absorbs in seconds with no sticky feel",
  ]);
});

test("falls back to Open Graph meta when there is no JSON-LD", () => {
  const html = `<html><head><meta property="og:title" content="Plain Mug">
    <meta property="og:description" content="A mug.">
    <meta property="og:image" content="https://x.example/mug.jpg">
    <meta property="product:price:amount" content="1,299.50">
    <meta property="product:price:currency" content="EUR"></head><body></body></html>`;
  const p = extractFromHtml(html, "https://x.example/mug");
  assert.equal(p?.source, "html-meta");
  assert.equal(p?.price, 1299.5);
  assert.equal(p?.currency, "EUR");
});

test("returns undefined for a page with no product data", () => {
  assert.equal(extractFromHtml("<html><body></body></html>", "https://x.example/"), undefined);
});

test("builds the Shopify JSON URL only for product paths", () => {
  assert.equal(shopifyJsonUrl(PAGE_URL), "https://shop.example.com/products/glow-serum.json");
  assert.equal(
    shopifyJsonUrl("https://shop.example.com/collections/all/products/glow-serum/"),
    "https://shop.example.com/collections/all/products/glow-serum.json",
  );
  assert.equal(shopifyJsonUrl("https://shop.example.com/pages/about"), undefined);
});

test("extracts a product from Shopify JSON", () => {
  const p = extractFromShopifyJson(shopifyJson, PAGE_URL);
  assert.ok(p);
  assert.equal(p.price, 29);
  assert.equal(p.compareAtPrice, 39);
  assert.deepEqual(p.benefits, ["Brightens skin", "Fragrance-free", "Fast absorbing"]);
  assert.deepEqual(p.specs, { Type: "Skincare", Size: "30ml, 50ml" });
  assert.equal(p.inStock, undefined);
  assert.equal(extractFromShopifyJson({ errors: "Not Found" }, PAGE_URL), undefined);
});

test("ingestProduct merges Shopify JSON with page reviews and marks a rich page ready", async () => {
  const fetcher: Fetcher = async (url) =>
    url.endsWith(".json")
      ? { ok: true, status: 200, text: JSON.stringify(shopifyJson) }
      : { ok: true, status: 200, text: richHtml };
  const r = await ingestProduct(PAGE_URL + "#reviews", fetcher);
  assert.equal(r.url, PAGE_URL);
  assert.equal(r.source, "shopify-json");
  assert.equal(r.compareAtPrice, 39);
  assert.equal(r.reviews.length, 3);
  assert.equal(r.rating?.value, 4.7);
  assert.equal(r.images.length, 5);
  assert.ok(r.description.startsWith("A lightweight vitamin C serum"));
  assert.equal(r.specs["sku"], "GS-30");
  assert.equal(r.quality.score, 100);
  assert.equal(r.quality.ready, true);
  assert.deepEqual(r.claims, { allowed: [], forbidden: [] });
});

test("ingestProduct uses HTML alone when the Shopify endpoint is missing", async () => {
  const fetcher: Fetcher = async (url) =>
    url.endsWith(".json") ? { ok: false, status: 404, text: "" } : { ok: true, status: 200, text: richHtml };
  const r = await ingestProduct(PAGE_URL, fetcher);
  assert.equal(r.source, "json-ld");
});

test("ingestProduct reports fetch failures and rejects non-http URLs", async () => {
  const down: Fetcher = async () => ({ ok: false, status: 403, text: "" });
  await assert.rejects(ingestProduct("https://x.example/p", down), /HTTP 403/);
  await assert.rejects(ingestProduct("file:///etc/passwd", down), /Unsupported URL protocol/);
});

test("a sparse page is scored not ready, with reasons", () => {
  const q = scoreQuality({
    source: "html-meta",
    name: "Plain Mug",
    description: "A mug.",
    benefits: [],
    price: 12,
    images: ["https://x.example/mug.jpg"],
    specs: {},
    reviews: [],
  });
  assert.equal(q.score, 30);
  assert.equal(q.ready, false);
  assert.ok(q.issues.includes("Fewer than 3 benefit bullet points on the page"));
});

test("an out-of-stock product is never ready", async () => {
  const html = richHtml.replace("schema.org/InStock", "schema.org/OutOfStock");
  const fetcher: Fetcher = async (url) =>
    url.endsWith(".json") ? { ok: false, status: 404, text: "" } : { ok: true, status: 200, text: html };
  const r = await ingestProduct(PAGE_URL, fetcher);
  assert.equal(r.inStock, false);
  assert.equal(r.quality.ready, false);
});
