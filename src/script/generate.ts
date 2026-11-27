import type { Config } from "../config.js";
import { HOOK_RULES, hookById, type Format, type HookPattern } from "../hooks/library.js";
import { formatPrice, hookVars, renderHook, shortProductName } from "../hooks/select.js";
import type { ProductRecord } from "../ingest/types.js";
import type { LlmClient } from "../llm/client.js";
import { buildFacts, factIdFor, factsAsText, type Fact } from "../strategy/facts.js";
import type { Angle, Batch, Concept } from "../strategy/types.js";
import { checkScript } from "./claims.js";
import { ScriptDraftSchema, type Beat, type HookVariant, type Script, type ScriptDraft, type Visual } from "./schema.js";

export const WORDS_PER_SECOND = 2.6;

export interface ScriptContext {
  product: ProductRecord;
  batch: Batch;
  facts: Fact[];
  syntheticVoice: boolean;
  hooksPerConcept: number;
  maxBroll: number;
}

const FORMAT_GUIDE: Record<Format, string> = {
  problem_solution: "problem → agitate (optional) → solution → proof. Name the pain in the viewer's words, then show the product as the fix.",
  listicle: 'one beat per item ("One: …", "Two: …", "Three: …"); on-screen text is the number plus a 2–4 word label.',
  demo: "2–4 beats that each show one benefit on a different product photo. Show, don't explain.",
  review_montage: "2–3 proof beats quoting real reviews verbatim in “curly quotes”, then the rating if available.",
  offer: "an offer beat stating the real price facts, then 1–2 benefit beats.",
  comparison:
    "contrast what the alternative category typically leaves you with (phrase it as a question or a neutral observation, no claims about competitors) with what the product does, citing facts.",
  deep_dive:
    "a complete buyer's guide that must run over 60 seconds: context (who it's for) → every benefit as its own beat → how to use it or what's in the box (from the specs) → 2 real review quotes → rating → who it is NOT for (honest, from the facts) → CTA. Original and useful on its own, not a stretched ad.",
};

export function systemPrompt(ctx: ScriptContext): string {
  const { product, batch, facts } = ctx;
  const imageCount = product.images.length;
  const notes = batch.imageNotes.length
    ? batch.imageNotes.map((n, i) => `image ${i}: ${n}`).join("\n")
    : `(no notes; image 0 is the main product photo)`;
  const forbidden = product.claims.forbidden.length ? product.claims.forbidden.map((c) => `- ${c}`).join("\n") : "- (none listed)";

  return `You write scripts for short vertical video ads (9:16) that run on TikTok, Instagram Reels, YouTube Shorts and Meta Reels ads, selling one ecommerce product.

How these videos win (follow all of these):
${HOOK_RULES.map((r) => `- ${r.rule}`).join("\n")}

Writing rules:
- Spoken lines are short and conversational: at most 12 words per sentence, one or two sentences per beat, so the video cuts every 2–3 seconds.
- ${
    ctx.syntheticVoice
      ? 'The voiceover is a synthetic narrator. Never write first-person experience ("I tried", "my skin", "I love"). Speak to the viewer ("you") or as the brand ("we").'
      : "The voiceover is recorded by a real person who has used the product."
  }
- Only state what the numbered facts support. List every factual claim in "claims" with the fact IDs it relies on.
- Every number, price, rating, review count and quote must appear in the facts. Quote reviews verbatim inside “curly quotes”.
- Never invent testimonials, comments, deadlines, scarcity, results, rankings, medical effects or guarantees.
- Never use these claims:
${forbidden}

Visual rules:
- imageIndex is between 0 and ${Math.max(0, imageCount - 1)}. The first hook visual uses the clearest product shot.
- kind "product" = the photo with a camera move; "card" = bold text over a blurred product (good for list numbers, prices, quotes); "broll" = an AI image-to-video clip animated from that photo.
- Use "broll" for at most ${ctx.maxBroll} beat(s)${ctx.maxBroll === 0 ? " (b-roll is off: never use it)" : ""}. A brollPrompt describes subtle camera motion and light only ("slow push-in, soft light sweep"); it must never change the product's shape, label or text. brollPrompt is null for other kinds.
- Motions: punch_in (fast zoom, best for the hook), zoom_in, zoom_out, pan_left, pan_right, static. Vary motion between consecutive beats.

Output rules:
- cta: one clear action ("Tap Shop now"); onScreenText at most 4 words.
- headline: at most 40 characters. primaryText: 1–2 sentences for the ad text or post caption.
- hashtags: 3–5, lowercase, without "#".

Product images:
${notes}

Product facts:
${factsAsText(facts)}`;
}

