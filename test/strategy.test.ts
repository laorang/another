import assert from "node:assert/strict";
import { test } from "node:test";
import { HOOKS } from "../src/hooks/library.js";
import { eligibleHooks, fillTemplate, hookVars, renderHook } from "../src/hooks/select.js";
import { buildBrief } from "../src/learn/rank.js";
import { templateAngles } from "../src/strategy/angles.js";
import { buildFacts } from "../src/strategy/facts.js";
import { buildConceptMatrix } from "../src/strategy/matrix.js";
import { fixtureProduct } from "./helpers.js";

test("hook library entries are well-formed and cite sources", () => {
  const ids = new Set<string>();
  for (const h of HOOKS) {
    assert.ok(!ids.has(h.id), `duplicate hook id ${h.id}`);
    ids.add(h.id);
    assert.ok(h.templates.length > 0 && h.onScreen.length > 0, h.id);
    assert.ok(h.sources.length > 0, `${h.id} has no source`);
    if (h.voice === "first_person") assert.equal(h.automatable, false, `${h.id}: first-person hooks need a real person`);
  }
});

test("fillTemplate refuses to fill when a fact is missing", () => {
  assert.equal(fillTemplate("Only {price} today", { price: "$29" }), "Only $29 today");
  assert.equal(fillTemplate("{offer} ends {offerEnds}", { offer: "20% off" }), undefined);
});

test("hook vars derive savings, grammar-safe benefit forms and a short name", () => {
  const v = hookVars(fixtureProduct());
  assert.equal(v.product, "Glow Serum");
  assert.equal(v.savings, "26%");
  assert.equal(v.compareAt, "$39");
  assert.equal(v.benefitVerb, "brightens dull skin in two weeks");
  assert.equal(v.benefitBase, "brighten dull skin in two weeks");
  const noun = hookVars(fixtureProduct({ benefits: ["Fragrance-free formula"] }));
  assert.equal(noun.benefitVerb, undefined);
});

test("eligible hooks respect real merchandising data and synthetic voice", () => {
  const product = fixtureProduct();
  const ids = eligibleHooks(product, undefined, { syntheticVoice: true }).map((h) => h.id);
  assert.ok(ids.includes("sale_announcement"), "compare-at price enables sale hooks");
  assert.ok(!ids.includes("newness"), "newness needs merchandising.isNew");
  assert.ok(!ids.includes("urgency"), "urgency needs a real deadline");
  assert.ok(!ids.includes("confession"), "first-person hooks are excluded for synthetic voices");
  assert.ok(!ids.includes("unboxing"), "footage hooks are excluded");

  const noSale = fixtureProduct({ compareAtPrice: undefined });
  assert.ok(!eligibleHooks(noSale, undefined, { syntheticVoice: true }).some((h) => h.id === "price_anchor"));

  const withOffer = fixtureProduct({ merchandising: { isNew: true, offer: { text: "20% off", endsAt: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10) } } });
  const offerIds = eligibleHooks(withOffer, undefined, { syntheticVoice: true }).map((h) => h.id);
  assert.ok(offerIds.includes("newness") && offerIds.includes("urgency") && offerIds.includes("offer_first"));
});

test("renderHook fills templates and shortens long overlays", () => {
  const product = fixtureProduct();
  const hook = HOOKS.find((h) => h.id === "price_anchor")!;
  const out = renderHook(hook, hookVars(product));
  assert.equal(out.spoken[0], "Why pay $39 when the Glow Serum is $29?");
  assert.ok(out.onScreen.every((s) => s.length <= 42));
});

test("facts are numbered and include reviews, prices and approved claims", () => {
  const facts = buildFacts(fixtureProduct({ claims: { allowed: ["Vegan formula"], forbidden: [] } }));
  assert.equal(facts[0]!.id, "F1");
  assert.ok(facts.some((f) => f.text.includes("Price: $29 (compare-at price $39, 26% off)")));
  assert.ok(facts.some((f) => f.kind === "review"));
  assert.ok(facts.some((f) => f.text === "Approved claim: Vegan formula"));
});

test("template angles come from benefits, reviews and value without inventing pains", () => {
  const r = templateAngles(fixtureProduct());
  assert.equal(r.source, "template");
  assert.ok(r.angles.length >= 4);
  assert.ok(r.angles.every((a) => a.pain === null));
  assert.ok(r.angles.some((a) => a.id === "value"));
});

test("concept matrix spreads angles, formats and hook types", () => {
  const product = fixtureProduct();
  const { angles } = templateAngles(product);
  const concepts = buildConceptMatrix(product, angles, { count: 8, voiceSlots: ["female", "male"], syntheticVoice: true, seed: "t" });
  assert.equal(concepts.length, 8);
  assert.ok(new Set(concepts.map((c) => c.hookId)).size >= 6, "hooks should rarely repeat");
  assert.ok(new Set(concepts.map((c) => c.format)).size >= 3);
  assert.ok(new Set(concepts.map((c) => c.angleId)).size >= 3);
  assert.deepEqual([...new Set(concepts.map((c) => c.voice))].sort(), ["female", "male"]);
  // Deterministic for the same seed.
  const again = buildConceptMatrix(product, angles, { count: 8, voiceSlots: ["female", "male"], syntheticVoice: true, seed: "t" });
  assert.deepEqual(again, concepts);
});

test("an approved brief steers exploit slots and retires losers", () => {
  const product = fixtureProduct();
  const { angles } = templateAngles(product);
  const brief = {
    ...buildBrief([]),
    approved: true,
    exploreShare: 0.25,
    weights: { hook: { social_proof_number: 2.5 } },
    retire: { hook: ["price_anchor"] },
  };
  const concepts = buildConceptMatrix(product, angles, { count: 8, voiceSlots: ["female"], syntheticVoice: true, seed: "b", brief });
  assert.ok(!concepts.some((c) => c.hookId === "price_anchor"));
  assert.equal(concepts.filter((c) => c.mode === "exploit").length, 6);
  assert.equal(concepts[0]!.hookId, "social_proof_number");
});

test("docs/HOOKS.md is generated from the current hook library", async () => {
  const { readFile } = await import("node:fs/promises");
  const { renderHooksDoc } = await import("../scripts/gen-hooks-doc.js");
  assert.equal(await readFile("docs/HOOKS.md", "utf8"), renderHooksDoc(), "run: npm run docs:hooks");
});
