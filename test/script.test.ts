import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../src/config.js";
import { hookById } from "../src/hooks/library.js";
import { ClaudeClient, type LlmClient, type LlmRequest } from "../src/llm/client.js";
import { checkScript } from "../src/script/claims.js";
import { templateScript, writeScript, type ScriptContext } from "../src/script/generate.js";
import type { ScriptDraft } from "../src/script/schema.js";
import { templateAngles } from "../src/strategy/angles.js";
import { buildFacts } from "../src/strategy/facts.js";
import { buildConceptMatrix } from "../src/strategy/matrix.js";
import type { Batch } from "../src/strategy/types.js";
import { fixtureProduct } from "./helpers.js";

function setup(hooksPerConcept = 2) {
  const product = fixtureProduct();
  const { angles } = templateAngles(product);
  const concepts = buildConceptMatrix(product, angles, { count: 6, voiceSlots: ["female"], syntheticVoice: true, seed: "s" });
  const batch: Batch = {
    id: "b1",
    productId: "p1",
    createdAt: new Date().toISOString(),
    goal: "ads",
    strategySource: "template",
    angles,
    imageNotes: [],
    suggestedCategory: null,
    suggestedAlternative: null,
    concepts,
    briefId: null,
  };
  const ctx: ScriptContext = { product, batch, facts: buildFacts(product), syntheticVoice: true, hooksPerConcept, maxBroll: 0 };
  return { product, batch, ctx, concepts };
}

const visual = { kind: "product" as const, imageIndex: 0, motion: "punch_in" as const, brollPrompt: null };

function draft(overrides: Partial<ScriptDraft> = {}): ScriptDraft {
  return {
    hooks: [{ spoken: "Why pay $39 when the Glow Serum is $29?", onScreenText: "$39 → $29", visual }],
    body: [{ role: "benefit", voiceover: "Brightens dull skin in two weeks.", onScreenText: null, visual: { ...visual, imageIndex: 1, motion: "zoom_in" } }],
    cta: { spoken: "Tap Shop now.", onScreenText: "SHOP NOW" },
    headline: "Glow Serum",
    primaryText: "Brightens dull skin in two weeks.",
    hashtags: ["serum"],
    claims: [{ text: "Brightens dull skin in two weeks", factIds: ["F4"] }],
    ...overrides,
  };
}

test("every template script passes the claims check", () => {
  const { ctx, concepts, batch } = setup();
  for (const concept of concepts) {
    const angle = batch.angles.find((a) => a.id === concept.angleId)!;
    const d = templateScript(ctx, concept, angle, hookById(concept.hookId));
    const issues = checkScript(d, ctx.product, ctx.facts, { syntheticVoice: true, imageCount: 3 });
    assert.deepEqual(issues.filter((i) => i.severity === "fail"), [], `${concept.id} ${concept.format}/${concept.hookId}`);
    assert.equal(d.hooks.length, 2);
    assert.ok(d.body.length >= 1);
  }
});

test("claims check: a clean draft passes", () => {
  const { ctx } = setup();
  assert.deepEqual(checkScript(draft(), ctx.product, ctx.facts, { syntheticVoice: true, imageCount: 3 }), []);
});

test("claims check catches invented numbers, wrong prices, fake quotes and first-person lines", () => {
  const { ctx } = setup();
  const bad = draft({
    hooks: [{ spoken: "I tried this for 10 days and my skin glowed.", onScreenText: "97% SAW RESULTS", visual }],
    body: [
      { role: "proof", voiceover: "“Best serum I have ever owned, total game changer.”", onScreenText: null, visual },
      { role: "offer", voiceover: "Only $19 today.", onScreenText: null, visual: { ...visual, imageIndex: 7 } },
      { role: "benefit", voiceover: "Clinically proven to cure dullness.", onScreenText: null, visual },
    ],
    claims: [{ text: "made up", factIds: ["F99"] }],
  });
  const codes = new Set(checkScript(bad, ctx.product, ctx.facts, { syntheticVoice: true, imageCount: 3 }).map((i) => i.code));
  for (const c of ["first_person_synthetic", "unsupported_number", "unverified_quote", "wrong_price", "risky_wording", "bad_image_index", "unsupported_claim"]) {
    assert.ok(codes.has(c), `expected ${c}, got ${[...codes].join(", ")}`);
  }
});

