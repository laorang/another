import type { SourceKey } from "./sources.js";

export const FORMATS = ["problem_solution", "listicle", "demo", "review_montage", "offer", "comparison", "deep_dive"] as const;
export type Format = (typeof FORMATS)[number];

/** Eugene Schwartz's awareness levels: what the viewer already knows decides what a hook may say. */
export const AWARENESS = ["unaware", "problem", "solution", "product", "most"] as const;
export type Awareness = (typeof AWARENESS)[number];

export type HookCategory =
  | "offer"
  | "newness"
  | "urgency"
  | "problem"
  | "callout"
  | "result"
  | "demo"
  | "curiosity"
  | "contrarian"
  | "negative"
  | "question"
  | "list"
  | "comparison"
  | "social_proof"
  | "pov"
  | "story";

/** Merchandising facts a hook needs before it may be used. */
export type HookRequirement = "isNew" | "offer" | "offerDeadline" | "compareAtPrice" | "reviews" | "rating";

export interface HookPattern {
  id: string;
  name: string;
  category: HookCategory;
  /**
   * Spoken-line templates. Placeholders: {product} {brand} {category} {benefit}
   * {benefit2} {benefit3} {benefitVerb} {benefitBase} {pain} {audience} {result} {price} {compareAt}
   * {savings} {rating} {reviewCount} {reviewQuote} {offer} {offerEnds}
   * {guarantee} {alternative}. A template is skipped when any placeholder has
   * no value for the product, so hooks never claim facts that aren't there.
   */
  templates: string[];
  /** On-screen text templates: short, readable on mute. */
  onScreen: string[];
  /** What the first 1–2 seconds must show. */
  visual: string;
  /** Visual opener the renderer applies to the first shot. */
  opener: "punch_in" | "zoom_out" | "pan" | "static";
  awareness: Awareness[];
  formats: Format[];
  requires: HookRequirement[];
  /**
   * "first_person" lines claim personal experience. A synthetic voice must not
   * say them (that would be a fabricated testimonial), so they are only used
   * when a real person records the voiceover.
   */
  voice: "brand" | "neutral" | "first_person";
  /** False when the hook needs filmed footage (a creator, founder, unboxing). */
  automatable: boolean;
  evidence: string;
  sources: SourceKey[];
  caution?: string;
}

