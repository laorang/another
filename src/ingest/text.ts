import * as cheerio from "cheerio";

export function clean(s: string | undefined | null): string {
  return (s ?? "").replace(/\s+/g, " ").trim();
}

/** Split description HTML into plain text and its bullet points. */
export function parseDescriptionHtml(html: string): { text: string; bullets: string[] } {
  const $ = cheerio.load(`<div id="root">${html}</div>`);
  const bullets = $("#root li")
    .map((_, el) => clean($(el).text()))
    .get()
    .filter((b) => b.length > 0 && b.length <= 200);
  // Give block elements a separator so words do not run together.
  $("#root").find("br, p, li, div, h1, h2, h3, h4").append(" ");
  return { text: clean($("#root").text()), bullets: [...new Set(bullets)] };
}

export function toNumber(v: unknown): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v !== "string") return undefined;
  const n = Number(v.replace(/[^0-9.,-]/g, "").replace(/,(?=\d{3}\b)/g, "").replace(",", "."));
  return Number.isFinite(n) && v.trim() !== "" ? n : undefined;
}

export function absoluteUrl(src: string | undefined, base: string): string | undefined {
  if (!src) return undefined;
  try {
    const u = new URL(src, base);
    return u.protocol === "http:" || u.protocol === "https:" ? u.toString() : undefined;
  } catch {
    return undefined;
  }
}