test("claims check allows list counters and real review quotes", () => {
  const { ctx } = setup();
  const ok = draft({
    hooks: [{ spoken: "3 reasons to try the Glow Serum.", onScreenText: "3 REASONS", visual }],
    body: [{ role: "proof", voiceover: "One customer wrote: “No irritation at all, even on my sensitive skin.”", onScreenText: "★ 4.7", visual }],
  });
  assert.deepEqual(checkScript(ok, ctx.product, ctx.facts, { syntheticVoice: true, imageCount: 3 }), []);
});

test("forbidden claims set by a human are enforced", () => {
  const { ctx } = setup();
  const d = draft({ primaryText: "The anti-aging serum you need." });
  assert.ok(checkScript(d, ctx.product, ctx.facts, { syntheticVoice: true, imageCount: 3 }).some((i) => i.code === "forbidden_claim"));
});

class FakeLlm implements LlmClient {
  calls: LlmRequest<unknown>[] = [];
  constructor(private readonly responses: unknown[]) {}
  async generate<T>(req: LlmRequest<T>) {
    this.calls.push(req as LlmRequest<unknown>);
    return { data: this.responses.shift() as T, costUsd: 0.01, model: "fake" };
  }
}

test("writeScript repairs a draft that fails the claims check", async () => {
  const { ctx, concepts } = setup(1);
  const config = loadConfig({});
  const badDraft = draft({ hooks: [{ spoken: "Only $9 today!", onScreenText: "$9", visual }] });
  const llm = new FakeLlm([badDraft, draft()]);
  const script = await writeScript(ctx, concepts[0]!, llm, config);
  assert.equal(llm.calls.length, 2, "one repair round");
  assert.match(llm.calls[1]!.prompt, /does not match/);
  assert.deepEqual(script.issues, []);
  assert.equal(script.source, "claude");
  assert.equal(script.costUsd, 0.02);
  assert.match(llm.calls[0]!.system, /Product facts:\nF1: Product name: Glow Serum/);
});

test("ClaudeClient sends structured output, effort, caching and the refusal fallback", async () => {
  let captured: any;
  const fakeSdk = {
    beta: {
      messages: {
        parse: async (params: any) => {
          captured = params;
          return { stop_reason: "end_turn", parsed_output: { ok: true }, model: "claude-opus-5-5", usage: { input_tokens: 1000, output_tokens: 500 } };
        },
      },
    },
  };
  const { z } = await import("zod");
  const client = new ClaudeClient("claude-opus-5-5", fakeSdk as any);
  const res = await client.generate({ schema: z.object({ ok: z.boolean() }), system: "sys", prompt: "hi", effort: "high", images: [{ type: "url", url: "https://x/y.jpg" }] });
  assert.deepEqual(res.data, { ok: true });
  assert.equal(captured.model, "claude-opus-5-5");
  assert.equal(captured.fallbacks, "default");
  assert.deepEqual(captured.betas, ["server-side-fallback-2026-07-01"]);
  assert.equal(captured.output_config.effort, "high");
  assert.ok(captured.output_config.format, "structured output format is set");
  assert.deepEqual(captured.system[0].cache_control, { type: "ephemeral" });
  assert.equal(captured.messages[0].content[0].type, "image");
  assert.ok(Math.abs(res.costUsd - (1000 * 4 + 500 * 20) / 1e6) < 1e-9);
});

test("ClaudeClient surfaces refusals", async () => {
  const fakeSdk = { beta: { messages: { parse: async () => ({ stop_reason: "refusal", stop_details: { category: "cyber" }, parsed_output: null, model: "m", usage: { input_tokens: 0, output_tokens: 0 } }) } } };
  const { z } = await import("zod");
  const client = new ClaudeClient("claude-opus-5-5", fakeSdk as any);
  await assert.rejects(client.generate({ schema: z.object({}), system: "", prompt: "" }), /declined/);
});