export const HOOKS: HookPattern[] = [
  {
    id: "sale_announcement",
    name: "Sale announcement",
    category: "offer",
    templates: [
      "The {product} is {savings} off right now.",
      "{product}: was {compareAt}, now {price}.",
    ],
    onScreen: ["{savings} OFF", "NOW {price}"],
    visual: "Hero product shot with the price change visible in the first frame.",
    opener: "punch_in",
    awareness: ["product", "most"],
    formats: ["offer", "demo", "listicle"],
    requires: ["compareAtPrice"],
    voice: "brand",
    automatable: true,
    evidence: "Among the highest hit rates in Motion's 2026 benchmark (~11.4% of ads became winners).",
    sources: ["motion2026", "motion2026pdf"],
    caution: "Only for a real, current sale: the compare-at price must be a genuine former price.",
  },
  {
    id: "price_anchor",
    name: "Price anchor",
    category: "offer",
    templates: [
      "Why pay {compareAt} when the {product} is {price}?",
      "Everything you'd expect from a {compareAt} {category}, for {price}.",
    ],
    onScreen: ["{compareAt} → {price}", "ONLY {price}"],
    visual: "Product with both prices on screen; the lower price lands on the cut.",
    opener: "punch_in",
    awareness: ["solution", "product"],
    formats: ["offer", "comparison", "demo"],
    requires: ["compareAtPrice"],
    voice: "brand",
    automatable: true,
    evidence: "Price anchor hooks hit ~10.9% in Motion's 2026 benchmark.",
    sources: ["motion2026", "motion2026pdf"],
    caution: "Anchor only on a real former price; do not imply quality equivalence you cannot support.",
  },
  {
    id: "offer_first",
    name: "Offer first",
    category: "offer",
    templates: ["{offer} on the {product} — here's what you get.", "Before you buy any {category}: {offer}."],
    onScreen: ["{offer}"],
    visual: "Offer banner over the hero product from frame one.",
    opener: "static",
    awareness: ["product", "most"],
    formats: ["offer", "demo", "listicle"],
    requires: ["offer"],
    voice: "brand",
    automatable: true,
    evidence:
      "Offer-first banners produced the most winning ads by count in Motion's 2026 benchmark (~8.7% hit rate); offer-only openers ~9.3%.",
    sources: ["motion2026pdf", "heista2026"],
  },
  {
    id: "newness",
    name: "Newness",
    category: "newness",
    templates: ["New: the {product}.", "Just launched: a {category} that {benefitVerb}."],
    onScreen: ["NEW", "JUST LAUNCHED"],
    visual: "Reveal shot of the product, motion in the first frame.",
    opener: "zoom_out",
    awareness: ["solution", "product"],
    formats: ["demo", "listicle", "problem_solution"],
    requires: ["isNew"],
    voice: "brand",
    automatable: true,
    evidence: "Newness led Motion's 2026 hook-tactic hit-rate table (~11.4%).",
    sources: ["motion2026", "motion2026pdf"],
    caution: "Only while the product is genuinely new.",
  },
  {
    id: "urgency",
    name: "Real deadline",
    category: "urgency",
    templates: ["{offer} — only until {offerEnds}.", "Last chance: {offer} ends {offerEnds}."],
    onScreen: ["ENDS {offerEnds}"],
    visual: "Product with the deadline on screen.",
    opener: "punch_in",
    awareness: ["product", "most"],
    formats: ["offer"],
    requires: ["offer", "offerDeadline"],
    voice: "brand",
    automatable: true,
    evidence: "Urgency sits in the 6–11% hit-rate band of Motion's 2026 table.",
    sources: ["motion2026"],
    caution: "Real deadlines only. Fake scarcity is deceptive and erodes trust.",
  },
  {
    id: "problem_callout",
    name: "Specific problem call-out",
    category: "problem",
    templates: ["If {pain}, watch this.", "{pain}? Here's the fix.", "This is for anyone who's tired of {pain}."],
    onScreen: ["{pain}?", "TIRED OF THIS?"],
    visual: "Show the problem or the product solving it immediately — no logo intro.",
    opener: "punch_in",
    awareness: ["problem", "solution"],
    formats: ["problem_solution", "demo", "comparison", "deep_dive"],
    requires: [],
    voice: "neutral",
    automatable: true,
    evidence: "Problem call-outs are one of the most reliable openers; specific pains land, generic ones fall flat.",
    sources: ["imagineTikTok", "howland", "superside"],
  },
  {
    id: "question",
    name: "Pain question",
    category: "question",
    templates: ["Are you still dealing with {pain}?", "Why does nobody talk about {pain}?"],
    onScreen: ["STILL {pain}?"],
    visual: "Close shot of the product or the problem area, moving.",
    opener: "punch_in",
    awareness: ["problem"],
    formats: ["problem_solution", "comparison", "deep_dive"],
    requires: [],
    voice: "neutral",
    automatable: true,
    evidence: "“Are you still [problem]?” is a standard question template in ecommerce hook guides.",
    sources: ["imagineTikTok", "opusReels"],
  },
  {
    id: "audience_callout",
    name: "Audience call-out (qualifying)",
    category: "callout",
    templates: ["If you're {audience}, you need to see this.", "{audience}: this one's for you."],
    onScreen: ["{audience}?"],
    visual: "Product in context the audience recognises.",
    opener: "static",
    awareness: ["problem", "solution"],
    formats: ["problem_solution", "listicle", "demo", "deep_dive"],
    requires: [],
    voice: "neutral",
    automatable: true,
    evidence: "Qualifying (“If you're a [specific person]…”) hooks are in Curtis Howland's list of hooks that hold up across accounts.",
    sources: ["howland"],
  },
  {
    id: "result_first",
    name: "Result first",
    category: "result",
    templates: ["This is what {result} looks like.", "Here's {result} — in one shot."],
    onScreen: ["{result}"],
    visual: "Open on the end result or the product in use; explain after.",
    opener: "zoom_out",
    awareness: ["problem", "solution", "product"],
    formats: ["demo", "problem_solution", "review_montage", "deep_dive"],
    requires: [],
    voice: "neutral",
    automatable: true,
    evidence:
      "Result-first reveals are a staple hook pattern; TikTok reports ~50% of an ad's impact lands in the first 2 seconds, so show the payoff there.",
    sources: ["superside", "tiktokResonance"],
    caution: "Show only results the product really delivers; no simulated before/after.",
  },
  {
    id: "demo_cold_open",
    name: "Demonstration cold open",
    category: "demo",
    templates: ["Watch this.", "The {product}, in ten seconds."],
    onScreen: ["WATCH THIS", "{product}"],
    visual: "Product in action from the first frame, no intro.",
    opener: "punch_in",
    awareness: ["solution", "product"],
    formats: ["demo", "listicle"],
    requires: [],
    voice: "neutral",
    automatable: true,
    evidence: "Demonstration cold opens are a common winning pattern; shoppable-video guidance puts the product on screen in the first 1–2 seconds.",
    sources: ["superside", "tiktokShop"],
  },
  {
    id: "curiosity_gap",
    name: "Curiosity gap",
    category: "curiosity",
    templates: ["Nobody expects a {category} to {benefitBase}.", "The {category} detail most people miss."],
    onScreen: ["WAIT FOR IT", "NOBODY TALKS ABOUT THIS"],
    visual: "Tight crop that hides part of the product, revealed on the next cut.",
    opener: "zoom_out",
    awareness: ["unaware", "problem", "solution"],
    formats: ["demo", "listicle", "problem_solution", "deep_dive"],
    requires: [],
    voice: "neutral",
    automatable: true,
    evidence: "Opening a question and closing it later (a curiosity loop) holds viewers until the answer.",
    sources: ["curiosityLoops", "replo"],
    caution: "Close the loop in the video; an unresolved tease reads as clickbait.",
  },
  {
    id: "contrarian",
    name: "Contrarian / stop doing",
    category: "contrarian",
    templates: ["Stop buying {alternative}. Here's why.", "You don't need {alternative} — you need this."],
    onScreen: ["STOP BUYING {alternative}"],
    visual: "Quick cut from the alternative's category to the product.",
    opener: "punch_in",
    awareness: ["solution"],
    formats: ["comparison", "problem_solution"],
    requires: [],
    voice: "brand",
    automatable: true,
    evidence: "Contradiction hooks (“Stop doing X”) and Kallaway's contrarian snapback stop the scroll by breaking expectations.",
    sources: ["kallaway", "kallawayHook", "opusReels"],
    caution: "Name a category, not a competitor, unless you can substantiate the comparison.",
  },
  {
    id: "negative_anti_ad",
    name: "Negative / anti-ad",
    category: "negative",
    templates: ["Don't buy the {product}… unless you want {result}.", "The honest downside of the {product}."],
    onScreen: ["DON'T BUY THIS", "HONEST REVIEW"],
    visual: "Product shot with a deadpan delivery; payoff on the cut.",
    opener: "static",
    awareness: ["solution", "product"],
    formats: ["review_montage", "demo", "problem_solution"],
    requires: [],
    voice: "brand",
    automatable: true,
    evidence: "Viewers don't expect advertisers to say negative things, which is why negative framing stops the scroll.",
    sources: ["motion2024", "motion2025"],
    caution: "If you name a downside, make it a true one.",
  },
  {
    id: "comment_skeptic",
    name: "Skeptic comment reply",
    category: "question",
    templates: ["“Does the {product} actually work?” Fair question.", "“Is the {product} worth {price}?” Let's see."],
    onScreen: ["“Does it actually work?”"],
    visual: "Comment-style bubble over the product, then the answer with proof.",
    opener: "static",
    awareness: ["product"],
    formats: ["review_montage", "demo"],
    requires: ["reviews"],
    voice: "brand",
    automatable: true,
    evidence: "Motion's 2025 list includes the “TikTok comment skeptic” hook; Savannah Sanchez calls the comment-reply opener tried-and-true.",
    sources: ["motion2025", "savannah"],
    caution: "Phrase it as a question, not a quote from a named person, unless it is a real comment you have permission to show.",
  },
  {
    id: "listicle",
    name: "Numbered list",
    category: "list",
    templates: ["3 reasons to try the {product}.", "3 things the {product} does that {alternative} can't."],
    onScreen: ["3 REASONS", "3 THINGS"],
    visual: "Big number on screen, product behind it; one cut per item.",
    opener: "punch_in",
    awareness: ["solution", "product"],
    formats: ["listicle", "deep_dive"],
    requires: [],
    voice: "brand",
    automatable: true,
    evidence: "Listicles stack benefits and handle objections mid-funnel; “[Number] [things] that [outcome]” is a standard Reels formula.",
    sources: ["aumovo", "opusReels"],
  },
  {
    id: "us_vs_them",
    name: "Us vs. them",
    category: "comparison",
    templates: ["{alternative} vs. the {product}.", "Why people switch from {alternative} to the {product}."],
    onScreen: ["THEM vs. US"],
    visual: "Split screen or quick alternating cuts.",
    opener: "pan",
    awareness: ["solution", "product"],
    formats: ["comparison"],
    requires: [],
    voice: "brand",
    automatable: true,
    evidence: "Works best for challengers with concrete, provable differences.",
    sources: ["zipify", "replo"],
    caution: "Comparative claims need the same substantiation as any other claim.",
  },
  {
    id: "social_proof_number",
    name: "Social proof number",
    category: "social_proof",
    templates: ["{reviewCount} reviews. {rating} stars. Here's why.", "Rated {rating} stars by {reviewCount} customers."],
    onScreen: ["★ {rating} · {reviewCount} REVIEWS"],
    visual: "Stars and count over the hero shot.",
    opener: "punch_in",
    awareness: ["solution", "product"],
    formats: ["review_montage", "demo", "offer", "deep_dive"],
    requires: ["rating"],
    voice: "brand",
    automatable: true,
    evidence: "“Number as proof” and social-proof drops are common reliable openers.",
    sources: ["replo", "howland"],
    caution: "Use the live rating and count from the product page; never round up.",
  },
  {
    id: "review_quote",
    name: "Real review quote",
    category: "social_proof",
    templates: ["One customer put it like this: “{reviewQuote}”", "“{reviewQuote}”"],
    onScreen: ["“{reviewQuote}”"],
    visual: "Quote card over the product.",
    opener: "static",
    awareness: ["solution", "product"],
    formats: ["review_montage", "problem_solution", "deep_dive"],
    requires: ["reviews"],
    voice: "brand",
    automatable: true,
    evidence: "Real reviews are the cheapest credible proof; quote them rather than paraphrase.",
    sources: ["replo"],
    caution: "Quote real, representative reviews verbatim. Never invent or edit testimonials.",
  },
  {
    id: "pov",
    name: "POV",
    category: "pov",
    templates: ["POV: you finally found a {category} that {benefitVerb}.", "POV: {result}."],
    onScreen: ["POV: {result}"],
    visual: "Product in a lifestyle context, first-person framing.",
    opener: "zoom_out",
    awareness: ["problem", "solution"],
    formats: ["demo", "problem_solution", "deep_dive"],
    requires: [],
    voice: "neutral",
    automatable: true,
    evidence: "POV formats hit ~8.3% in Motion's 2026 visual-format table.",
    sources: ["motion2026pdf", "heista2026"],
  },
  {
    id: "buyer_guide",
    name: "Buyer's guide",
    category: "list",
    templates: ["Everything to know before you buy the {product}.", "Thinking about a {category}? Watch this first."],
    onScreen: ["WATCH BEFORE YOU BUY", "WHAT TO KNOW"],
    visual: "Hero product shot, then a fast cut to the first point.",
    opener: "punch_in",
    awareness: ["solution", "product"],
    formats: ["deep_dive", "listicle"],
    requires: [],
    voice: "brand",
    automatable: true,
    evidence:
      "Longer explainers suit payout programs that only pay for videos over one minute (TikTok Creator Rewards); numbered, objection-handling formats stack benefits mid-funnel.",
    sources: ["aumovo", "opusReels"],
    caution: "Keep every point factual; a long video is more claims to check, not fewer.",
  },
  {
    id: "confession",
    name: "Confession",
    category: "story",
    templates: ["I'll be honest: I didn't think a {category} could {benefitBase}.", "I was wrong about {category}."],
    onScreen: ["I WAS WRONG"],
    visual: "Creator to camera, product in hand.",
    opener: "static",
    awareness: ["problem", "solution"],
    formats: ["problem_solution", "review_montage"],
    requires: [],
    voice: "first_person",
    automatable: false,
    evidence: "Confessions hit ~8.7% in Motion's 2026 benchmark; “I was wrong” is in Curtis Howland's hook list.",
    sources: ["motion2026", "howland"],
    caution: "Only with a real person who actually used the product.",
  },
  {
    id: "storytime",
    name: "Storytime opener",
    category: "story",
    templates: ["As I've gotten older, I've realized {result} matters more than I thought."],
    onScreen: ["STORYTIME"],
    visual: "Creator talking to camera (car and walking “yapper” shots over-index).",
    opener: "static",
    awareness: ["unaware", "problem"],
    formats: ["problem_solution"],
    requires: [],
    voice: "first_person",
    automatable: false,
    evidence: "Savannah Sanchez's top-performing storytime opener; filmed-in-car and talking-head ‘yapper’ ads are her current over-performers.",
    sources: ["savannah", "savannahRecap"],
    caution: "Needs a real creator.",
  },
  {
    id: "unboxing",
    name: "Unboxing",
    category: "demo",
    templates: ["Unboxing the {product}."],
    onScreen: ["UNBOXING"],
    visual: "Hands opening the package from frame one.",
    opener: "static",
    awareness: ["product", "most"],
    formats: ["demo"],
    requires: [],
    voice: "first_person",
    automatable: false,
    evidence: "Unboxing had the highest visual-format hit rate in Motion's 2026 benchmark (~9.8%).",
    sources: ["motion2026pdf", "heista2026"],
    caution: "Needs real footage; don't fake it with generated hands or packaging.",
  },
  {
    id: "founder",
    name: "Founder story",
    category: "story",
    templates: ["I started {brand} because {pain} drove me crazy."],
    onScreen: ["WHY I MADE THIS"],
    visual: "Founder on camera.",
    opener: "static",
    awareness: ["problem", "solution"],
    formats: ["problem_solution"],
    requires: [],
    voice: "first_person",
    automatable: false,
    evidence: "Founder and behind-the-scenes formats each hit ~8.6% in Motion's 2026 table.",
    sources: ["motion2026pdf", "heista2026"],
    caution: "Needs the real founder.",
  },
];

