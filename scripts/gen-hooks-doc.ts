/**
 * Generates docs/HOOKS.md from the hook library, so the document and the data
 * the script writer uses can never drift apart. Run: npm run docs:hooks
 */
import { writeFile } from "node:fs/promises";
import { HOOKS, HOOK_RATE_BENCHMARKS, HOOK_RULES } from "../src/hooks/library.js";
import { SOURCES, type SourceKey } from "../src/hooks/sources.js";

const link = (k: SourceKey) => `[${SOURCES[k].title}](${SOURCES[k].url})`;
const refs = (keys: SourceKey[]) => keys.map((k) => `[${k}](#src-${k})`).join(", ");

export function renderHooksDoc(): string {
  const auto = HOOKS.filter((h) => h.automatable);
  const footage = HOOKS.filter((h) => !h.automatable);
  const out: string[] = [];
  out.push(`# Hook library

Generated from \`src/hooks/library.ts\` by \`npm run docs:hooks\`. The script writer uses exactly this data.

**How to read the evidence.** The strongest numbers here come from Motion's 2026 creative benchmark (578,750 ads, about $1.3B spend), which measures *hit rate*: the share of ads in a category that became winners. Most other material is practitioner or vendor reporting. Treat it as a ranked list of things worth testing, not as guarantees, and judge hooks on your own account's data (the learning loop does this).

## Rules every hook follows
`);
  for (const r of HOOK_RULES) out.push(`- **${r.rule}** ${r.why} (${refs(r.sources)})`);

  out.push(`
## Hook-rate benchmarks

${HOOK_RATE_BENCHMARKS.note}

| Platform | Median hook rate (vendor-reported) |
|---|---|
| Meta | ${(HOOK_RATE_BENCHMARKS.medians.meta * 100).toFixed(0)}% |
| TikTok | ${(HOOK_RATE_BENCHMARKS.medians.tiktok * 100).toFixed(0)}% |
| YouTube | ${(HOOK_RATE_BENCHMARKS.medians.youtube * 100).toFixed(0)}% |

Rule of thumb from the same sources: below ${HOOK_RATE_BENCHMARKS.kill * 100}% fix or kill the opening, above ${HOOK_RATE_BENCHMARKS.scale * 100}% it is worth scaling, above ${HOOK_RATE_BENCHMARKS.scaleAggressively * 100}% scale hard. (${refs(HOOK_RATE_BENCHMARKS.sources)})

## Hooks the pipeline can make on its own (${auto.length})

The pipeline only uses a hook when the product data supports it: sale hooks need a real compare-at price, newness needs \`merchandising.isNew\`, deadlines need a real \`offer.endsAt\`, review hooks need real reviews.
`);
  for (const h of auto) {
    out.push(`### ${h.name} \`${h.id}\`

- **Example lines:** ${h.templates.map((t) => `“${t}”`).join(" · ")}
- **On screen:** ${h.onScreen.map((t) => `“${t}”`).join(" · ")}
- **First 1–2 seconds:** ${h.visual} Opener: \`${h.opener}\`.
- **Best for:** awareness ${h.awareness.join(", ")}; formats ${h.formats.join(", ")}${h.requires.length ? `; needs ${h.requires.join(", ")}` : ""}.
- **Evidence:** ${h.evidence} (${refs(h.sources)})${h.caution ? `\n- **Caution:** ${h.caution}` : ""}
`);
  }

  out.push(`## Hooks that need a real person or real footage (${footage.length})

These work very well but a synthetic voice or generated footage would turn them into fake testimonials. Film them with a creator, a founder or real customers.
`);
  for (const h of footage) {
    out.push(`- **${h.name}** (\`${h.id}\`): ${h.templates.map((t) => `“${t}”`).join(" · ")}. ${h.evidence} (${refs(h.sources)})`);
  }

  out.push(`\n## Sources\n`);
  for (const k of Object.keys(SOURCES) as SourceKey[]) out.push(`- <a id="src-${k}"></a>${link(k)} — ${SOURCES[k].kind}`);
  return out.join("\n") + "\n";
}

if (process.argv[1]?.endsWith("gen-hooks-doc.ts")) {
  await writeFile("docs/HOOKS.md", renderHooksDoc());
  console.log("wrote docs/HOOKS.md");
}
