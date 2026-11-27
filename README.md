# Vertical video system

Turns a product page into tested, compliant 9:16 videos for Meta ads, TikTok (ads, Shop and organic), YouTube Shorts and Instagram Reels — then learns from the results.

```
product URL → facts → angles → concept matrix → fact-checked scripts (3 hooks each)
  → voice + word-timed captions (+ optional AI b-roll) → render (FFmpeg or Remotion)
  → QA gate → human review → publish (ads created paused) → metrics → learning brief → next batch
```

- **Hooks from research**, not guesses: 24 hook patterns with evidence and data requirements ([docs/HOOKS.md](docs/HOOKS.md)).
- **Truthful by construction**: every claim cites a numbered product fact; invented numbers, wrong prices, unverified quotes and first-person lines in synthetic voices are blocked.
- **Platform-aware**: goals for paid ads, shop-tagged organic posts, or over-one-minute videos for creator payouts; per-platform lengths, safe zones, AI labels and category rules ([docs/RESEARCH.md](docs/RESEARCH.md)).
- **Runs with no keys at all** (template scripts, offline voice, FFmpeg) and gets better with Claude, ElevenLabs and fal.

## Quick start

Needs Node 22+ and FFmpeg (with libass) on the PATH.

```bash
npm install
npm run demo          # offline: fixture product → 3 videos → QA
npm run review        # http://127.0.0.1:4317 — watch, approve, reject
```

With your own product (best results with keys in `.env`, see [.env.example](.env.example)):

```bash
cp .env.example .env                        # add ANTHROPIC_API_KEY, ELEVENLABS_*, FAL_KEY …
npm run vvs -- make https://your-store.com/products/x --goal ads
npm run vvs -- review
npm run vvs -- publish <batchId> --to meta-ads,tiktok-ads --dry-run
npm run vvs -- publish <batchId> --to meta-ads,tiktok-ads
npm run vvs -- metrics                      # after a few days of spend
npm run vvs -- learn                        # then: learn --approve <briefId>
```

Before the first real batch, open `data/products/<id>.json` and fill in what only you know: `claims.allowed` / `claims.forbidden`, and `merchandising` (real offers and deadlines, guarantee, `isNew`, category, what shoppers use instead). Hooks that promise a sale, a deadline or newness only run when these are set.

## Goals

| `--goal` | Lengths | Platforms checked | Use it for |
|---|---|---|---|
| `ads` (default) | 15–30 s | Meta ads, TikTok ads | Paid creative testing |
| `organic` | 15–35 s | TikTok, Shorts, Reels, Facebook | Shop-tagged posts that sell |
| `rewards` | 61–75 s deep dives | TikTok, Shorts, Facebook, Snapchat | Creator payout programs that only pay for videos over a minute |

## Commands

| Command | What it does |
|---|---|
| `ingest <url…>` | Scrape product pages (Shopify JSON, schema.org, Open Graph) and score readiness |
| `plan <productId> [--goal] [--concepts N]` | Angles + a diverse concept matrix (steered by the last approved learning brief) |
| `script <batchId>` | Fact-cited scripts with 1–3 hook variants each; one automatic repair round |
| `render <batchId> [--renderer ffmpeg\|remotion] [--only ids] [--force]` | Voice, captions, b-roll, music, video and thumbnail |
| `qa <batchId> [--no-vision]` | Format, loudness, safe zones, hook timing, claims, lengths, AI-label and category rules, Claude vision check |
| `carousel <batchId>` | Photo-mode slides (TikTok / Instagram carousels) from the scripts |
| `review` | Local review page |
| `approve` / `reject` | Review from the command line |
| `publish <batchId> --to …` | Meta ads, TikTok ads (both created paused), TikTok, YouTube Shorts, Instagram Reels |
| `metrics` / `learn` | Pull results, rank attributes, write the next batch's brief |
| `status [batchId]` | QA, review, publish state and cost per creative |
| `make <url\|productId>` | ingest → plan → script → render → qa |

## Going live checklist

1. **API access takes the longest — start it first.** TikTok Content Posting API audit (unaudited apps post private only), Google API project verification (unverified projects upload private), Meta app with ads_management, TikTok Business API app.
2. **Dedicated test campaigns**: one Meta ad set and one TikTok ad group just for this system; ads land there paused.
3. **Music**: put tracks you are licensed to use in ads into `assets/music/`.
4. **Disclosure**: QA tells you when an AI label is needed; organic publishers set it automatically, ads need the toggle in Ads Manager (listed per creative).
5. **Budget**: `VVS_MAX_COST_PER_VIDEO_USD` caps generation spend per video; `status` shows cost per creative.

## Project layout

```
src/
  ingest/      product pages → product records
  hooks/       hook library, sources, eligibility
  strategy/    facts, angles, concept matrix (goals, diversity, learning weights)
  script/      Claude + template writers, claims checker
  assets/      voice (ElevenLabs, flite), captions, images, b-roll (fal), music
  render/      render spec, layout + safe zones, FFmpeg, Remotion, carousels
  qa/          media probe, checks, Claude vision
  review/      local review page
  publish/     Meta ads, TikTok ads, TikTok, YouTube, Instagram
  metrics/     Meta + TikTok reporting
  learn/       attribute ranking and learning briefs
  platforms/   per-platform profiles and goals
  compliance/  regulated product categories
  pipeline/    stages, demo fixture, metrics/learning stages
examples/      alternative methods: AI presenter, HeyGen, Creatify, Shotstack
docs/          PLAN, RESEARCH, HOOKS, VIDEO_METHODS
data/          everything generated (git-ignored)
```

## Docs

- [PLAN.md](PLAN.md) — the original plan, with build status
- [docs/RESEARCH.md](docs/RESEARCH.md) — AI video methods and where they earn, per platform
- [docs/VIDEO_METHODS.md](docs/VIDEO_METHODS.md) — seven ways to generate the videos, with code
- [docs/HOOKS.md](docs/HOOKS.md) — the hook library with evidence

## Tests

```bash
npm run typecheck
npm test              # includes a real FFmpeg render end to end
```

All external APIs are tested against recorded request shapes with a fake network; none were called live while building this. Verify each integration with a small real run (dry-run first) before scaling.
