"""FFmpeg video assembler — Android/YouTube-ready H.264 MP4 output.

Features:
  - Smooth Ken Burns zoom/pan for still keyframes (no jitter!)
  - Native support for rendered AI video clips (auto-scaled/loop-trimmed to narration duration)
  - Exact scene timing matched to TTS narration audio
  - Optional background music bed with volume ducking
  - Burned mobile-first ASS subtitles + audio loudness normalization (loudnorm)
  - Encoded with libx264 + yuv420p + faststart for instant Android Chrome / Shorts / Reels playback
"""

from __future__ import annotations

import subprocess
from pathlib import Path
from typing import Any


def _run_ffmpeg(args: list[str]) -> None:
    cmd = ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", *args]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"FFmpeg failed:\n{res.stderr}")


def render_image_clip(
    image_path: Path,
    duration_sec: float,
    width: int,
    height: int,
    camera: str,
    out_clip: Path,
    fps: int = 30,
) -> Path:
    """Turn a keyframe image into a smooth Ken Burns MP4 clip."""
    frames = max(1, int(round(duration_sec * fps)))
    # Render zoompan on slightly upscaled source to avoid sub-pixel shimmer
    scale_w = width * 2
    scale_h = height * 2

    if camera == "zoom_out":
        z_expr = f"if(eq(on,1),1.12,max(1.0,1.12-0.12*on/{frames}))"
        x_expr = "iw/2-(iw/zoom/2)"
        y_expr = "ih/2-(ih/zoom/2)"
    elif camera == "pan_right":
        z_expr = "1.10"
        x_expr = f"(iw-iw/zoom)*on/{frames}"
        y_expr = "ih/2-(ih/zoom/2)"
    elif camera == "pan_left":
        z_expr = "1.10"
        x_expr = f"(iw-iw/zoom)*(1-on/{frames})"
        y_expr = "ih/2-(ih/zoom/2)"
    else:  # zoom_in
        z_expr = f"min(1.12,1.0+0.12*on/{frames})"
        x_expr = "iw/2-(iw/zoom/2)"
        y_expr = "ih/2-(ih/zoom/2)"

    vf = (
        f"scale={scale_w}:{scale_h}:force_original_aspect_ratio=increase,"
        f"crop={scale_w}:{scale_h},"
        f"zoompan=z='{z_expr}':x='{x_expr}':y='{y_expr}':d={frames}:s={width}x{height}:fps={fps},"
        f"fade=t=in:st=0:d=0.2,fade=t=out:st={max(0.1, duration_sec - 0.2):.3f}:d=0.2,"
        f"format=yuv420p"
    )
    _run_ffmpeg(
        [
            "-i",
            str(image_path),
            "-vf",
            vf,
            "-t",
            f"{duration_sec:.3f}",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "21",
            "-an",
            str(out_clip),
        ]
    )
    return out_clip


def normalize_video_clip(
    video_path: Path,
    duration_sec: float,
    width: int,
    height: int,
    out_clip: Path,
    fps: int = 30,
) -> Path:
    """Scale, crop, and loop/trim an AI-generated clip to match the scene narration length."""
    vf = (
        f"scale={width}:{height}:force_original_aspect_ratio=increase,"
        f"crop={width}:{height},fps={fps},"
        f"fade=t=in:st=0:d=0.2,fade=t=out:st={max(0.1, duration_sec - 0.2):.3f}:d=0.2,"
        f"format=yuv420p"
    )
    _run_ffmpeg(
        [
            "-stream_loop",
            "-1",
            "-i",
            str(video_path),
            "-vf",
            vf,
            "-t",
            f"{duration_sec:.3f}",
            "-c:v",
            "libx264",
            "-preset",
            "veryfast",
            "-crf",
            "21",
            "-an",
            str(out_clip),
        ]
    )
    return out_clip


def assemble_final_video(
    scene_items: list[dict[str, Any]],
    ass_path: Path,
    out_mp4: Path,
    work_dir: Path,
    bgm_path: Path | None = None,
) -> Path:
    """Concatenate all scene clips + narration tracks, burn ASS subtitles, normalize audio."""
    work_dir.mkdir(parents=True, exist_ok=True)
    concat_video_txt = work_dir / "concat_video.txt"
    concat_audio_txt = work_dir / "concat_audio.txt"

    v_lines = []
    a_lines = []
    for item in scene_items:
        clip_p = Path(item["clip_path"]).resolve()
        audio_p = Path(item["audio_path"]).resolve()
        dur = float(item["duration_sec"])
        v_lines.append(f"file '{clip_p}'\n")
        # Pad each narration segment to the exact scene duration so video/audio stay locked
        padded_wav = work_dir / f"aud_pad_{item['index']:03d}.wav"
        _run_ffmpeg(
            [
                "-i",
                str(audio_p),
                "-af",
                f"apad=whole_dur={dur:.3f}",
                "-t",
                f"{dur:.3f}",
                "-ar",
                "44100",
                "-ac",
                "2",
                str(padded_wav),
            ]
        )
        a_lines.append(f"file '{padded_wav.resolve()}'\n")

    concat_video_txt.write_text("".join(v_lines), encoding="utf-8")
    concat_audio_txt.write_text("".join(a_lines), encoding="utf-8")

    raw_video = work_dir / "merged_video.mp4"
    raw_audio = work_dir / "merged_audio.wav"

    _run_ffmpeg(["-f", "concat", "-safe", "0", "-i", str(concat_video_txt), "-c", "copy", str(raw_video)])
    _run_ffmpeg(["-f", "concat", "-safe", "0", "-i", str(concat_audio_txt), "-c", "copy", str(raw_audio)])

    # Escape ASS path safely for FFmpeg subtitles filter
    ass_escaped = str(ass_path.resolve()).replace("\\", "/").replace(":", "\\:")

    if bgm_path and bgm_path.exists():
        _run_ffmpeg(
            [
                "-i",
                str(raw_video),
                "-i",
                str(raw_audio),
                "-stream_loop",
                "-1",
                "-i",
                str(bgm_path),
                "-filter_complex",
                (
                    f"[0:v]ass='{ass_escaped}'[v];"
                    "[2:a]volume=0.14[bgm];"
                    "[1:a][bgm]amix=inputs=2:duration=first:dropout_transition=2,"
                    "loudnorm=I=-16:TP=-1.5:LRA=11[a]"
                ),
                "-map",
                "[v]",
                "-map",
                "[a]",
                "-c:v",
                "libx264",
                "-preset",
                "medium",
                "-crf",
                "22",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart",
                "-c:a",
                "aac",
                "-b:a",
                "160k",
                "-shortest",
                str(out_mp4),
            ]
        )
    else:
        _run_ffmpeg(
            [
                "-i",
                str(raw_video),
                "-i",
                str(raw_audio),
                "-vf",
                f"ass='{ass_escaped}'",
                "-af",
                "loudnorm=I=-16:TP=-1.5:LRA=11",
                "-c:v",
                "libx264",
                "-preset",
                "medium",
                "-crf",
                "22",
                "-pix_fmt",
                "yuv420p",
                "-movflags",
                "+faststart",
                "-c:a",
                "aac",
                "-b:a",
                "160k",
                "-shortest",
                str(out_mp4),
            ]
        )
    return out_mp4
