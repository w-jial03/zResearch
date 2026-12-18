/**
 * Atomic JSON/text storage, cross-process lock coordination,
 * Content-Addressed Snapshot Store (SHA-256), and Tamper-Evident Manifest Sealer.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export function utcNow() {
  return new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
}

export function sha256Hex(content) {
  return crypto.createHash("sha256").update(content).digest("hex");
}

export function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return {
    sha256: sha256Hex(buf),
    bytes: buf.length
  };
}

export function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true });
}

export function writeTextAtomic(filePath, content) {
  const dir = path.dirname(filePath);
  ensureDir(dir);
  const tmpPath = path.join(
    dir,
    `.tmp_${path.basename(filePath)}_${process.pid}_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`
  );
  try {
    fs.writeFileSync(tmpPath, content, "utf8");
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    try { fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }
}

export function writeJsonAtomic(filePath, data) {
  writeTextAtomic(filePath, JSON.stringify(data, null, 2) + "\n");
}

export function readJsonSafe(filePath, fallback = null) {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

export function readTextSafe(filePath, fallback = "") {
  if (!fs.existsSync(filePath)) return fallback;
  return fs.readFileSync(filePath, "utf8");
}

/**
 * Lightweight spin-lock via atomic O_EXCL lockfile (safe across concurrent subagents/processes).
 */
export function withFileLock(lockPath, fn, timeoutMs = 15000) {
  ensureDir(path.dirname(lockPath));
  const deadline = Date.now() + timeoutMs;
  let fd = null;

  while (fd === null) {
    try {
      fd = fs.openSync(lockPath, "wx");
      fs.writeFileSync(fd, `${process.pid}:${Date.now()}\n`);
    } catch (err) {
      if (err && err.code === "EEXIST") {
        // Stale lock recovery (> 60s old)
        try {
          const st = fs.statSync(lockPath);
          if (Date.now() - st.mtimeMs > 60000) {
            fs.unlinkSync(lockPath);
            continue;
          }
        } catch {}
        if (Date.now() >= deadline) {
          throw new Error(`Timed out waiting for lock: ${lockPath}`);
        }
        // Brief synchronous wait (Atomics.wait on a local SAB — zero CPU spin)
        const sab = new SharedArrayBuffer(4);
        Atomics.wait(new Int32Array(sab), 0, 0, 25);
      } else {
        throw err;
      }
    }
  }

  try {
    return fn();
  } finally {
    try { fs.closeSync(fd); } catch {}
    try { fs.unlinkSync(lockPath); } catch {}
  }
}

export function withRunLock(runDir, fn, timeoutMs = 15000) {
  return withFileLock(path.join(runDir, ".zr_engine.lock"), fn, timeoutMs);
}

export function appendTrace(runDir, event, data) {
  const line = JSON.stringify({ ts: utcNow(), event, data }) + "\n";
  fs.appendFileSync(path.join(runDir, "trace.jsonl"), line, "utf8");
}

const PROVENANCE_RANK = { engine_fetch: 3, host_tool: 2, agent_supplied: 1 };

export function normalizeProvenance(raw) {
  const p = String(raw || "").trim().toLowerCase();
  if (p === "engine_fetch" || p === "host_tool" || p === "agent_supplied") return p;
  return "agent_supplied";
}

/**
 * Content-Addressed Snapshot Store (`<runDir>/snapshots/<sha256>.txt` + `index.json`).
 * Stores immutable fetched source text with explicit provenance (`engine_fetch` | `host_tool` | `agent_supplied`)
 * so reports remain offline-auditable and DEEP cards cannot be forged via agent-supplied raw_text.
 */
export function storeSnapshot(runDir, { url, text, contentType = "text/plain", statusCode = 200, title = "", provenance = "agent_supplied" }) {
  const snapDir = path.join(runDir, "snapshots");
  ensureDir(snapDir);
  const cleanText = String(text || "");
  const digest = sha256Hex(Buffer.from(cleanText, "utf8"));
  const relPath = path.join("snapshots", `${digest}.txt`);
  const absPath = path.join(runDir, relPath);

  if (!fs.existsSync(absPath)) {
    writeTextAtomic(absPath, cleanText);
  }

  const indexPath = path.join(snapDir, "index.json");
  const prov = normalizeProvenance(provenance);
  const entry = {
    sha256: digest,
    rel_path: relPath,
    url: String(url || ""),
    title: String(title || ""),
    status_code: Number(statusCode || 200),
    content_type: String(contentType || "text/plain"),
    provenance: prov,
    bytes: Buffer.byteLength(cleanText, "utf8"),
    captured_at: utcNow()
  };

  return withFileLock(path.join(snapDir, ".zr_snapshots.lock"), () => {
    const index = readJsonSafe(indexPath, {});
    const prev = index[digest];
    if (prev && (PROVENANCE_RANK[prev.provenance] || 0) > (PROVENANCE_RANK[prov] || 0)) {
      // Preserve higher-trust provenance for identical bytes
      entry.provenance = prev.provenance;
    }
    index[digest] = entry;
    writeJsonAtomic(indexPath, index);
    return entry;
  });
}