/**
 * Rules that apply to every hook, distilled from the sources. The script
 * prompt includes these and the QA step checks the ones it can.
 */
export interface HookRule {
  id: string;
  rule: string;
  why: string;
  sources: SourceKey[];
}

export const HOOK_RULES: HookRule[] = [
  {
    id: "three_layer_stack",
    rule: "Every hook is three layers at once: a spoken line, on-screen text, and a visual action, all in the first 1–2 seconds.",
    why: "Practitioner guides treat the hook as a stack of visual + text + voice in the first frame.",
    sources: ["superside", "imagineTikTok"],
  },
  {
    id: "product_in_two_seconds",
    rule: "Show the product (or its result) within the first 2 seconds.",
    why: "TikTok reports ~50% of ad impact in the first 2 seconds and ~90% of recall impact by 6 seconds; brand recognition in the first 2 seconds came with 19% less attention decay (TikTok-commissioned studies).",
    sources: ["tiktokResonance", "tiktokCreative", "tiktokShop"],
  },
  {
    id: "works_on_mute",
    rule: "The hook must make sense with the sound off: put the hook in on-screen text and caption every word.",
    why: "Facebook estimated ~40% of video ads don't work without sound; captions raised view time ~12% in its tests (older data).",
    sources: ["fbSilent", "captionsViewTime"],
  },
  {
    id: "write_ending_first",
    rule: "Write the hook and the payoff line together; deliver the promise, then end.",
    why: "Jenny Hoyos writes the hook and the last line first and ends right after the promise is delivered.",
    sources: ["hoyos"],
  },
  {
    id: "one_idea_short_sentences",
    rule: "One subject, one question, short sentences. Establish the topic in the first 1–2 seconds.",
    why: "Kallaway's hook guidance: fast topic clarity and short, punchy lines.",
    sources: ["kallaway", "kallawayHook"],
  },
  {
    id: "sound_human",
    rule: "Sound like a person talking to a person, not ad copy.",
    why: "Hooks that sound conversational outperform hooks that sound like copy in ecommerce testing reports.",
    sources: ["savannah", "imagineTikTok"],
  },
  {
    id: "specific_beats_generic",
    rule: "Use the most specific pain, number or result the facts support.",
    why: "Specific pains (“foundation oxidizes by 2pm”) land; generic ones (“you're busy”) don't.",
    sources: ["imagineTikTok"],
  },
  {
    id: "brand_and_direction",
    rule: "Name the brand or product early and end with one clear call to action.",
    why: "Google/Kantar's ABCD study (≈11,000 ads) found ads following Attention-Branding-Connection-Direction had ~30% higher short-term sales likelihood (correlational).",
    sources: ["googleAbcd", "googleAbcdArticle"],
  },
  {
    id: "match_awareness",
    rule: "Match the hook to the viewer's awareness level: problem-aware viewers need the problem named; product-aware viewers need the offer.",
    why: "Schwartz's awareness levels decide what a hook is allowed to say.",
    sources: ["awareness", "awarenessHooks"],
  },
  {
    id: "test_and_retire",
    rule: "Test 3–5 hooks per body; keep a log of every hook tested; retire a hook after a 20%+ performance decline.",
    why: "Motion's 2025 guidance and Savannah Sanchez's hook database practice.",
    sources: ["motion2025", "savannah"],
  },
  {
    id: "no_fabrication",
    rule: "Never invent testimonials, comments, numbers, deadlines, prices or results.",
    why: "Fake testimonials and deceptive claims are treated as deceptive advertising regardless of how the ad was made.",
    sources: ["aiDisclosure"],
  },
];

export const HOOK_RATE_BENCHMARKS = {
  note: "Vendor-reported, definitions differ (2 s vs 3 s views). Use your own account baseline once you have one.",
  medians: { meta: 0.28, tiktok: 0.33, youtube: 0.22 },
  /** Thresholds from Segwise's write-up of Curtis Howland's framework (attribution unclear). */
  kill: 0.25,
  scale: 0.3,
  scaleAggressively: 0.4,
  sources: ["hookRateMedians", "segwiseHowland"] as SourceKey[],
};

export function hookById(id: string): HookPattern {
  const h = HOOKS.find((x) => x.id === id);
  if (!h) throw new Error(`Unknown hook pattern: ${id}`);
  return h;
}
