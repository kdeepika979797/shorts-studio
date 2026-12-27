"""Headless Kaggle GPU T4 x2 batch video generator worker.

Designed for Kaggle's free tier (~30 GPU hrs/week, phone-verified, no credit card):
- Redirects ALL model/HF/pip/Triton caches to /tmp so /kaggle/working (20 GB cap) stays clean
- Uses both NVIDIA T4 GPUs (cuda:0 and cuda:1) in parallel via ProcessPoolExecutor
- Defaults to Wan 2.2 TI2V-5B (Apache 2.0, FP16 + offload + VAE tiling) for reliable T4 execution
- For LTX-2.5 22B Distilled or MiniMax H3 Turbo (INT8), swap model_id / use Wan2GP or TeamAIQ recipes
"""

from __future__ import annotations

import json
import os
import subprocess
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

# MUST run before importing torch or diffusers
CACHE_ENV = {
    "HF_HOME": "/tmp/hf_cache",
    "HUGGINGFACE_HUB_CACHE": "/tmp/hf_cache/hub",
    "TORCH_HOME": "/tmp/torch_cache",
    "TORCHINDUCTOR_CACHE_DIR": "/tmp/inductor_cache",
    "TRITON_CACHE_DIR": "/tmp/triton_cache",
    "PIP_CACHE_DIR": "/tmp/pip_cache",
    "TMPDIR": "/tmp",
}
for k, v in CACHE_ENV.items():
    os.makedirs(v, exist_ok=True)
    os.environ[k] = v

OUT_DIR = Path("/kaggle/working/outputs")
OUT_DIR.mkdir(parents=True, exist_ok=True)

# Replaced automatically by pipeline/kaggle_dispatch.py when triggered remotely
_SENTINEL = "__JOBS_" + "JSON__"
_JOBS_RAW = r"""__JOBS_JSON__"""
JOBS = json.loads(_JOBS_RAW) if _JOBS_RAW != _SENTINEL else [
    {
        "index": 1,
        "prompt": "Slow cinematic dolly shot through a rain-slicked Tokyo rooftop at dusk, warm amber reflections, 35mm grain",
        "duration_sec": 3,
        "aspect_ratio": "9:16",
    },
    {
        "index": 2,
        "prompt": "Orbital station window looking down at swirling sunlit ocean clouds at golden hour, subtle camera drift",
        "duration_sec": 3,
        "aspect_ratio": "9:16",
    },
]


def ensure_deps() -> None:
    subprocess.run(
        [
            "pip",
            "install",
            "-q",
            "--upgrade",
            "diffusers",
            "transformers",
            "accelerate",
            "safetensors",
            "sentencepiece",
            "imageio[ffmpeg]",
        ],
        check=True,
    )


def render_one(task: tuple[int, dict]) -> str:
    gpu_id, job = task
    os.environ["CUDA_VISIBLE_DEVICES"] = str(gpu_id)

    import torch
    from diffusers import AutoencoderKLWan, WanPipeline
    from diffusers.utils import export_to_video

    model_id = os.environ.get("VIDEO_MODEL_ID", "Wan-AI/Wan2.2-TI2V-5B-Diffusers")
    aspect = job.get("aspect_ratio", "9:16")
    width, height = (480, 832) if aspect == "9:16" else (832, 480)
    num_frames = 49 if job.get("duration_sec", 3) <= 3.5 else 65

    print(f"[GPU {gpu_id}] Loading {model_id} for scene {job['index']} ({width}x{height}, {num_frames}f)...")
    vae = AutoencoderKLWan.from_pretrained(model_id, subfolder="vae", torch_dtype=torch.float32)
    pipe = WanPipeline.from_pretrained(model_id, vae=vae, torch_dtype=torch.float16)
    pipe.enable_model_cpu_offload()
    pipe.vae.enable_tiling()

    frames = pipe(
        prompt=job["prompt"],
        height=height,
        width=width,
        num_frames=num_frames,
        num_inference_steps=25,
        guidance_scale=5.0,
    ).frames[0]

    out_path = OUT_DIR / f"ai_clip_{job['index']:03d}.mp4"
    export_to_video(frames, str(out_path), fps=16)
    print(f"[GPU {gpu_id}] Saved {out_path}")
    return str(out_path)


def main() -> None:
    print("Checking dual T4 GPUs...")
    print(subprocess.check_output(["nvidia-smi", "--query-gpu=index,name,memory.total", "--format=csv,noheader"]).decode())
    ensure_deps()

    tasks = [(i % 2, job) for i, job in enumerate(JOBS)]
    # Two parallel workers — one per 15 GB T4 card
    with ProcessPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(render_one, tasks))

    manifest = OUT_DIR / "manifest.json"
    manifest.write_text(json.dumps({"clips": results}, indent=2), encoding="utf-8")
    print(f"Completed {len(results)} clip(s).")


if __name__ == "__main__":
    main()
