/**
 * Where each hook pattern and rule comes from. Most of this material is
 * vendor or practitioner reporting, not independent research: treat numbers
 * as directional and verify them against your own account data.
 */
export interface Source {
  title: string;
  url: string;
  /** Who produced it and why that matters when weighing it. */
  kind: "benchmark" | "practitioner" | "platform" | "academic" | "vendor-blog";
}

export const SOURCES = {
  motion2026: {
    title: "Motion Creative Benchmarks 2026 — top hook tactics (578,750 ads, ~$1.3B spend)",
    url: "https://motionapp.com/library/research/creative-benchmarks-2026/top-hook-tactics",
    kind: "benchmark",
  },
  motion2026pdf: {
    title: "Motion Benchmarks Report 2026 (PDF)",
    url: "https://content.motionapp.com/hubfs/Benchmarks-Report-2026.pdf",
    kind: "benchmark",
  },
  heista2026: {
    title: "Heista summary of Motion Creative Benchmarks 2026",
    url: "https://www.heista.co/intelligence/creative-benchmarks-2026",
    kind: "vendor-blog",
  },
  motion2025: {
    title: "Motion — Best DTC Meta ad hooks 2025",
    url: "https://motionapp.com/blog/best-dtc-meta-ad-hooks-2025",
    kind: "practitioner",
  },
  motion2024: {
    title: "Motion — Best Facebook ad hooks 2024",
    url: "https://motionapp.com/blog/best-facebook-ad-hooks-2024",
    kind: "practitioner",
  },
  savannah: {
    title: "Savannah Sanchez — 15+ proven UGC ad hooks (Motion talk, 2026)",
    url: "https://motionapp.com/library/talk/15-proven-ugc-ad-hooks-that-are-working-right-now-savannah-sanchez/",
    kind: "practitioner",
  },
  savannahRecap: {
    title: "Runneth recap of Savannah Sanchez's UGC hooks talk",
    url: "https://runneth.com/library/talk/15-proven-ugc-ad-hooks-that-are-working-right-now-savannah-sanchez/",
    kind: "practitioner",
  },
  howland: {
    title: "Curtis Howland — I've spent $100M+ on Meta ads: what's working in 2026",
    url: "https://newsletter.curtishowland.com/p/ive-spent-100m-on-meta-ads-in-the",
    kind: "practitioner",
  },
  segwiseHowland: {
    title: "Segwise — $100M on Meta ads: top 5 formats (hook-rate thresholds)",
    url: "https://segwise.ai/blog/100m-meta-ads-5-formats-dtc",
    kind: "vendor-blog",
  },
  replo: {
    title: "Replo — Ad hook examples: 36 real ads by hook type",
    url: "https://www.replo.app/examples/ads/hooks",
    kind: "vendor-blog",
  },
  zipify: {
    title: "Zipify — “Us vs. Them” ads",
    url: "https://zipify.com/blog-ocu-us-vs-them-ad/",
    kind: "vendor-blog",
  },
  superside: {
    title: "Superside — Best video hooks",
    url: "https://www.superside.com/blog/best-video-hooks",
    kind: "vendor-blog",
  },
  aumovo: {
    title: "Aumovo — Best ad creative formats for DTC brands 2026",
    url: "https://www.aumovo.com/blog/best-ad-creative-formats-dtc",
    kind: "vendor-blog",
  },
  imagineTikTok: {
    title: "Imagine.art — TikTok ad hooks (question and problem hooks, specificity)",
    url: "https://www.imagine.art/blogs/tiktok-ad-hooks",
    kind: "vendor-blog",
  },
  opusReels: {
    title: "Opus — Instagram Reels hook formulas",
    url: "https://www.opus.pro/blog/instagram-reels-hook-formulas",
    kind: "vendor-blog",
  },
  kallaway: {
    title: "Kane Kallaway on hooks and rhythm (podcast summary)",
    url: "https://www.castmagic.io/podcast/rhythm-hooks-and-a-billion-views-kane-kallaways-short-form-video-content-secrets",
    kind: "practitioner",
  },
  kallawayHook: {
    title: "Kallaway — How to create a killer hook (summary)",
    url: "https://recapio.com/digest/how-to-create-a-killer-hook-impossible-to-skip-by-kallaway",
    kind: "practitioner",
  },
  hoyos: {
    title: "Jenny Hoyos interview (Creator Science podcast)",
    url: "https://podcast.creatorscience.com/jenny-hoyos/",
    kind: "practitioner",
  },
  curiosityLoops: {
    title: "Social Media Examiner — YouTube Shorts hooks and curiosity loops",
    url: "https://www.socialmediaexaminer.com/youtube-shorts-hooks-and-curiosity-loops-that-explode-your-views/",
    kind: "practitioner",
  },
  tiktokResonance: {
    title: "TikTok — Resonance: a key factor for ad effectiveness (first 2 s / first 6 s impact)",
    url: "https://ads.tiktok.com/business/en/blog/resonance-key-factor-ad-effectiveness",
    kind: "platform",
  },
  tiktokCreative: {
    title: "TikTok — Creative effectiveness (System1: brand in first 2 seconds)",
    url: "https://ads.tiktok.com/business/id/blog/creative-effectiveness",
    kind: "platform",
  },
  tiktokMediaScience: {
    title: "TikTok × MediaScience — ads drive brand impact across view durations",
    url: "https://ads.tiktok.com/business/vi/blog/mediascience-study-brands-memorable-tiktok",
    kind: "platform",
  },
  tiktokShop: {
    title: "Videowise — TikTok shoppable video guidelines (product in first 1–2 s)",
    url: "https://videowise.com/live-commerce/tiktok-shoppable-video-guidelines-for-shopify-brands",
    kind: "vendor-blog",
  },
  googleAbcd: {
    title: "Google — About the ABCDs of effective video ads",
    url: "https://support.google.com/google-ads/answer/14783551",
    kind: "platform",
  },
  googleAbcdArticle: {
    title: "Google — ABCDs of effective video ads (Kantar study, n≈11,000 ads)",
    url: "https://business.google.com/us/resources/articles/abcds-of-effective-video-ads/",
    kind: "platform",
  },
  fbSilent: {
    title: "Business Insider — Facebook wants advertisers to get better at silent video",
    url: "https://www.businessinsider.in/Facebook-wants-advertisers-to-get-a-lot-better-at-silent-video/articleshow/50936233.cms",
    kind: "platform",
  },
  captionsViewTime: {
    title: "3Play Media — Captions increase viewership for Facebook video ads",
    url: "https://www.3playmedia.com/blog/captions-increase-viewership-for-facebook-video-ads/",
    kind: "vendor-blog",
  },
  hookRateMedians: {
    title: "AdBeacon — 2026 creative benchmarks (median hook rates by platform)",
    url: "https://www.adbeacon.com/2026-creative-benchmarks-are-out/",
    kind: "vendor-blog",
  },
  awareness: {
    title: "Shortform — Eugene Schwartz's 5 levels of customer awareness",
    url: "https://www.shortform.com/blog/customer-awareness/",
    kind: "vendor-blog",
  },
  awarenessHooks: {
    title: "adlibrary — Levels of awareness and what a hook may say",
    url: "https://adlibrary.com/glossary/levels-of-awareness",
    kind: "vendor-blog",
  },
  hookPaper: {
    title: "Decoding the Hook: a multimodal LLM framework for the hooking period of video ads (arXiv 2602.22299)",
    url: "https://arxiv.org/abs/2602.22299",
    kind: "academic",
  },
  aiDisclosure: {
    title: "AdExchanger — AI disclosure requirements: state laws and platform rules",
    url: "https://www.adexchanger.com/data-driven-thinking/ai-disclosure-requirements-navigating-state-laws-and-platform-rules/",
    kind: "vendor-blog",
  },
} satisfies Record<string, Source>;

export type SourceKey = keyof typeof SOURCES;
