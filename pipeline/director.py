"""Multi-provider zero-card AI Director Agent.

Converts any prompt into a coherent multi-scene storyboard JSON up to 300s (5 min).
Provider priority:
  1. Google Gemini API free tier (GEMINI_API_KEY) — default: gemini-3.8-flash / gemini-helium
  2. Groq Free API (GROQ_API_KEY)
  3. OpenRouter :free models (OPENROUTER_API_KEY)
  4. Deterministic local storyboard fallback (zero network / zero key required)
"""

from __future__ import annotations

import json
import math
import os
import re
from typing import Any

import requests

STYLE_PRESETS: dict[str, str] = {
    "cinematic": "photorealistic 35mm anamorphic cinematography, warm amber highlights, deep charcoal shadows, subtle film grain, cohesive color grading, no text, no watermark",
    "explainer": "clean editorial documentary aesthetic, crisp dark studio lighting, minimal geometric visual clarity, warm copper and alabaster palette, no text, no watermark",
    "anime": "high-budget theatrical anime cinematography, expressive lighting, painted atmospheric backgrounds, cohesive cel shading, golden hour rim light, no text, no watermark",
    "facts": "bold high-contrast photography, dramatic rim light, sharp focus editorial macro composition, dark moody backdrop, no text, no watermark",
}

DEFAULT_GEMINI_MODELS = [
    os.environ.get("GEMINI_MODEL", "gemini-3.8-flash"),
    "gemini-helium",
    "gemini-4-hydrogen",
]


def _extract_json(text: str) -> dict[str, Any]:
    """Extract the first valid JSON object from an LLM response."""
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.S)
    if fence:
        text = fence.group(1)
    start = text.find("{")
    end = text.rfind("}")
    if start == -1 or end == -1 or end <= start:
        raise ValueError("Model response did not contain a JSON object")
    return json.loads(text[start : end + 1])


