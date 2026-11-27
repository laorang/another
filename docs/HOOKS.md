# Hook library

Generated from `src/hooks/library.ts` by `npm run docs:hooks`. The script writer uses exactly this data.

**How to read the evidence.** The strongest numbers here come from Motion's 2026 creative benchmark (578,750 ads, about $1.3B spend), which measures *hit rate*: the share of ads in a category that became winners. Most other material is practitioner or vendor reporting. Treat it as a ranked list of things worth testing, not as guarantees, and judge hooks on your own account's data (the learning loop does this).

## Rules every hook follows

- **Every hook is three layers at once: a spoken line, on-screen text, and a visual action, all in the first 1–2 seconds.** Practitioner guides treat the hook as a stack of visual + text + voice in the first frame. ([superside](#src-superside), [imagineTikTok](#src-imagineTikTok))
- **Show the product (or its result) within the first 2 seconds.** TikTok reports ~50% of ad impact in the first 2 seconds and ~90% of recall impact by 6 seconds; brand recognition in the first 2 seconds came with 19% less attention decay (TikTok-commissioned studies). ([tiktokResonance](#src-tiktokResonance), [tiktokCreative](#src-tiktokCreative), [tiktokShop](#src-tiktokShop))
- **The hook must make sense with the sound off: put the hook in on-screen text and caption every word.** Facebook estimated ~40% of video ads don't work without sound; captions raised view time ~12% in its tests (older data). ([fbSilent](#src-fbSilent), [captionsViewTime](#src-captionsViewTime))
- **Write the hook and the payoff line together; deliver the promise, then end.** Jenny Hoyos writes the hook and the last line first and ends right after the promise is delivered. ([hoyos](#src-hoyos))
- **One subject, one question, short sentences. Establish the topic in the first 1–2 seconds.** Kallaway's hook guidance: fast topic clarity and short, punchy lines. ([kallaway](#src-kallaway), [kallawayHook](#src-kallawayHook))
- **Sound like a person talking to a person, not ad copy.** Hooks that sound conversational outperform hooks that sound like copy in ecommerce testing reports. ([savannah](#src-savannah), [imagineTikTok](#src-imagineTikTok))
- **Use the most specific pain, number or result the facts support.** Specific pains (“foundation oxidizes by 2pm”) land; generic ones (“you're busy”) don't. ([imagineTikTok](#src-imagineTikTok))
- **Name the brand or product early and end with one clear call to action.** Google/Kantar's ABCD study (≈11,000 ads) found ads following Attention-Branding-Connection-Direction had ~30% higher short-term sales likelihood (correlational). ([googleAbcd](#src-googleAbcd), [googleAbcdArticle](#src-googleAbcdArticle))
- **Match the hook to the viewer's awareness level: problem-aware viewers need the problem named; product-aware viewers need the offer.** Schwartz's awareness levels decide what a hook is allowed to say. ([awareness](#src-awareness), [awarenessHooks](#src-awarenessHooks))
- **Test 3–5 hooks per body; keep a log of every hook tested; retire a hook after a 20%+ performance decline.** Motion's 2025 guidance and Savannah Sanchez's hook database practice. ([motion2025](#src-motion2025), [savannah](#src-savannah))
- **Never invent testimonials, comments, numbers, deadlines, prices or results.** Fake testimonials and deceptive claims are treated as deceptive advertising regardless of how the ad was made. ([aiDisclosure](#src-aiDisclosure))

## Hook-rate benchmarks

Vendor-reported, definitions differ (2 s vs 3 s views). Use your own account baseline once you have one.

| Platform | Median hook rate (vendor-reported) |
|---|---|
| Meta | 28% |
| TikTok | 33% |
| YouTube | 22% |

Rule of thumb from the same sources: below 25% fix or kill the opening, above 30% it is worth scaling, above 40% scale hard. ([hookRateMedians](#src-hookRateMedians), [segwiseHowland](#src-segwiseHowland))

## Hooks the pipeline can make on its own (20)

The pipeline only uses a hook when the product data supports it: sale hooks need a real compare-at price, newness needs `merchandising.isNew`, deadlines need a real `offer.endsAt`, review hooks need real reviews.

### Sale announcement `sale_announcement`

- **Example lines:** “The {product} is {savings} off right now.” · “{product}: was {compareAt}, now {price}.”
- **On screen:** “{savings} OFF” · “NOW {price}”
- **First 1–2 seconds:** Hero product shot with the price change visible in the first frame. Opener: `punch_in`.
- **Best for:** awareness product, most; formats offer, demo, listicle; needs compareAtPrice.
- **Evidence:** Among the highest hit rates in Motion's 2026 benchmark (~11.4% of ads became winners). ([motion2026](#src-motion2026), [motion2026pdf](#src-motion2026pdf))
- **Caution:** Only for a real, current sale: the compare-at price must be a genuine former price.

### Price anchor `price_anchor`

- **Example lines:** “Why pay {compareAt} when the {product} is {price}?” · “Everything you'd expect from a {compareAt} {category}, for {price}.”
- **On screen:** “{compareAt} → {price}” · “ONLY {price}”
- **First 1–2 seconds:** Product with both prices on screen; the lower price lands on the cut. Opener: `punch_in`.
- **Best for:** awareness solution, product; formats offer, comparison, demo; needs compareAtPrice.
- **Evidence:** Price anchor hooks hit ~10.9% in Motion's 2026 benchmark. ([motion2026](#src-motion2026), [motion2026pdf](#src-motion2026pdf))
- **Caution:** Anchor only on a real former price; do not imply quality equivalence you cannot support.

### Offer first `offer_first`

- **Example lines:** “{offer} on the {product} — here's what you get.” · “Before you buy any {category}: {offer}.”
- **On screen:** “{offer}”
- **First 1–2 seconds:** Offer banner over the hero product from frame one. Opener: `static`.
- **Best for:** awareness product, most; formats offer, demo, listicle; needs offer.
- **Evidence:** Offer-first banners produced the most winning ads by count in Motion's 2026 benchmark (~8.7% hit rate); offer-only openers ~9.3%. ([motion2026pdf](#src-motion2026pdf), [heista2026](#src-heista2026))

### Newness `newness`

- **Example lines:** “New: the {product}.” · “Just launched: a {category} that {benefitVerb}.”
- **On screen:** “NEW” · “JUST LAUNCHED”
- **First 1–2 seconds:** Reveal shot of the product, motion in the first frame. Opener: `zoom_out`.
- **Best for:** awareness solution, product; formats demo, listicle, problem_solution; needs isNew.
- **Evidence:** Newness led Motion's 2026 hook-tactic hit-rate table (~11.4%). ([motion2026](#src-motion2026), [motion2026pdf](#src-motion2026pdf))
- **Caution:** Only while the product is genuinely new.

### Real deadline `urgency`

- **Example lines:** “{offer} — only until {offerEnds}.” · “Last chance: {offer} ends {offerEnds}.”
- **On screen:** “ENDS {offerEnds}”
- **First 1–2 seconds:** Product with the deadline on screen. Opener: `punch_in`.
- **Best for:** awareness product, most; formats offer; needs offer, offerDeadline.
- **Evidence:** Urgency sits in the 6–11% hit-rate band of Motion's 2026 table. ([motion2026](#src-motion2026))
- **Caution:** Real deadlines only. Fake scarcity is deceptive and erodes trust.

### Specific problem call-out `problem_callout`

- **Example lines:** “If {pain}, watch this.” · “{pain}? Here's the fix.” · “This is for anyone who's tired of {pain}.”
- **On screen:** “{pain}?” · “TIRED OF THIS?”
- **First 1–2 seconds:** Show the problem or the product solving it immediately — no logo intro. Opener: `punch_in`.
- **Best for:** awareness problem, solution; formats problem_solution, demo, comparison, deep_dive.
- **Evidence:** Problem call-outs are one of the most reliable openers; specific pains land, generic ones fall flat. ([imagineTikTok](#src-imagineTikTok), [howland](#src-howland), [superside](#src-superside))

### Pain question `question`

- **Example lines:** “Are you still dealing with {pain}?” · “Why does nobody talk about {pain}?”
- **On screen:** “STILL {pain}?”
- **First 1–2 seconds:** Close shot of the product or the problem area, moving. Opener: `punch_in`.
- **Best for:** awareness problem; formats problem_solution, comparison, deep_dive.
- **Evidence:** “Are you still [problem]?” is a standard question template in ecommerce hook guides. ([imagineTikTok](#src-imagineTikTok), [opusReels](#src-opusReels))

### Audience call-out (qualifying) `audience_callout`

- **Example lines:** “If you're {audience}, you need to see this.” · “{audience}: this one's for you.”
- **On screen:** “{audience}?”
- **First 1–2 seconds:** Product in context the audience recognises. Opener: `static`.
- **Best for:** awareness problem, solution; formats problem_solution, listicle, demo, deep_dive.
- **Evidence:** Qualifying (“If you're a [specific person]…”) hooks are in Curtis Howland's list of hooks that hold up across accounts. ([howland](#src-howland))

### Result first `result_first`

- **Example lines:** “This is what {result} looks like.” · “Here's {result} — in one shot.”
- **On screen:** “{result}”
- **First 1–2 seconds:** Open on the end result or the product in use; explain after. Opener: `zoom_out`.
- **Best for:** awareness problem, solution, product; formats demo, problem_solution, review_montage, deep_dive.
- **Evidence:** Result-first reveals are a staple hook pattern; TikTok reports ~50% of an ad's impact lands in the first 2 seconds, so show the payoff there. ([superside](#src-superside), [tiktokResonance](#src-tiktokResonance))
- **Caution:** Show only results the product really delivers; no simulated before/after.

### Demonstration cold open `demo_cold_open`

- **Example lines:** “Watch this.” · “The {product}, in ten seconds.”
- **On screen:** “WATCH THIS” · “{product}”
- **First 1–2 seconds:** Product in action from the first frame, no intro. Opener: `punch_in`.
- **Best for:** awareness solution, product; formats demo, listicle.
- **Evidence:** Demonstration cold opens are a common winning pattern; shoppable-video guidance puts the product on screen in the first 1–2 seconds. ([superside](#src-superside), [tiktokShop](#src-tiktokShop))

### Curiosity gap `curiosity_gap`

- **Example lines:** “Nobody expects a {category} to {benefitBase}.” · “The {category} detail most people miss.”
- **On screen:** “WAIT FOR IT” · “NOBODY TALKS ABOUT THIS”
- **First 1–2 seconds:** Tight crop that hides part of the product, revealed on the next cut. Opener: `zoom_out`.
- **Best for:** awareness unaware, problem, solution; formats demo, listicle, problem_solution, deep_dive.
- **Evidence:** Opening a question and closing it later (a curiosity loop) holds viewers until the answer. ([curiosityLoops](#src-curiosityLoops), [replo](#src-replo))
- **Caution:** Close the loop in the video; an unresolved tease reads as clickbait.

### Contrarian / stop doing `contrarian`

- **Example lines:** “Stop buying {alternative}. Here's why.” · “You don't need {alternative} — you need this.”
- **On screen:** “STOP BUYING {alternative}”
- **First 1–2 seconds:** Quick cut from the alternative's category to the product. Opener: `punch_in`.
- **Best for:** awareness solution; formats comparison, problem_solution.
- **Evidence:** Contradiction hooks (“Stop doing X”) and Kallaway's contrarian snapback stop the scroll by breaking expectations. ([kallaway](#src-kallaway), [kallawayHook](#src-kallawayHook), [opusReels](#src-opusReels))
- **Caution:** Name a category, not a competitor, unless you can substantiate the comparison.

### Negative / anti-ad `negative_anti_ad`

- **Example lines:** “Don't buy the {product}… unless you want {result}.” · “The honest downside of the {product}.”
- **On screen:** “DON'T BUY THIS” · “HONEST REVIEW”
- **First 1–2 seconds:** Product shot with a deadpan delivery; payoff on the cut. Opener: `static`.
- **Best for:** awareness solution, product; formats review_montage, demo, problem_solution.
- **Evidence:** Viewers don't expect advertisers to say negative things, which is why negative framing stops the scroll. ([motion2024](#src-motion2024), [motion2025](#src-motion2025))
- **Caution:** If you name a downside, make it a true one.

### Skeptic comment reply `comment_skeptic`

- **Example lines:** ““Does the {product} actually work?” Fair question.” · ““Is the {product} worth {price}?” Let's see.”
- **On screen:** ““Does it actually work?””
- **First 1–2 seconds:** Comment-style bubble over the product, then the answer with proof. Opener: `static`.
- **Best for:** awareness product; formats review_montage, demo; needs reviews.
- **Evidence:** Motion's 2025 list includes the “TikTok comment skeptic” hook; Savannah Sanchez calls the comment-reply opener tried-and-true. ([motion2025](#src-motion2025), [savannah](#src-savannah))
- **Caution:** Phrase it as a question, not a quote from a named person, unless it is a real comment you have permission to show.

### Numbered list `listicle`

- **Example lines:** “3 reasons to try the {product}.” · “3 things the {product} does that {alternative} can't.”
- **On screen:** “3 REASONS” · “3 THINGS”
- **First 1–2 seconds:** Big number on screen, product behind it; one cut per item. Opener: `punch_in`.
- **Best for:** awareness solution, product; formats listicle, deep_dive.
- **Evidence:** Listicles stack benefits and handle objections mid-funnel; “[Number] [things] that [outcome]” is a standard Reels formula. ([aumovo](#src-aumovo), [opusReels](#src-opusReels))

### Us vs. them `us_vs_them`

- **Example lines:** “{alternative} vs. the {product}.” · “Why people switch from {alternative} to the {product}.”
- **On screen:** “THEM vs. US”
- **First 1–2 seconds:** Split screen or quick alternating cuts. Opener: `pan`.
- **Best for:** awareness solution, product; formats comparison.
- **Evidence:** Works best for challengers with concrete, provable differences. ([zipify](#src-zipify), [replo](#src-replo))
- **Caution:** Comparative claims need the same substantiation as any other claim.

### Social proof number `social_proof_number`

- **Example lines:** “{reviewCount} reviews. {rating} stars. Here's why.” · “Rated {rating} stars by {reviewCount} customers.”
- **On screen:** “★ {rating} · {reviewCount} REVIEWS”
- **First 1–2 seconds:** Stars and count over the hero shot. Opener: `punch_in`.
- **Best for:** awareness solution, product; formats review_montage, demo, offer, deep_dive; needs rating.
- **Evidence:** “Number as proof” and social-proof drops are common reliable openers. ([replo](#src-replo), [howland](#src-howland))
- **Caution:** Use the live rating and count from the product page; never round up.

### Real review quote `review_quote`

- **Example lines:** “One customer put it like this: “{reviewQuote}”” · ““{reviewQuote}””
- **On screen:** ““{reviewQuote}””
- **First 1–2 seconds:** Quote card over the product. Opener: `static`.
- **Best for:** awareness solution, product; formats review_montage, problem_solution, deep_dive; needs reviews.
- **Evidence:** Real reviews are the cheapest credible proof; quote them rather than paraphrase. ([replo](#src-replo))
- **Caution:** Quote real, representative reviews verbatim. Never invent or edit testimonials.

### POV `pov`

- **Example lines:** “POV: you finally found a {category} that {benefitVerb}.” · “POV: {result}.”
- **On screen:** “POV: {result}”
- **First 1–2 seconds:** Product in a lifestyle context, first-person framing. Opener: `zoom_out`.
- **Best for:** awareness problem, solution; formats demo, problem_solution, deep_dive.
- **Evidence:** POV formats hit ~8.3% in Motion's 2026 visual-format table. ([motion2026pdf](#src-motion2026pdf), [heista2026](#src-heista2026))

### Buyer's guide `buyer_guide`

- **Example lines:** “Everything to know before you buy the {product}.” · “Thinking about a {category}? Watch this first.”
- **On screen:** “WATCH BEFORE YOU BUY” · “WHAT TO KNOW”
- **First 1–2 seconds:** Hero product shot, then a fast cut to the first point. Opener: `punch_in`.
- **Best for:** awareness solution, product; formats deep_dive, listicle.
- **Evidence:** Longer explainers suit payout programs that only pay for videos over one minute (TikTok Creator Rewards); numbered, objection-handling formats stack benefits mid-funnel. ([aumovo](#src-aumovo), [opusReels](#src-opusReels))
- **Caution:** Keep every point factual; a long video is more claims to check, not fewer.

## Hooks that need a real person or real footage (4)

These work very well but a synthetic voice or generated footage would turn them into fake testimonials. Film them with a creator, a founder or real customers.

- **Confession** (`confession`): “I'll be honest: I didn't think a {category} could {benefitBase}.” · “I was wrong about {category}.”. Confessions hit ~8.7% in Motion's 2026 benchmark; “I was wrong” is in Curtis Howland's hook list. ([motion2026](#src-motion2026), [howland](#src-howland))
- **Storytime opener** (`storytime`): “As I've gotten older, I've realized {result} matters more than I thought.”. Savannah Sanchez's top-performing storytime opener; filmed-in-car and talking-head ‘yapper’ ads are her current over-performers. ([savannah](#src-savannah), [savannahRecap](#src-savannahRecap))
- **Unboxing** (`unboxing`): “Unboxing the {product}.”. Unboxing had the highest visual-format hit rate in Motion's 2026 benchmark (~9.8%). ([motion2026pdf](#src-motion2026pdf), [heista2026](#src-heista2026))
- **Founder story** (`founder`): “I started {brand} because {pain} drove me crazy.”. Founder and behind-the-scenes formats each hit ~8.6% in Motion's 2026 table. ([motion2026pdf](#src-motion2026pdf), [heista2026](#src-heista2026))

## Sources

- <a id="src-motion2026"></a>[Motion Creative Benchmarks 2026 — top hook tactics (578,750 ads, ~$1.3B spend)](https://motionapp.com/library/research/creative-benchmarks-2026/top-hook-tactics) — benchmark
- <a id="src-motion2026pdf"></a>[Motion Benchmarks Report 2026 (PDF)](https://content.motionapp.com/hubfs/Benchmarks-Report-2026.pdf) — benchmark
- <a id="src-heista2026"></a>[Heista summary of Motion Creative Benchmarks 2026](https://www.heista.co/intelligence/creative-benchmarks-2026) — vendor-blog
- <a id="src-motion2025"></a>[Motion — Best DTC Meta ad hooks 2025](https://motionapp.com/blog/best-dtc-meta-ad-hooks-2025) — practitioner
- <a id="src-motion2024"></a>[Motion — Best Facebook ad hooks 2024](https://motionapp.com/blog/best-facebook-ad-hooks-2024) — practitioner
- <a id="src-savannah"></a>[Savannah Sanchez — 15+ proven UGC ad hooks (Motion talk, 2026)](https://motionapp.com/library/talk/15-proven-ugc-ad-hooks-that-are-working-right-now-savannah-sanchez/) — practitioner
- <a id="src-savannahRecap"></a>[Runneth recap of Savannah Sanchez's UGC hooks talk](https://runneth.com/library/talk/15-proven-ugc-ad-hooks-that-are-working-right-now-savannah-sanchez/) — practitioner
- <a id="src-howland"></a>[Curtis Howland — I've spent $100M+ on Meta ads: what's working in 2026](https://newsletter.curtishowland.com/p/ive-spent-100m-on-meta-ads-in-the) — practitioner
- <a id="src-segwiseHowland"></a>[Segwise — $100M on Meta ads: top 5 formats (hook-rate thresholds)](https://segwise.ai/blog/100m-meta-ads-5-formats-dtc) — vendor-blog
- <a id="src-replo"></a>[Replo — Ad hook examples: 36 real ads by hook type](https://www.replo.app/examples/ads/hooks) — vendor-blog
- <a id="src-zipify"></a>[Zipify — “Us vs. Them” ads](https://zipify.com/blog-ocu-us-vs-them-ad/) — vendor-blog
- <a id="src-superside"></a>[Superside — Best video hooks](https://www.superside.com/blog/best-video-hooks) — vendor-blog
- <a id="src-aumovo"></a>[Aumovo — Best ad creative formats for DTC brands 2026](https://www.aumovo.com/blog/best-ad-creative-formats-dtc) — vendor-blog
- <a id="src-imagineTikTok"></a>[Imagine.art — TikTok ad hooks (question and problem hooks, specificity)](https://www.imagine.art/blogs/tiktok-ad-hooks) — vendor-blog
- <a id="src-opusReels"></a>[Opus — Instagram Reels hook formulas](https://www.opus.pro/blog/instagram-reels-hook-formulas) — vendor-blog
- <a id="src-kallaway"></a>[Kane Kallaway on hooks and rhythm (podcast summary)](https://www.castmagic.io/podcast/rhythm-hooks-and-a-billion-views-kane-kallaways-short-form-video-content-secrets) — practitioner
- <a id="src-kallawayHook"></a>[Kallaway — How to create a killer hook (summary)](https://recapio.com/digest/how-to-create-a-killer-hook-impossible-to-skip-by-kallaway) — practitioner
- <a id="src-hoyos"></a>[Jenny Hoyos interview (Creator Science podcast)](https://podcast.creatorscience.com/jenny-hoyos/) — practitioner
- <a id="src-curiosityLoops"></a>[Social Media Examiner — YouTube Shorts hooks and curiosity loops](https://www.socialmediaexaminer.com/youtube-shorts-hooks-and-curiosity-loops-that-explode-your-views/) — practitioner
- <a id="src-tiktokResonance"></a>[TikTok — Resonance: a key factor for ad effectiveness (first 2 s / first 6 s impact)](https://ads.tiktok.com/business/en/blog/resonance-key-factor-ad-effectiveness) — platform
- <a id="src-tiktokCreative"></a>[TikTok — Creative effectiveness (System1: brand in first 2 seconds)](https://ads.tiktok.com/business/id/blog/creative-effectiveness) — platform
- <a id="src-tiktokMediaScience"></a>[TikTok × MediaScience — ads drive brand impact across view durations](https://ads.tiktok.com/business/vi/blog/mediascience-study-brands-memorable-tiktok) — platform
- <a id="src-tiktokShop"></a>[Videowise — TikTok shoppable video guidelines (product in first 1–2 s)](https://videowise.com/live-commerce/tiktok-shoppable-video-guidelines-for-shopify-brands) — vendor-blog
- <a id="src-googleAbcd"></a>[Google — About the ABCDs of effective video ads](https://support.google.com/google-ads/answer/14783551) — platform
- <a id="src-googleAbcdArticle"></a>[Google — ABCDs of effective video ads (Kantar study, n≈11,000 ads)](https://business.google.com/us/resources/articles/abcds-of-effective-video-ads/) — platform
- <a id="src-fbSilent"></a>[Business Insider — Facebook wants advertisers to get better at silent video](https://www.businessinsider.in/Facebook-wants-advertisers-to-get-a-lot-better-at-silent-video/articleshow/50936233.cms) — platform
- <a id="src-captionsViewTime"></a>[3Play Media — Captions increase viewership for Facebook video ads](https://www.3playmedia.com/blog/captions-increase-viewership-for-facebook-video-ads/) — vendor-blog
- <a id="src-hookRateMedians"></a>[AdBeacon — 2026 creative benchmarks (median hook rates by platform)](https://www.adbeacon.com/2026-creative-benchmarks-are-out/) — vendor-blog
- <a id="src-awareness"></a>[Shortform — Eugene Schwartz's 5 levels of customer awareness](https://www.shortform.com/blog/customer-awareness/) — vendor-blog
- <a id="src-awarenessHooks"></a>[adlibrary — Levels of awareness and what a hook may say](https://adlibrary.com/glossary/levels-of-awareness) — vendor-blog
- <a id="src-hookPaper"></a>[Decoding the Hook: a multimodal LLM framework for the hooking period of video ads (arXiv 2602.22299)](https://arxiv.org/abs/2602.22299) — academic
- <a id="src-aiDisclosure"></a>[AdExchanger — AI disclosure requirements: state laws and platform rules](https://www.adexchanger.com/data-driven-thinking/ai-disclosure-requirements-navigating-state-laws-and-platform-rules/) — vendor-blog
