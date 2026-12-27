# Kaggle Dual-T4 GPU Worker (Free, No Credit Card)

Kaggle provides **2× NVIDIA T4 (15 GB each)** for **~30 GPU hours/week** (resets Saturday 00:00 UTC) with **phone verification only — no credit card required**. *(Note: Tesla P100 was retired Sept 15, 2026.)*

## Manual Run
1. Copy `video_worker.py` into a new Kaggle Notebook (or push with CLI below).
2. Set **Settings → Accelerator → GPU T4 x2** and enable **Internet**.
3. Click **Save Version → Save & Run All (Commit)** so it runs even with the browser closed.
4. Download `outputs/ai_clip_*.mp4` from the notebook's Output tab.

## Automated Headless Run (GitHub Actions)
1. Go to Kaggle **Settings → API → Create New Token** (downloads `kaggle.json`).
2. Add `KAGGLE_USERNAME` and `KAGGLE_KEY` to your GitHub repository **Secrets**.
3. `pipeline/kaggle_dispatch.py` pushes jobs automatically via:
   ```bash
   kaggle kernels push -p kaggle/ --accelerator NvidiaTeslaT4
   ```

## Upgrading to Synchronized Audio + Video (`LTX-2.5` / `MiniMax H3`)
- This default worker uses **`Wan-AI/Wan2.2-TI2V-5B-Diffusers`** (Apache 2.0) because it runs reliably on 15 GB T4 GPUs with FP16 + offloading + VAE tiling.
- For **native audio + lip-sync**, check `TeamAIQ/Colab-notebooks` for Kaggle `T4 x2` INT8 recipes for **LTX-2.5 22B Distilled (8-step)** and **MiniMax H3 Turbo (4-step)**. *(Note: India is eligible under MiniMax H3's Community License; exclude US/EU/UK/KR.)*
