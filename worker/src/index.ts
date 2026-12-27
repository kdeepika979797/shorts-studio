/**
 * Shorts Studio Free API Gateway (Cloudflare Workers Free Tier: 100K req/day, NO credit card)
 *
 * Bridges the public Web / Android PWA to your GitHub Actions render pipeline
 * without ever exposing your GitHub token to the browser.
 *
 * Required Worker Secrets (set via `wrangler secret put <NAME>`):
 *   - GITHUB_TOKEN   : Fine-grained PAT scoped to this single repo (Actions: R/W, Contents: R)
 *   - GITHUB_OWNER   : e.g. "kdeepika979797"
 *   - GITHUB_REPO    : e.g. "shorts-studio"
 *   - APP_PASSCODE   : Optional shared passcode so only you can trigger renders
 */

export interface Env {
  GITHUB_TOKEN: string;
  GITHUB_OWNER: string;
  GITHUB_REPO: string;
  APP_PASSCODE?: string;
}

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Studio-Passcode",
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const ghHeaders = {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "shorts-studio-worker/1.0",
      "X-GitHub-Api-Version": "2022-11-28",
    };

    if (url.pathname === "/api/health") {
      return json({ ok: true, repo: `${env.GITHUB_OWNER}/${env.GITHUB_REPO}` });
    }

    if (url.pathname === "/api/generate" && request.method === "POST") {
      if (env.APP_PASSCODE) {
        const provided = request.headers.get("X-Studio-Passcode") || "";
        if (provided !== env.APP_PASSCODE) {
          return json({ error: "Invalid studio passcode" }, 401);
        }
      }

      const body = (await request.json()) as Record<string, unknown>;
      const prompt = String(body.prompt || "").trim();
      if (!prompt) {
        return json({ error: "Prompt is required" }, 400);
      }

      const duration = Math.max(15, Math.min(300, Number(body.duration || 60)));
      const aspect = body.aspect === "16:9" ? "16:9" : "9:16";
      const style = String(body.style || "cinematic");
      const language = String(body.language || "English");
      const voice = String(body.voice || "en-US-AriaNeural");
      const mode = String(body.mode || "hybrid");
      const resolution = body.resolution === "draft" ? "draft" : "hd";

      const ghUrl = `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/actions/workflows/generate-video.yml/dispatches`;
      const resp = await fetch(ghUrl, {
        method: "POST",
        headers: { ...ghHeaders, "Content-Type": "application/json" },
        body: JSON.stringify({
          ref: "main",
          inputs: {
            prompt: prompt.slice(0, 500),
            duration: String(duration),
            aspect,
            style,
            language,
            voice,
            mode,
            resolution,
          },
        }),
      });

      if (!resp.ok) {
        const text = await resp.text();
        return json({ error: "GitHub dispatch failed", status: resp.status, detail: text }, 502);
      }

      return json({ ok: true, queued: true, duration, aspect, mode });
    }

    if (url.pathname === "/api/jobs" && request.method === "GET") {
      const [runsRes, relRes] = await Promise.all([
        fetch(
          `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/actions/workflows/generate-video.yml/runs?per_page=10`,
          { headers: ghHeaders }
        ),
        fetch(
          `https://api.github.com/repos/${env.GITHUB_OWNER}/${env.GITHUB_REPO}/releases?per_page=12`,
          { headers: ghHeaders }
        ),
      ]);

      const runsData = runsRes.ok ? ((await runsRes.json()) as { workflow_runs?: Array<Record<string, unknown>> }) : { workflow_runs: [] };
      const relData = relRes.ok ? ((await relRes.json()) as Array<Record<string, unknown>>) : [];

      const runs = (runsData.workflow_runs || []).map((r) => ({
        id: r.id,
        title: r.display_title,
        status: r.status,
        conclusion: r.conclusion,
        created_at: r.created_at,
        html_url: r.html_url,
      }));

      const videos = relData.flatMap((rel) => {
        const assets = (rel.assets as Array<Record<string, unknown>>) || [];
        const mp4 = assets.find((a) => String(a.name || "").endsWith(".mp4"));
        if (!mp4) return [];
        return [
          {
            id: String(rel.id),
            tag: rel.tag_name,
            title: rel.name || rel.tag_name,
            created_at: rel.published_at || rel.created_at,
            download_url: mp4.browser_download_url,
            size_mb: Number(((Number(mp4.size || 0)) / (1024 * 1024)).toFixed(2)),
            page_url: rel.html_url,
          },
        ];
      });

      return json({ runs, videos });
    }

    return json({ error: "Not found" }, 404);
  },
};
