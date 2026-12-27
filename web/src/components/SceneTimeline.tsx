import type { CameraMove, Scene, VisualType } from "../types";

interface SceneTimelineProps {
  scenes: Scene[];
  activeIndex: number;
  onSelect: (idx: number) => void;
  onUpdate: (idx: number, patch: Partial<Scene>) => void;
  onDelete: (idx: number) => void;
  onAdd: () => void;
  onExportJson: () => void;
}

export function SceneTimeline({
  scenes,
  activeIndex,
  onSelect,
  onUpdate,
  onDelete,
  onAdd,
  onExportJson,
}: SceneTimelineProps) {
  const totalSec = scenes.reduce((acc, s) => acc + Math.max(1, Number(s.duration_sec || 0)), 0);

  return (
    <section className="section-block" aria-labelledby="timeline-heading">
      <div className="section-header">
        <div>
          <h2 id="timeline-heading" className="section-title">
            Shot Timeline
          </h2>
          <div className="section-subtitle mono">
            {scenes.length} scenes · {Math.round(totalSec)}s total (max 300s)
          </div>
        </div>

        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button id="btn-add-shot" type="button" className="btn-ghost" onClick={onAdd}>
            + Add Shot
          </button>
          <button id="btn-export-json" type="button" className="btn-ghost" onClick={onExportJson}>
            Export storyboard.json
          </button>
        </div>
      </div>

      <div className="timeline-grid">
        {scenes.map((scene, idx) => (
          <article
            key={`${scene.index}-${idx}`}
            className={`scene-card ${idx === activeIndex ? "active" : ""}`}
            onClick={() => onSelect(idx)}
          >
            <div className="scene-head">
              <span className="scene-num">SHOT {String(idx + 1).padStart(2, "0")}</span>
              <select
                aria-label={`Scene ${idx + 1} visual type`}
                className="scene-mini-select"
                value={scene.visual_type}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) =>
                  onUpdate(idx, { visual_type: e.target.value as VisualType })
                }
              >
                <option value="ai_video">AI Hero Clip</option>
                <option value="motion_graphic">Motion Graphic</option>
                <option value="ken_burns_image">Animated Keyframe</option>
              </select>
            </div>

            <textarea
              aria-label={`Scene ${idx + 1} narration`}
              className="scene-textarea"
              value={scene.narration}
              onClick={(e) => e.stopPropagation()}
              onChange={(e) => onUpdate(idx, { narration: e.target.value })}
              placeholder="Spoken narration line..."
            />

            <div className="scene-foot">
              <label className="scene-dur" onClick={(e) => e.stopPropagation()}>
                <input
                  type="number"
                  min={3}
                  max={20}
                  step={1}
                  value={scene.duration_sec}
                  onChange={(e) =>
                    onUpdate(idx, {
                      duration_sec: Math.max(3, Math.min(20, Number(e.target.value) || 5)),
                    })
                  }
                />
                <span>s</span>
              </label>

              <select
                aria-label={`Scene ${idx + 1} camera motion`}
                className="scene-mini-select"
                value={scene.camera}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => onUpdate(idx, { camera: e.target.value as CameraMove })}
              >
                <option value="zoom_in">Zoom In</option>
                <option value="zoom_out">Zoom Out</option>
                <option value="pan_right">Pan Right</option>
                <option value="pan_left">Pan Left</option>
              </select>

              {scenes.length > 1 && (
                <button
                  type="button"
                  className="text-danger-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDelete(idx);
                  }}
                >
                  Remove
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
