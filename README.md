# FrameZero — Zero-Cost AI Video & Shorts Studio (≤ 5 min, Web + Android)

A complete open-source **Web + installable Android PWA** and automated video pipeline that turns any prompt into a narrated, subtitled **1080p MP4** (9:16 Shorts/Reels or 16:9 YouTube, up to **5 minutes**) using **zero credit card** free tiers and open-weight models.

## What's Inside

| Folder | Purpose |
| :--- | :--- |
| `web/` | Mobile-first React + Vite + Vanilla CSS **installable Android PWA** with live Ken Burns storyboard preview, Web Speech narration, editable shot timeline, and cloud Library. |
| `pipeline/` | Python + FFmpeg + `edge-tts` engine supporting **Gemini API free tier** → **Groq** → **OpenRouter `:free`**, **Cloudflare FLUX** → **Pollinations.ai** → **Pixabay** → crisp editorial graphic cards, synced `.srt`/`.ass` captions, loudness normalization, and Android-safe H.264 MP4 export. |
| `kaggle/` | Ready-to-push **Kaggle `GPU T4 x2`** parallel batch worker (`Wan 2.2 TI2V-5B` default + hooks for `LTX-2.5 22B Distilled` / `MiniMax H3 Turbo`, all caches redirected to `/tmp`). |
| `worker/` | Lightweight **Cloudflare Worker** API gateway (100K free req/day, no card) triggering GitHub Actions without exposing your token in the browser. |
| `.github/workflows/` | Auto-deploy PWA to **GitHub Pages**, run headless **MP4 renders → GitHub Releases**, and optionally compile a native **Android `.apk`** via Capacitor. |

## Quick Local Test (No Keys Needed)

```bash
# 1. Run the video pipeline locally (produces out/final.mp4 + captions.srt + storyboard.json)
python3 pipeline/run_pipeline.py \
  --prompt "How black holes bend time" \
  --duration 30 --aspect 9:16 --mode no_gpu --resolution draft --output out

# 2. Run the Web / Android PWA
cd web && npm install && npm run dev
```

## Free Zero-Card Cloud Deployment (~10 Minutes)

1. **Push to GitHub** and turn on **Settings → Pages → GitHub Actions** (`deploy-pages.yml` publishes your live Web & Android PWA).
2. **Add optional free API keys** in **Settings → Secrets → Actions**:
   - `GEMINI_API_KEY` — free tier from Google AI Studio (`gemini-3.8-flash` / `gemini-helium`, no card)
   - `CF_ACCOUNT_ID` + `CF_API_TOKEN` — Cloudflare Workers AI FLUX (10K Neurons/day free, no card)
   - `KAGGLE_USERNAME` + `KAGGLE_KEY` — Kaggle `GPU T4 x2` (~30 GPU hrs/week free, phone-verified, no card)
   - `PIXABAY_API_KEY` — optional stock images *(avoid Pexels; new key issuance paused Dec 2026)*
   - `NTFY_TOPIC` — optional free Android push alert when your video finishes
3. **Deploy the gateway Worker (`worker/`):**
   - Set `GITHUB_OWNER` and `GITHUB_REPO` in `worker/wrangler.toml`.
   - Run `wrangler secret put GITHUB_TOKEN` (fine-grained PAT scoped to this repo with `Actions: R/W`, `Contents: R`), optionally `wrangler secret put APP_PASSCODE`, then `npm run deploy`.
4. **Install on Android:**
   - Open your GitHub Pages URL in Android Chrome and tap **Install App** (or **⋮ → Add to Home screen**).
   - *(Optional)* Run the **Build Android APK** workflow manually in GitHub Actions to download a native `.apk`.

## Free-Tier Limits & Notes
- GitHub Actions standard runners are **free & unlimited on public repos**, or **2,000 Linux min/month** on private repos.
- Keep `pipeline/` secrets strictly in GitHub Secrets & Worker Secrets; browser keys stay only in `localStorage`.
- Final MP4s are encoded with `libx264 -pix_fmt yuv420p -movflags +faststart -c:a aac` for smooth playback on Android Chrome, WhatsApp, YouTube Shorts, and Reels.
