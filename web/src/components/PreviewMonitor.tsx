import { useEffect, useMemo, useRef, useState } from "react";
import type { AspectRatio, Scene } from "../types";

interface PreviewMonitorProps {
  title: string;
  aspect: AspectRatio;
  scenes: Scene[];
  activeSceneIndex: number;
  onSelectScene: (idx: number) => void;
  language: string;
}

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
}

export function PreviewMonitor({
  title,
  aspect,
  scenes,
  activeSceneIndex,
  onSelectScene,
  language,
}: PreviewMonitorProps) {
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [elapsedInScene, setElapsedInScene] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({});
  const lastSpokenRef = useRef<number | null>(null);

  const safeIdx = Math.min(Math.max(0, activeSceneIndex), Math.max(0, scenes.length - 1));
  const scene = scenes[safeIdx];

  const totalDuration = useMemo(
    () => scenes.reduce((acc, s) => acc + Math.max(1, s.duration_sec), 0),
    [scenes]
  );

  const elapsedBefore = useMemo(
    () => scenes.slice(0, safeIdx).reduce((acc, s) => acc + Math.max(1, s.duration_sec), 0),
    [scenes, safeIdx]
  );

  const currentTotal = Math.min(totalDuration, elapsedBefore + elapsedInScene);

  // Stop speech when unmounting or pausing
  useEffect(() => {
    if (!playing || muted) {
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
      if (!playing) lastSpokenRef.current = null;
    }
  }, [playing, muted]);

  useEffect(() => {
    setElapsedInScene(0);
  }, [safeIdx, scenes.length]);

  useEffect(() => {
    if (!playing || !scene) return;

    if (!muted && "speechSynthesis" in window && lastSpokenRef.current !== scene.index) {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(scene.narration);
      utt.lang =
        language === "Hindi"
          ? "hi-IN"
          : language === "Telugu"
          ? "te-IN"
          : language === "Tamil"
          ? "ta-IN"
          : "en-US";
      utt.rate = 1.02;
      window.speechSynthesis.speak(utt);
      lastSpokenRef.current = scene.index;
    }

    const timer = window.setInterval(() => {
      setElapsedInScene((prev) => {
        const next = prev + 0.1;
        if (next >= scene.duration_sec) {
          if (safeIdx < scenes.length - 1) {
            onSelectScene(safeIdx + 1);
          } else {
            setPlaying(false);
            onSelectScene(0);
          }
          return 0;
        }
        return next;
      });
    }, 100);

    return () => window.clearInterval(timer);
  }, [playing, muted, scene, safeIdx, scenes.length, onSelectScene, language]);

  // Split narration into crisp rolling caption phrase matching progress
  const captionText = useMemo(() => {
    if (!scene?.narration) return "";
    const words = scene.narration.split(/\s+/).filter(Boolean);
    const chunkSize = 6;
    const totalChunks = Math.max(1, Math.ceil(words.length / chunkSize));
    const ratio = scene.duration_sec > 0 ? elapsedInScene / scene.duration_sec : 0;
    const chunkIdx = Math.min(totalChunks - 1, Math.floor(ratio * totalChunks));
    return words.slice(chunkIdx * chunkSize, (chunkIdx + 1) * chunkSize).join(" ");
  }, [scene, elapsedInScene]);

  const cameraClass =
    scene?.camera === "zoom_out"
      ? "kb-zoom-out"
      : scene?.camera === "pan_right"
      ? "kb-pan-right"
      : scene?.camera === "pan_left"
      ? "kb-pan-left"
      : "kb-zoom-in";

  const showMotionCard =
    !scene || scene.visual_type === "motion_graphic" || !scene.preview_url || failedImages[scene.index];

  const handleScrub = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const pct = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const targetSec = pct * totalDuration;
    let acc = 0;
    for (let i = 0; i < scenes.length; i++) {
      const d = scenes[i].duration_sec;
      if (targetSec <= acc + d || i === scenes.length - 1) {
        onSelectScene(i);
        setElapsedInScene(Math.max(0, targetSec - acc));
        lastSpokenRef.current = null;
        break;
      }
      acc += d;
    }
  };

  return (
    <div className="monitor-wrap">
      <div className="monitor-meta">
        <span>{title}</span>
        <span>
          {aspect === "9:16" ? "1080×1920" : "1920×1080"} · {scenes.length} SHOTS
        </span>
      </div>

      <div className={`monitor-frame ${aspect === "16:9" ? "landscape" : ""}`} id="preview-monitor">
        {showMotionCard ? (
          <div className="monitor-motion-card">
            <div className="monitor-motion-kicker">
              SCENE {String(scene?.index || 1).padStart(2, "0")} · {scene?.visual_type === "motion_graphic" ? "MOTION GRAPHIC" : "KEYFRAME"}
            </div>
            <h3 className="monitor-motion-headline">
              {(scene?.on_screen_text || scene?.title || "READY").toUpperCase()}
            </h3>
            <div className="monitor-motion-rule" />
          </div>
        ) : (
          <img
            key={`${scene.index}-${scene.preview_url}`}
            src={scene.preview_url}
            alt={scene.title}
            className={`monitor-img ${cameraClass} ${playing ? "" : "paused"}`}
            onError={() =>
              setFailedImages((prev) => ({
                ...prev,
                [scene.index]: true,
              }))
            }
          />
        )}

        <div className="monitor-vignette" />

        <div className="monitor-top-hud">
          <span className="hud-tag">
            {String(scene?.index || 1).padStart(2, "0")}/{String(scenes.length).padStart(2, "0")}
          </span>
          <span className="hud-tag">
            {scene?.visual_type === "ai_video"
              ? "AI CLIP"
              : scene?.visual_type === "motion_graphic"
              ? "HYPERFRAMES"
              : "KEYFRAME"}
          </span>
        </div>

        {captionText && <div className="monitor-caption">{captionText}</div>}
      </div>

      <div className="monitor-controls">
        <div
          className="scrub-track"
          role="slider"
          aria-label="Preview timeline progress"
          aria-valuemin={0}
          aria-valuemax={Math.round(totalDuration)}
          aria-valuenow={Math.round(currentTotal)}
          onClick={handleScrub}
        >
          <div
            className="scrub-fill"
            style={{ width: `${totalDuration > 0 ? (currentTotal / totalDuration) * 100 : 0}%` }}
          />
        </div>

        <div className="transport-row">
          <div className="transport-left">
            <button
              id="btn-play-preview"
              className="icon-btn primary"
              type="button"
              onClick={() => setPlaying((p) => !p)}
              aria-label={playing ? "Pause preview" : "Play preview"}
            >
              {playing ? (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                  <rect x="6" y="4" width="4" height="16" rx="1" />
                  <rect x="14" y="4" width="4" height="16" rx="1" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14z" />
                </svg>
              )}
            </button>

            <button
              id="btn-prev-scene"
              className="icon-btn"
              type="button"
              aria-label="Previous scene"
              onClick={() => onSelectScene(Math.max(0, safeIdx - 1))}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M15 18l-6-6 6-6" />
              </svg>
            </button>

            <button
              id="btn-next-scene"
              className="icon-btn"
              type="button"
              aria-label="Next scene"
              onClick={() => onSelectScene(Math.min(scenes.length - 1, safeIdx + 1))}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M9 18l6-6-6-6" />
              </svg>
            </button>

            <button
              id="btn-mute-preview"
              className="icon-btn"
              type="button"
              aria-label={muted ? "Unmute browser voice preview" : "Mute browser voice preview"}
              onClick={() => setMuted((m) => !m)}
              title="Browser speech synthesis preview"
            >
              {muted ? (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <path d="M23 9l-6 6M17 9l6 6" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="M11 5L6 9H2v6h4l5 4V5z" />
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07M19.07 4.93a10 10 0 0 1 0 14.14" />
                </svg>
              )}
            </button>
          </div>

          <span className="mono" style={{ fontSize: "12px", color: "var(--text-secondary)" }}>
            {fmtTime(currentTotal)} / {fmtTime(totalDuration)}
          </span>
        </div>
      </div>
    </div>
  );
}
