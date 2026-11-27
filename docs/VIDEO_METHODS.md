# Ways to generate the videos: guides and code

Seven methods, from what this repo does by default to hosted alternatives. Each has what it's good for, how it works, its costs and risks, and where the code is. Research behind the choices is in [RESEARCH.md](RESEARCH.md).

| # | Method | Cost per 30 s video | Best for | Code |
|---|---|---|---|---|
| 1 | FFmpeg compositor (default) | ~$0 render + voice/LLM | Volume testing of many concepts, full control | `src/render/ffmpeg.ts` |
| 2 | Remotion (React) | ~$0 render; licence for companies above Remotion's size limit | Richer animation and design systems | `src/render/remotion/` |
| 3 | AI b-roll from product photos | ~$0.45–$1.50 per 5 s clip | Motion and lifestyle shots without filming | `src/assets/broll.ts` |
| 4 | AI presenter (talking avatar) | ~$1.70–$4.80 per 30 s | UGC-style ads without creators | `examples/avatar-presenter.ts`, `examples/heygen-avatar.ts` |
| 5 | Product URL → hosted AI ad | Plan credits (~5 per 30 s on Creatify) | A benchmark concept to test against your own | `examples/creatify-link-to-video.ts` |
| 6 | Hosted JSON rendering | ~$0.40/min (Shotstack PAYG, reported) | Rendering in the cloud at scale | `examples/shotstack-render.ts` |
| 7 | Platform-native generators | Free or bundled | Extra concepts inside Meta, TikTok, YouTube | manual |

Plus **carousels** (photo-mode slides from the same scripts): `npm run vvs -- carousel <batchId>`.

## How the pipeline fits together

```
product page ─► facts ─► angles ─► concept matrix ─► scripts (fact-cited) ─► voice + captions
                                                                     │
               product photos ─► 9:16 frames ─► (AI b-roll) ─────────┴─► render spec ─► FFmpeg | Remotion | Shotstack
                                                                                          │
                                                       QA (format, loudness, safe zones, claims, AI rules) ─► review ─► publish
```

The **render spec** (`src/render/spec.ts`) is the contract: scenes with camera moves, voice clips on a timeline, word-timed caption pages, text overlays with measured boxes, music, and AI-disclosure flags. Any renderer that reads it produces the same video, so you can switch renderers without touching scripts.

## 1. FFmpeg compositor (default)

**What it does.** For each scene: a product photo composed onto a blurred 9:16 background, animated with `zoompan` (punch-in, zoom, pan); or a b-roll clip fitted over a blurred copy of itself. Segments are concatenated, then one pass burns in word-by-word captions and overlays with libass, mixes voice clips at their timeline positions, ducks music under the voice (`sidechaincompress`), normalises loudness to -14 LUFS (`loudnorm`) and writes H.264/AAC with `+faststart`.

**Why this way.**
- Frames are composed at 2× and zoomed down, which removes the jitter `zoompan` shows on small images.
- Every ffmpeg call runs with its working directory set to the files it reads, so filter graphs never contain absolute paths that need escaping.
- Text sizes come from measured glyph widths, so QA can check every overlay box against the platforms' safe zones before anything is published.

**Try it standalone.** A single Ken Burns shot with a caption, the core of the method:

```bash
ffmpeg -loop 1 -framerate 30 -i product.png -vf \
  "scale=2160:3840:force_original_aspect_ratio=increase,crop=2160:3840,\
zoompan=z='1+0.10*on/150':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1080x1920:fps=30,\
drawtext=fontfile=/path/Inter-Bold.otf:text='WATCH THIS':fontsize=80:fontcolor=white:borderw=6:x=(w-tw)/2:y=1100" \
  -frames:v 150 -c:v libx264 -pix_fmt yuv420p shot.mp4
```

**In the pipeline:** default renderer; `npm run vvs -- render <batchId>`.

## 2. Remotion (React)

