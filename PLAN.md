# Automated vertical video system for selling products — plan

Goal: a pipeline that takes a product (URL or catalog row) and produces, checks, publishes and learns from 9:16 videos for Meta ads, Instagram Reels, YouTube Shorts and TikTok.

## Build status (November 2026)

All nine steps are built; see [README.md](README.md) to run them. Decisions taken for step 0, since they were delegated:

- **Scope:** one store's own products first (not multi-tenant).
- **Channels:** paid Meta and TikTok ads are the main loop (`--goal ads`); organic shop-tagged posts (`--goal organic`) and over-one-minute payout videos (`--goal rewards`) are secondary, per [docs/RESEARCH.md](docs/RESEARCH.md).
- **Stack:** TypeScript on Node 22, JSON files under `data/` instead of Postgres (inspectable, no infrastructure; swap in a database when several people use it), FFmpeg as the default renderer with Remotion as an alternative, Claude Opus 5.5 for strategy, scripts and visual QA, ElevenLabs or offline flite for voice, fal for AI b-roll.
- **Safety defaults:** synthetic voices never speak first-person claims; ads are created paused; nothing publishes without QA and human approval; AI b-roll is off for Beauty/Personal Care/Health products on TikTok.

| Step | Status | Where |
|---|---|---|
| 1 Ingest | Built | `src/ingest/` |
| 2 Strategy | Built: Claude angles (vision on product photos), diverse concept matrix, goals, learning weights | `src/strategy/`, `src/hooks/` |
| 3 Script | Built: fact-cited scripts, 1–3 hooks per body, claims checker with one repair round | `src/script/` |
| 4 Assets | Built: ElevenLabs/flite voice, word timings, AI b-roll presets, licensed music folder | `src/assets/` |
| 5 Render | Built: FFmpeg and Remotion renderers on one render spec; carousels | `src/render/` |
| 6 QA gate | Built: media, loudness, safe zones, hook timing, claims, platform lengths, AI rules, Claude vision; review page | `src/qa/`, `src/review/` |
| 7 Publish | Built, not yet run against live APIs: Meta ads, TikTok ads, TikTok, YouTube, Instagram | `src/publish/` |
| 8 Measure | Built, not yet run live: Meta insights, TikTok reports | `src/metrics/` |
| 9 Learn | Built: attribute ranking with shrinkage, briefs that need approval | `src/learn/` |

**About the evidence.** Each step lists what other people report. Most public material on this topic is vendor and agency blogs, not independent studies, and the numbers disagree between sources. Treat every benchmark and limit here as a starting hypothesis and re-check platform limits and policies against official docs at build time. Sources are listed at the end.

## The three findings that shape the whole design

1. **It is a testing engine, not a video maker.** Practitioners describe the win from automation as volume of *distinct concepts* fed into ad testing, not any single good video. After Meta's Andromeda update, near-identical variants are grouped together and add little; several playbooks recommend 8–12 genuinely different concepts per batch, and fatigue cycles are reported at roughly 2–3 weeks. So the system must generate diversity of angle, not 100 recolors of one script.
2. **Fully synthetic, templated content is being penalized.** YouTube's "Generic or Repetitive Content" policy names templated AI content as a monetization disqualifier; Instagram reduces reach for unlabeled AI-person accounts and repeat uncredited reposters; TikTok requires an AI label on realistic AI ads before they can run. So: build on real product imagery, label AI, and keep a human approval gate.
3. **Publishing APIs are the slowest part to unlock.** Unaudited TikTok apps can only post privately; unverified YouTube API projects have uploads forced private; Instagram caps API posts per day. Apply for audits in week 1, because approval time is outside your control.

## Architecture

```
Product URL / catalog
   -> 1 Ingest        product facts, images, reviews, price
   -> 2 Strategy      audiences, angles, concept matrix
   -> 3 Script        hook + beats + on-screen text + shot list (structured JSON)
   -> 4 Assets        product shots, AI b-roll, voiceover, music, captions
   -> 5 Render        template composition -> 1080x1920 MP4 per platform
   -> 6 QA gate       automatic checks + human approve/reject
   -> 7 Publish       ads APIs (paid) / posting APIs (organic)
   -> 8 Measure       pull metrics per creative, tag by concept attributes
   -> 9 Learn         winners feed the next batch's concept matrix
```

