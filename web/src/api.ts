import type {
  AspectRatio,
  CameraMove,
  EngineMode,
  RenderedVideo,
  RenderRun,
  Scene,
  Storyboard,
  StudioSettings,
  VideoStyle,
} from "./types";

const STORAGE_KEY = "framezero_settings_v1";

export function loadSettings(): StudioSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StudioSettings>;
      return {
        workerUrl: parsed.workerUrl || "",
        passcode: parsed.passcode || "",
        geminiKey: parsed.geminiKey || "",
        ntfyTopic: parsed.ntfyTopic || "",
        useLivePollinations: parsed.useLivePollinations ?? true,
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    workerUrl: "",
    passcode: "",
    geminiKey: "",
    ntfyTopic: "",
    useLivePollinations: true,
  };
}

export function saveSettings(settings: StudioSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function pollinationsPreviewUrl(prompt: string, aspect: AspectRatio, seed: number): string {
  const w = aspect === "9:16" ? 540 : 960;
  const h = aspect === "9:16" ? 960 : 540;
  return `https://image.pollinations.ai/prompt/${encodeURIComponent(
    prompt.slice(0, 320)
  )}?width=${w}&height=${h}&seed=${seed}&nologo=true&model=flux`;
}

const STYLE_LOCK: Record<VideoStyle, string> = {
  cinematic:
    "photorealistic 35mm anamorphic cinematography, warm amber highlights, deep charcoal shadows, subtle film grain, no text",
  explainer:
    "clean editorial documentary lighting, dark obsidian backdrop, sharp architectural geometry, warm copper accents, no text",
  anime:
    "theatrical anime film frame, atmospheric painted background, golden rim lighting, cohesive cel shading, no text",
  facts:
    "high-contrast editorial macro photography, dramatic side lighting, dark moody studio backdrop, ultra crisp focus, no text",
};

function extractJson(text: string): Record<string, unknown> {
  const fence = text.match(/```(?:json)?\s*(\{[\s\S]*?\})\s*```/);
  const cleaned = fence ? fence[1] : text;
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) {
    throw new Error("Could not find JSON object in model output.");
  }
  return JSON.parse(cleaned.slice(start, end + 1)) as Record<string, unknown>;
}