export function conceptPrompt(ctx: ScriptContext, concept: Concept, angle: Angle, hook: HookPattern): string {
  const vars = hookVars(ctx.product, angle);
  const examples = renderHook(hook, vars);
  const words = Math.round(concept.targetSec * WORDS_PER_SECOND);
  return `Concept ${concept.id}
Format: ${concept.format} — ${FORMAT_GUIDE[concept.format]}
Target length: about ${concept.targetSec} seconds, so about ${words} spoken words in total (hook + body + CTA).

Angle: ${angle.name}
- audience: ${angle.audience}
- pain: ${angle.pain ?? "(none — do not invent one)"}
- desired result: ${angle.result}
- awareness level: ${angle.awareness}
- supporting facts: ${angle.factIds.join(", ") || "(see facts)"}

Hook pattern: ${hook.name} (${hook.category})
- first 1–2 seconds must show: ${hook.visual}
- opener motion: ${hook.opener}
- example lines filled with this product's facts (rewrite freely, keep the pattern): ${examples.spoken.map((s) => `"${s}"`).join(" | ")}
- example on-screen text: ${examples.onScreen.map((s) => `"${s}"`).join(" | ")}${hook.caution ? `\n- caution: ${hook.caution}` : ""}

Write exactly ${ctx.hooksPerConcept} hook variant(s). They follow the same pattern but differ in wording and on-screen text so they can be A/B tested on the same body, and each one flows naturally into the first body beat.`;
}

function repairPrompt(draft: ScriptDraft, issues: { message: string }[]): string {
  return `Your previous script had these problems:
${issues.map((i) => `- ${i.message}`).join("\n")}

Previous script (JSON):
${JSON.stringify(draft)}

Return a corrected script that fixes every problem and keeps everything else as close as possible.`;
}

/** Write one concept's script, with one automatic repair round if the claims check fails. */
export async function writeScript(
  ctx: ScriptContext,
  concept: Concept,
  llm: LlmClient | undefined,
  config: Config,
): Promise<Script> {
  const angle = ctx.batch.angles.find((a) => a.id === concept.angleId);
  if (!angle) throw new Error(`Concept ${concept.id} references unknown angle ${concept.angleId}`);
  const hook = hookById(concept.hookId);
  const checkOpts = { syntheticVoice: ctx.syntheticVoice, imageCount: ctx.product.images.length };

  if (!llm) {
    const draft = templateScript(ctx, concept, angle, hook);
    return { ...draft, conceptId: concept.id, source: "template", costUsd: 0, issues: checkScript(draft, ctx.product, ctx.facts, checkOpts) };
  }

  const system = systemPrompt(ctx);
  const first = await llm.generate({
    schema: ScriptDraftSchema,
    system,
    prompt: conceptPrompt(ctx, concept, angle, hook),
    effort: config.llm.scriptEffort,
  });
  let draft = normalizeDraft(first.data, ctx);
  let cost = first.costUsd;
  let issues = checkScript(draft, ctx.product, ctx.facts, checkOpts);

  if (issues.some((i) => i.severity === "fail")) {
    const second = await llm.generate({
      schema: ScriptDraftSchema,
      system,
      prompt: `${conceptPrompt(ctx, concept, angle, hook)}\n\n${repairPrompt(draft, issues)}`,
      effort: config.llm.scriptEffort,
    });
    draft = normalizeDraft(second.data, ctx);
    cost += second.costUsd;
    issues = checkScript(draft, ctx.product, ctx.facts, checkOpts);
  }
  return { ...draft, conceptId: concept.id, source: "claude", costUsd: cost, issues };
}

