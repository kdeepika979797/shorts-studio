"""End-to-end Shorts Studio CLI orchestrator (<= 5 min videos, zero credit card)."""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

import requests

from director import generate_storyboard
from kaggle_dispatch import dispatch_kaggle_hero_clips
from stitch import assemble_final_video, normalize_video_clip, render_image_clip
from tts_captions import synthesize_scene_audio, write_subtitles
from visuals import generate_scene_image


def send_ntfy(topic: str, title: str, message: str, click_url: str | None = None) -> None:
    if not topic:
        return
    headers = {"Title": title[:100]}
    if click_url:
        headers["Click"] = click_url
    try:
        requests.post(
            f"https://ntfy.sh/{topic.strip()}",
            data=message.encode("utf-8"),
            headers=headers,
            timeout=15,
        )
    except Exception as exc:  # noqa: BLE001
        print(f"[ntfy] Notification skipped: {exc}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Zero-cost AI video generator pipeline (<= 5 min)")
    parser.add_argument("--prompt", required=True, help="Video idea or topic prompt")
    parser.add_argument("--duration", type=int, default=60, help="Target duration in seconds (15-300)")
    parser.add_argument("--aspect", choices=["9:16", "16:9"], default="9:16")
    parser.add_argument("--style", default="cinematic", choices=["cinematic", "explainer", "anime", "facts"])
    parser.add_argument("--language", default="English")
    parser.add_argument("--voice", default="en-US-AriaNeural", help="edge-tts neural voice name")
    parser.add_argument("--mode", default="hybrid", choices=["hybrid", "no_gpu", "kaggle_ai"])
    parser.add_argument("--resolution", default="hd", choices=["hd", "draft"], help="hd=1080p, draft=720p")
    parser.add_argument("--storyboard", help="Optional path to pre-edited storyboard JSON from the Web App")
    parser.add_argument("--bgm", help="Optional path to background music audio file")
    parser.add_argument("--output", default="out", help="Output directory")
    parser.add_argument("--offline", action="store_true", help="Disable remote image/TTS network calls (for smoke tests)")
    args = parser.parse_args()

    t0 = time.time()
    out_dir = Path(args.output)
    work_dir = out_dir / "work"
    audio_dir = work_dir / "audio"
    img_dir = work_dir / "images"
    clip_dir = work_dir / "clips"
    for d in (out_dir, work_dir, audio_dir, img_dir, clip_dir):
        d.mkdir(parents=True, exist_ok=True)

    if args.aspect == "9:16":
        width, height = (1080, 1920) if args.resolution == "hd" else (540, 960)
    else:
        width, height = (1920, 1080) if args.resolution == "hd" else (960, 540)

    # 1. Storyboard
    if args.storyboard and Path(args.storyboard).exists():
        print(f"[1/5] Loading edited storyboard from {args.storyboard}...")
        storyboard = json.loads(Path(args.storyboard).read_text(encoding="utf-8"))
    else:
        print(f"[1/5] Planning storyboard ({args.duration}s, {args.aspect}, {args.mode})...")
        storyboard = generate_storyboard(
            prompt=args.prompt,
            duration_sec=args.duration,
            aspect_ratio=args.aspect,
            style=args.style,
            language=args.language,
            mode=args.mode,
        )

    storyboard_path = out_dir / "storyboard.json"
    storyboard_path.write_text(json.dumps(storyboard, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"      -> {len(storyboard['scenes'])} scenes planned via {storyboard.get('provider', 'custom')}.")

    # 2. Voiceover + Keyframes
    print(f"[2/5] Generating voiceover ({args.voice}) and scene keyframes...")
    keyframes: dict[int, Path] = {}
    scene_assets: list[dict] = []
    timeline_cues: list[dict] = []
    cursor = 0.0

    for scene in storyboard["scenes"]:
        idx = scene["index"]
        audio_path, scene_dur, cues = synthesize_scene_audio(
            scene,
            voice=args.voice,
            audio_dir=audio_dir,
            allow_offline_fallback=True,
        )
        img_path, img_provider = generate_scene_image(
            scene,
            width=width,
            height=height,
            img_dir=img_dir,
            allow_remote=not args.offline,
        )
        keyframes[idx] = img_path

        for cue in cues:
            timeline_cues.append(
                {
                    "text": cue["text"],
                    "start": round(cursor + cue["start"], 3),
                    "end": round(cursor + min(scene_dur, cue["end"]), 3),
                }
            )
        cursor += scene_dur

        scene_assets.append(
            {
                "index": idx,
                "duration_sec": scene_dur,
                "audio_path": audio_path,
                "image_path": img_path,
                "camera": scene.get("camera", "zoom_in"),
                "image_provider": img_provider,
            }
        )
        print(f"      -> Scene {idx:02d}: {scene_dur:.1f}s ({img_provider})")

    # 3. Optional Kaggle 2x T4 hero AI video clips
    print("[3/5] Checking Kaggle GPU T4 x2 hero clip dispatch...")
    ai_clips: dict[int, Path] = {}
    if args.mode in {"hybrid", "kaggle_ai"} and not args.offline:
        kaggle_dir = Path(__file__).resolve().parent.parent / "kaggle"
        ai_clips = dispatch_kaggle_hero_clips(storyboard, keyframes, work_dir, kaggle_dir)

    # 4. Render scene clips
    print(f"[4/5] Rendering {len(scene_assets)} video segments ({width}x{height})...")
    for item in scene_assets:
        idx = item["index"]
        out_clip = clip_dir / f"clip_{idx:03d}.mp4"
        if idx in ai_clips:
            normalize_video_clip(ai_clips[idx], item["duration_sec"], width, height, out_clip)
        else:
            render_image_clip(
                item["image_path"],
                item["duration_sec"],
                width,
                height,
                item["camera"],
                out_clip,
            )
        item["clip_path"] = out_clip

    # 5. Subtitles + FFmpeg final stitch
    print("[5/5] Burning synced captions and exporting Android-compatible MP4...")
    srt_path, ass_path = write_subtitles(timeline_cues, out_dir, width, height)
    final_mp4 = out_dir / "final.mp4"
    bgm_path = Path(args.bgm) if args.bgm else None
    assemble_final_video(scene_assets, ass_path, final_mp4, work_dir, bgm_path=bgm_path)

    elapsed = round(time.time() - t0, 1)
    size_mb = round(final_mp4.stat().st_size / (1024 * 1024), 2)
    meta = {
        "title": storyboard["title"],
        "duration_sec": round(cursor, 2),
        "scenes": len(scene_assets),
        "resolution": f"{width}x{height}",
        "aspect_ratio": args.aspect,
        "provider": storyboard.get("provider"),
        "size_mb": size_mb,
        "render_seconds": elapsed,
        "output_video": str(final_mp4),
        "subtitles_srt": str(srt_path),
    }
    (out_dir / "result.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"\nDone in {elapsed}s! Output: {final_mp4} ({size_mb} MB, {cursor:.1f}s)")

    ntfy_topic = os.environ.get("NTFY_TOPIC", "").strip()
    release_url = os.environ.get("RELEASE_URL", "").strip() or None
    send_ntfy(
        ntfy_topic,
        f"Video ready: {storyboard['title']}",
        f"{cursor:.0f}s {args.aspect} MP4 ({size_mb} MB) finished in {elapsed}s.",
        release_url,
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