export function findSnapshotByUrl(runDir, url, trustedOnly = true) {
  const target = String(url || "").trim();
  if (!target) return null;
  const index = readJsonSafe(path.join(runDir, "snapshots", "index.json"), {});
  const entries = Object.values(index || {});
  const norm = target.replace(/\/+$/, "");
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const meta = entries[i];
    if (!meta || !meta.sha256 || Number(meta.status_code || 200) >= 400) continue;
    if (trustedOnly && meta.provenance !== "engine_fetch" && meta.provenance !== "host_tool") continue;
    if (String(meta.url || "").trim().replace(/\/+$/, "") === norm) {
      const snap = readSnapshot(runDir, meta.sha256);
      if (snap && snap.integrity_ok) return snap;
    }
  }
  return null;
}

export function readSnapshot(runDir, sha256) {
  const safeHex = String(sha256 || "").replace(/[^a-f0-9]/gi, "").toLowerCase();
  if (safeHex.length !== 64) return null;
  const absPath = path.join(runDir, "snapshots", `${safeHex}.txt`);
  if (!fs.existsSync(absPath)) return null;
  const content = fs.readFileSync(absPath, "utf8");
  const index = readJsonSafe(path.join(runDir, "snapshots", "index.json"), {});
  return {
    meta: index[safeHex] || { sha256: safeHex, rel_path: `snapshots/${safeHex}.txt` },
    content,
    integrity_ok: sha256Hex(Buffer.from(content, "utf8")) === safeHex
  };
}

/**
 * Generate tamper-evident SHA-256 manifest sealing the entire run directory + outputs + snapshots.
 */
export function sealRunManifest(runDir, state, verifyResult) {
  const files = {};
  const coreRelPaths = [
    "state.json",
    "research.brief.md",
    "evidence_store.json",
    "anchors.json",
    "local_profile.json",
    "cross_findings.json",
    "critique_log.json",
    "cross_domain_store.json",
    "claims_audit.json",
    "outputs/report.md",
    "outputs/report.html",
    "outputs/README.md"
  ];

  for (const rel of coreRelPaths) {
    const abs = path.join(runDir, rel);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      files[rel] = sha256File(abs);
    }
  }

  const snapDir = path.join(runDir, "snapshots");
  const snapshots = {};
  if (fs.existsSync(snapDir) && fs.statSync(snapDir).isDirectory()) {
    for (const fn of fs.readdirSync(snapDir).sort()) {
      if (fn.endsWith(".txt")) {
        const rel = `snapshots/${fn}`;
        snapshots[rel] = sha256File(path.join(snapDir, fn));
      }
    }
  }

  const payload = {
    schema: "zresearch/manifest/v1",
    spec_id: "ZR-WF-001",
    run_id: state.run_id,
    topic: state.topic,
    mode: state.mode,
    depth: state.depth,
    verify_status: verifyResult.status,
    sealed_at: utcNow(),
    files,
    snapshots
  };

  const canonical = JSON.stringify(payload);
  const seal_sha256 = sha256Hex(Buffer.from(canonical, "utf8"));
  const manifest = { ...payload, seal_sha256 };
  writeJsonAtomic(path.join(runDir, "manifest.json"), manifest);
  return manifest;
}

/**
 * Offline cryptographic verification of a sealed run directory.
 */
export function verifyRunManifest(runDir) {
  const manifestPath = path.join(runDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    return { ok: false, reason: "manifest.json not found", checked: 0, mismatches: [] };
  }
  const manifest = readJsonSafe(manifestPath);
  if (!manifest || !manifest.seal_sha256) {
    return { ok: false, reason: "invalid manifest structure", checked: 0, mismatches: [] };
  }

  const { seal_sha256, ...payload } = manifest;
  const recomputedSeal = sha256Hex(Buffer.from(JSON.stringify(payload), "utf8"));
  const mismatches = [];
  if (recomputedSeal !== seal_sha256) {
    mismatches.push({ path: "manifest.json", reason: "root seal_sha256 mismatch (manifest altered)" });
  }

  let checked = 0;
  const checkMap = { ...(manifest.files || {}), ...(manifest.snapshots || {}) };
  for (const [rel, expected] of Object.entries(checkMap)) {
    checked += 1;
    const abs = path.join(runDir, rel);
    if (!fs.existsSync(abs)) {
      mismatches.push({ path: rel, reason: "missing file" });
      continue;
    }
    const actual = sha256File(abs);
    if (actual.sha256 !== expected.sha256) {
      mismatches.push({
        path: rel,
        reason: `digest mismatch (expected ${expected.sha256.slice(0, 12)}, got ${actual.sha256.slice(0, 12)})`
      });
    }
  }

  return {
    ok: mismatches.length === 0,
    seal_sha256,
    sealed_at: manifest.sealed_at,
    checked,
    snapshot_count: Object.keys(manifest.snapshots || {}).length,
    mismatches
  };
}
