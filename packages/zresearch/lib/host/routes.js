/**
 * HTTP REST & Spec-Sheet Preview routes mounted on DSH `ctx.webServer`.
 * Serves the Phase 2 native Web UI Workbench at `/api/zresearch/*`.
 */

import fs from "node:fs";
import path from "node:path";
import { STAGE_ORDER, STAGE_REGISTRY, WEIGHT_PROFILES, QUOTA_MATRIX, DEEP_READ_MATRIX, VERSION } from "../shared/constants.js";
import {
  bindRunSession,
  getRunDetail,
  initRun,
  listAllKnownRuns,
  listWorkspaceRuns,
  preflightWorkspace,
  verifyRun,
  verifyRunManifest
} from "../engine/engine.js";
import { readSnapshot, readTextSafe } from "../engine/store.js";

const API_PREFIX = "/api/zresearch";

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function sendHtml(res, status, html) {
  res.writeHead(status, {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(html);
}

function sendText(res, status, text, contentType = "text/plain; charset=utf-8") {
  res.writeHead(status, {
    "Content-Type": contentType,
    "Cache-Control": "no-store"
  });
  res.end(text);
}

async function readJsonBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8").trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (e) {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function assertValidRunDir(runDir) {
  if (!runDir || typeof runDir !== "string") {
    throw new Error("Missing runDir parameter");
  }
  const abs = path.resolve(runDir);
  const norm = abs.split(path.sep).join("/");
  if (!norm.includes("/.zresearch/run_") || !fs.existsSync(path.join(abs, "state.json"))) {
    throw new Error("Invalid zResearch runDir");
  }
  return abs;
}

export function registerZResearchRoutes(ctx) {
  return ctx.webServer.register({
    kind: "prefix",
    path: API_PREFIX,
    async handler(req, res) {
      try {
        const url = new URL(req.url || "/", "http://127.0.0.1");
        const sub = url.pathname.slice(API_PREFIX.length) || "/";
        const method = String(req.method || "GET").toUpperCase();

        // GET /api/zresearch/meta
        if (method === "GET" && (sub === "/meta" || sub === "/")) {
          return sendJson(res, 200, {
            ok: true,
            version: VERSION,
            stage_order: STAGE_ORDER,
            stages: STAGE_REGISTRY,
            weight_profiles: Object.fromEntries(
              Object.entries(WEIGHT_PROFILES).map(([k, v]) => [k, { label: v.label, weights: v.weights }])
            ),
            quota_matrix: QUOTA_MATRIX,
            deep_read_matrix: DEEP_READ_MATRIX,
            default_workspace: process.cwd()
          });
        }

        // POST /api/zresearch/preflight
        if (method === "POST" && sub === "/preflight") {
          const body = await readJsonBody(req);
          const pf = preflightWorkspace(body);
          return sendJson(res, 200, { ok: true, preflight: pf });
        }

        // POST /api/zresearch/init
        if (method === "POST" && sub === "/init") {
          const body = await readJsonBody(req);
          const state = initRun(body);
          return sendJson(res, 200, { ok: true, state });
        }

        // POST /api/zresearch/bind-session
        if (method === "POST" && sub === "/bind-session") {
          const body = await readJsonBody(req);
          const runDir = assertValidRunDir(body.runDir || body.run_dir);
          const sessionId = body.sessionId || body.session_id || "";
          const state = bindRunSession(runDir, sessionId);
          return sendJson(res, 200, { ok: true, state });
        }

        // POST /api/zresearch/delete
        if (method === "POST" && sub === "/delete") {
          const body = await readJsonBody(req);
          const runDir = assertValidRunDir(body.runDir || body.run_dir);
          fs.rmSync(runDir, { recursive: true, force: true });
          return sendJson(res, 200, { ok: true, deleted: runDir });
        }

        // GET /api/zresearch/runs?workspace=...&workspaces=...&scope=all|current
        if (method === "GET" && sub === "/runs") {
          const ws = url.searchParams.get("workspace") || process.cwd();
          const scope = (url.searchParams.get("scope") || "all").toLowerCase();
          if (scope === "current") {
            const runs = listWorkspaceRuns(ws);
            return sendJson(res, 200, { ok: true, workspace: path.resolve(ws), runs });
          }
          const extraRaw = url.searchParams.get("workspaces") || "";
          const extras = extraRaw ? extraRaw.split("||").map((s) => s.trim()).filter(Boolean) : [];
          const runs = listAllKnownRuns([ws, process.cwd(), ...extras]);
          return sendJson(res, 200, { ok: true, workspace: path.resolve(ws), runs });
        }

        // GET /api/zresearch/run?runDir=...
        if (method === "GET" && sub === "/run") {
          const runDir = assertValidRunDir(url.searchParams.get("runDir"));
          const detail = getRunDetail(runDir);
          return sendJson(res, 200, { ok: true, detail });
        }

        // POST /api/zresearch/verify
        if (method === "POST" && sub === "/verify") {
          const body = await readJsonBody(req);
          const runDir = assertValidRunDir(body.runDir || body.run_dir);
          const result = verifyRun(runDir);
          const detail = getRunDetail(runDir);
          return sendJson(res, 200, { ok: true, result, detail });
        }

        // GET /api/zresearch/manifest?runDir=...
        if (method === "GET" && sub === "/manifest") {
          const runDir = assertValidRunDir(url.searchParams.get("runDir"));
          return sendJson(res, 200, { ok: true, manifest: verifyRunManifest(runDir) });
        }

        // GET /api/zresearch/report?runDir=...&format=html|md|readme|manifest
        if (method === "GET" && sub === "/report") {
          const runDir = assertValidRunDir(url.searchParams.get("runDir"));
          const fmt = (url.searchParams.get("format") || "html").toLowerCase();
          if (fmt === "md") {
            const txt = readTextSafe(path.join(runDir, "outputs", "report.md"), "");
            if (!txt) return sendJson(res, 404, { ok: false, error: "report.md not generated yet" });
            return sendText(res, 200, txt, "text/markdown; charset=utf-8");
          }
          if (fmt === "readme") {
            const txt = readTextSafe(path.join(runDir, "outputs", "README.md"), "");
            if (!txt) return sendJson(res, 404, { ok: false, error: "README.md not generated yet" });
            return sendText(res, 200, txt, "text/markdown; charset=utf-8");
          }
          if (fmt === "manifest") {
            const txt = readTextSafe(path.join(runDir, "manifest.json"), "");
            if (!txt) return sendJson(res, 404, { ok: false, error: "manifest.json not sealed yet" });
            return sendText(res, 200, txt, "application/json; charset=utf-8");
          }
          const html = readTextSafe(path.join(runDir, "outputs", "report.html"), "");
          if (!html) return sendHtml(res, 404, "<html><body style='font-family:sans-serif;padding:32px;color:#555'>报告尚未生成，请等待运行完成或执行校验（V1）。</body></html>");
          return sendHtml(res, 200, html);
        }

        // GET /api/zresearch/snapshot?runDir=...&sha256=...
        if (method === "GET" && sub === "/snapshot") {
          const runDir = assertValidRunDir(url.searchParams.get("runDir"));
          const sha = url.searchParams.get("sha256") || "";
          const snap = readSnapshot(runDir, sha);
          if (!snap) return sendJson(res, 404, { ok: false, error: "Snapshot not found" });
          return sendJson(res, 200, { ok: true, snapshot: snap });
        }

        return sendJson(res, 404, { ok: false, error: `Unknown route: ${method} ${sub}` });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: String(err?.message || err) });
      }
    }
  });
}
