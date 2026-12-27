"""Multi-provider zero-card visual asset generator.

Provider fallback chain (guarantees every scene renders cleanly):
  1. Motion graphic card (PIL editorial cinema frame — instant, zero GPU, crisp typography)
  2. Cloudflare Workers AI FLUX (if CF_ACCOUNT_ID + CF_API_TOKEN env vars are set)
  3. Pollinations.ai Free API Classic (zero API key, FLUX core)
  4. Pixabay Image API (if PIXABAY_API_KEY env var is set — note Pexels paused new keys in Dec 2026)
  5. High-craft procedural editorial fallback canvas (guaranteed offline success)
"""

from __future__ import annotations

import hashlib
import os
import urllib.parse
from pathlib import Path
from typing import Any

import requests
from PIL import Image, ImageDraw, ImageFilter, ImageFont

PALETTES = [
    ((18, 19, 23), (58, 30, 22), (242, 100, 48)),   # obsidian + cinema ember
    ((15, 22, 28), (24, 52, 62), (218, 165, 92)),   # slate + warm gold
    ((22, 18, 16), (62, 42, 28), (235, 130, 74)),   # espresso + copper
    ((14, 18, 22), (38, 46, 56), (229, 196, 145)),  # graphite + parchment
]


def _load_font(size: int, bold: bool = True) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf" if bold else "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ]
    for path in candidates:
        if Path(path).exists():
            return ImageFont.truetype(path, size=size)
    return ImageFont.load_default()