Recommended stack: TypeScript, Postgres (products, concepts, creatives, metrics), a job queue (each stage is a retryable job; generation APIs are slow and fail often), object storage for media, Remotion for composition, an LLM for strategy/script/QA, a small web UI for the review gate.

## Step 0 — Decide scope (before any code)

- Whose products: your own store, or clients' (multi-tenant SaaS)? This changes auth, billing and brand-safety needs.
- Paid ads, organic posting, or both? They use different APIs, different success metrics and different policy rules.
- Default assumed here: own/one store first, paid Meta + TikTok ads as the primary loop (fast, measurable feedback), organic Shorts/Reels/TikTok as a secondary output.

## Step 1 — Product ingestion

Build: scraper/Shopify-feed importer producing a structured product record — name, price, benefits, specs, images, reviews, claims allowed/forbidden.

What others report:
- Tools that start from the product URL produce better creative when the page has clear benefit statements and high-quality images; a sparse page yields weak ads. Add a "product data quality" score and stop early when it is low.
- AI video can make a product look more capable than it is. Store a verified facts list per product and make later stages cite only from it.

## Step 2 — Strategy: angles and the concept matrix

Build: an LLM step that turns product record + reviews into personas, pain points and angles, then fills a matrix of concept = angle x format x hook type x proof type. Each row gets attribute tags that persist to the metrics stage.

What others report:
- Concepts, not variations: the same angle in three formats is not diversity. Jon Loomer recommends building diversity in phases — launch one theme, learn, then add the next — because launching everything at once leaves most ads undelivered.
- Brands testing 20+ new ads a month are reported to out-perform those testing fewer than 10 (single vendor dataset, unverified method). Use it as a direction, not a target.
- Mine real customer reviews for language; this is the standard source for hooks and objections.

## Step 3 — Script generation

Build: structured output (JSON) per concept: hook line, hook visual, beats with timings, on-screen text, voiceover text, CTA, shot list. Generate 3 hooks per body so hooks can be tested independently.

What others report:
- Standard structure: Hook -> Problem -> Solution -> Proof -> CTA. A 30s version is roughly hook 0–3s, problem 3–10s, solution 10–20s, one proof point 20–25s, CTA 25–30s; 15s versions drop to Hook-Problem-Solution-CTA.
- The first 2–3 seconds decide most outcomes on both Meta and TikTok. Open with motion, a bold visual or a direct question; show the product early instead of saving a reveal.
- Length guidance conflicts (9–15s vs 15–30s). Make length a test variable.
- Native, creator-style edits beat repurposed polished feed creative on Reels and TikTok.

## Step 4 — Asset generation

Build, in order of trust:
1. **Real product media** (store images, your own or creator-shot clips) as the base of every video.
2. **AI image-to-video** to animate product stills into b-roll — always from a real product image, never text-only, so the product stays accurate.
3. **Voiceover** (TTS) and word-level captions (speech-to-text alignment).
4. **Licensed music** only — use each platform's commercial music library for ads; consumer trending audio is generally not cleared for business use.
5. **AI avatars** as an optional, later module.

What others report:
- Model prices vary roughly 10x and change monthly: Kling is usually cheapest (~$0.08–0.14/s), Veo ranges from ~$0.05/s (lite) to ~$0.40/s (standard with audio), Runway is praised for image-to-video consistency. Put generation behind one adapter interface (an aggregator such as fal.ai gives access to several) so models can be swapped.
- Human vs AI UGC evidence is split: one $100K Meta test found human UGC won CTR (2.4% vs 1.9%) while AI won ROAS (2.8x vs 2.3x); an Ipsos/Syracuse study found human-made ads scored higher on brand effects; AI ads that did not look AI-made did best in a Taboola field study.
- Avatar execution is fragile: RevenueCat's write-up reports a 0.2s lip-sync delay on one key word cut CTR by 68%. If you add avatars, add a lip-sync check to QA.
- Sound-on with captions: a large share of viewers watch muted.

## Step 5 — Composition and rendering

Build: 5–8 Remotion templates (product demo, problem/solution, listicle "3 reasons", review montage, before/after, unboxing), each taking the script JSON + assets. Output 1080x1920, 24–30 fps, H.264, with per-platform safe-zone presets.

