"""Zero-cost neural voiceover + synced subtitle generation.

Uses Microsoft Edge neural voices via `edge-tts` (no API key, no GPU, English + Hindi + regional).
Falls back cleanly to timed silent WAV + proportional SRT/ASS cues if offline.
"""

from __future__ import annotations

import asyncio
import json
import math
import subprocess
import wave
from pathlib import Path
from typing import Any


def _probe_duration(media_path: Path) -> float:
    cmd = [
        "ffprobe",
        "-v",
        "error",
        "-show_entries",
        "format=duration",
        "-of",
        "default=noprint_wrappers=1:nokey=1",
        str(media_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=True)
    return max(0.5, float(res.stdout.strip()))


def _write_silence_wav(path: Path, duration_sec: float, sample_rate: int = 24000) -> None:
    frames = int(max(0.5, duration_sec) * sample_rate)
    with wave.open(str(path), "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(b"\x00\x00" * frames)


def _fmt_ass_time(seconds: float) -> str:
    seconds = max(0.0, seconds)
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = int(seconds % 60)
    cs = int(round((seconds - math.floor(seconds)) * 100))
    if cs >= 100:
        cs = 99
    return f"{h}:{m:02d}:{s:02d}.{cs:02d}"


def _fmt_srt_time(seconds: float) -> str:
    seconds = max(0.0, seconds)
    h = int(seconds // 3600)
    m = int((seconds % 3600) // 60)
    s = int(seconds % 60)
    ms = int(round((seconds - math.floor(seconds)) * 1000))
    if ms >= 1000:
        ms = 999
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"


def _chunk_caption_words(text: str, max_words: int = 6) -> list[str]:
    words = text.split()
    if not words:
        return []
    return [" ".join(words[i : i + max_words]) for i in range(0, len(words), max_words)]


async def _synth_edge_tts(text: str, voice: str, out_mp3: Path) -> list[dict[str, Any]]:
    import edge_tts

    communicate = edge_tts.Communicate(text, voice=voice, boundary="WordBoundary")
    word_marks: list[dict[str, Any]] = []
    with out_mp3.open("wb") as f:
        async for chunk in communicate.stream():
            if chunk["type"] == "audio":
                f.write(chunk["data"])
            elif chunk["type"] == "WordBoundary":
                start_s = chunk["offset"] / 10_000_000.0
                dur_s = chunk["duration"] / 10_000_000.0
                word_marks.append({"word": chunk["text"], "start": start_s, "end": start_s + dur_s})
    return word_marks


def synthesize_scene_audio(
    scene: dict[str, Any],
    voice: str,
    audio_dir: Path,
    allow_offline_fallback: bool = True,
) -> tuple[Path, float, list[dict[str, Any]]]:
    """Generate MP3 (or fallback WAV) and return (path, exact_duration, cues)."""
    audio_dir.mkdir(parents=True, exist_ok=True)
    idx = scene["index"]
    text = scene["narration"].strip()
    out_mp3 = audio_dir / f"scene_{idx:03d}.mp3"

    word_marks: list[dict[str, Any]] = []
    audio_path = out_mp3
    try:
        word_marks = asyncio.run(_synth_edge_tts(text, voice, out_mp3))
        if not out_mp3.exists() or out_mp3.stat().st_size < 100:
            raise RuntimeError("Empty audio output from edge-tts")
        dur = _probe_duration(out_mp3)
    except Exception as exc:  # noqa: BLE001
        if not allow_offline_fallback:
            raise
        print(f"[tts] edge-tts unavailable for scene {idx} ({exc}); using timed silent track.")
        audio_path = audio_dir / f"scene_{idx:03d}.wav"
        dur = max(3.0, float(scene.get("duration_sec", 6.0)))
        _write_silence_wav(audio_path, dur)

    # Group words into clean readable subtitle phrases (4–6 words per cue)
    cues: list[dict[str, Any]] = []
    if word_marks:
        chunk_size = 5
        for i in range(0, len(word_marks), chunk_size):
            group = word_marks[i : i + chunk_size]
            cues.append(
                {
                    "text": " ".join(w["word"] for w in group),
                    "start": group[0]["start"],
                    "end": max(group[0]["start"] + 0.35, group[-1]["end"]),
                }
            )
    else:
        chunks = _chunk_caption_words(text, max_words=6)
        step = dur / max(1, len(chunks))
        for i, chunk in enumerate(chunks):
            cues.append({"text": chunk, "start": i * step, "end": (i + 1) * step})

    # Add a subtle 0.25s breathing buffer so cuts never clip speech
    scene_dur = max(float(dur) + 0.25, 2.5)
    return audio_path, round(scene_dur, 3), cues


def write_subtitles(
    timeline_cues: list[dict[str, Any]],
    out_dir: Path,
    width: int,
    height: int,
) -> tuple[Path, Path]:
    """Write both SRT and styled ASS subtitle files for crisp mobile-first captions."""
    out_dir.mkdir(parents=True, exist_ok=True)
    srt_path = out_dir / "captions.srt"
    ass_path = out_dir / "captions.ass"

    srt_lines = []
    for i, cue in enumerate(timeline_cues, start=1):
        srt_lines.append(
            f"{i}\n{_fmt_srt_time(cue['start'])} --> {_fmt_srt_time(cue['end'])}\n{cue['text']}\n"
        )
    srt_path.write_text("\n".join(srt_lines), encoding="utf-8")

    is_vertical = height > width
    font_size = int(height * 0.036) if is_vertical else int(height * 0.046)
    margin_v = int(height * 0.15) if is_vertical else int(height * 0.085)
    margin_lr = int(width * 0.10)

    ass_header = f"""[Script Info]
ScriptType: v4.00+
PlayResX: {width}
PlayResY: {height}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,DejaVu Sans,{font_size},&H00F4F3EF,&H003064F2,&H000D0E10,&H80000000,-1,0,0,0,100,100,0,0,1,4,2,2,{margin_lr},{margin_lr},{margin_v},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
"""
    events = []
    for cue in timeline_cues:
        clean = cue["text"].replace("\n", " ").replace("{", "(").replace("}", ")")
        events.append(
            f"Dialogue: 0,{_fmt_ass_time(cue['start'])},{_fmt_ass_time(cue['end'])},Default,,0,0,0,,{clean}"
        )
    ass_path.write_text(ass_header + "\n".join(events) + "\n", encoding="utf-8")

    # Dump raw JSON cues too for web player sync
    (out_dir / "cues.json").write_text(json.dumps(timeline_cues, indent=2), encoding="utf-8")
    return srt_path, ass_path
