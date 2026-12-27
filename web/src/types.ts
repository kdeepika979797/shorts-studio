export type AspectRatio = "9:16" | "16:9";
export type VideoStyle = "cinematic" | "explainer" | "anime" | "facts";
export type EngineMode = "hybrid" | "no_gpu" | "kaggle_ai";
export type VisualType = "ai_video" | "motion_graphic" | "ken_burns_image";
export type CameraMove = "zoom_in" | "zoom_out" | "pan_left" | "pan_right";

export interface Scene {
  index: number;
  title: string;
  visual_type: VisualType;
  duration_sec: number;
  narration: string;
  on_screen_text?: string;
  image_prompt: string;
  video_prompt: string;
  camera: CameraMove;
  preview_url?: string;
}

export interface Storyboard {
  title: string;
  logline: string;
  style_lock: string;
  character_sheet: string;
  aspect_ratio: AspectRatio;
  target_duration_sec: number;
  music_mood: string;
  provider: string;
  scenes: Scene[];
}

export interface StudioSettings {
  workerUrl: string;
  passcode: string;
  geminiKey: string;
  ntfyTopic: string;
  useLivePollinations: boolean;
}

export interface RenderRun {
  id: number;
  title: string;
  status: string;
  conclusion: string | null;
  created_at: string;
  html_url: string;
}

export interface RenderedVideo {
  id: string;
  tag: string;
  title: string;
  created_at: string;
  download_url: string;
  size_mb: number;
  page_url: string;
}

export const VOICE_OPTIONS = [
  { id: "en-US-AriaNeural", label: "English (US) · Aria", lang: "English" },
  { id: "en-US-GuyNeural", label: "English (US) · Guy", lang: "English" },
  { id: "en-IN-NeerjaNeural", label: "English (India) · Neerja", lang: "English" },
  { id: "en-IN-PrabhatNeural", label: "English (India) · Prabhat", lang: "English" },
  { id: "hi-IN-SwaraNeural", label: "Hindi · Swara", lang: "Hindi" },
  { id: "hi-IN-MadhurNeural", label: "Hindi · Madhur", lang: "Hindi" },
  { id: "te-IN-ShrutiNeural", label: "Telugu · Shruti", lang: "Telugu" },
  { id: "ta-IN-PallaviNeural", label: "Tamil · Pallavi", lang: "Tamil" },
];

export const DEFAULT_STORYBOARD: Storyboard = {
  title: "Signals Beyond Midnight",
  logline: "A 48-second cinematic short exploring what humanity discovers when Earth listens back.",
  style_lock:
    "photorealistic 35mm anamorphic cinematography, warm amber highlights, deep charcoal shadows, subtle film grain, no text",
  character_sheet: "Solitary explorer in weathered white orbital suit with amber gold visor",
  aspect_ratio: "9:16",
  target_duration_sec: 48,
  music_mood: "ambient cinematic",
  provider: "demo-showcase",
  scenes: [
    {
      index: 1,
      title: "Rooftop Signal",
      visual_type: "ai_video",
      duration_sec: 10,
      narration:
        "Above the rain-soaked city, a lone explorer caught a pulse echoing down from low Earth orbit.",
      on_screen_text: "THE FIRST PULSE",
      image_prompt:
        "Solitary astronaut standing on a rain-slicked rooftop overlooking glowing futuristic Tokyo skyline at dusk, warm amber reflections, 35mm film grain",
      video_prompt: "Slow cinematic dolly push-in behind astronaut as rain mist drifts across amber city lights",
      camera: "zoom_in",
      preview_url: "./demo/scene1.jpg",
    },
    {
      index: 2,
      title: "Key Number",
      visual_type: "motion_graphic",
      duration_sec: 8,
      narration:
        "Every eleven seconds, the exact same sequence repeated—too structured for noise, too steady for chance.",
      on_screen_text: "EVERY 11 SECONDS",
      image_prompt: "Clean editorial motion graphic card, obsidian background with warm ember accent rule",
      video_prompt: "Crisp kinetic typography reveal with subtle drift",
      camera: "pan_right",
    },
    {
      index: 3,
      title: "Orbital Horizon",
      visual_type: "ai_video",
      duration_sec: 10,
      narration:
        "From orbit, the planet looked quiet beneath a golden storm. Yet the signal pointed directly into the eye.",
      on_screen_text: "LOW EARTH ORBIT",
      image_prompt:
        "Orbital research station window looking down at swirling sunlit ocean clouds and Earth horizon at golden hour",
      video_prompt: "Gentle handheld drift inside dark cabin window as cloud vortex rotates slowly",
      camera: "zoom_out",
      preview_url: "./demo/scene2.jpg",
    },
    {
      index: 4,
      title: "The Core Chamber",
      visual_type: "ken_burns_image",
      duration_sec: 10,
      narration:
        "Inside the chamber, filaments of copper light assembled a map no astronomer had ever drawn before.",
      on_screen_text: "A NEW MAP",
      image_prompt:
        "Glowing quantum light sculpture suspended in dark obsidian architectural chamber, warm copper filaments",
      video_prompt: "Slow orbit around suspended glowing filaments in soft haze",
      camera: "pan_left",
      preview_url: "./demo/scene3.jpg",
    },
    {
      index: 5,
      title: "Closing Thought",
      visual_type: "motion_graphic",
      duration_sec: 10,
      narration:
        "The question was never whether someone was listening. It was whether we were ready to answer.",
      on_screen_text: "READY TO ANSWER?",
      image_prompt: "Minimal cinema end card with warm amber accent",
      video_prompt: "Clean fade in and slow hold",
      camera: "zoom_in",
    },
  ],
};