**What it does.** The same render spec as a React composition (`src/render/remotion/Root.tsx`): `<Img>` with CSS camera moves, `<OffthreadVideo>` for b-roll, caption pages with the active word highlighted, `<Audio>` per voice clip and music whose volume drops while anyone speaks. The renderer bundles once per batch with the batch folder as `publicDir`, renders with headless Chrome, then applies the same loudness pass as FFmpeg.

**When to choose it.** When you want animated graphics, brand templates or designers working in React. It is slower to start (bundling + browser) and Remotion is source-available, not open source: companies above its size limit need a company licence (remotion.dev/license). Revideo (MIT, a Motion Canvas fork) is the open-source alternative if licensing matters.

**In the pipeline:** `npm run vvs -- render <batchId> --renderer remotion` (or `VVS_RENDERER=remotion`). Set `VVS_BROWSER_EXECUTABLE` if Chrome isn't found.

## 3. AI b-roll from your real product photos (image-to-video)

**What it does.** Sends a real product photo to an image-to-video model on fal's queue API (`submit → poll status_url → read response_url`) with a prompt that only asks for camera and light movement and forbids changing the product. The clip replaces that beat's still photo.

**Model choice (presets via `VVS_FAL_PRESET`):**

| Preset | Model | ~$/s | Notes |
|---|---|---|---|
| `kling-v3` (default) | `fal-ai/kling-video/v3/turbo/standard/image-to-video` | 0.09 | Most often favoured for product and label fidelity |
| `kling-v3-pro` | `fal-ai/kling-video/v3/turbo/pro/image-to-video` | 0.14 | Higher quality |
| `seedance-2` | `bytedance/seedance-2.0/image-to-video` | 0.30 | Lifestyle motion and physics; its reference-to-video endpoint accepts up to 9 product images |

Any other fal model works with `VVS_FAL_I2V_MODEL=<id>` and `VVS_FAL_EXTRA_INPUT='{"field":"value"}'` for its own input fields.

**Risks and guards.**
- Models corrupt labels and logos (3 of 6 damaged a wordmark in one test). Start from the real photo, keep prompts to camera moves, and keep Claude vision QA on: it fails videos where the product looks distorted.
- Cost cap: `VVS_MAX_COST_PER_VIDEO_USD` and `VVS_BROLL_MAX_PER_VIDEO` bound spend; b-roll is skipped (photo used instead) when the cap would be exceeded.
- Off automatically for Beauty/Personal Care/Health products whenever TikTok is a target (TikTok Shop rule from Oct 19, 2026).
- Turns on the AI label (TikTok `is_aigc`, YouTube `containsSyntheticMedia`).

**In the pipeline:** set `FAL_KEY` (b-roll turns on), then `render`.

## 4. AI presenter (talking avatar)

**What it does.** One image of a presenter plus your voiceover becomes a lip-synced talking clip. Options: Kling AI Avatar v2 on fal (about $0.056/s standard), OmniHuman (about $0.14–$0.16/s), MiniMax H3 Max lip sync (about $0.05–$0.32/s by resolution), or hosted tools (Arcads for realism, MakeUGC for product-in-hand, HeyGen for multilingual).

**Rules first.** The presenter can introduce and explain, but must never claim personal use ("I tried this") — that is a fake testimonial under the FTC rule that has covered AI-generated testimonials since October 2024. Label it as AI everywhere; EU AI Act Article 50 applies to realistic synthetic people. Do not use it for TikTok Shop Beauty, Personal Care or Health videos showing effects. Evidence on performance is mixed: one $100K Meta test had human UGC winning CTR and AI winning ROAS, and a 0.2 s lip-sync slip cut CTR 68% in another case — check sync on every clip.

**Code:**
```bash
# fal (Kling AI Avatar v2): your licensed avatar image + a voice clip from the pipeline
FAL_KEY=... npx tsx examples/avatar-presenter.ts avatar.png data/batches/<b>/assets/voice/c01/h0.wav hook-presenter.mp4

# HeyGen stock avatar reading a script, 1080×1920
HEYGEN_API_KEY=... npx tsx examples/heygen-avatar.ts <avatar_id> <voice_id> "Here's why this serum sells out."
```
To use a presenter clip as a hook, make it from that creative's hook voice clip (`assets/voice/<concept>/h<n>.wav`, so the lips match the voiceover), save it as `data/batches/<b>/creatives/<creativeId>/hook.mp4`, and re-render with `--force --only <creativeId>`. The clip replaces the hook visual, the video is labeled as AI-generated, and QA and review apply as usual.

