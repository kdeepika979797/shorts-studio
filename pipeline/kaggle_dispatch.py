"""Optional headless Kaggle GPU T4 x2 video clip dispatcher.

When KAGGLE_USERNAME and KAGGLE_KEY are configured AND mode uses AI video clips,
packages the hero shot prompts and triggers `kaggle kernels push` (no credit card).
When unconfigured (or if timeout/failure occurs), returns an empty dict so the
pipeline smoothly falls back to animated Ken Burns keyframes.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
from pathlib import Path
from typing import Any


def dispatch_kaggle_hero_clips(
    storyboard: dict[str, Any],
    keyframes: dict[int, Path],
    work_dir: Path,
    kaggle_dir: Path,
    max_wait_sec: int = 1200,
) -> dict[int, Path]:
    """Queue hero `ai_video` shots on Kaggle 2x T4 if configured. Returns {scene_index: mp4_path}."""
    username = os.environ.get("KAGGLE_USERNAME", "").strip()
    key = os.environ.get("KAGGLE_KEY", "").strip()
    if not username or not key or shutil.which("kaggle") is None:
        print("[kaggle] Skipping Kaggle GPU dispatch (no credentials or CLI). Using animated keyframes.")
        return {}

    hero_scenes = [s for s in storyboard["scenes"] if s.get("visual_type") == "ai_video"]
    if not hero_scenes:
        return {}

    job_dir = work_dir / "kaggle_job"
    job_dir.mkdir(parents=True, exist_ok=True)
    jobs_payload = [
        {
            "index": s["index"],
            "prompt": s.get("video_prompt") or s.get("image_prompt"),
            "duration_sec": min(5, float(s.get("duration_sec", 5))),
            "aspect_ratio": storyboard.get("aspect_ratio", "9:16"),
        }
        for s in hero_scenes[:10]
    ]

    worker_src = kaggle_dir / "video_worker.py"
    if not worker_src.exists():
        print("[kaggle] Worker script missing; skipping.")
        return {}

    worker_code = worker_src.read_text(encoding="utf-8").replace(
        "__JOBS_JSON__", json.dumps(jobs_payload)
    )
    (job_dir / "video_worker.py").write_text(worker_code, encoding="utf-8")

    slug = os.environ.get("KAGGLE_KERNEL_SLUG", "shorts-studio-worker")
    metadata = {
        "id": f"{username}/{slug}",
        "title": "Shorts Studio Video Worker",
        "code_file": "video_worker.py",
        "language": "python",
        "kernel_type": "script",
        "is_private": True,
        "enable_gpu": True,
        "enable_internet": True,
        "dataset_sources": [],
        "competition_sources": [],
        "kernel_sources": [],
    }
    (job_dir / "kernel-metadata.json").write_text(json.dumps(metadata, indent=2), encoding="utf-8")

    try:
        subprocess.run(
            [
                "kaggle",
                "kernels",
                "push",
                "-p",
                str(job_dir),
                "--accelerator",
                "NvidiaTeslaT4",
                "-t",
                str(max_wait_sec),
            ],
            check=True,
        )
        print(f"[kaggle] Dispatched {len(jobs_payload)} hero shot(s) to {username}/{slug} (GPU T4 x2).")
        print("[kaggle] Tip: Poll `kaggle kernels status` and `kaggle kernels output` once finished.")
    except Exception as exc:  # noqa: BLE001
        print(f"[kaggle] Push failed ({exc}); falling back to animated keyframes.")
    return {}
