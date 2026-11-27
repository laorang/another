import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { readJsonIfExists } from "../core/store.js";
import { setReview, type PublishLog, type ReviewRecord } from "../publish/index.js";
import type { QaReport } from "../qa/checks.js";
import type { RenderSpec } from "../render/spec.js";
import type { Script } from "../script/schema.js";
import type { CostEntry, Ctx } from "../pipeline/stages.js";

const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const SAFE_ID = /^[A-Za-z0-9._-]+$/;

interface Card {
  batchId: string;
  creativeId: string;
  spec?: RenderSpec;
  script?: Script;
  qa?: QaReport;
  review?: ReviewRecord;
  publish?: PublishLog;
  cost: number;
}

async function loadCards(ctx: Ctx, batchId: string): Promise<Card[]> {
  const cards: Card[] = [];
  for (const creativeId of await ctx.ws.listCreatives(batchId)) {
    const dir = ctx.ws.creativeDir(batchId, creativeId);
    if (!existsSync(path.join(dir, "video.mp4"))) continue;
    const spec = await readJsonIfExists<RenderSpec>(path.join(dir, "render-spec.json"));
    const script = spec ? await readJsonIfExists<Script>(path.join(ctx.ws.batchDir(batchId), "scripts", `${spec.meta.conceptId}.json`)) : undefined;
    const costs = (await readJsonIfExists<CostEntry[]>(path.join(dir, "costs.json"))) ?? [];
    cards.push({
      batchId,
      creativeId,
      spec,
      script,
      qa: await readJsonIfExists<QaReport>(path.join(dir, "qa.json")),
      review: await readJsonIfExists<ReviewRecord>(path.join(dir, "review.json")),
      publish: await readJsonIfExists<PublishLog>(path.join(dir, "publish.json")),
      cost: costs.reduce((a, c) => a + c.usd, 0),
    });
  }
  return cards;
}