def _build_system_prompt(
    prompt: str,
    duration_sec: int,
    aspect_ratio: str,
    style: str,
    language: str,
    mode: str,
) -> str:
    duration_sec = max(15, min(300, int(duration_sec)))
    avg_scene = 8 if duration_sec <= 90 else 10
    target_scenes = max(3, min(36, round(duration_sec / avg_scene)))
    style_desc = STYLE_PRESETS.get(style, STYLE_PRESETS["cinematic"])

    if mode == "kaggle_ai":
        visual_rule = (
            'Assign "ai_video" to up to 12 key shots and "ken_burns_image" to the rest '
            "(to stay cleanly inside free Kaggle dual-T4 quota)."
        )
    elif mode == "no_gpu":
        visual_rule = (
            'Use only "motion_graphic" and "ken_burns_image" (no "ai_video" clips).'
        )
    else:
        hero_count = max(1, min(8, target_scenes // 4))
        visual_rule = (
            f'Assign "ai_video" to {hero_count} high-impact hero scenes (opening hook, turning point, finale), '
            '"motion_graphic" to statistic/title/concept callout scenes, and "ken_burns_image" to the rest.'
        )

    return f"""You are an elite film director and screenwriter creating a {duration_sec}-second ({aspect_ratio}) video script.
User prompt: {prompt}
Narration language: {language}
Visual style lock: {style_desc}

Return ONLY valid JSON matching this exact schema (no markdown commentary):
{{
  "title": "Short punchy title (<= 8 words)",
  "logline": "One-sentence summary",
  "style_lock": "{style_desc}",
  "character_sheet": "Consistent subject/setting visual description reused across prompts, or empty string if abstract",
  "aspect_ratio": "{aspect_ratio}",
  "target_duration_sec": {duration_sec},
  "music_mood": "ambient cinematic | uplifting electronic | warm acoustic | tense minimal",
  "scenes": [
    {{
      "index": 1,
      "title": "2-4 word beat title",
      "visual_type": "ai_video | motion_graphic | ken_burns_image",
      "duration_sec": 8,
      "narration": "Natural spoken voiceover sentence(s) written strictly in {language}. Match ~2.3 words per second.",
      "on_screen_text": "Optional 2-6 word kinetic headline for motion_graphic scenes",
      "image_prompt": "Detailed visual prompt including style_lock and consistent subject details. No text or watermarks.",
      "video_prompt": "Camera movement + subject motion description for image-to-video animation (e.g. slow dolly-in, drifting mist).",
      "camera": "zoom_in | zoom_out | pan_left | pan_right"
    }}
  ]
}}

Rules:
- Produce exactly {target_scenes} scenes whose duration_sec values sum to roughly {duration_sec} seconds (<= 300 seconds total).
- {visual_rule}
- Write vivid, concise, retention-focused narration with a strong hook in Scene 1 and a clear closing beat.
- Keep narration purely speakable prose (no stage directions, no emojis, no asterisks).
"""


def _normalize_storyboard(
    data: dict[str, Any],
    prompt: str,
    duration_sec: int,
    aspect_ratio: str,
    style: str,
    mode: str,
) -> dict[str, Any]:
    style_desc = STYLE_PRESETS.get(style, STYLE_PRESETS["cinematic"])
    scenes = data.get("scenes") or []
    if not scenes:
        raise ValueError("Storyboard returned zero scenes")

    cleaned_scenes = []
    total = 0.0
    cameras = ["zoom_in", "pan_right", "zoom_out", "pan_left"]
    for i, raw in enumerate(scenes, start=1):
        vtype = str(raw.get("visual_type", "ken_burns_image")).lower().strip()
        if vtype not in {"ai_video", "motion_graphic", "ken_burns_image"}:
            vtype = "ken_burns_image"
        if mode == "no_gpu" and vtype == "ai_video":
            vtype = "ken_burns_image"

        dur = max(3.0, min(18.0, float(raw.get("duration_sec", 8))))
        if total + dur > 300.0:
            remaining = max(0.0, 300.0 - total)
            if remaining < 2.5:
                break
            dur = round(remaining, 1)
        total += dur

        narration = re.sub(r"[*_`#]+", "", str(raw.get("narration", "")).strip())
        if not narration:
            narration = f"Scene {i} brings the story forward."

        image_prompt = str(raw.get("image_prompt", "")).strip() or f"{prompt}, {style_desc}"
        if style_desc[:30] not in image_prompt:
            image_prompt = f"{image_prompt}. {style_desc}"

        camera = str(raw.get("camera", "")).strip()
        if camera not in cameras:
            camera = cameras[(i - 1) % len(cameras)]

        cleaned_scenes.append(
            {
                "index": len(cleaned_scenes) + 1,
                "title": str(raw.get("title", f"Beat {i}")).strip()[:48],
                "visual_type": vtype,
                "duration_sec": round(dur, 1),
                "narration": narration,
                "on_screen_text": str(raw.get("on_screen_text", "")).strip()[:64],
                "image_prompt": image_prompt,
                "video_prompt": str(raw.get("video_prompt", "Subtle cinematic dolly-in with natural atmospheric motion.")).strip(),
                "camera": camera,
            }
        )

    return {
        "title": str(data.get("title") or prompt[:48]).strip()[:72],
        "logline": str(data.get("logline") or prompt).strip()[:240],
        "style_lock": str(data.get("style_lock") or style_desc).strip(),
        "character_sheet": str(data.get("character_sheet") or "").strip(),
        "aspect_ratio": aspect_ratio if aspect_ratio in {"9:16", "16:9"} else "9:16",
        "target_duration_sec": min(300, int(duration_sec)),
        "music_mood": str(data.get("music_mood") or "ambient cinematic").strip(),
        "provider": str(data.get("_provider") or "unknown"),
        "scenes": cleaned_scenes,
    }


def _call_gemini(system_prompt: str, api_key: str) -> dict[str, Any]:
    last_err: Exception | None = None
    for model in DEFAULT_GEMINI_MODELS:
        if not model:
            continue
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
        payload = {
            "contents": [{"role": "user", "parts": [{"text": system_prompt}]}],
            "generationConfig": {
                "temperature": 0.7,
                "responseMimeType": "application/json",
            },
        }
        try:
            resp = requests.post(url, json=payload, timeout=60)
            if resp.status_code == 404:
                continue
            resp.raise_for_status()
            body = resp.json()
            text = body["candidates"][0]["content"]["parts"][0]["text"]
            parsed = _extract_json(text)
            parsed["_provider"] = f"gemini:{model}"
            return parsed
        except Exception as exc:  # noqa: BLE001
            last_err = exc
    raise RuntimeError(f"Gemini failed: {last_err}")


def _call_openai_compat(
    system_prompt: str, base_url: str, api_key: str, model: str, provider_name: str
) -> dict[str, Any]:
    headers = {
        "Authorization": f"Bearer {api_key}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": model,
        "messages": [
            {"role": "system", "content": "Output strictly valid JSON only."},
            {"role": "user", "content": system_prompt},
        ],
        "temperature": 0.7,
    }
    resp = requests.post(f"{base_url.rstrip('/')}/chat/completions", headers=headers, json=payload, timeout=60)
    resp.raise_for_status()
    text = resp.json()["choices"][0]["message"]["content"]
    parsed = _extract_json(text)
    parsed["_provider"] = provider_name
    return parsed


def _fallback_storyboard(
    prompt: str,
    duration_sec: int,
    aspect_ratio: str,
    style: str,
    mode: str,
) -> dict[str, Any]:
    """Guaranteed zero-key, offline-capable structured storyboard."""
    duration_sec = max(15, min(300, int(duration_sec)))
    scene_count = max(3, min(20, math.ceil(duration_sec / 10)))
    per_scene = round(duration_sec / scene_count, 1)
    style_desc = STYLE_PRESETS.get(style, STYLE_PRESETS["cinematic"])

    topic = prompt.strip().rstrip(".")
    beats = [
        ("The Hook", f"Most people miss what actually makes {topic} unforgettable. Watch closely as this unfolds.", "motion_graphic"),
        ("Setting the Scene", f"From the very first frame, {topic} pulls us into a world shaped by contrast, scale, and quiet tension.", "ai_video"),
        ("The Core Insight", f"Here is the shift that changes everything: every detail behind {topic} connects into one larger rhythm.", "ken_burns_image"),
        ("Rising Momentum", f"As the momentum builds, patterns emerge that turn a simple idea into a memorable visual moment.", "motion_graphic"),
        ("Turning Point", f"Then comes the decisive turn, where vision meets execution and the entire picture locks into focus.", "ai_video"),
        ("The Takeaway", f"That is the story behind {topic}. Save this short and share what you want to see next.", "ken_burns_image"),
    ]

    cameras = ["zoom_in", "pan_right", "zoom_out", "pan_left"]
    scenes = []
    for i in range(scene_count):
        beat_title, narration, vtype = beats[i % len(beats)]
        if mode == "no_gpu" and vtype == "ai_video":
            vtype = "ken_burns_image"
        scenes.append(
            {
                "index": i + 1,
                "title": beat_title if i < len(beats) else f"Chapter {i + 1}",
                "visual_type": vtype,
                "duration_sec": per_scene,
                "narration": narration,
                "on_screen_text": f"{topic[:34].upper()}" if i == 0 else beat_title.upper(),
                "image_prompt": f"{topic}, {beat_title.lower()} composition, {style_desc}",
                "video_prompt": "Smooth slow dolly push-in with subtle drifting light particles and natural motion.",
                "camera": cameras[i % len(cameras)],
            }
        )

    return {
        "title": topic[:56] or "Untitled Short",
        "logline": f"A concise {duration_sec}-second visual story exploring {topic}.",
        "style_lock": style_desc,
        "character_sheet": "",
        "aspect_ratio": aspect_ratio,
        "target_duration_sec": duration_sec,
        "music_mood": "ambient cinematic",
        "_provider": "local-template",
        "scenes": scenes,
    }


def generate_storyboard(
    prompt: str,
    duration_sec: int = 60,
    aspect_ratio: str = "9:16",
    style: str = "cinematic",
    language: str = "English",
    mode: str = "hybrid",
) -> dict[str, Any]:
    """Generate a normalized storyboard JSON using the best available zero-card LLM."""
    sys_prompt = _build_system_prompt(prompt, duration_sec, aspect_ratio, style, language, mode)

    gemini_key = os.environ.get("GEMINI_API_KEY", "").strip()
    groq_key = os.environ.get("GROQ_API_KEY", "").strip()
    openrouter_key = os.environ.get("OPENROUTER_API_KEY", "").strip()

    errors: list[str] = []
    if gemini_key:
        try:
            raw = _call_gemini(sys_prompt, gemini_key)
            return _normalize_storyboard(raw, prompt, duration_sec, aspect_ratio, style, mode)
        except Exception as exc:  # noqa: BLE001
            errors.append(str(exc))

    if groq_key:
        try:
            raw = _call_openai_compat(
                sys_prompt,
                "https://api.groq.com/openai/v1",
                groq_key,
                os.environ.get("GROQ_MODEL", "llama-3.3-70b-versatile"),
                "groq",
            )
            return _normalize_storyboard(raw, prompt, duration_sec, aspect_ratio, style, mode)
        except Exception as exc:  # noqa: BLE001
            errors.append(f"Groq failed: {exc}")

    if openrouter_key:
        try:
            raw = _call_openai_compat(
                sys_prompt,
                "https://openrouter.ai/api/v1",
                openrouter_key,
                os.environ.get("OPENROUTER_MODEL", "google/gemma-4-31b-it:free"),
                "openrouter-free",
            )
            return _normalize_storyboard(raw, prompt, duration_sec, aspect_ratio, style, mode)
        except Exception as exc:  # noqa: BLE001
            errors.append(f"OpenRouter failed: {exc}")

    if errors:
        print(f"[director] Falling back to local template after provider errors: {' | '.join(errors)}")
    raw = _fallback_storyboard(prompt, duration_sec, aspect_ratio, style, mode)
    return _normalize_storyboard(raw, prompt, duration_sec, aspect_ratio, style, mode)
