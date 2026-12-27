import { useState } from "react";
import type { RenderedVideo, RenderRun } from "../types";

interface LibraryViewProps {
  workerUrl: string;
  runs: RenderRun[];
  videos: RenderedVideo[];
  loading: boolean;
  error: string;
  onRefresh: () => void;
  onGoSetup: () => void;
}

export function LibraryView({
  workerUrl,
  runs,
  videos,
  loading,
  error,
  onRefresh,
  onGoSetup,
}: LibraryViewProps) {
  const [copied, setCopied] = useState(false);

  if (!workerUrl.trim()) {
    return (
      <div className="view-stack">
        <div className="panel empty-state">
          <h3>Connect your free cloud render worker</h3>
          <p style={{ maxWidth: 480, margin: "0 auto 18px" }}>
            Rendered MP4 videos appear here automatically from GitHub Releases — zero storage fees,
            zero credit card required.
          </p>
          <button id="btn-library-go-setup" type="button" className="btn-primary" onClick={onGoSetup}>
            Open Setup
          </button>
        </div>

        <div className="panel">
          <h3 className="section-title" style={{ marginBottom: 10 }}>
            Prefer running locally right now?
          </h3>
          <p className="hint" style={{ marginBottom: 12 }}>
            Run the included Python + FFmpeg pipeline directly on any laptop or server:
          </p>
          <pre className="code-block">
            {`python pipeline/run_pipeline.py \\
  --prompt "How black holes bend time" \\
  --duration 60 --aspect 9:16 --mode hybrid --output out`}
          </pre>
          <button
            type="button"
            className="btn-ghost"
            style={{ marginTop: 10 }}
            onClick={() => {
              navigator.clipboard?.writeText(
                'python pipeline/run_pipeline.py --prompt "How black holes bend time" --duration 60 --aspect 9:16 --mode hybrid --output out'
              );
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}
          >
            {copied ? "Copied command" : "Copy command"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="view-stack">
      <div className="section-header" style={{ marginBottom: 0 }}>
        <div>
          <h2 className="section-title">Rendered Videos</h2>
          <div className="section-subtitle">Direct MP4 playback & download from GitHub Releases</div>
        </div>
        <button id="btn-refresh-library" type="button" className="btn-ghost" onClick={onRefresh} disabled={loading}>
          {loading ? "Refreshing..." : "Refresh"}
        </button>
      </div>

      {error && <div className="status-bar error">{error}</div>}

      {videos.length > 0 ? (
        <div className="video-list">
          {videos.map((v) => (
            <article key={v.id} className="video-card">
              <video controls playsInline preload="metadata" src={v.download_url} />
              <div className="video-card-body">
                <strong>{v.title}</strong>
                <span className="hint mono" style={{ margin: 0 }}>
                  {v.size_mb} MB · {new Date(v.created_at).toLocaleDateString()}
                </span>
                <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
                  <a className="btn-ghost" href={v.download_url} download>
                    Download MP4
                  </a>
                  <a className="btn-ghost" href={v.page_url} target="_blank" rel="noreferrer">
                    Release
                  </a>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="panel empty-state">
          <h3>No finished MP4s yet</h3>
          <p>Queue your first video from the Studio tab to watch it appear here.</p>
        </div>
      )}

      {runs.length > 0 && (
        <div className="panel">
          <h3 className="section-title" style={{ marginBottom: 12 }}>
            Recent Render Runs
          </h3>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {runs.map((r) => {
              const cls = r.conclusion || r.status;
              return (
                <div key={r.id} className="run-row">
                  <div>
                    <span className={`status-dot ${cls}`} />
                    <span>{r.title}</span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span className="mono" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                      {r.conclusion || r.status}
                    </span>
                    <a href={r.html_url} target="_blank" rel="noreferrer" className="btn-ghost" style={{ display: "inline-flex", alignItems: "center" }}>
                      Logs
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