def _make_editorial_card(
    width: int,
    height: int,
    scene: dict[str, Any],
    out_path: Path,
    seed_key: str,
) -> Path:
    """Render a crisp, high-craft cinema graphic frame (used for motion_graphic or offline fallback)."""
    digest = int(hashlib.sha256(seed_key.encode("utf-8")).hexdigest()[:8], 16)
    c_top, c_bottom, accent = PALETTES[digest % len(PALETTES)]

    img = Image.new("RGB", (width, height), c_top)
    draw = ImageDraw.Draw(img)

    # Smooth vertical atmospheric gradient
    for y in range(height):
        t = y / max(1, height - 1)
        r = int(c_top[0] * (1 - t) + c_bottom[0] * t)
        g = int(c_top[1] * (1 - t) + c_bottom[1] * t)
        b = int(c_top[2] * (1 - t) + c_bottom[2] * t)
        draw.line([(0, y), (width, y)], fill=(r, g, b))

    # Soft diffused light orb (no harsh neon glow)
    orb = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    od = ImageDraw.Draw(orb)
    cx = int(width * (0.28 + 0.44 * ((digest % 100) / 100.0)))
    cy = int(height * (0.25 + 0.35 * (((digest // 100) % 100) / 100.0)))
    rad = int(min(width, height) * 0.48)
    od.ellipse((cx - rad, cy - rad, cx + rad, cy + rad), fill=(accent[0], accent[1], accent[2], 58))
    orb = orb.filter(ImageFilter.GaussianBlur(radius=int(min(width, height) * 0.14)))
    img = Image.alpha_composite(img.convert("RGBA"), orb).convert("RGB")
    draw = ImageDraw.Draw(img)

    # Subtle translucent architectural hairline frame via RGBA overlay
    pad = int(min(width, height) * 0.08)
    inner_w = width - 2 * pad - 64
    frame_overlay = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    fd = ImageDraw.Draw(frame_overlay)
    fd.rectangle([pad, pad, width - pad, height - pad], outline=(244, 243, 239, 42), width=2)
    img = Image.alpha_composite(img.convert("RGBA"), frame_overlay).convert("RGB")
    draw = ImageDraw.Draw(img)

    # Scene index marker
    idx_label = f"SCENE {scene['index']:02d}"
    font_small = _load_font(max(18, int(min(width, height) * 0.030)), bold=True)
    draw.text((pad + 32, pad + 30), idx_label, font=font_small, fill=accent)

    # Pixel-accurate word wrapping for main editorial headline
    headline = (scene.get("on_screen_text") or scene.get("title") or "").strip().upper()
    if headline:
        title_size = int(min(width, height) * (0.068 if height > width else 0.082))
        font_title = _load_font(max(30, title_size), bold=True)
        words = headline.split()
        wrapped: list[str] = []
        current = ""
        for word in words:
            candidate = f"{current} {word}".strip()
            if draw.textlength(candidate, font=font_title) <= inner_w or not current:
                current = candidate
            else:
                wrapped.append(current)
                current = word
        if current:
            wrapped.append(current)
        wrapped = wrapped[:4]

        line_h = int(title_size * 1.22)
        block_h = line_h * len(wrapped)
        y_start = int((height - block_h) * 0.40)
        for line in wrapped:
            draw.text((pad + 32, y_start), line, font=font_title, fill=(244, 243, 239))
            y_start += line_h

        # Accent rule beneath headline
        bar_y = y_start + 16
        draw.rectangle([pad + 32, bar_y, pad + 32 + int(width * 0.18), bar_y + 7], fill=accent)

        # Beat label tucked right beneath accent bar (well clear of burned bottom captions)
        sub = scene.get("title", "").strip()
        if sub and sub.upper() != headline:
            font_sub = _load_font(max(18, int(min(width, height) * 0.032)), bold=False)
            draw.text((pad + 32, bar_y + 24), sub, font=font_sub, fill=(185, 185, 192))

    img.save(out_path, quality=95)
    return out_path


def _try_cloudflare_flux(prompt: str, width: int, height: int, out_path: Path) -> bool:
    acc = os.environ.get("CF_ACCOUNT_ID", "").strip()
    token = os.environ.get("CF_API_TOKEN", "").strip()
    if not acc or not token:
        return False
    model = os.environ.get("CF_IMAGE_MODEL", "@cf/black-forest-labs/flux-1-schnell")
    url = f"https://api.cloudflare.com/client/v4/accounts/{acc}/ai/run/{model}"
    resp = requests.post(
        url,
        headers={"Authorization": f"Bearer {token}"},
        json={"prompt": prompt, "num_steps": 6},
        timeout=60,
    )
    resp.raise_for_status()
    ctype = resp.headers.get("content-type", "")
    raw = resp.content
    if "application/json" in ctype:
        import base64

        b64 = resp.json().get("result", {}).get("image", "")
        if not b64:
            return False
        raw = base64.b64decode(b64)
    out_path.write_bytes(raw)
    _resize_cover(out_path, width, height)
    return True


def _try_pollinations(prompt: str, width: int, height: int, seed: int, out_path: Path) -> bool:
    encoded = urllib.parse.quote(prompt[:600])
    # Clamp dimensions to keep free requests fast and reliable
    req_w = 720 if width <= height else 1024
    req_h = 1280 if height > width else 576
    url = (
        f"https://image.pollinations.ai/prompt/{encoded}"
        f"?width={req_w}&height={req_h}&seed={seed}&nologo=true&model=flux"
    )
    resp = requests.get(url, timeout=60)
    resp.raise_for_status()
    if len(resp.content) < 4000:
        return False
    out_path.write_bytes(resp.content)
    _resize_cover(out_path, width, height)
    return True


def _try_pixabay(query: str, width: int, height: int, out_path: Path) -> bool:
    key = os.environ.get("PIXABAY_API_KEY", "").strip()
    if not key:
        return False
    orientation = "vertical" if height > width else "horizontal"
    resp = requests.get(
        "https://pixabay.com/api/",
        params={
            "key": key,
            "q": query[:80],
            "image_type": "photo",
            "orientation": orientation,
            "per_page": 5,
            "safesearch": "true",
        },
        timeout=30,
    )
    resp.raise_for_status()
    hits = resp.json().get("hits") or []
    if not hits:
        return False
    img_url = hits[0].get("largeImageURL") or hits[0].get("webformatURL")
    if not img_url:
        return False
    dl = requests.get(img_url, timeout=45)
    dl.raise_for_status()
    out_path.write_bytes(dl.content)
    _resize_cover(out_path, width, height)
    return True


def _resize_cover(path: Path, target_w: int, target_h: int) -> None:
    with Image.open(path) as im:
        im = im.convert("RGB")
        src_ratio = im.width / max(1, im.height)
        dst_ratio = target_w / max(1, target_h)
        if src_ratio > dst_ratio:
            new_h = target_h
            new_w = int(target_h * src_ratio)
        else:
            new_w = target_w
            new_h = int(target_w / src_ratio)
        resized = im.resize((new_w, new_h), Image.Resampling.LANCZOS)
        left = (new_w - target_w) // 2
        top = (new_h - target_h) // 2
        cropped = resized.crop((left, top, left + target_w, top + target_h))
        cropped.save(path, quality=92)


def generate_scene_image(
    scene: dict[str, Any],
    width: int,
    height: int,
    img_dir: Path,
    allow_remote: bool = True,
) -> tuple[Path, str]:
    """Generate a keyframe image for a scene. Returns (path, provider_used)."""
    img_dir.mkdir(parents=True, exist_ok=True)
    idx = scene["index"]
    out_path = img_dir / f"scene_{idx:03d}.jpg"

    if scene.get("visual_type") == "motion_graphic":
        _make_editorial_card(width, height, scene, out_path, f"mg-{idx}-{scene.get('title', '')}")
        return out_path, "editorial-card"

    prompt = scene.get("image_prompt", scene.get("title", "cinematic scene"))
    seed = int(hashlib.sha256(f"{idx}:{prompt}".encode()).hexdigest()[:6], 16)

    if allow_remote:
        for name, fn in [
            ("cloudflare-flux", lambda: _try_cloudflare_flux(prompt, width, height, out_path)),
            ("pollinations-flux", lambda: _try_pollinations(prompt, width, height, seed, out_path)),
            ("pixabay", lambda: _try_pixabay(scene.get("title", prompt), width, height, out_path)),
        ]:
            try:
                if fn():
                    return out_path, name
            except Exception as exc:  # noqa: BLE001
                print(f"[visuals] {name} failed on scene {idx}: {exc}")

    _make_editorial_card(width, height, scene, out_path, f"fb-{idx}-{prompt}")
    return out_path, "editorial-fallback"