function page(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title><style>
:root{--bg:#f6f6f4;--fg:#1d1d1b;--muted:#6b6b66;--card:#fff;--line:#e2e2dc;--pass:#1f7a3a;--warn:#9a6700;--fail:#b42318}
@media (prefers-color-scheme:dark){:root{--bg:#161615;--fg:#ececea;--muted:#a3a39d;--card:#21211f;--line:#34342f;--pass:#56c27a;--warn:#e0a63a;--fail:#f07167}}
body{margin:0;font:15px/1.45 system-ui,sans-serif;background:var(--bg);color:var(--fg)}
main{max-width:1200px;margin:0 auto;padding:16px}a{color:inherit}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:16px}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px}
video{width:100%;aspect-ratio:9/16;background:#000;border-radius:6px}
.pass{color:var(--pass)}.warn{color:var(--warn)}.fail{color:var(--fail)}.muted{color:var(--muted)}
ul{padding-left:18px;margin:6px 0}button{font:inherit;padding:6px 12px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--fg);cursor:pointer}
input{font:inherit;width:100%;box-sizing:border-box;padding:6px;border:1px solid var(--line);border-radius:6px;background:var(--bg);color:var(--fg)}
.row{display:flex;gap:8px;margin-top:8px}details{margin-top:6px}
</style></head><body><main>${body}</main></body></html>`;
}

function cardHtml(c: Card): string {
  const hook = c.script && c.spec ? c.script.hooks[c.spec.meta.hookIndex] : undefined;
  const status = c.qa?.status ?? "unchecked";
  const checks = (c.qa?.checks ?? []).filter((x) => x.status !== "pass");
  const lines = c.script
    ? [hook?.spoken, ...c.script.body.map((b) => b.voiceover), c.script.cta.spoken].filter(Boolean)
    : [];
  const published = Object.values(c.publish ?? {}).map((p) => `${p!.platform}: ${p!.status}`).join(", ");
  return `<div class="card" id="${esc(c.creativeId)}">
<video src="/media/${esc(c.batchId)}/${esc(c.creativeId)}/video.mp4" controls preload="metadata" poster="/media/${esc(c.batchId)}/${esc(c.creativeId)}/thumb.jpg"></video>
<h3 style="margin:8px 0 2px">${esc(c.creativeId)} <span class="${esc(status)}">QA ${esc(status)}</span></h3>
<div class="muted">${esc(c.spec?.duration.toFixed(1))} s · $${c.cost.toFixed(2)} · ${esc(c.review?.status ?? "not reviewed")}${published ? ` · ${esc(published)}` : ""}</div>
<p><b>${esc(hook?.onScreenText)}</b></p>
${checks.length ? `<ul>${checks.map((x) => `<li class="${x.status}">${esc(x.id)}: ${esc(x.message)}</li>`).join("")}</ul>` : ""}
${c.qa?.disclosure.required ? `<p class="warn">AI label required: ${esc(c.qa.disclosure.reasons.join("; "))}</p>` : ""}
<details><summary>Script</summary><ol>${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ol><p class="muted">${esc(c.script?.headline)} — ${esc(c.script?.primaryText)}</p></details>
<form method="post" action="/review"><input type="hidden" name="batch" value="${esc(c.batchId)}"><input type="hidden" name="creative" value="${esc(c.creativeId)}">
<input name="note" placeholder="Note (why rejected, what to change)" value="${esc(c.review?.note)}">
<div class="row"><button name="status" value="approved" ${status === "fail" ? "disabled title='QA failed'" : ""}>Approve</button><button name="status" value="rejected">Reject</button></div></form>
</div>`;
}

async function readBody(req: IncomingMessage): Promise<URLSearchParams> {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > 10_000) throw new Error("body too large");
  }
  return new URLSearchParams(body);
}

function sendFile(req: IncomingMessage, res: ServerResponse, file: string): void {
  const size = statSync(file).size;
  const type = file.endsWith(".mp4") ? "video/mp4" : "image/jpeg";
  const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
  if (range) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    res.writeHead(206, { "Content-Type": type, "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes", "Content-Length": end - start + 1 });
    createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { "Content-Type": type, "Content-Length": size, "Accept-Ranges": "bytes" });
  createReadStream(file).pipe(res);
}

/** A local review page: watch each creative, read its QA results, approve or reject. */
export function startReviewServer(ctx: Ctx, port = 4317, host = "127.0.0.1") {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", `http://${host}`);
      const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);

      if (req.method === "POST" && url.pathname === "/review") {
        const form = await readBody(req);
        const batch = form.get("batch") ?? "";
        const creative = form.get("creative") ?? "";
        const status = form.get("status");
        if (!SAFE_ID.test(batch) || !SAFE_ID.test(creative) || (status !== "approved" && status !== "rejected")) throw new Error("bad review request");
        await setReview(ctx, batch, creative, status, form.get("note") ?? "");
        res.writeHead(303, { Location: `/batch/${encodeURIComponent(batch)}#${encodeURIComponent(creative)}` }).end();
        return;
      }

      if (parts[0] === "media" && parts.length === 4) {
        const [, batch, creative, name] = parts as [string, string, string, string];
        if (![batch, creative].every((p) => SAFE_ID.test(p)) || !["video.mp4", "thumb.jpg"].includes(name)) throw new Error("bad media path");
        const file = path.join(ctx.ws.creativeDir(batch, creative), name);
        if (!existsSync(file)) return void res.writeHead(404).end();
        return sendFile(req, res, file);
      }

      if (parts[0] === "batch" && parts[1] && SAFE_ID.test(parts[1])) {
        const cards = await loadCards(ctx, parts[1]);
        const html = page(`Review ${parts[1]}`, `<p><a href="/">← batches</a></p><h1>${esc(parts[1])}</h1><div class="grid">${cards.map(cardHtml).join("")}</div>`);
        return void res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(html);
      }

      const batches = (await ctx.ws.listBatches()).reverse();
      const items = batches.map((b) => `<li><a href="/batch/${encodeURIComponent(b)}">${esc(b)}</a></li>`).join("");
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page("Video review", `<h1>Batches</h1><ul>${items || "<li>No batches yet.</li>"}</ul>`));
    } catch (err) {
      res.writeHead(400, { "Content-Type": "text/plain" }).end(err instanceof Error ? err.message : "error");
    }
  });
  server.listen(port, host);
  return server;
}
