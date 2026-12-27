import type { StudioSettings } from "../types";

interface SetupPanelProps {
  settings: StudioSettings;
  onChange: (next: StudioSettings) => void;
  onSave: () => void;
  saved: boolean;
  cliCommand: string;
}

export function SetupPanel({ settings, onChange, onSave, saved, cliCommand }: SetupPanelProps) {
  return (
    <div className="view-stack">
      <div className="panel">
        <h2 className="section-title" style={{ marginBottom: 6 }}>
          Zero-Card Connections
        </h2>
        <p className="hint" style={{ marginBottom: 20 }}>
          All keys stay strictly in your browser&apos;s localStorage. Never commit tokens to a public repo.
        </p>

        <div className="setup-grid">
          <div>
            <label className="field-label" htmlFor="input-gemini-key">
              Gemini API Free Key (Optional)
            </label>
            <input
              id="input-gemini-key"
              type="password"
              className="text-input"
              placeholder="AIza..."
              value={settings.geminiKey}
              onChange={(e) => onChange({ ...settings, geminiKey: e.target.value })}
            />
            <p className="hint">
              Free at Google AI Studio (no card) for real AI-written storyboards in-browser.
            </p>
          </div>

          <div>
            <label className="field-label" htmlFor="input-ntfy-topic">
              ntfy.sh Topic (Optional Android Alerts)
            </label>
            <input
              id="input-ntfy-topic"
              type="text"
              className="text-input"
              placeholder="my-framezero-renders"
              value={settings.ntfyTopic}
              onChange={(e) => onChange({ ...settings, ntfyTopic: e.target.value })}
            />
            <p className="hint">
              Subscribe in the free ntfy Android app to get pinged when a 5-min MP4 finishes.
            </p>
          </div>

          <div>
            <label className="field-label" htmlFor="input-worker-url">
              Cloudflare Worker URL
            </label>
            <input
              id="input-worker-url"
              type="url"
              className="text-input"
              placeholder="https://framezero-gateway.you.workers.dev"
              value={settings.workerUrl}
              onChange={(e) => onChange({ ...settings, workerUrl: e.target.value })}
            />
            <p className="hint">
              Connects this PWA to your GitHub Actions FFmpeg + Kaggle T4×2 pipeline (100K free req/day).
            </p>
          </div>

          <div>
            <label className="field-label" htmlFor="input-passcode">
              Studio Passcode (Optional)
            </label>
            <input
              id="input-passcode"
              type="password"
              className="text-input"
              placeholder="Matches Worker APP_PASSCODE"
              value={settings.passcode}
              onChange={(e) => onChange({ ...settings, passcode: e.target.value })}
            />
            <p className="hint">Protects your free GitHub Actions quota from outside triggers.</p>
          </div>
        </div>

        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            marginTop: 18,
            fontSize: 14,
            color: "var(--text-secondary)",
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={settings.useLivePollinations}
            onChange={(e) => onChange({ ...settings, useLivePollinations: e.target.checked })}
          />
          Fetch live FLUX preview images from Pollinations.ai (zero key, free)
        </label>

        <div className="actions-row" style={{ marginTop: 22 }}>
          <button id="btn-save-settings" type="button" className="btn-primary" style={{ flex: "0 0 auto" }} onClick={onSave}>
            {saved ? "Saved locally" : "Save Settings"}
          </button>
        </div>
      </div>

      <div className="panel">
        <h3 className="section-title" style={{ marginBottom: 10 }}>
          10-Minute Free Setup (No Credit Card)
        </h3>
        <ol className="step-list">
          <li>Push this repo to GitHub and enable <strong>Settings → Pages → GitHub Actions</strong> for free Web + Android PWA hosting.</li>
          <li>Add optional free secrets under <strong>Settings → Secrets → Actions</strong>: <code>GEMINI_API_KEY</code>, <code>CF_ACCOUNT_ID</code> + <code>CF_API_TOKEN</code> (FLUX), <code>KAGGLE_USERNAME</code> + <code>KAGGLE_KEY</code> (30 hrs/wk dual T4), and <code>NTFY_TOPIC</code>.</li>
          <li>Deploy <code>worker/</code> on Cloudflare Workers free tier (no card) with <code>GITHUB_TOKEN</code>, <code>GITHUB_OWNER</code>, and <code>GITHUB_REPO</code>.</li>
          <li>On Android Chrome, open your Pages URL and tap <strong>⋮ → Add to Home screen</strong> (or trigger <code>build-android-apk.yml</code> for a native <code>.apk</code>).</li>
        </ol>
      </div>

      <div className="panel">
        <h3 className="section-title" style={{ marginBottom: 10 }}>
          Current Storyboard CLI Command
        </h3>
        <pre className="code-block">{cliCommand}</pre>
      </div>
    </div>
  );
}