/** Clamp what the model can get slightly wrong without changing meaning. */
function normalizeDraft(d: ScriptDraft, ctx: ScriptContext): ScriptDraft {
  let broll = 0;
  const fixVisual = (v: Visual): Visual => {
    if (v.kind === "broll" && (broll >= ctx.maxBroll || !v.brollPrompt)) return { ...v, kind: "product", brollPrompt: null };
    if (v.kind === "broll") broll++;
    return v.kind === "broll" ? v : { ...v, brollPrompt: null };
  };
  return {
    ...d,
    hooks: d.hooks.slice(0, ctx.hooksPerConcept).map((h) => ({ ...h, visual: fixVisual(h.visual) })),
    body: d.body.map((b) => ({ ...b, visual: fixVisual(b.visual) })),
    hashtags: d.hashtags.map((h) => h.replace(/^#/, "").toLowerCase().replace(/\s+/g, "")).filter(Boolean).slice(0, 5),
  };
}

// ---------------------------------------------------------------------------
// Offline template writer: deterministic, fact-only, used without an API key.
// ---------------------------------------------------------------------------

const MOTION_CYCLE: Visual["motion"][] = ["zoom_in", "pan_left", "zoom_out", "pan_right"];

function sentence(s: string): string {
  const t = s.trim().replace(/[.!;:,\s]+$/, "");
  return t ? t[0]!.toUpperCase() + t.slice(1) + "." : t;
}

export function templateScript(ctx: ScriptContext, concept: Concept, angle: Angle, hook: HookPattern): ScriptDraft {
  const { product, facts } = ctx;
  const vars = hookVars(product, angle);
  const name = shortProductName(product.name);
  const images = Math.max(1, product.images.length);
  let imageCursor = 1 % images;
  const nextVisual = (kind: Visual["kind"] = "product"): Visual => {
    const v: Visual = { kind, imageIndex: imageCursor, motion: MOTION_CYCLE[imageCursor % MOTION_CYCLE.length]!, brollPrompt: null };
    imageCursor = (imageCursor + 1) % images;
    return v;
  };
  const claims: ScriptDraft["claims"] = [];
  const cite = (text: string, factText: string | undefined) => {
    const id = factText ? factIdFor(facts, factText) : undefined;
    if (id) claims.push({ text, factIds: [id] });
  };

  const rendered = renderHook(hook, vars);
  const hooks: HookVariant[] = [];
  for (let i = 0; i < ctx.hooksPerConcept; i++) {
    const spoken = rendered.spoken[i % Math.max(1, rendered.spoken.length)] ?? `Meet the ${name}.`;
    const onScreen = rendered.onScreen[i % Math.max(1, rendered.onScreen.length)] ?? name.toUpperCase();
    hooks.push({ spoken, onScreenText: onScreen, visual: { kind: "product", imageIndex: 0, motion: hook.opener === "pan" ? "pan_left" : hook.opener === "static" ? "punch_in" : hook.opener, brollPrompt: null } });
  }

  const benefits = product.benefits.slice(0, 3);
  const body: Beat[] = [];
  const priceFact = facts.find((f) => f.kind === "price");
  const ratingFact = facts.find((f) => f.kind === "rating");
  const reviews = product.reviews.filter((r) => r.body.length <= 120 && (r.rating ?? 5) >= 4).slice(0, 3);

  const benefitBeat = (b: string, role: Beat["role"], label?: string): Beat => {
    cite(b, b);
    return { role, voiceover: sentence(b), onScreenText: label ?? null, visual: nextVisual() };
  };
  const proofBeat = (): Beat | undefined => {
    if (ratingFact && vars.rating) {
      const line = vars.reviewCount ? `Rated ${vars.rating} stars by ${vars.reviewCount} customers.` : `Rated ${vars.rating} out of 5 stars.`;
      cite(line, ratingFact.text);
      return { role: "proof", voiceover: line, onScreenText: `★ ${vars.rating}`, visual: nextVisual("card") };
    }
    const r = reviews[0];
    if (r) {
      const fact = facts.find((f) => f.kind === "review" && f.text.includes(r.body.slice(0, 40)));
      const line = `One customer wrote: “${r.body.replace(/[.!]+$/, "")}.”`;
      if (fact) claims.push({ text: line, factIds: [fact.id] });
      return { role: "proof", voiceover: line, onScreenText: null, visual: nextVisual("card") };
    }
    return undefined;
  };

  switch (concept.format) {
    case "listicle": {
      const words = ["One", "Two", "Three"];
      benefits.forEach((b, i) => {
        const beat = benefitBeat(b, "benefit", String(i + 1));
        beat.voiceover = `${words[i]}: ${beat.voiceover}`;
        body.push(beat);
      });
      break;
    }
    case "review_montage": {
      for (const r of reviews.slice(0, 2)) {
        const fact = facts.find((f) => f.kind === "review" && f.text.includes(r.body.slice(0, 40)));
        const line = `“${r.body.replace(/[.!]+$/, "")}.”`;
        if (fact) claims.push({ text: line, factIds: [fact.id] });
        body.push({ role: "proof", voiceover: line, onScreenText: null, visual: nextVisual("card") });
      }
      const p = proofBeat();
      if (p && p.voiceover.startsWith("Rated")) body.push(p);
      break;
    }
    case "offer": {
      if (priceFact && vars.price) {
        const line = vars.compareAt ? `It's ${vars.price} right now, down from ${vars.compareAt}.` : `It's ${vars.price}.`;
        cite(line, priceFact.text);
        body.push({ role: "offer", voiceover: line, onScreenText: vars.compareAt ? `${vars.compareAt} → ${vars.price}` : vars.price, visual: nextVisual("card") });
      }
      for (const b of benefits.slice(0, 2)) body.push(benefitBeat(b, "benefit"));
      break;
    }
    case "problem_solution": {
      if (angle.pain) body.push({ role: "problem", voiceover: sentence(`If ${angle.pain}, you're not alone`), onScreenText: null, visual: nextVisual() });
      body.push({ role: "solution", voiceover: `Meet the ${name}.`, onScreenText: name, visual: nextVisual() });
      for (const b of benefits.slice(0, 2)) body.push(benefitBeat(b, "benefit"));
      const p = proofBeat();
      if (p) body.push(p);
      break;
    }
    case "comparison": {
      body.push({ role: "problem", voiceover: `Most people just grab ${vars.alternative ?? "whatever is closest"}.`, onScreenText: null, visual: nextVisual() });
      body.push({ role: "solution", voiceover: `Here's what you get with the ${name} instead.`, onScreenText: name, visual: nextVisual() });
      for (const b of benefits.slice(0, 2)) body.push(benefitBeat(b, "benefit"));
      break;
    }
    case "deep_dive": {
      body.push({ role: "solution", voiceover: `Here's everything you should know about the ${name}.`, onScreenText: name, visual: nextVisual() });
      const descFacts = facts.filter((f) => f.kind === "description").slice(0, 6);
      for (const f of descFacts) {
        claims.push({ text: f.text, factIds: [f.id] });
        body.push({ role: "benefit", voiceover: sentence(f.text), onScreenText: null, visual: nextVisual() });
      }
      product.benefits.forEach((b, i) => body.push(benefitBeat(b, "benefit", `${i + 1}`)));
      for (const f of facts.filter((x) => x.kind === "spec").slice(0, 3)) {
        claims.push({ text: f.text, factIds: [f.id] });
        body.push({ role: "demo", voiceover: sentence(f.text), onScreenText: null, visual: nextVisual("card") });
      }
      for (const r of reviews.slice(0, 3)) {
        const fact = facts.find((f) => f.kind === "review" && f.text.includes(r.body.slice(0, 40)));
        const line = `One customer wrote: “${r.body.replace(/[.!]+$/, "")}.”`;
        if (fact) claims.push({ text: line, factIds: [fact.id] });
        body.push({ role: "proof", voiceover: line, onScreenText: null, visual: nextVisual("card") });
      }
      for (const f of facts.filter((x) => x.kind === "approved")) {
        claims.push({ text: f.text, factIds: [f.id] });
        body.push({ role: "benefit", voiceover: sentence(f.text.replace(/^Approved claim:\s*/, "")), onScreenText: null, visual: nextVisual() });
      }
      const p = proofBeat();
      if (p && p.voiceover.startsWith("Rated")) body.push(p);
      break;
    }
    case "demo":
    default: {
      for (const b of benefits) body.push(benefitBeat(b, "demo"));
      break;
    }
  }
  if (body.length === 0) body.push({ role: "solution", voiceover: `Meet the ${name}.`, onScreenText: name, visual: nextVisual() });

  const offer = product.merchandising.offer?.text;
  const cta = offer
    ? { spoken: `${sentence(offer)} Tap Shop now.`, onScreenText: "SHOP NOW" }
    : { spoken: "Tap Shop now to get yours.", onScreenText: "SHOP NOW" };
  if (offer) cite(cta.spoken, facts.find((f) => f.kind === "merchandising" && f.text.includes(offer))?.text);

  const category = vars.category ?? "";
  // Ad headlines show about 40 characters: use the first benefit that fits whole, else the name.
  const headline =
    [vars.benefit, vars.benefit2, vars.benefit3].filter(Boolean).map((b) => `${name}: ${b}`).find((h) => h.length <= 40) ?? name.slice(0, 40);
  return {
    hooks,
    body,
    cta,
    headline,
    primaryText: [vars.benefit, vars.benefit2].filter(Boolean).map((b) => sentence(b!)).join(" ") || `Meet the ${name}.`,
    hashtags: [category.replace(/\s+/g, ""), (product.brand ?? "").toLowerCase().replace(/\W+/g, ""), shortProductName(product.name).toLowerCase().replace(/\W+/g, "")]
      .filter((h) => h.length > 1)
      .slice(0, 5),
    claims,
  };
}

export { formatPrice };
