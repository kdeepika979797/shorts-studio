import { useCallback, useEffect, useMemo, useState } from "react";
import {
  dispatchCloudRender,
  fetchCloudJobs,
  generateStoryboardInBrowser,
  loadSettings,
  saveSettings,
} from "./api";
import { LibraryView } from "./components/LibraryView";
import { PreviewMonitor } from "./components/PreviewMonitor";
import { SceneTimeline } from "./components/SceneTimeline";
import { SetupPanel } from "./components/SetupPanel";
import {
  DEFAULT_STORYBOARD,
  VOICE_OPTIONS,
  type AspectRatio,
  type EngineMode,
  type RenderedVideo,
  type RenderRun,
  type Scene,
  type Storyboard,
  type StudioSettings,
  type VideoStyle,
} from "./types";

type Tab = "studio" | "library" | "setup";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

const STARTERS = [
  "How black holes bend time around Earth",
  "A cyberpunk night courier in Mumbai 2055",
  "Three quiet habits that double deep focus",
];

function formatDurationLabel(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s > 0 ? `${s}s` : ""}`.trim() : `${s}s`;
}

export default function App() {
  const [tab, setTab] = useState<Tab>("studio");
  const [settings, setSettings] = useState<StudioSettings>(() => loadSettings());
  const [savedNotice, setSavedNotice] = useState(false);

  const [prompt, setPrompt] = useState(
    "A lone explorer discovers a repeating signal from low Earth orbit at midnight"
  );
  const [duration, setDuration] = useState(48);
  const [aspect, setAspect] = useState<AspectRatio>("9:16");
  const [style, setStyle] = useState<VideoStyle>("cinematic");
  const [voice, setVoice] = useState(VOICE_OPTIONS[0].id);
  const [mode, setMode] = useState<EngineMode>("hybrid");

  const [storyboard, setStoryboard] = useState<Storyboard>(DEFAULT_STORYBOARD);
  const [activeSceneIdx, setActiveSceneIdx] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [rendering, setRendering] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; tone: "ok" | "warn" | "error" | "" }>({
    text: "",
    tone: "",
  });

  const [runs, setRuns] = useState<RenderRun[]>([]);
  const [videos, setVideos] = useState<RenderedVideo[]>([]);
  const [libLoading, setLibLoading] = useState(false);
  const [libError, setLibError] = useState("");
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const selectedVoice = useMemo(
    () => VOICE_OPTIONS.find((v) => v.id === voice) || VOICE_OPTIONS[0],
    [voice]
  );

  const estScenes = useMemo(
    () => Math.max(3, Math.min(32, Math.round(duration / (duration <= 90 ? 8 : 10)))),
    [duration]
  );

  const refreshLibrary = useCallback(async () => {
    if (!settings.workerUrl.trim()) return;
    setLibLoading(true);
    setLibError("");
    try {
      const data = await fetchCloudJobs(settings.workerUrl);
      setRuns(data.runs);
      setVideos(data.videos);
    } catch (err) {
      setLibError(`Could not reach Worker: ${err instanceof Error ? err.message : "unknown error"}`);
    } finally {
      setLibLoading(false);
    }
  }, [settings.workerUrl]);

  useEffect(() => {
    if (tab === "library" && settings.workerUrl.trim()) {
      void refreshLibrary();
    }
  }, [tab, settings.workerUrl, refreshLibrary]);

  const handleGenerate = async () => {
    if (!prompt.trim()) {
      setStatusMsg({ text: "Enter a video topic or prompt first.", tone: "warn" });
      return;
    }
    setGenerating(true);
    setStatusMsg({ text: "Planning scenes and framing storyboard...", tone: "" });
    try {
      const next = await generateStoryboardInBrowser({
        prompt: prompt.trim(),
        duration,
        aspect,
        style,
        language: selectedVoice.lang,
        mode,
        settings,
      });
      setStoryboard(next);
      setActiveSceneIdx(0);
      setStatusMsg({
        text: `Ready: ${next.scenes.length} shots planned via ${next.provider}. Press Play to preview.`,
        tone: "ok",
      });
    } catch (err) {
      setStatusMsg({
        text: `Storyboard failed: ${err instanceof Error ? err.message : "unexpected error"}`,
        tone: "error",
      });
    } finally {
      setGenerating(false);
    }
  };

  const handleRenderMp4 = async () => {
    if (!settings.workerUrl.trim()) {
      setStatusMsg({
        text: "Connect your free Cloudflare Worker in Setup to render MP4s in the cloud, or copy the CLI command there.",
        tone: "warn",
      });
      setTab("setup");
      return;
    }
    setRendering(true);
    setStatusMsg({ text: "Dispatching render job to GitHub Actions...", tone: "" });
    try {
      const res = await dispatchCloudRender({
        workerUrl: settings.workerUrl,
        passcode: settings.passcode,
        prompt: prompt.trim() || storyboard.title,
        duration: Math.min(300, Math.round(storyboard.scenes.reduce((a, s) => a + s.duration_sec, 0))),
        aspect,
        style,
        language: selectedVoice.lang,
        voice,
        mode,
        resolution: "hd",
      });
      setStatusMsg({ text: res.message, tone: "ok" });
      setTab("library");
      window.setTimeout(() => void refreshLibrary(), 2500);
    } catch (err) {
      setStatusMsg({
        text: `Dispatch failed: ${err instanceof Error ? err.message : "unknown error"}`,
        tone: "error",
      });
    } finally {
      setRendering(false);
    }
  };

  const handleUpdateScene = (idx: number, patch: Partial<Scene>) => {
    setStoryboard((prev) => ({
      ...prev,
      scenes: prev.scenes.map((s, i) => (i === idx ? { ...s, ...patch } : s)),
    }));
  };

  const handleDeleteScene = (idx: number) => {
    setStoryboard((prev) => {
      const nextScenes = prev.scenes
        .filter((_, i) => i !== idx)
        .map((s, i) => ({ ...s, index: i + 1 }));
      return { ...prev, scenes: nextScenes };
    });
    setActiveSceneIdx((cur) => Math.max(0, Math.min(cur, storyboard.scenes.length - 2)));
  };

  const handleAddScene = () => {
    setStoryboard((prev) => {
      const idx = prev.scenes.length + 1;
      return {
        ...prev,
        scenes: [
          ...prev.scenes,
          {
            index: idx,
            title: `Beat ${idx}`,
            visual_type: "ken_burns_image",
            duration_sec: 8,
            narration: "Add your spoken narration for this shot.",
            on_screen_text: `BEAT ${idx}`,
            image_prompt: `${prompt || prev.title}, ${prev.style_lock}`,
            video_prompt: "Gentle slow camera drift with warm atmospheric light.",
            camera: "zoom_in",
            preview_url: `./demo/scene${((idx - 1) % 3) + 1}.jpg`,
          },
        ],
      };
    });
  };

  const handleExportJson = () => {
    const blob = new Blob([JSON.stringify(storyboard, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "storyboard.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  const cliCommand = useMemo(() => {
    const safePrompt = (prompt || storyboard.title).replace(/"/g, '\\"');
    return `python pipeline/run_pipeline.py \\
  --prompt "${safePrompt}" \\
  --duration ${duration} \\
  --aspect ${aspect} \\
  --style ${style} \\
  --language "${selectedVoice.lang}" \\
  --voice ${voice} \\
  --mode ${mode} \\
  --output out`;
  }, [prompt, storyboard.title, duration, aspect, style, selectedVoice.lang, voice, mode]);

  const handleSaveSettings = () => {
    saveSettings(settings);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <img src="./icon.svg" alt="" />
          <span>FrameZero</span>
        </div>

        <nav className="nav-tabs" aria-label="Main navigation">
          <button
            id="tab-studio"
            type="button"
            className={`nav-tab ${tab === "studio" ? "active" : ""}`}
            onClick={() => setTab("studio")}
          >
            Studio
          </button>
          <button
            id="tab-library"
            type="button"
            className={`nav-tab ${tab === "library" ? "active" : ""}`}
            onClick={() => setTab("library")}
          >
            Library
          </button>
          <button
            id="tab-setup"
            type="button"
            className={`nav-tab ${tab === "setup" ? "active" : ""}`}
            onClick={() => setTab("setup")}
          >
            Setup
          </button>
        </nav>

        <div className="topbar-right">
          {installEvent && (
            <button
              id="btn-install-pwa"
              type="button"
              className="install-btn"
              onClick={async () => {
                await installEvent.prompt();
                await installEvent.userChoice;
                setInstallEvent(null);
              }}
            >
              Install App
            </button>
          )}
        </div>
      </header>

      <main className="container">
        {tab === "studio" && (
          <>
            <div className="studio-grid">
              <div>
                <h1 className="studio-heading">Turn one prompt into a 5-minute video.</h1>
                <p className="studio-lead">
                  Plan scenes, preview narration, and render 1080p MP4s using free open-source
                  pipelines and Kaggle dual-T4 GPUs — zero credit card required.
                </p>

                <div className="panel">
                  <label className="field-label" htmlFor="prompt-input">
                    <span>Prompt or Story Idea</span>
                    <span className="mono">{prompt.length}/500</span>
                  </label>
                  <textarea
                    id="prompt-input"
                    className="prompt-box"
                    maxLength={500}
                    value={prompt}
                    onChange={(e) => setPrompt(e.target.value)}
                    placeholder="Describe your short, explainer, or story..."
                  />

                  <div className="starter-row">
                    {STARTERS.map((s) => (
                      <button key={s} type="button" className="chip" onClick={() => setPrompt(s)}>
                        {s}
                      </button>
                    ))}
                  </div>

                  <div className="controls-grid">
                    <div className="control-full slider-wrap">
                      <label className="field-label" htmlFor="duration-slider">
                        <span>Target Duration</span>
                        <span className="mono">
                          {formatDurationLabel(duration)} · ~{estScenes} shots
                        </span>
                      </label>
                      <input
                        id="duration-slider"
                        type="range"
                        className="range-input"
                        min={30}
                        max={300}
                        step={10}
                        value={duration}
                        onChange={(e) => setDuration(Number(e.target.value))}
                      />
                      <div className="range-marks">
                        <span>0:30</span>
                        <span>2:00</span>
                        <span>3:30</span>
                        <span>5:00 max</span>
                      </div>
                    </div>

                    <div>
                      <span className="field-label">Format</span>
                      <div className="segmented" role="group" aria-label="Aspect ratio">
                        <button
                          id="aspect-vertical"
                          type="button"
                          className={`seg-btn ${aspect === "9:16" ? "active" : ""}`}
                          onClick={() => {
                            setAspect("9:16");
                            setStoryboard((prev) => ({ ...prev, aspect_ratio: "9:16" }));
                          }}
                        >
                          9:16 Shorts
                        </button>
                        <button
                          id="aspect-landscape"
                          type="button"
                          className={`seg-btn ${aspect === "16:9" ? "active" : ""}`}
                          onClick={() => {
                            setAspect("16:9");
                            setStoryboard((prev) => ({ ...prev, aspect_ratio: "16:9" }));
                          }}
                        >
                          16:9 Video
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="field-label" htmlFor="style-select">
                        Visual Style
                      </label>
                      <select
                        id="style-select"
                        className="select-input"
                        value={style}
                        onChange={(e) => setStyle(e.target.value as VideoStyle)}
                      >
                        <option value="cinematic">Cinematic 35mm</option>
                        <option value="explainer">Clean Explainer</option>
                        <option value="anime">Theatrical Anime</option>
                        <option value="facts">Bold Facts / Editorial</option>
                      </select>
                    </div>

                    <div>
                      <label className="field-label" htmlFor="voice-select">
                        Voiceover (edge-tts)
                      </label>
                      <select
                        id="voice-select"
                        className="select-input"
                        value={voice}
                        onChange={(e) => setVoice(e.target.value)}
                      >
                        {VOICE_OPTIONS.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="field-label" htmlFor="engine-select">
                        Render Engine
                      </label>
                      <select
                        id="engine-select"
                        className="select-input"
                        value={mode}
                        onChange={(e) => setMode(e.target.value as EngineMode)}
                      >
                        <option value="hybrid">Hybrid Studio (Recommended)</option>
                        <option value="no_gpu">Motion + Keyframes (No GPU)</option>
                        <option value="kaggle_ai">AI Clips (Kaggle T4×2)</option>
                      </select>
                    </div>
                  </div>

                  <div className="actions-row">
                    <button
                      id="btn-generate-storyboard"
                      type="button"
                      className="btn-primary"
                      onClick={handleGenerate}
                      disabled={generating}
                    >
                      {generating ? "Planning Storyboard..." : "Generate Storyboard"}
                    </button>
                    <button
                      id="btn-render-mp4"
                      type="button"
                      className="btn-secondary"
                      onClick={handleRenderMp4}
                      disabled={rendering}
                    >
                      {rendering ? "Queueing Render..." : "Render 1080p MP4"}
                    </button>
                  </div>

                  {statusMsg.text && (
                    <div className={`status-bar ${statusMsg.tone}`} role="status">
                      <span>{statusMsg.text}</span>
                    </div>
                  )}
                </div>
              </div>

              <PreviewMonitor
                title={storyboard.title}
                aspect={aspect}
                scenes={storyboard.scenes}
                activeSceneIndex={activeSceneIdx}
                onSelectScene={setActiveSceneIdx}
                language={selectedVoice.lang}
              />
            </div>

            <SceneTimeline
              scenes={storyboard.scenes}
              activeIndex={activeSceneIdx}
              onSelect={setActiveSceneIdx}
              onUpdate={handleUpdateScene}
              onDelete={handleDeleteScene}
              onAdd={handleAddScene}
              onExportJson={handleExportJson}
            />
          </>
        )}

        {tab === "library" && (
          <LibraryView
            workerUrl={settings.workerUrl}
            runs={runs}
            videos={videos}
            loading={libLoading}
            error={libError}
            onRefresh={refreshLibrary}
            onGoSetup={() => setTab("setup")}
          />
        )}

        {tab === "setup" && (
          <SetupPanel
            settings={settings}
            onChange={setSettings}
            onSave={handleSaveSettings}
            saved={savedNotice}
            cliCommand={cliCommand}
          />
        )}
      </main>
    </>
  );
}