What others report:
- Remotion suits data-driven generation of thousands of variations with code-level control; hosted template APIs (Creatomate, Shotstack) are faster to a first video with less control; raw FFmpeg is cheapest but you own retries, codecs and ops. Recommendation: Remotion, with FFmpeg only for transcoding. Check Remotion's license terms for company use.
- Safe zones: sources disagree on exact numbers (keep text out of the bottom ~35% and top ~14%, or inside a centered 1080x1420 area). Take values from each platform's official spec, store them as config, and render a debug overlay in QA.
- Known failure modes from open-source builders: black/corrupt output from pixel-format issues (force yuv420p), silent audio from a broken TTS dependency. Validate every render with ffprobe.

## Step 6 — QA and compliance gate

Build: automated checks then a human review screen. Nothing publishes without approval at first; relax to sampling once reject rates are low.

Automated checks: duration/resolution/audio present; text inside safe zones; every claim traceable to the verified facts list; price matches the live product page; an LLM vision pass over sampled frames for product distortion and garbled text; script-voice-visual match (a common complaint about faceless-video services is that the three do not match).

Compliance rules to encode:
- **AI disclosure:** TikTok requires the AI label on realistic AI ads; Meta applies "AI Info" labels and detects third-party AI tools; Google/YouTube require disclosure of realistic synthetic content. Record per-asset AI provenance so labels are set automatically at publish.
- **Testimonials:** no invented customers or reviews. The FTC treats fake testimonials as deceptive regardless of how they were made. Synthetic presenters must not pose as real buyers.
- **EU:** AI Act transparency duties for synthetic media apply if you target the EU — verify against the regulation.

## Step 7 — Publishing

Build two separate publishers:
- **Paid:** Meta Marketing API and TikTok Marketing API — upload creative, create ads into a dedicated testing campaign, tag each ad with the creative ID.
- **Organic:** TikTok Content Posting API, Instagram Graph API, YouTube Data API.

What others report (verify all limits in official docs):
- TikTok: unaudited apps post private-only (SELF_ONLY) for a handful of accounts; audit lifts this.
- YouTube: API projects that have not passed the compliance audit get uploads forced private; OAuth consent left in "Testing" expires refresh tokens after 7 days; quota figures in secondary sources conflict.
- Instagram: a rolling 24h API publishing cap (50 or 100 depending on source — query the `content_publishing_limit` field instead of hard-coding); Reels via API have a duration cap.
- Do not cross-post identical files with another platform's watermark, and do not flood: start at about one organic post per account per day.

## Step 8 — Measurement

Build: nightly pull of per-creative metrics, joined to the concept attribute tags from step 2.

Metrics: hook rate (3s views / impressions; some define it at 2s — pick one definition and keep it), hold rate, CTR, CPA/ROAS, frequency.

What others report:
- Vendor benchmarks: hook rate above ~25–30% is called good. Your own account baseline matters more.
- Diagnose by stage: low hook rate means a stopping-power problem (fix the opening); good hook but poor hold means a body problem; good watch but poor CTR means an offer/CTA problem.
- Fatigue signal: frequency above ~2.5 with falling performance.
- TikTok's guidance as relayed by agencies: 3–5 creatives per ad group; refresh every 7–14 days.

## Step 9 — Learning loop

Build: a weekly job that ranks attribute tags (angle, hook type, format, length, voice) by performance and writes a brief into the step 2 prompt: iterate on winners' hooks, retire losing angles, and reserve part of each batch for new concepts. Humans approve the brief.

What others report: winning accounts combine iteration on winners with continued new-concept exploration; and humans stay in the loop on strategy, since platforms and audiences both punish output that looks mass-produced.

## Build phases

| Phase | Scope | Exit test |
|---|---|---|
| 0 (week 1) | Scope decisions; apply for TikTok, Meta and YouTube API access/audits; ad accounts | Applications submitted |
| 1 (weeks 1–3) | Ingest -> script -> one Remotion template -> MP4, manual upload | 10 videos for one product that you would run unedited |
| 2 (weeks 3–5) | Concept matrix, 5+ templates, AI b-roll, captions, QA gate UI | 12 distinct concepts per product, under 20% human reject rate |
| 3 (weeks 5–7) | Ads API publishing + metrics ingestion | One full test batch launched and measured without manual steps |
| 4 (weeks 7–9) | Learning loop, organic publishing, cost tracking | Batch 2 beats batch 1 on hook rate or CPA |
| 5 | Avatars, localization, multi-tenant if this becomes a product | — |

Run phase 1 output as real ads with a small budget before building phases 2–4. If manually uploaded videos from the simplest pipeline cannot get a competitive hook rate, more automation will not fix it.

## Main risks