export async function generateStoryboardInBrowser(params: {
  prompt: string;
  duration: number;
  aspect: AspectRatio;
  style: VideoStyle;
  language: string;
  mode: EngineMode;
  settings: StudioSettings;
}): Promise<Storyboard> {
  const { prompt, duration, aspect, style, language, mode, settings } = params;
  const clampedDur = Math.max(15, Math.min(300, duration));
  const targetScenes = Math.max(3, Math.min(32, Math.round(clampedDur / (clampedDur <= 90 ? 8 : 10))));
  const styleDesc = STYLE_LOCK[style];

  if (settings.geminiKey.trim()) {
    const instruction = `You are a film director creating a ${clampedDur}-second (${aspect}) video.
Topic: ${prompt}
Language for narration: ${language}
Style lock: ${styleDesc}
Mode: ${mode} (no_gpu = only motion_graphic/ken_burns_image; hybrid = mix 20% ai_video hero shots + motion_graphic + ken_burns_image; kaggle_ai = up to 10 ai_video shots + ken_burns_image).

Return ONLY JSON:
{
  "title": "Short title",
  "logline": "One sentence summary",
  "character_sheet": "Consistent subject description or empty string",
  "music_mood": "ambient cinematic",
  "scenes": [
    {
      "index": 1,
      "title": "Beat title",
      "visual_type": "ai_video | motion_graphic | ken_burns_image",
      "duration_sec": 8,
      "narration": "Speakable voiceover in ${language} (~2.2 words/sec).",
      "on_screen_text": "2-5 WORD HEADLINE",
      "image_prompt": "Detailed visual prompt with style lock, no text",
      "video_prompt": "Camera and subject motion",
      "camera": "zoom_in | zoom_out | pan_left | pan_right"
    }
  ]
}
Produce exactly ${targetScenes} scenes summing to ~${clampedDur}s (<= 300s).`;

    const models = ["gemini-3.8-flash", "gemini-helium", "gemini-4-hydrogen"];
    for (const model of models) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
            settings.geminiKey.trim()
          )}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: instruction }] }],
              generationConfig: { temperature: 0.7, responseMimeType: "application/json" },
            }),
          }
        );
        if (res.status === 404) continue;
        if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
        const data = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
        const parsed = extractJson(rawText);
        const rawScenes = (parsed.scenes as Array<Record<string, unknown>>) || [];
        const cameras: CameraMove[] = ["zoom_in", "pan_right", "zoom_out", "pan_left"];
        const scenes: Scene[] = rawScenes.slice(0, 36).map((s, idx) => {
          const vRaw = String(s.visual_type || "ken_burns_image");
          const visual_type =
            mode === "no_gpu" && vRaw === "ai_video"
              ? "ken_burns_image"
              : (["ai_video", "motion_graphic", "ken_burns_image"].includes(vRaw)
                  ? vRaw
                  : "ken_burns_image") as Scene["visual_type"];
          const imgPrompt = String(s.image_prompt || `${prompt}, ${styleDesc}`);
          return {
            index: idx + 1,
            title: String(s.title || `Beat ${idx + 1}`),
            visual_type,
            duration_sec: Math.max(3, Math.min(18, Number(s.duration_sec || 8))),
            narration: String(s.narration || "").trim(),
            on_screen_text: String(s.on_screen_text || s.title || "").toUpperCase(),
            image_prompt: imgPrompt,
            video_prompt: String(s.video_prompt || "Slow dolly-in with natural motion"),
            camera: cameras.includes(s.camera as CameraMove)
              ? (s.camera as CameraMove)
              : cameras[idx % cameras.length],
            preview_url:
              visual_type !== "motion_graphic" && settings.useLivePollinations
                ? pollinationsPreviewUrl(imgPrompt, aspect, 100 + idx * 17)
                : `./demo/scene${(idx % 3) + 1}.jpg`,
          };
        });
        return {
          title: String(parsed.title || prompt.slice(0, 48)),
          logline: String(parsed.logline || prompt),
          style_lock: styleDesc,
          character_sheet: String(parsed.character_sheet || ""),
          aspect_ratio: aspect,
          target_duration_sec: clampedDur,
          music_mood: String(parsed.music_mood || "ambient cinematic"),
          provider: `gemini:${model}`,
          scenes,
        };
      } catch {
        // try next free model
      }
    }
  }

  // Zero-key local storyboard planner (instant, reliable)
  const topic = prompt.trim().replace(/\.+$/, "");
  const perScene = Number((clampedDur / targetScenes).toFixed(1));
  const templates = [
    {
      title: "The Hook",
      type: "motion_graphic" as const,
      text: topic.slice(0, 34).toUpperCase(),
      line: `Here is the untold story behind ${topic} — and why the first clue changes everything.`,
    },
    {
      title: "Opening World",
      type: "ai_video" as const,
      text: "SCENE ONE",
      line: `Step inside the moment ${topic} begins to unfold in dramatic scale and quiet contrast.`,
    },
    {
      title: "The Real Reason",
      type: "ken_burns_image" as const,
      text: "CORE INSIGHT",
      line: `Most explanations stop at the surface, yet the real force behind ${topic} sits deeper.`,
    },
    {
      title: "Momentum Builds",
      type: "motion_graphic" as const,
      text: "KEY SHIFT",
      line: `Every step forward compounds quickly once the underlying pattern snaps into focus.`,
    },
    {
      title: "Turning Point",
      type: "ai_video" as const,
      text: "TURNING POINT",
      line: `This is the exact moment vision meets reality and defines what comes next.`,
    },
    {
      title: "Takeaway",
      type: "ken_burns_image" as const,
      text: "THE TAKEAWAY",
      line: `That is why ${topic} still matters today. Save this video and pick our next topic.`,
    },
  ];
  const cameras: CameraMove[] = ["zoom_in", "pan_right", "zoom_out", "pan_left"];
  const scenes: Scene[] = Array.from({ length: targetScenes }, (_, i) => {
    const tpl = templates[i % templates.length];
    const visual_type =
      mode === "no_gpu" && tpl.type === "ai_video" ? "ken_burns_image" : tpl.type;
    const imgPrompt = `${topic}, ${tpl.title.toLowerCase()} shot, ${styleDesc}`;
    return {
      index: i + 1,
      title: i < templates.length ? tpl.title : `Chapter ${i + 1}`,
      visual_type,
      duration_sec: perScene,
      narration: tpl.line,
      on_screen_text: tpl.text,
      image_prompt: imgPrompt,
      video_prompt: "Smooth slow dolly push-in with subtle atmospheric motion and warm lighting.",
      camera: cameras[i % cameras.length],
      preview_url:
        visual_type !== "motion_graphic" && settings.useLivePollinations
          ? pollinationsPreviewUrl(imgPrompt, aspect, 42 + i * 29)
          : `./demo/scene${(i % 3) + 1}.jpg`,
    };
  });

  return {
    title: topic.slice(0, 56) || "Untitled Video",
    logline: `A ${clampedDur}-second visual story about ${topic}.`,
    style_lock: styleDesc,
    character_sheet: "",
    aspect_ratio: aspect,
    target_duration_sec: clampedDur,
    music_mood: "ambient cinematic",
    provider: "local-planner (add free Gemini key in Setup for AI scripts)",
    scenes,
  };
}

export async function dispatchCloudRender(params: {
  workerUrl: string;
  passcode: string;
  prompt: string;
  duration: number;
  aspect: AspectRatio;
  style: VideoStyle;
  language: string;
  voice: string;
  mode: EngineMode;
  resolution: "hd" | "draft";
}): Promise<{ ok: boolean; message: string }> {
  const endpoint = `${params.workerUrl.replace(/\/+$/, "")}/api/generate`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(params.passcode ? { "X-Studio-Passcode": params.passcode } : {}),
    },
    body: JSON.stringify({
      prompt: params.prompt,
      duration: params.duration,
      aspect: params.aspect,
      style: params.style,
      language: params.language,
      voice: params.voice,
      mode: params.mode,
      resolution: params.resolution,
    }),
  });
  const body = (await res.json()) as { error?: string; ok?: boolean };
  if (!res.ok) {
    throw new Error(body.error || `Worker returned HTTP ${res.status}`);
  }
  return { ok: true, message: "Queued in GitHub Actions! Check Library in a few minutes." };
}

export async function fetchCloudJobs(
  workerUrl: string
): Promise<{ runs: RenderRun[]; videos: RenderedVideo[] }> {
  const endpoint = `${workerUrl.replace(/\/+$/, "")}/api/jobs`;
  const res = await fetch(endpoint);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as { runs: RenderRun[]; videos: RenderedVideo[] };
}