## 5. Product URL → hosted AI ad (Creatify)

**What it does.** Creatify scrapes your product page and returns a finished avatar ad. It's the fastest way to get a very different concept into a test — run it as one more concept next to this pipeline's videos in the same ad set, and let the metrics decide.

```bash
CREATIFY_API_ID=... CREATIFY_API_KEY=... npx tsx examples/creatify-link-to-video.ts https://your-store.com/products/x
```
Bring the downloaded video through QA and review before publishing; hosted tools don't know your claim rules.

## 6. Hosted JSON rendering (Shotstack)

**What it does.** Converts a render spec into a Shotstack edit (image clips with zoom/slide effects, video clips, voice clips, rich-text captions and overlays, soundtrack) and renders it in the cloud. Use it when you render at a volume your machines can't, or from serverless code.

```bash
# Upload the batch folder to storage first; Shotstack fetches assets by URL.
SHOTSTACK_API_KEY=... PUBLIC_BASE_URL=https://cdn.example.com/batches/<b> \
  npx tsx examples/shotstack-render.ts data/batches/<b>/creatives/c01-h1/render-spec.json
```
Captions are page-level (no per-word highlight) in this example; Creatomate and JSON2Video are similar template APIs.

## 7. Platform-native generators

- **Meta Advantage+ creative:** image-to-video from up to 20 product photos (generally available since Oct 6, 2026). Meta reports advertisers using its video generation saw more than 3% higher conversion rates (self-reported).
- **TikTok Symphony Creative Studio:** free; product URL or image → video, licensed-actor avatars, dubbing into 30+ languages; everything is auto-labeled AI-generated. Symphony Agent builds storyboards from a product, trend or reference video.
- **YouTube Veo in Shorts:** 8-second generated clips inside the app, labeled and watermarked.

Use them as extra concepts in the same test ad set and compare them in Ads Manager. They have no concept attributes, so the learning loop ignores them; if one wins, recreate its angle and hook as a concept here so the next batches learn from it.

## Carousels (TikTok photo mode, Instagram)

`npm run vvs -- carousel <batchId>` turns each script into 5–10 slides (hook, one slide per beat, CTA with price) over the same product frames, plus a `post.json` with the caption. Slides carry full sentences so they work on mute. Reported results for photo mode vary and have no published methodology; test them like any other concept.

## Open-source projects worth learning from

| Project | Stack | What to take from it |
|---|---|---|
| [MoneyPrinterTurbo](https://www.github.com/harry0703/MoneyPrinterTurbo/blob/main/README-en.md) | Python, MoviePy, Pexels/Pixabay, Edge TTS, Whisper | Service split (LLM, voice, material, subtitles, video) behind one task orchestrator; word timings straight from TTS |
| [short-video-maker](https://glama.ai/mcp/servers/gyoridavid/short-video-maker) | Remotion, Kokoro TTS, Whisper, Pexels, MCP | Scenes as `text + search terms`; exposing the pipeline as an MCP tool for agents |
| [Remotion TikTok template](https://github.com/remotion-dev/template-tiktok) | Remotion, whisper.cpp | Word-level caption pages (`createTikTokStyleCaptions`) |
| [Editly](https://raw.githubusercontent.com/mifi/editly/master/README.md) | Node + FFmpeg, JSON5 specs | Declarative edit specs with streaming rendering |
| [Revideo](https://github.com/redotvideo/revideo) | TypeScript, Motion Canvas fork (MIT) | A permissively licensed alternative to Remotion |

Their main lesson matches the research: stock-footage faceless videos are the easiest to make and the hardest to monetize now. For selling products, build around the real product.