| Risk | Mitigation |
|---|---|
| Output reads as "AI slop", reach or account penalties | Real product media base, concept diversity, human gate, AI labels |
| Product misrepresented by generated video | Image-conditioned generation only, verified facts list, vision QA |
| API audits delayed | Apply in week 1; manual upload fallback |
| Generation cost runs away | Per-video cost budget; cheap model for drafts, expensive only for approved concepts |
| Model/vendor churn | Adapter interface per capability (video, TTS, LLM) |
| Policy changes | Compliance rules as config, re-checked quarterly |

## Sources

Pipeline and builder experience
- https://www.mindstudio.ai/blog/ai-video-generation-ecommerce-product-catalog
- https://www.cometly.com/post/ai-ugc-for-ecommerce
- https://www.genflowai.io/en/blog/future-of-ai-ugc-workflows
- https://igly.ai/blog/ai-ugc-video-creator-ecommerce-script-to-video-2026
- https://github.com/SaarD00/AI-Youtube-Shorts-Generator
- https://img.ly/blog/how-to-build-short-video-generator-ai-creative-sdk/

Creative best practices and testing
- https://tigerpistol.com/vertical-video-ad-best-practices/
- https://benly.ai/learn/meta-ads/meta-ads-reels-ads-guide
- https://www.flowjam.com/blog/ai-instagram-reels-ads
- https://segwise.ai/blog/tiktok-ad-best-practices-improve-performance
- https://emplicit.co/tiktok-ctr-optimization-checklist/
- https://bmg360.com/blog/post/advertising-in-a-world-of-short-attention-spans-6-ways-to-improve-your-hook-rate
- https://www.stackmatix.com/blog/tiktok-ad-creative-best-practices-2026
- https://commonthreadco.com/blogs/coachs-corner/meta-andromeda-roas-creative-strategy-2026
- https://theoptimizer.io/blog/how-to-test-ad-creatives-on-meta-after-the-andromeda-update-2026-playbook
- https://motionapp.com/library/talk/the-new-meta-ads-testing-strategy-10-ads-vs-100-ads/
- https://pubcast.jonloomer.com/stack-creative-diversity-in-phases/
- https://segwise.ai/blog/meta-andromeda-update-creative-strategy-2026
- https://mhigrowthengine.com/blog/how-to-write-dtc-ad-scripts/
- https://benly.ai/learn/ad-creative/video-ad-structure-frameworks
- https://fluxnote.io/guides/how-to-script-video-ads-that-convert

AI vs human creative
- https://www.revenuecat.com/blog/growth/ad-generated-ads-ugc
- https://adtestbench.com/guides/ai-ugc-vs-human-ugc/
- https://admiral.media/ai-characters-vs-ugc-performance-ads/
- https://playcut.ai/blog/ai-ugc-vs-real-ugc/

Rendering and generation models
- https://dev.to/dwelvin_morgan_38be4ff3ba/why-i-chose-remotion-ffmpeg-for-server-side-video-rendering-4c1g
- https://www.rendi.dev/blog/best-video-generation-apis
- https://shotstack.io/vs/remotion-alternatives/
- https://modelslab.com/blog/api/veo-3-1-vs-kling-3-sora-2-ai-video-api-cost-2026
- https://www.aimadetools.com/blog/ai-video-api-pricing-developers-2026/
- https://fal.ai/learn/tools/ai-image-to-video-generators

Publishing APIs
- https://postproxy.dev/blog/instagram-reels-vs-tiktok-vs-youtube-shorts-publishing-via-api/
- https://www.outstand.so/blog/tiktok-content-posting-api
- https://repostit.io/api-posting-limits-youtube-instagram-facebook-tiktok/
- https://www.blotato.com/blog/social-media-api

Policy and disclosure
- https://billo.app/blog/ai-labeling/
- https://commonthreadco.com/blogs/coachs-corner/tiktok-ai-ad-disclosure-rules-ecommerce-2026
- https://www.cinerads.com/blog/ai-ad-disclosure-requirements
- https://www.adexchanger.com/data-driven-thinking/ai-disclosure-requirements-navigating-state-laws-and-platform-rules/
- https://www.socialpilot.co/blog/how-social-media-platforms-handle-ai-slops
- https://www.comparethecloud.net/news/seven-major-platforms-have-independently-moved-to-demote-ai-generated-content
- https://www.socialmediatoday.com/news/facebook-cracking-down-unoriginal-content-ai-replicas/753001/
