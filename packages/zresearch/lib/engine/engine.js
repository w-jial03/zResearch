/**
 * zResearch Deterministic Workflow Engine (ZR-WF-001 v1.4 — Native Node ESM)
 * Zero external dependencies; Node >= 20 compatible.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  APPENDIX_MARKER,
  CLAIM_VERDICTS,
  CRITIC_MIN_FOLLOWUP_CARDS,
  CRITIC_MIN_TARGETS,
  CRITIQUE_TYPES,
  CRITIQUE_VERDICTS,
  DEFAULT_CITE_PREC_THRESHOLD,
  DEFAULT_COV_THRESHOLD,
  DEFAULT_DEEP_UTIL_THRESHOLD,
  DEFAULT_MAX_CONCURRENT_WORKERS,
  DEFAULT_MAX_FILE_BYTES,
  DEFAULT_MAX_LOCAL_FILES,
  DEFAULT_MAX_LOOPS,
  DEFAULT_MIN_AUTH,
  DEFAULT_MIN_RCS,
  DEFAULT_QUOTE_GROUNDING_THRESHOLD,
  DEPTH_MIN_BLOCKS,
  DEPTH_MIN_TABLES,
  IGNORED_DIRS,
  IGNORED_EMPTY_FILES,
  STAGE_ORDER,
  STAGE_REGISTRY,
  TIER_ORDER,
  TRUSTED_DEEP_PROVENANCES,
  VERSION,
  WEIGHT_PROFILES,
  XDOM_MIN_CARDS,
  defaultObjectiveFor,
  getStageDeepMinBytes,
  getStageDeepQuota,
  getStageQuota,
  weightToTier
} from "../shared/constants.js";
import {
  appendTrace,
  ensureDir,
  readJsonSafe,
  readSnapshot,
  readTextSafe,
  sealRunManifest,
  sha256Hex,
  storeSnapshot,
  utcNow,
  verifyRunManifest,
  withRunLock,
  writeJsonAtomic,
  writeTextAtomic
} from "./store.js";
import {
  PART2_HEADING_LINE_RE,
  canonicalizeSourceKey,
  checkPrivacyLeak,
  computeEngineRCS,
  computeSentenceCitationCoverage,
  extractBracketCitations,
  extractCitedClaimsForAudit,
  extractLocalPrivacyFingerprints,
  normalizeAnchorKey,
  verifyMetricsAgainstSnapshot,
  verifyQuoteAgainstSnapshot
} from "./grounding.js";
import { renderUnifiedReport } from "./renderer.js";

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEED_DIR_PATH = path.resolve(__dirname, "../../data/source_directory.json");

function getHistoryRegistryPath() {
  const base = process.env.DSH_HOME || path.join(os.homedir(), ".dsh");
  return path.join(base, "zresearch-history.json");
}

function readKnownWorkspaces() {
  try {
    const reg = readJsonSafe(getHistoryRegistryPath(), null);
    if (reg && Array.isArray(reg.workspaces)) {
      return reg.workspaces.filter((p) => typeof p === "string" && p.trim().length > 0);
    }
  } catch {}
  return [];
}

export function rememberWorkspace(wsDir) {
  if (!wsDir) return;
  try {
    const abs = path.resolve(wsDir);
    const prev = readKnownWorkspaces();
    // Skip redundant atomic disk writes during polling when workspace is already recorded at head
    if (prev[0] === abs) return;
    const regPath = getHistoryRegistryPath();
    ensureDir(path.dirname(regPath));
    const next = [abs, ...prev.filter((p) => p !== abs)].slice(0, 40);
    writeJsonAtomic(regPath, { updated_at: utcNow(), workspaces: next });
  } catch {}
}

// Lightweight stat-mtime caches to avoid repeated full JSON/JSONL parsing and SHA-256 hashing during UI polling
const _runSummaryCache = new Map();
const _manifestCheckCache = new Map();
const _traceSummaryCache = new Map();
const MAX_CACHE_ENTRIES = 200;
const TRACE_RECENT_LIMIT = 100;
const TRACE_RESEARCH_EVENTS = new Set([
  "STAGE_GUIDE",
  "QUERY",
  "WEB_CAPTURE",
  "ADD_EVIDENCE",
  "STAGE_GAP",
  "LOCAL_FACT",
  "CROSS_FINDING",
  "CRITIQUE",
  "ADD_CROSS_DOMAIN",
  "AUDIT_CLAIMS",
  "EXPORT_CONTEXT"
]);

function statStamp(filePath) {
  try {
    const st = fs.statSync(filePath);
    return `${st.mtimeMs}:${st.ctimeMs}:${st.size}`;
  } catch {
    return "0:0";
  }
}

function snapshotFilesStatStamp(runDir) {
  const snapDir = path.join(runDir, "snapshots");
  try {
    return fs.readdirSync(snapDir)
      .filter((name) => name.endsWith(".txt"))
      .sort()
      .map((name) => `${name}:${statStamp(path.join(snapDir, name))}`)
      .join("|");
  } catch {
    return "";
  }
}

function setBoundedCache(map, key, val) {
  if (map.size >= MAX_CACHE_ENTRIES && !map.has(key)) {
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) map.delete(firstKey);
  }
  map.set(key, val);
}

let _cachedSeeds = null;
export function loadSourceDirectory() {
  if (_cachedSeeds !== null) return _cachedSeeds;
  _cachedSeeds = readJsonSafe(SEED_DIR_PATH, {}) || {};
  return _cachedSeeds;
}

function kwInContext(kw, ctxLower) {
  if (/^[a-z0-9_+.-]+$/i.test(kw)) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, "i").test(ctxLower);
  }
  return ctxLower.includes(kw);
}

export function inferWeightProfile(topic, objective = "", requested = "auto", objectiveIsDefault = false) {
  const req = String(requested || "auto").trim().toLowerCase();
  if (req && req !== "auto" && WEIGHT_PROFILES[req]) {
    return { profile: req, matchedKeywords: ["explicit"] };
  }
  const cleanObj = objectiveIsDefault ? "" : String(objective || "");
  let ctx = `${topic || ""} ${cleanObj}`.toLowerCase();
  ctx = ctx.replace(/系统(?:梳理|性|调研|总结|分析|综述)/g, " ");

  let bestKey = "balanced";
  let bestScore = 0;
  let bestMatched = [];
  for (const [key, prof] of Object.entries(WEIGHT_PROFILES)) {
    if (key === "balanced") continue;
    const matched = prof.keywords.filter((kw) => kwInContext(kw, ctx));
    if (matched.length > bestScore) {
      bestScore = matched.length;
      bestKey = key;
      bestMatched = matched;
    }
  }
  return { profile: bestKey, matchedKeywords: bestMatched };
}

export function parseWeightOverrides(raw) {
  const out = {};
  if (!raw) return out;
  if (typeof raw === "object" && !Array.isArray(raw)) {
    for (const [st, val] of Object.entries(raw)) {
      const key = String(st).trim().toUpperCase();
      if (!STAGE_REGISTRY[key]) continue;
      if (typeof val === "number") {
        out[key] = Math.max(1, Math.min(3, Math.round(val)));
      } else {
        const up = String(val).trim().toUpperCase();
        if (up === "CORE" || up === "3" || up === "4" || up === "5") out[key] = 3;
        else if (up === "SUPPORT" || up === "SUPP" || up === "2") out[key] = 2;
        else if (up === "SCAN" || up === "1") out[key] = 1;
      }
    }
    return out;
  }
  for (const part of String(raw).split(/[,;]/)) {
    const m = part.trim().match(/^(S\d+|S\*)\s*[:=]\s*([a-zA-Z0-9]+)$/i);
    if (!m) continue;
    const st = m[1].toUpperCase();
    const tok = m[2].toUpperCase();
    if (!STAGE_REGISTRY[st]) continue;
    if (tok === "CORE" || tok === "3" || tok === "4" || tok === "5") out[st] = 3;
    else if (tok === "SUPPORT" || tok === "SUPP" || tok === "2") out[st] = 2;
    else if (tok === "SCAN" || tok === "1") out[st] = 1;
  }
  return out;
}

export function buildStageWeights(activeStages, profileKey, overrides = {}, depth = "standard") {
  const baseMap = (WEIGHT_PROFILES[profileKey] || WEIGHT_PROFILES.balanced).weights;
  const raw = {};
  for (const st of activeStages) {
    const w = overrides[st] !== undefined ? overrides[st] : (baseMap[st] ?? 2);
    raw[st] = Math.max(1, Math.min(3, Number(w) || 2));
  }
  const total = Object.values(raw).reduce((a, b) => a + b, 0) || 1;
  const result = {};
  for (const st of activeStages) {
    const w = raw[st];
    const tier = weightToTier(w);
    result[st] = {
      weight: w,
      tier,
      share: Number((w / total).toFixed(4)),
      quota: getStageQuota(depth, tier),
      deep_quota: getStageDeepQuota(depth, tier)
    };
  }
  return result;
}

export function buildWaveSchedule(activeStages, stageWeights) {
  const waves = { CORE: [], SUPPORT: [], SCAN: [] };
  for (const st of activeStages) {
    const tier = stageWeights[st]?.tier || "SUPPORT";
    waves[tier].push(st);
  }
  return waves;
}

export function scanWorkspaceReadOnly(workspaceDir, maxFiles = DEFAULT_MAX_LOCAL_FILES, options = {}) {
  const absWs = path.resolve(workspaceDir || process.cwd());
  const exists = fs.existsSync(absWs);
  if (!exists) {
    return {
      workspace_dir: absWs,
      exists: false,
      mode: "M1",
      file_count: 0,
      truncated: false,
      sample_files: [],
      private_tokens: [],
      warning: `工作目录不存在：${absWs}（请确认路径拼写；确认后将自动创建并按 M1 空目录探索运行）`
    };
  }
  if (!fs.statSync(absWs).isDirectory()) {
    throw new Error(`Workspace path exists but is not a directory: ${absWs}`);
  }

  const files = [];
  let truncated = false;

  function walk(dir) {
    if (files.length >= maxFiles) {
      truncated = true;
      return;
    }
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      if (files.length >= maxFiles) {
        truncated = true;
        return;
      }
      if (ent.isDirectory()) {
        if (IGNORED_DIRS.has(ent.name) || ent.name.startsWith(".")) continue;
        walk(path.join(dir, ent.name));
      } else if (ent.isFile()) {
        if (IGNORED_EMPTY_FILES.has(ent.name.toLowerCase())) continue;
        const full = path.join(dir, ent.name);
        const rel = path.relative(absWs, full).split(path.sep).join("/");
        let size = 0;
        try { size = fs.statSync(full).size; } catch {}
        files.push({ rel_path: rel, size });
      }
    }
  }

  walk(absWs);

  const collectPrivacy = options.collectPrivacy !== false;
  const privateTokens = collectPrivacy ? extractLocalPrivacyFingerprints(absWs, files) : [];

  return {
    workspace_dir: absWs,
    exists: true,
    mode: files.length === 0 ? "M1" : "M2",
    file_count: files.length,
    truncated,
    sample_files: files.slice(0, 25),
    all_files: files,
    private_tokens: privateTokens,
    warning: null
  };
}

export function normalizeStages(stagesInput) {
  let list = ["S1", "S2", "S3", "S4", "S5"];
  if (Array.isArray(stagesInput) && stagesInput.length > 0) {
    list = stagesInput;
  } else if (typeof stagesInput === "string" && stagesInput.trim()) {
    list = stagesInput.split(/[,;\s]+/);
  }
  const clean = [];
  for (const s of list) {
    const up = String(s).trim().toUpperCase();
    if (STAGE_REGISTRY[up] && !clean.includes(up)) clean.push(up);
  }
  clean.sort((a, b) => STAGE_ORDER.indexOf(a) - STAGE_ORDER.indexOf(b));
  return clean.length > 0 ? clean : ["S1", "S2", "S3", "S4", "S5"];
}

export function preflightWorkspace(opts = {}) {
  const topic = String(opts.topic || "").trim() || "<未指定研究主题>";
  const rawObjective = String(opts.objective || "").trim();
  const objectiveIsDefault = !rawObjective;
  const objective = rawObjective || defaultObjectiveFor(topic);
  const rawDepth = String(opts.depth || "standard").trim().toLowerCase();
  const isDeepPlus = rawDepth === "deep+";
  const depth = isDeepPlus
    ? "deep"
    : (["quick", "standard", "deep"].includes(rawDepth) ? rawDepth : "standard");
  const criticEnabled = depth === "deep";
  const rawCrossDomain = opts.cross_domain ?? opts.crossDomain;
  const crossDomain = depth === "deep" && (isDeepPlus || rawCrossDomain === true || rawCrossDomain === "true" || rawCrossDomain === 1);
  const rawHints = opts.cross_domain_hints ?? opts.crossDomainHints ?? [];
  const crossDomainHints = crossDomain
    ? (Array.isArray(rawHints)
      ? rawHints.map((s) => String(s).trim()).filter(Boolean)
      : String(rawHints || "").split(/[,，;；]+/).map((s) => s.trim()).filter(Boolean))
    : [];
  const maxWorkers = Math.max(1, Math.min(8, Number(opts.max_workers ?? opts.maxWorkers ?? DEFAULT_MAX_CONCURRENT_WORKERS) || DEFAULT_MAX_CONCURRENT_WORKERS));
  const timeWindow = String(opts.time_window ?? opts.timeWindow ?? "2024-2026").trim();
  const activeStages = normalizeStages(opts.stages);
  const explicitEmptyWs = Object.prototype.hasOwnProperty.call(opts, "workspace")
    && String(opts.workspace ?? "").trim() === "";
  const fallbackStorageWs = path.resolve(
    String(opts.storage_workspace || opts.storageWorkspace || process.cwd()).trim() || process.cwd()
  );
  const scan = explicitEmptyWs
    ? {
        workspace_dir: fallbackStorageWs,
        exists: true,
        mode: "M1",
        file_count: 0,
        truncated: false,
        sample_files: [],
        all_files: [],
        private_tokens: [],
        warning: null,
        no_local_project: true
      }
    : scanWorkspaceReadOnly(opts.workspace || process.cwd(), opts.max_files || DEFAULT_MAX_LOCAL_FILES, { collectPrivacy: false });

  const { profile, matchedKeywords } = inferWeightProfile(topic, objective, opts.weight_profile || opts.weightProfile || "auto", objectiveIsDefault);
  const overrides = parseWeightOverrides(opts.weights);
  const stageWeights = buildStageWeights(activeStages, profile, overrides, depth);
  const waves = buildWaveSchedule(activeStages, stageWeights);

  const wave4List = [
    ...(criticEnabled ? ["R1_CRITIC"] : []),
    ...(crossDomain ? ["XDOM_TRANSFER"] : [])
  ];
  const subagentPlan = {
    max_workers: maxWorkers,
    mode: (depth === "quick" || maxWorkers <= 1) ? "sequential" : "wave-parallel",
    wave1: [...waves.CORE, ...(scan.mode === "M2" ? ["D2_LOCAL"] : [])],
    wave2: waves.SUPPORT,
    wave3: waves.SCAN,
    wave4: wave4List
  };

  const depthAddonStr = depth === "deep"
    ? (crossDomain
      ? ` · 内置 R1 批判追查 + XDOM 跨领域启发${crossDomainHints.length ? ` [${crossDomainHints.join(", ")}]` : " [自动推断相邻领域]"}`
      : " · 内置 R1 批判性追查与结论修订")
    : "";

  const checklistLines = [
    "╔══════════════════════════════════════════════════════════════╗",
    "║     zResearch 启动前确认清单（Pre-Flight · Read-Only）     ║",
    "╚══════════════════════════════════════════════════════════════╝",
    `1. 研究主题     : ${topic}`,
    `2. 工作目录     : ${scan.workspace_dir} -> 模式 ${scan.mode} (${scan.mode === "M1" ? "空目录探索：仅 Part I + Part III" : `非空项目对标：${scan.file_count} 文件，输出 Part I + Part II + Part III`})`,
    ...(scan.warning ? [`   [!] 路径告警 : ${scan.warning}`] : []),
    `3. 核心目标     : ${objective}${objectiveIsDefault ? " (默认自动生成)" : ""}`,
    `4. 研究深度     : ${depth.toUpperCase()}${depthAddonStr} · 时间窗: ${timeWindow || "不限"}`,
    `5. 最大并发     : max_workers=${maxWorkers} (${subagentPlan.mode})`,
    `6. 检索源与优先级 (权重模板: ${profile} — ${WEIGHT_PROFILES[profile].label}):`,
    ...activeStages.map((st) => {
      const wi = stageWeights[st];
      return `   - [x] ${st} ${STAGE_REGISTRY[st].short} | ${wi.tier} (w=${wi.weight}, ${Math.round(wi.share * 100)}%) | 配额 ${wi.quota} 条 / 深读 ≥${wi.deep_quota} 条`;
    }),
    `   波次调度     : Wave1 CORE [${waves.CORE.join(",") || "-"}]${scan.mode === "M2" ? " ∥ D2" : ""} → Wave2 SUPPORT [${waves.SUPPORT.join(",") || "-"}] → Wave3 SCAN [${waves.SCAN.join(",") || "-"}]${wave4List.length ? ` → Wave4 [${wave4List.join(" ∥ ")}]` : ""}`
  ];

  return {
    topic,
    workspace_dir: scan.workspace_dir,
    workspace_exists: scan.exists,
    workspace_warning: scan.warning,
    no_local_project: Boolean(scan.no_local_project),
    mode: scan.mode,
    file_count: scan.file_count,
    sample_files: scan.sample_files,
    objective,
    objective_is_default: objectiveIsDefault,
    depth,
    critic_enabled: criticEnabled,
    cross_domain: crossDomain,
    cross_domain_hints: crossDomainHints,
    max_workers: maxWorkers,
    time_window: timeWindow,
    weight_profile: profile,
    weight_profile_label: WEIGHT_PROFILES[profile].label,
    matched_keywords: matchedKeywords,
    active_stages: activeStages,
    stage_weights: stageWeights,
    waves,
    subagent_plan: subagentPlan,
    checklist_text: checklistLines.join("\n")
  };
}

function renderBriefMarkdown(state) {
  const stageLines = STAGE_ORDER.map((st) => {
    const checked = state.active_stages.includes(st);
    const wi = state.stage_weights[st];
    const mark = checked ? "x" : " ";
    const tierTag = checked && wi ? ` [${wi.tier}]` : "";
    return `- [${mark}] \`${st}\` ${STAGE_REGISTRY[st].short}${tierTag}`;
  });
  return [
    "---",
    `topic: ${JSON.stringify(state.topic)}`,
    `depth: ${state.depth}`,
    `critic_enabled: ${Boolean(state.critic_enabled)}`,
    `cross_domain: ${Boolean(state.cross_domain)}`,
    ...(state.cross_domain && state.cross_domain_hints?.length
      ? [`cross_domain_hints: ${JSON.stringify(state.cross_domain_hints)}`]
      : []),
    `max_workers: ${state.max_workers}`,
    `time_window: ${JSON.stringify(state.time_window || "")}`,
    `weight_profile: ${state.weight_profile}`,
    "---",
    "",
    `# 研究描述（Research Brief · v${VERSION}）`,
    "",
    "## 1. 核心目标与重点问题",
    state.objective,
    "",
    "## 2. 搜索来源与优先级",
    ...stageLines,
    "",
    "## 3. 边界与排除项",
    ...(state.exclusions && state.exclusions.length > 0
      ? state.exclusions.map((e) => `- 排除：${e}`)
      : ["- 无特殊排除项"]),
    ""
  ].join("\n");
}

export function initRun(opts = {}) {
  const topic = String(opts.topic || "").trim();
  if (!topic) throw new Error("initRun requires a non-empty `topic`.");

  const pf = preflightWorkspace(opts);
  const absWs = pf.workspace_dir;
  ensureDir(absWs);

  const now = new Date();
  const stamp = [
    now.getUTCFullYear(),
    String(now.getUTCMonth() + 1).padStart(2, "0"),
    String(now.getUTCDate()).padStart(2, "0"),
    "-",
    String(now.getUTCHours()).padStart(2, "0"),
    String(now.getUTCMinutes()).padStart(2, "0"),
    String(now.getUTCSeconds()).padStart(2, "0")
  ].join("");
  const runRoot = path.join(absWs, ".zresearch");
  ensureDir(runRoot);
  const baseRunId = `ZR-${stamp}`;
  let runId = baseRunId;
  let runDir = "";
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    runId = attempt === 0 ? baseRunId : `${baseRunId}-${attempt + 1}`;
    const candidate = path.join(runRoot, `run_${runId}`);
    try {
      fs.mkdirSync(candidate);
      runDir = candidate;
      break;
    } catch (err) {
      if (err && err.code === "EEXIST") continue;
      throw err;
    }
  }
  if (!runDir) {
    throw new Error("Unable to allocate a unique zResearch run directory");
  }
  const outputsDir = path.join(runDir, "outputs");
  ensureDir(outputsDir);
  ensureDir(path.join(runDir, "snapshots"));

  const scan = pf.no_local_project
    ? { mode: "M1", file_count: 0, private_tokens: [] }
    : scanWorkspaceReadOnly(absWs, DEFAULT_MAX_LOCAL_FILES);
  const exclusions = Array.isArray(opts.exclusions)
    ? opts.exclusions.map((s) => String(s).trim()).filter(Boolean)
    : (typeof opts.exclusions === "string" && opts.exclusions.trim()
      ? opts.exclusions.split(/[,;]+/).map((s) => s.trim()).filter(Boolean)
      : []);

  const state = {
    version: VERSION,
    run_id: runId,
    created_at: utcNow(),
    status: "RUNNING",
    session_id: String(opts.session_id || opts.sessionId || "").trim() || null,
    topic,
    objective: pf.objective,
    objective_is_default: pf.objective_is_default,
    exclusions,
    workspace_dir: absWs,
    no_local_project: Boolean(pf.no_local_project),
    run_dir: runDir,
    outputs_dir: outputsDir,
    mode: scan.mode,
    local_file_count: scan.file_count,
    private_tokens: scan.private_tokens,
    depth: pf.depth,
    critic_enabled: pf.critic_enabled,
    cross_domain: pf.cross_domain,
    cross_domain_hints: pf.cross_domain_hints,
    max_workers: pf.max_workers,
    time_window: pf.time_window,
    weight_profile: pf.weight_profile,
    active_stages: pf.active_stages,
    stage_weights: pf.stage_weights,
    waves: pf.waves,
    subagent_plan: pf.subagent_plan,
    stage_gaps: {},
    max_loops: DEFAULT_MAX_LOOPS,
    cov_threshold: DEFAULT_COV_THRESHOLD,
    verify_iterations: 0,
    last_verify: null,
    manifest_seal: null
  };

  writeJsonAtomic(path.join(runDir, "state.json"), state);
  writeTextAtomic(path.join(runDir, "research.brief.md"), renderBriefMarkdown(state));
  writeJsonAtomic(path.join(runDir, "evidence_store.json"), []);
  writeJsonAtomic(path.join(runDir, "anchors.json"), { all_anchors: [], by_stage: {} });
  writeJsonAtomic(path.join(runDir, "local_profile.json"), []);
  writeJsonAtomic(path.join(runDir, "cross_findings.json"), []);
  writeJsonAtomic(path.join(runDir, "critique_log.json"), []);
  writeJsonAtomic(path.join(runDir, "cross_domain_store.json"), []);
  appendTrace(runDir, "INIT", {
    run_id: runId,
    mode: state.mode,
    depth: state.depth,
    critic_enabled: state.critic_enabled,
    cross_domain: state.cross_domain,
    stages: state.active_stages,
    session_id: state.session_id
  });
  rememberWorkspace(absWs);

  return state;
}

export function loadRunState(runDir) {
  const absRun = path.resolve(runDir);
  const statePath = path.join(absRun, "state.json");
  const state = readJsonSafe(statePath);
  if (!state) throw new Error(`Invalid zResearch run directory (missing state.json): ${absRun}`);
  // Keep run_dir & outputs_dir synced if directory was moved
  state.run_dir = absRun;
  state.outputs_dir = path.join(absRun, "outputs");
  const link = readJsonSafe(path.join(absRun, "session_link.json"), null);
  if (link && link.session_id) {
    state.session_id = link.session_id;
    state.session_bound_at = link.bound_at || state.session_bound_at;
  }
  return state;
}

export function bindRunSession(runDir, sessionId) {
  const absRun = path.resolve(runDir);
  const cleanSessionId = String(sessionId || "").trim() || null;
  return withRunLock(absRun, () => {
    const state = loadRunState(absRun);
    const boundAt = utcNow();
    writeJsonAtomic(path.join(state.run_dir, "session_link.json"), {
      session_id: cleanSessionId,
      bound_at: boundAt
    });
    state.session_id = cleanSessionId;
    state.session_bound_at = boundAt;
    // Only mutate state.json if manifest.json has not been sealed yet, preserving tamper-evident seals
    if (!fs.existsSync(path.join(state.run_dir, "manifest.json"))) {
      writeJsonAtomic(path.join(state.run_dir, "state.json"), state);
    }
    appendTrace(state.run_dir, "SESSION_BOUND", { session_id: cleanSessionId });
    return state;
  });
}

export function appendRunTrace(runDir, event, data = {}) {
  try {
    const absRun = path.resolve(runDir);
    if (!fs.existsSync(path.join(absRun, "state.json"))) return;
    withRunLock(absRun, () => {
      appendTrace(absRun, event, data);
    });
  } catch {}
}

export function getStageGuide(runDir, stageCode) {
  const state = loadRunState(runDir);
  const st = String(stageCode || "").trim().toUpperCase();
  if (!STAGE_REGISTRY[st]) throw new Error(`Unknown stage: ${stageCode}`);

  const meta = STAGE_REGISTRY[st];
  const wi = state.stage_weights[st] || { weight: 2, tier: "SUPPORT", share: 0.2, quota: 3, deep_quota: 1 };
  const anchors = readJsonSafe(path.join(state.run_dir, "anchors.json"), { all_anchors: [], by_stage: {} });
  const seedDir = loadSourceDirectory();
  const trackObj = (seedDir.tracks && seedDir.tracks[st]) || (seedDir.stages && seedDir.stages[st]) || {};
  const stageSeeds = trackObj.sources || [];

  // Score seeds against topic + objective + anchors
  const ctxLower = `${state.topic} ${state.objective} ${(anchors.all_anchors || []).join(" ")}`.toLowerCase();
  const scored = stageSeeds.map((src) => {
    let score = src.tier === "T1" ? 3 : 1;
    const tags = Array.isArray(src.tags) ? src.tags : (Array.isArray(src.domains) ? src.domains : (src.domain ? [src.domain] : []));
    for (const t of tags) {
      if (t && ctxLower.includes(String(t).toLowerCase())) score += 4;
    }
    const hay = `${src.name || ""} ${src.note || ""} ${src.domain || ""} ${src.url || ""}`.toLowerCase();
    for (const tok of ctxLower.split(/[\s,，、/]+/).filter((w) => w.length >= 2).slice(0, 12)) {
      if (hay.includes(tok)) score += 2;
    }
    return { ...src, _score: score };
  });
  scored.sort((a, b) => b._score - a._score);
  const topSeeds = scored.slice(0, 12).map(({ _score, ...rest }) => rest);

  appendRunTrace(state.run_dir, "STAGE_GUIDE", {
    stage: st,
    tier: wi.tier,
    quota: wi.quota,
    deep_quota: wi.deep_quota,
    seeds: topSeeds.length
  });

  return {
    run_id: state.run_id,
    stage: st,
    name: meta.name,
    short: meta.short,
    topic: state.topic,
    objective: state.objective,
    time_window: state.time_window,
    exclusions: state.exclusions || [],
    tier: wi.tier,
    weight: wi.weight,
    share: wi.share,
    quota: wi.quota,
    deep_quota: wi.deep_quota,
    channels: meta.channels,
    authority_rubric: meta.authorityRubric,
    anchor_hint: meta.anchorHint,
    deep_read_guide: meta.deepReadGuide,
    accumulated_anchors: anchors.all_anchors || [],
    recommended_seeds: topSeeds
  };
}

export function checkRunPrivacy(runDir, text) {
  const state = loadRunState(runDir);
  if (state.mode !== "M2") return { privacy_ok: true, leaked_tokens: [] };
  const hits = checkPrivacyLeak(text, state.private_tokens || []);
  return { privacy_ok: hits.length === 0, leaked_tokens: hits };
}

export function logQueries(runDir, stageCode, queriesInput) {
  const state = loadRunState(runDir);
  const st = String(stageCode || "").trim().toUpperCase();
  const queries = Array.isArray(queriesInput)
    ? queriesInput.map((q) => String(q).trim()).filter(Boolean)
    : String(queriesInput || "").split(";;").map((q) => q.trim()).filter(Boolean);

  const tokens = state.private_tokens || [];
  const warnings = [];
  for (const q of queries) {
    const hits = checkPrivacyLeak(q, tokens);
    if (hits.length > 0) {
      warnings.push({ query: q, leaked_tokens: hits });
    }
  }
  withRunLock(state.run_dir, () => {
    appendTrace(state.run_dir, "QUERY", {
      stage: st,
      queries,
      privacy_warnings: warnings,
      blocked: warnings.length > 0
    });
  });
  return {
    stage: st,
    checked: queries.length,
    privacy_ok: warnings.length === 0,
    blocked: warnings.length > 0,
    privacy_warnings: warnings
  };
}

export function addEvidenceItems(runDir, itemsInput) {
  const items = Array.isArray(itemsInput) ? itemsInput : [itemsInput];
  if (items.length === 0) throw new Error("addEvidenceItems requires at least 1 evidence item.");

  return withRunLock(path.resolve(runDir), () => {
    const state = loadRunState(runDir);
    const evPath = path.join(state.run_dir, "evidence_store.json");
    const ancPath = path.join(state.run_dir, "anchors.json");
    const evidence = readJsonSafe(evPath, []);
    const anchors = readJsonSafe(ancPath, { all_anchors: [], by_stage: {} });
    const seedDir = loadSourceDirectory();

    const results = [];
    for (let idx = 0; idx < items.length; idx++) {
      const it = items[idx] || {};
      const st = String(it.stage || "").trim().toUpperCase();
      if (!STAGE_REGISTRY[st]) throw new Error(`Item #${idx + 1}: invalid stage "${it.stage}"`);

      const title = String(it.title || "").trim();
      const source = String(it.source || "").trim();
      const quote = String(it.quote || "").trim();
      const dateStr = String(it.date || "").trim();
      const authorityStr = String(it.authority || "").trim();
      const rawRel = Number(it.rel_score ?? it.rcs ?? it.rcs_score);
      if (!title || !source || !quote) {
        throw new Error(`Item #${idx + 1}: title, source, and verbatim quote are required.`);
      }
      if (!Number.isFinite(rawRel) || rawRel < 1 || rawRel > 10) {
        throw new Error(`Item #${idx + 1}: rel_score / rcs must be in [1, 10] (got ${it.rel_score ?? it.rcs ?? it.rcs_score}).`);
      }

      // Engine-computed true RCS = 0.45*REL + 0.35*AUTH + 0.20*REC
      const rcsEval = computeEngineRCS({
        stage: st,
        source,
        authority: authorityStr,
        date: dateStr,
        timeWindow: state.time_window || "2024-2026",
        relScore: rawRel,
        relReason: it.rel_reason || "",
        seedDir
      });
      const rcs = rcsEval.score;
      if (st !== "S9" && rcsEval.breakdown.auth < DEFAULT_MIN_AUTH) {
        throw new Error(
          `Item #${idx + 1}: Source authority AUTH=${rcsEval.breakdown.auth} is below hard gate ${DEFAULT_MIN_AUTH} (RCS=${rcs}). Low-credibility blogs/content farms are rejected outside S9.`
        );
      }
      if (rcs < DEFAULT_MIN_RCS) {
        throw new Error(
          `Item #${idx + 1}: Engine-computed RCS=${rcs} (REL=${rcsEval.breakdown.rel}, AUTH=${rcsEval.breakdown.auth}, REC=${rcsEval.breakdown.rec}) is below minimum threshold ${DEFAULT_MIN_RCS}. Low-credibility / outdated sources are rejected.`
        );
      }

      const methodDetails = String(it.method_details || "").trim();
      const keyMetrics = String(it.key_metrics || "").trim();
      const limitations = String(it.limitations || "").trim();
      const degradedReason = String(it.degraded_reason || "").trim();

      const hasAnyDeep = Boolean(methodDetails || keyMetrics || limitations);
      let readDepth = "snippet";
      if (hasAnyDeep) {
        const missing = [];
        if (methodDetails.length < 12) missing.push("method_details (>=12 chars)");
        if (keyMetrics.length < 5) missing.push("key_metrics (>=5 chars, or 'N/A - 定性原文')");
        if (limitations.length < 8) missing.push("limitations (>=8 chars)");
        if (missing.length > 0) {
          throw new Error(`Item #${idx + 1}: DEEP-READ card requires all 3 full-text slots! Missing/too-short: ${missing.join(", ")}.`);
        }
        readDepth = "deep";
      }

      // Content-addressed snapshot binding with explicit provenance tracking
      let snapshotSha = String(it.snapshot_sha256 || "").trim().toLowerCase();
      let snapshotBytes = Number(it.snapshot_bytes || 0);
      let snapshotText = "";
      let snapshotProvenance = "";
      if (it.raw_text && String(it.raw_text).trim().length > 0) {
        if (readDepth === "deep" && !snapshotSha) {
          throw new Error(
            `Item #${idx + 1}: DEEP-READ card requires provenance in [${TRUSTED_DEEP_PROVENANCES.join("|")}] (got 'agent_supplied'). Inline raw_text can only ground SNIPPET cards — fetch via zr_web_capture first.`
          );
        }
        const snap = storeSnapshot(state.run_dir, {
          url: source,
          text: String(it.raw_text),
          title,
          provenance: "agent_supplied"
        });
        snapshotSha = snap.sha256;
        snapshotBytes = snap.bytes;
        snapshotText = String(it.raw_text);
        snapshotProvenance = snap.provenance;
      } else if (snapshotSha) {
        const snapObj = readSnapshot(state.run_dir, snapshotSha);
        if (!snapObj || !snapObj.integrity_ok) {
          throw new Error(`Item #${idx + 1}: snapshot_sha256 "${snapshotSha}" not found or failed SHA-256 integrity check. Run zr_web_capture first.`);
        }
        snapshotText = snapObj.content;
        snapshotBytes = Buffer.byteLength(snapshotText, "utf8");
        snapshotProvenance = snapObj.meta?.provenance || "agent_supplied";
      }

      // Canonical URL key for safe deduplication
      const canonicalSource = canonicalizeSourceKey(source);
      const isUrlSource = /^(arxiv:|doi:|github:|url:)/.test(canonicalSource);
      const existing = evidence.find((e) => {
        if (e.stage !== st) return false;
        const eCanon = e.canonical_source || canonicalizeSourceKey(e.source);
        if (isUrlSource) return eCanon === canonicalSource;
        return eCanon === canonicalSource || (title.length >= 18 && e.title.toLowerCase() === title.toLowerCase());
      });

      // Reuse existing card's snapshot if upgrading in place and caller omitted snapshot_sha256
      if (!snapshotSha && existing?.snapshot_sha256) {
        const existingSnap = readSnapshot(state.run_dir, existing.snapshot_sha256);
        if (existingSnap && existingSnap.integrity_ok) {
          snapshotSha = existing.snapshot_sha256;
          snapshotText = existingSnap.content;
          snapshotBytes = Buffer.byteLength(snapshotText, "utf8");
          snapshotProvenance = existingSnap.meta?.provenance || existing.snapshot_provenance || "agent_supplied";
        }
      }

      // v1.4 Hard Gate 1: DEEP cards MUST bind a trusted engine/host-captured snapshot meeting stage-aware byte threshold
      const stageMinBytes = getStageDeepMinBytes(st);
      if (readDepth === "deep") {
        if (!snapshotSha || snapshotBytes < stageMinBytes) {
          throw new Error(
            `Item #${idx + 1}: DEEP-READ card (${st}) requires a captured snapshot_sha256 (>= ${stageMinBytes} bytes, got ${snapshotBytes}B). Call zr_web_capture on the full source (or omit the 3 deep slots and record degraded_reason if paywalled/short).`
          );
        }
        if (!TRUSTED_DEEP_PROVENANCES.includes(snapshotProvenance)) {
          throw new Error(
            `Item #${idx + 1}: DEEP-READ card requires provenance in [${TRUSTED_DEEP_PROVENANCES.join("|")}] (got '${snapshotProvenance}'). Inline raw_text can only ground SNIPPET cards — fetch via zr_web_capture first.`
          );
        }
      }

      // v1.4 Hard Gate 2: Deterministic Quote Grounding (informativeness + verbatim match + ellipsis span/order)
      let quoteGrounding = { status: "NO_SNAPSHOT", score: null, segments_checked: 0 };
      let metricsGrounding = { status: "NO_SNAPSHOT", checked: 0, matched: 0, missing: [] };
      if (snapshotText) {
        const qCheck = verifyQuoteAgainstSnapshot(quote, snapshotText, DEFAULT_QUOTE_GROUNDING_THRESHOLD);
        if (!qCheck.ok) {
          const bad = qCheck.unmatched_segments[0] || {};
          throw new Error(
            `Item #${idx + 1}: Quote Grounding FAILED (${qCheck.status}, score=${qCheck.score} < ${DEFAULT_QUOTE_GROUNDING_THRESHOLD}). ${bad.reason ? `${bad.reason}. ` : ""}Quote must be an informative verbatim excerpt from snapshot ${snapshotSha.slice(0, 10)}. Unmatched segment: "${bad.segment || quote.slice(0, 80)}"${bad.closest_excerpt ? ` | Closest text in snapshot: "${bad.closest_excerpt}"` : ""}.`
          );
        }
        quoteGrounding = {
          status: "VERIFIED",
          score: qCheck.score,
          segments_checked: qCheck.segments_checked
        };

        // v1.4 Hard Gate 3: Boundary-safe + Local Co-occurrence Numeric Metric Grounding on DEEP cards
        if (readDepth === "deep") {
          const mCheck = verifyMetricsAgainstSnapshot(keyMetrics, snapshotText, qCheck.match_pos);
          if (!mCheck.ok) {
            throw new Error(
              `Item #${idx + 1}: DEEP Metric Grounding FAILED (${mCheck.matched}/${mCheck.checked} numbers verified with boundary & context in snapshot ${snapshotSha.slice(0, 10)}; need >= ${Math.round((mCheck.threshold || 0.8) * 100)}%). Missing/mismatched numeric claim(s): ${mCheck.missing.join(", ")}. Verify directly against source or use 'N/A - 定性原文'.`
            );
          }
          metricsGrounding = {
            status: mCheck.status,
            checked: mCheck.checked,
            matched: mCheck.matched,
            missing: mCheck.missing
          };
        }
      }

      const cardAnchors = Array.isArray(it.anchors)
        ? it.anchors.map((a) => String(a).trim()).filter(Boolean)
        : String(it.anchors || "").split(/[,;]+/).map((a) => a.trim()).filter(Boolean);
      const followUpId = String(it.follow_up_id || it.critique_id || "").trim().toUpperCase();
      const origin = followUpId
        ? "critic"
        : (String(it.origin || "wave").trim().toLowerCase() === "critic" ? "critic" : "wave");

      let saved;
      if (existing) {
        existing.title = title;
        existing.source = source;
        existing.canonical_source = canonicalSource;
        existing.date = dateStr || existing.date || "";
        existing.authority = authorityStr || existing.authority || "";
        existing.rcs_score = Math.max(existing.rcs_score, rcs);
        existing.rcs_breakdown = rcsEval.breakdown;
        // Keep quote and snapshot atomically consistent: only overwrite quote when new quote is grounded or existing has no snapshot
        if (quoteGrounding.status === "VERIFIED" || !existing.snapshot_sha256) {
          existing.quote = quote;
          existing.quote_grounding = quoteGrounding;
        }
        existing.summary = String(it.summary || existing.summary || "").trim();
        if (origin === "critic") existing.origin = "critic";
        if (followUpId) existing.follow_up_id = followUpId;
        if (readDepth === "deep") {
          existing.read_depth = "deep";
          existing.method_details = methodDetails;
          existing.key_metrics = keyMetrics;
          existing.limitations = limitations;
          existing.metrics_grounding = metricsGrounding;
          existing.degraded_reason = "";
        } else if (degradedReason && existing.read_depth !== "deep") {
          existing.degraded_reason = degradedReason;
        }
        if (snapshotSha) {
          existing.snapshot_sha256 = snapshotSha;
          existing.snapshot_bytes = snapshotBytes;
          existing.snapshot_provenance = snapshotProvenance || existing.snapshot_provenance || "";
        }
        const mergedAnc = [...(existing.anchors || [])];
        const seenAncKeys = new Set(mergedAnc.map((a) => normalizeAnchorKey(a)));
        for (const a of cardAnchors) {
          const nk = normalizeAnchorKey(a);
          if (nk && !seenAncKeys.has(nk)) {
            seenAncKeys.add(nk);
            mergedAnc.push(a);
          }
        }
        existing.anchors = mergedAnc;
        existing.updated_at = utcNow();
        saved = existing;
      } else {
        const seq = evidence.filter((e) => e.stage === st).length + 1;
        const id = `${st}-${String(seq).padStart(3, "0")}`;
        saved = {
          id,
          stage: st,
          origin,
          follow_up_id: followUpId || "",
          title,
          source,
          canonical_source: canonicalSource,
          date: dateStr,
          authority: authorityStr,
          rcs_score: rcs,
          rcs_breakdown: rcsEval.breakdown,
          read_depth: readDepth,
          quote,
          quote_grounding: quoteGrounding,
          metrics_grounding: readDepth === "deep" ? metricsGrounding : { status: "N/A", checked: 0, matched: 0, missing: [] },
          summary: String(it.summary || "").trim(),
          method_details: readDepth === "deep" ? methodDetails : "",
          key_metrics: readDepth === "deep" ? keyMetrics : "",
          limitations: readDepth === "deep" ? limitations : "",
          degraded_reason: readDepth === "deep" ? "" : degradedReason,
          snapshot_sha256: snapshotSha || "",
          snapshot_bytes: snapshotBytes || 0,
          snapshot_provenance: snapshotSha ? snapshotProvenance : "",
          anchors: cardAnchors,
          added_at: utcNow()
        };
        evidence.push(saved);
      }

      if (!anchors.by_stage[st]) anchors.by_stage[st] = [];
      const allAncKeys = new Set((anchors.all_anchors || []).map((a) => normalizeAnchorKey(a)));
      const stAncKeys = new Set((anchors.by_stage[st] || []).map((a) => normalizeAnchorKey(a)));
      for (const a of cardAnchors) {
        const nk = normalizeAnchorKey(a);
        if (!nk) continue;
        if (!allAncKeys.has(nk)) { allAncKeys.add(nk); anchors.all_anchors.push(a); }
        if (!stAncKeys.has(nk)) { stAncKeys.add(nk); anchors.by_stage[st].push(a); }
      }

      results.push({
        id: saved.id,
        stage: saved.stage,
        read_depth: saved.read_depth,
        rcs_score: saved.rcs_score,
        rcs_breakdown: saved.rcs_breakdown,
        quote_grounding: saved.quote_grounding?.status || "NO_SNAPSHOT",
        degraded: Boolean(saved.degraded_reason),
        snapshot_sha256: saved.snapshot_sha256 || null,
        upgraded: Boolean(existing)
      });
    }

    writeJsonAtomic(evPath, evidence);
    writeJsonAtomic(ancPath, anchors);
    appendTrace(state.run_dir, "ADD_EVIDENCE", { count: results.length, ids: results.map((r) => r.id) });
    return { added: results, total_evidence: evidence.length };
  });
}

export function logStageGap(runDir, stageCode, reason) {
  return withRunLock(path.resolve(runDir), () => {
    const state = loadRunState(runDir);
    const st = String(stageCode || "").trim().toUpperCase();
    if (!STAGE_REGISTRY[st]) throw new Error(`Unknown stage: ${stageCode}`);
    state.stage_gaps[st] = String(reason || "").trim() || "未检索到符合阈值的公开信源";
    writeJsonAtomic(path.join(state.run_dir, "state.json"), state);
    appendTrace(state.run_dir, "LOG_GAP", { stage: st, reason: state.stage_gaps[st] });
    return { stage: st, reason: state.stage_gaps[st] };
  });
}

export function inspectLocalWorkspace(runDir, { file = null, start = 1, end = 120 } = {}) {
  const state = loadRunState(runDir);
  const wsAbs = path.resolve(state.workspace_dir);
  if (!file) {
    const scan = scanWorkspaceReadOnly(wsAbs, DEFAULT_MAX_LOCAL_FILES, { collectPrivacy: false });
    return {
      mode: scan.mode,
      workspace_dir: wsAbs,
      file_count: scan.file_count,
      truncated: scan.truncated,
      files: scan.all_files || scan.sample_files
    };
  }
  const cleanRel = String(file).replace(/^\.?\//, "");
  const full = path.resolve(wsAbs, cleanRel);
  if (!full.startsWith(wsAbs + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
    throw new Error(`Local file not found inside workspace: ${cleanRel}`);
  }
  const st = fs.statSync(full);
  if (st.size > DEFAULT_MAX_FILE_BYTES * 5) {
    throw new Error(`File exceeds inspection size limit (${st.size} bytes): ${cleanRel}`);
  }
  const lines = fs.readFileSync(full, "utf8").split(/\r?\n/);
  const s = Math.max(1, Number(start) || 1);
  const e = Math.min(lines.length, Math.max(s, Number(end) || (s + 119)));
  const numbered = lines.slice(s - 1, e).map((ln, idx) => `${s + idx}: ${ln}`).join("\n");
  return {
    file: cleanRel,
    total_lines: lines.length,
    start_line: s,
    end_line: e,
    content: numbered
  };
}

export function addLocalFacts(runDir, itemsInput) {
  const items = Array.isArray(itemsInput) ? itemsInput : [itemsInput];
  if (items.length === 0) throw new Error("addLocalFacts requires at least 1 fact.");

  return withRunLock(path.resolve(runDir), () => {
    const state = loadRunState(runDir);
    if (state.mode !== "M2") throw new Error("addLocalFacts is only allowed in M2 (non-empty workspace) mode.");
    const wsAbs = path.resolve(state.workspace_dir);
    const lpPath = path.join(state.run_dir, "local_profile.json");
    const profile = readJsonSafe(lpPath, []);

    const added = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i] || {};
      const rel = String(it.file || "").trim().replace(/^\.?\//, "");
      const linesRaw = String(it.lines || "1-1").trim();
      const category = String(it.category || "arch").trim();
      const summary = String(it.summary || "").trim();
      if (!rel || !summary) throw new Error(`Local fact #${i + 1}: file and summary are required.`);

      const full = path.resolve(wsAbs, rel);
      if (!full.startsWith(wsAbs + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
        throw new Error(`Local fact #${i + 1}: file does not exist in workspace: ${rel}`);
      }
      const totalLines = Math.max(fs.readFileSync(full, "utf8").split(/\r?\n/).length, 1);
      const lm = linesRaw.match(/^L?(\d+)(?:-L?(\d+))?$/i);
      if (!lm) throw new Error(`Local fact #${i + 1}: invalid line range "${linesRaw}" (expected e.g. "12-28")`);
      const ls = Number(lm[1]);
      const le = lm[2] ? Number(lm[2]) : ls;
      if (ls < 1 || le < ls || le > totalLines) {
        throw new Error(`Local fact #${i + 1}: line range L${ls}-L${le} out of bounds (1..${totalLines}) for ${rel}`);
      }
      const normLines = `L${ls}-L${le}`;
      const id = `L-${String(profile.length + 1).padStart(3, "0")}`;
      const entry = { id, file: rel, lines: normLines, category, summary, added_at: utcNow() };
      profile.push(entry);
      added.push(entry);
    }

    writeJsonAtomic(lpPath, profile);
    appendTrace(state.run_dir, "ADD_LOCAL_FACT", { count: added.length, ids: added.map((a) => a.id) });
    return { added, total_local_facts: profile.length };
  });
}

export function addCrossFindings(runDir, itemsInput) {
  const items = Array.isArray(itemsInput) ? itemsInput : [itemsInput];
  if (items.length === 0) throw new Error("addCrossFindings requires at least 1 finding.");

  return withRunLock(path.resolve(runDir), () => {
    const state = loadRunState(runDir);
    if (state.mode !== "M2") throw new Error("addCrossFindings is only allowed in M2 mode.");
    const evidence = readJsonSafe(path.join(state.run_dir, "evidence_store.json"), []);
    const localProfile = readJsonSafe(path.join(state.run_dir, "local_profile.json"), []);
    const cfPath = path.join(state.run_dir, "cross_findings.json");
    const cross = readJsonSafe(cfPath, []);

    const validExt = new Set(evidence.map((e) => e.id));
    const localMap = new Map(localProfile.map((l) => [l.id, `${l.file}:${l.lines}`]));

    const added = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i] || {};
      const type = String(it.type || "GAP").trim().toUpperCase();
      const priority = String(it.priority || "P1").trim().toUpperCase();
      const tier = String(it.tier || "LAB_CHECK_REQUIRED").trim().toUpperCase();
      if (!["GAP", "CONFLICT", "OPPORTUNITY", "RISK"].includes(type)) {
        throw new Error(`Cross finding #${i + 1}: invalid type "${type}"`);
      }
      if (!["P0", "P1", "P2"].includes(priority)) {
        throw new Error(`Cross finding #${i + 1}: invalid priority "${priority}"`);
      }
      if (!["VERIFIED_FACT", "INFERRED_HYPOTHESIS", "LAB_CHECK_REQUIRED"].includes(tier)) {
        throw new Error(`Cross finding #${i + 1}: invalid tier "${tier}"`);
      }

      const extIds = (Array.isArray(it.ext_ids) ? it.ext_ids : String(it.ext_ids || "").split(/[,;\s]+/))
        .map((s) => String(s).trim().replace(/^\[|\]$/g, "")).filter(Boolean);
      const localIds = (Array.isArray(it.local_ids) ? it.local_ids : String(it.local_ids || "").split(/[,;\s]+/))
        .map((s) => String(s).trim().replace(/^\[|\]$/g, "")).filter(Boolean);

      if (extIds.length === 0 || localIds.length === 0) {
        throw new Error(`Cross finding #${i + 1}: requires both ext_ids and local_ids.`);
      }
      for (const eid of extIds) {
        if (!validExt.has(eid)) throw new Error(`Cross finding #${i + 1}: unknown ext_id "${eid}" not in D1.`);
      }
      const localRefs = [];
      for (const lid of localIds) {
        if (!localMap.has(lid)) throw new Error(`Cross finding #${i + 1}: unknown local_id "${lid}" not in D2.`);
        localRefs.push(localMap.get(lid));
      }

      const finding = String(it.finding || "").trim();
      const action = String(it.action || "").trim();
      if (!finding || !action) throw new Error(`Cross finding #${i + 1}: finding and action are required.`);

      const id = `X-${String(cross.length + 1).padStart(3, "0")}`;
      const entry = {
        id,
        type,
        priority,
        tier,
        ext_ids: extIds,
        local_ids: localIds,
        local_refs: localRefs,
        finding,
        action,
        verify_step: String(it.verify_step || "").trim(),
        added_at: utcNow()
      };
      cross.push(entry);
      added.push(entry);
    }

    writeJsonAtomic(cfPath, cross);
    appendTrace(state.run_dir, "ADD_CROSS_FINDING", { count: added.length, ids: added.map((a) => a.id) });
    return { added, total_cross_findings: cross.length };
  });
}

/**
 * R1 · DEEP Critic Follow-Up Log (`critique_log.json`).
 * Supports creating new follow-up targets (CONTRADICTION / FALSIFICATION / BLIND_SPOT / M2_MIGRATION)
 * OR updating existing targets by `id` (e.g. `C-001`) with resolution, verdict, and follow-up evidence IDs.
 */
export function logCritiqueItems(runDir, itemsInput) {
  const items = Array.isArray(itemsInput) ? itemsInput : [itemsInput];
  if (items.length === 0) throw new Error("logCritiqueItems requires at least 1 critique item.");

  return withRunLock(path.resolve(runDir), () => {
    const state = loadRunState(runDir);
    const critPath = path.join(state.run_dir, "critique_log.json");
    const evidence = readJsonSafe(path.join(state.run_dir, "evidence_store.json"), []);
    const validExtIds = new Set(evidence.map((e) => e.id));
    const log = readJsonSafe(critPath, []);

    const savedList = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i] || {};
      const reqId = String(it.id || "").trim().toUpperCase();
      const existing = reqId ? log.find((x) => x.id === reqId) : null;

      const parseIds = (raw) => Array.isArray(raw)
        ? raw.map((x) => String(x).trim().replace(/^\[|\]$/g, "")).filter(Boolean)
        : String(raw || "").split(/[,;\s]+/).map((x) => x.trim().replace(/^\[|\]$/g, "")).filter(Boolean);

      const relatedIds = parseIds(it.related_ev_ids);
      const followupIds = parseIds(it.followup_ev_ids);
      for (const eid of [...relatedIds, ...followupIds]) {
        if (!validExtIds.has(eid)) {
          throw new Error(`Critique #${i + 1}: unknown evidence ID "${eid}" not in D1.`);
        }
      }

      if (existing) {
        if (it.type) {
          const t = String(it.type).trim().toUpperCase();
          if (!CRITIQUE_TYPES.includes(t)) throw new Error(`Critique #${i + 1}: invalid type "${it.type}".`);
          existing.type = t;
        }
        if (it.initial_claim) existing.initial_claim = String(it.initial_claim).trim();
        if (it.question) existing.question = String(it.question).trim();
        if (relatedIds.length > 0) existing.related_ev_ids = Array.from(new Set([...(existing.related_ev_ids || []), ...relatedIds]));
        if (followupIds.length > 0) existing.followup_ev_ids = Array.from(new Set([...(existing.followup_ev_ids || []), ...followupIds]));
        if (it.resolution !== undefined) existing.resolution = String(it.resolution || "").trim();
        if (it.verdict) {
          const v = String(it.verdict).trim().toUpperCase();
          if (!CRITIQUE_VERDICTS.includes(v)) throw new Error(`Critique #${i + 1}: invalid verdict "${it.verdict}". Expected ${CRITIQUE_VERDICTS.join("/")}.`);
          existing.verdict = v;
        }
        if (existing.verdict !== "OPEN" && (!existing.resolution || existing.resolution.length < 10)) {
          throw new Error(`Critique ${existing.id}: verdict "${existing.verdict}" requires a substantive resolution (>=10 chars).`);
        }
        existing.updated_at = utcNow();
        savedList.push(existing);
      } else {
        const type = String(it.type || "").trim().toUpperCase();
        if (!CRITIQUE_TYPES.includes(type)) {
          throw new Error(`Critique #${i + 1}: invalid type "${it.type}". Expected ${CRITIQUE_TYPES.join("/")}.`);
        }
        const initialClaim = String(it.initial_claim || "").trim();
        const question = String(it.question || "").trim();
        if (initialClaim.length < 8) throw new Error(`Critique #${i + 1}: initial_claim (>=8 chars) is required.`);
        if (question.length < 8) throw new Error(`Critique #${i + 1}: question (>=8 chars) is required.`);

        const verdict = String(it.verdict || "OPEN").trim().toUpperCase();
        if (!CRITIQUE_VERDICTS.includes(verdict)) {
          throw new Error(`Critique #${i + 1}: invalid verdict "${it.verdict}".`);
        }
        const resolution = String(it.resolution || "").trim();
        if (verdict !== "OPEN" && resolution.length < 10) {
          throw new Error(`Critique #${i + 1}: resolved verdict "${verdict}" requires resolution (>=10 chars).`);
        }

        const id = `C-${String(log.length + 1).padStart(3, "0")}`;
        const entry = {
          id,
          type,
          initial_claim: initialClaim,
          question,
          related_ev_ids: relatedIds,
          followup_ev_ids: followupIds,
          verdict,
          resolution,
          created_at: utcNow(),
          updated_at: utcNow()
        };
        log.push(entry);
        savedList.push(entry);
      }
    }

    writeJsonAtomic(critPath, log);
    const resolvedCount = log.filter((c) => c.verdict !== "OPEN").length;
    appendTrace(state.run_dir, "CRITIQUE", {
      count: savedList.length,
      ids: savedList.map((c) => c.id),
      resolved: resolvedCount,
      total: log.length
    });
    return {
      saved: savedList,
      total_critiques: log.length,
      resolved_critiques: resolvedCount
    };
  });
}

/**
 * XDOM · Cross-Domain Analogical Transfer Store (`cross_domain_store.json`).
 * Strictly gated by 5 anti-forced-analogy fields (primary bottleneck citation + real captured source
 * + structural isomorphic mapping + transfer hypothesis + mandatory mismatch/failure bounds).
 * Always tagged `INFERRED_HYPOTHESIS` to keep cross-domain inspiration strictly separated from verified facts.
 */
export function addCrossDomainTransfers(runDir, itemsInput) {
  const items = Array.isArray(itemsInput) ? itemsInput : [itemsInput];
  if (items.length === 0) throw new Error("addCrossDomainTransfers requires at least 1 transfer item.");

  return withRunLock(path.resolve(runDir), () => {
    const state = loadRunState(runDir);
    const xdPath = path.join(state.run_dir, "cross_domain_store.json");
    const evidence = readJsonSafe(path.join(state.run_dir, "evidence_store.json"), []);
    const validExtIds = new Set(evidence.map((e) => e.id));
    const store = readJsonSafe(xdPath, []);

    const savedList = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i] || {};
      const sourceDomain = String(it.source_domain || "").trim();
      const targetBottleneck = String(it.target_bottleneck || "").trim();
      const mechanismTitle = String(it.mechanism_title || it.title || "").trim();
      const source = String(it.source || it.url || "").trim();
      const quote = String(it.quote || "").trim();
      const mapping = String(it.isomorphic_mapping || "").trim();
      const hypothesis = String(it.transfer_hypothesis || "").trim();
      const mismatchBounds = String(it.mismatch_bounds || "").trim();

      if (!sourceDomain) throw new Error(`Cross-domain #${i + 1}: source_domain is required.`);
      if (targetBottleneck.length < 10) throw new Error(`Cross-domain #${i + 1}: target_bottleneck (>=10 chars) is required.`);
      if (!mechanismTitle || !source || !quote) {
        throw new Error(`Cross-domain #${i + 1}: mechanism_title, source URL/ID, and verbatim quote from a real fetched source are required.`);
      }
      if (mapping.length < 15) {
        throw new Error(`Cross-domain #${i + 1}: isomorphic_mapping (>=15 chars, explicit Source X <-> Target Y mapping) is required to prevent superficial analogies.`);
      }
      if (hypothesis.length < 12) {
        throw new Error(`Cross-domain #${i + 1}: transfer_hypothesis (>=12 chars) is required.`);
      }
      if (mismatchBounds.length < 12) {
        throw new Error(`Cross-domain #${i + 1}: mismatch_bounds (>=12 chars, explicit failure bounds / why it cannot be copy-pasted blindly) is required.`);
      }

      const primaryEvIds = Array.isArray(it.primary_ev_ids)
        ? it.primary_ev_ids.map((x) => String(x).trim().replace(/^\[|\]$/g, "")).filter(Boolean)
        : String(it.primary_ev_ids || "").split(/[,;\s]+/).map((x) => x.trim().replace(/^\[|\]$/g, "")).filter(Boolean);
      if (primaryEvIds.length === 0) {
        throw new Error(`Cross-domain #${i + 1}: primary_ev_ids must cite at least 1 Round 1 D1 evidence ID anchoring the primary bottleneck.`);
      }
      for (const pid of primaryEvIds) {
        if (!validExtIds.has(pid)) {
          throw new Error(`Cross-domain #${i + 1}: unknown primary_ev_id "${pid}" not in D1.`);
        }
      }

      const dateStr = String(it.date || "").trim();
      const authorityStr = String(it.authority || "").trim();
      const rawRel = Number(it.rel_score ?? it.rcs ?? it.rcs_score ?? 8.0);
      if (!Number.isFinite(rawRel) || rawRel < 1 || rawRel > 10) {
        throw new Error(`Cross-domain #${i + 1}: rel_score / rcs must be in [1, 10].`);
      }
      const rcsEval = computeEngineRCS({
        stage: "S2",
        source,
        authority: authorityStr,
        date: dateStr,
        timeWindow: state.time_window || "2024-2026",
        relScore: rawRel,
        relReason: it.rel_reason || "",
        seedDir: loadSourceDirectory()
      });
      const rcs = rcsEval.score;
      if (rcsEval.breakdown.auth < DEFAULT_MIN_AUTH) {
        throw new Error(`Cross-domain #${i + 1}: Source authority AUTH=${rcsEval.breakdown.auth} is below hard gate ${DEFAULT_MIN_AUTH}.`);
      }
      if (rcs < DEFAULT_MIN_RCS) {
        throw new Error(`Cross-domain #${i + 1}: Engine-computed RCS=${rcs} (REL=${rcsEval.breakdown.rel}, AUTH=${rcsEval.breakdown.auth}, REC=${rcsEval.breakdown.rec}) is below ${DEFAULT_MIN_RCS}.`);
      }

      let snapshotSha = String(it.snapshot_sha256 || "").trim().toLowerCase();
      let snapshotBytes = Number(it.snapshot_bytes || 0);
      let snapshotText = "";
      let snapshotProvenance = "";
      if (it.raw_text && String(it.raw_text).trim().length > 0) {
        const snap = storeSnapshot(state.run_dir, {
          url: source,
          text: String(it.raw_text),
          title: mechanismTitle,
          provenance: "agent_supplied"
        });
        snapshotSha = snap.sha256;
        snapshotBytes = snap.bytes;
        snapshotText = String(it.raw_text);
        snapshotProvenance = snap.provenance;
      } else if (snapshotSha) {
        const snapObj = readSnapshot(state.run_dir, snapshotSha);
        if (!snapObj || !snapObj.integrity_ok) {
          throw new Error(`Cross-domain #${i + 1}: snapshot_sha256 "${snapshotSha}" not found or failed SHA-256 check.`);
        }
        snapshotText = snapObj.content;
        snapshotBytes = Buffer.byteLength(snapshotText, "utf8");
        snapshotProvenance = snapObj.meta?.provenance || "agent_supplied";
      }

      let quoteGrounding = { status: "NO_SNAPSHOT", score: null, segments_checked: 0 };
      if (snapshotText) {
        const qCheck = verifyQuoteAgainstSnapshot(quote, snapshotText, DEFAULT_QUOTE_GROUNDING_THRESHOLD);
        if (!qCheck.ok) {
          const bad = qCheck.unmatched_segments[0] || {};
          throw new Error(
            `Cross-domain #${i + 1}: Quote Grounding FAILED (score=${qCheck.score} < ${DEFAULT_QUOTE_GROUNDING_THRESHOLD}). Unmatched segment: "${bad.segment || quote.slice(0, 80)}".`
          );
        }
        quoteGrounding = { status: "VERIFIED", score: qCheck.score, segments_checked: qCheck.segments_checked };
      }

      const canonicalSource = canonicalizeSourceKey(source);
      const isUrlSource = /^(arxiv:|doi:|github:|url:)/.test(canonicalSource);
      const existing = store.find((x) => {
        if (x.source_domain.toLowerCase() !== sourceDomain.toLowerCase()) return false;
        const xCanon = x.canonical_source || canonicalizeSourceKey(x.source);
        if (isUrlSource) return xCanon === canonicalSource;
        return xCanon === canonicalSource || (mechanismTitle.length >= 16 && x.mechanism_title.toLowerCase() === mechanismTitle.toLowerCase());
      });

      let saved;
      if (existing) {
        existing.target_bottleneck = targetBottleneck;
        existing.primary_ev_ids = Array.from(new Set([...(existing.primary_ev_ids || []), ...primaryEvIds]));
        existing.mechanism_title = mechanismTitle;
        existing.source = source;
        existing.canonical_source = canonicalSource;
        existing.date = dateStr || existing.date || "";
        existing.authority = authorityStr || existing.authority || "";
        existing.rcs_score = Math.max(existing.rcs_score, rcs);
        existing.rcs_breakdown = rcsEval.breakdown;
        if (quoteGrounding.status === "VERIFIED" || !existing.snapshot_sha256) {
          existing.quote = quote;
          existing.quote_grounding = quoteGrounding;
        }
        existing.isomorphic_mapping = mapping;
        existing.transfer_hypothesis = hypothesis;
        existing.mismatch_bounds = mismatchBounds;
        existing.tier = "INFERRED_HYPOTHESIS";
        if (snapshotSha) {
          existing.snapshot_sha256 = snapshotSha;
          existing.snapshot_bytes = snapshotBytes;
          existing.snapshot_provenance = snapshotProvenance || existing.snapshot_provenance || "";
        }
        existing.updated_at = utcNow();
        saved = existing;
      } else {
        const id = `XD-${String(store.length + 1).padStart(3, "0")}`;
        saved = {
          id,
          source_domain: sourceDomain,
          target_bottleneck: targetBottleneck,
          primary_ev_ids: primaryEvIds,
          mechanism_title: mechanismTitle,
          source,
          canonical_source: canonicalSource,
          date: dateStr,
          authority: authorityStr,
          rcs_score: rcs,
          rcs_breakdown: rcsEval.breakdown,
          quote,
          quote_grounding: quoteGrounding,
          isomorphic_mapping: mapping,
          transfer_hypothesis: hypothesis,
          mismatch_bounds: mismatchBounds,
          tier: "INFERRED_HYPOTHESIS",
          snapshot_sha256: snapshotSha || "",
          snapshot_bytes: snapshotBytes || 0,
          snapshot_provenance: snapshotSha ? snapshotProvenance : "",
          added_at: utcNow()
        };
        store.push(saved);
      }
      savedList.push(saved);
    }

    writeJsonAtomic(xdPath, store);
    appendTrace(state.run_dir, "ADD_CROSS_DOMAIN", {
      count: savedList.length,
      ids: savedList.map((x) => x.id),
      domains: Array.from(new Set(savedList.map((x) => x.source_domain)))
    });
    return { added: savedList, total_cross_domain: store.length };
  });
}

export function exportSynthesisContext(runDir) {
  const state = loadRunState(runDir);
  const evidence = readJsonSafe(path.join(state.run_dir, "evidence_store.json"), []);
  const anchors = readJsonSafe(path.join(state.run_dir, "anchors.json"), { all_anchors: [], by_stage: {} });
  const localProfile = readJsonSafe(path.join(state.run_dir, "local_profile.json"), []);
  const cross = readJsonSafe(path.join(state.run_dir, "cross_findings.json"), []);
  const critiqueLog = readJsonSafe(path.join(state.run_dir, "critique_log.json"), []);
  const xdomCards = readJsonSafe(path.join(state.run_dir, "cross_domain_store.json"), []);
  const sw = state.stage_weights || {};

  const weightedOrder = [...state.active_stages].sort((a, b) => {
    const wa = sw[a]?.weight ?? 2;
    const wb = sw[b]?.weight ?? 2;
    if (wb !== wa) return wb - wa;
    return STAGE_ORDER.indexOf(a) - STAGE_ORDER.indexOf(b);
  });

  const depth = String(state.depth || "standard").toLowerCase();
  const depthGuide = {
    quick: "快速决策简报：聚焦高信号结论、1 张核心路线对比表与明确边界（>= 10 个实质分析块，D_UTIL >= 80%）。",
    standard: "标准深度技术分析：包含技术谱系与演进脉络、各 CORE 阶段机制深拆、跨文献定量对比表（注明指标可比性）、跨源交叉验证及选型决策矩阵（>= 20 个实质分析块，>= 1 张对比表，D_UTIL >= 80%）。",
    deep: "专著级深度综合研究：按主题/技术路线重组（严禁按阶段流水账式逐条复述），深入拆解核心算法/工程机制、完整跨文献定量基准对齐表（含口径差异）、跨源三角印证、场景化选型决策矩阵及未解争议分析（>= 30 个实质分析块，>= 2 张对比表，D_UTIL >= 80%）。"
  };

  const lines = [
    "# zResearch Synthesis Context Packet (Weight-Prioritized)",
    `- **Topic**: ${state.topic}`,
    `- **W_MODE**: ${state.mode}`,
    `- **Depth**: \`${depth}\``,
    `- **Weight Profile**: \`${state.weight_profile}\``,
    `- **Objective**: ${state.objective.replace(/\n+/g, " | ")}`,
    `- **Accumulated Anchors**: ${(anchors.all_anchors || []).join(", ")}`,
    ...(state.exclusions?.length ? [`- **Exclusions**: ${state.exclusions.join(" ; ")}`] : []),
    "",
    "## Pre-Synthesis Analytical Scaffolding (READ BEFORE DRAFTING PART I)",
    `- **Depth Target (\`${depth}\`)**: ${depthGuide[depth] || depthGuide.standard}`,
    "- **Anti-Shallow Discipline**: Group by technical routes/themes instead of stage-by-stage recaps; unpack concrete mechanisms, numbers, metric comparability caveats, and failure modes from DEEP cards."
  ];

  // Must-Synthesize DEEP Cards Checklist
  const deepCards = evidence
    .filter((e) => e.read_depth === "deep")
    .sort((a, b) => ((sw[b.stage]?.weight ?? 2) - (sw[a.stage]?.weight ?? 2)) || (b.rcs_score - a.rcs_score) || a.id.localeCompare(b.id));
  if (deepCards.length > 0) {
    lines.push(`\n### Must-Synthesize DEEP Cards (${deepCards.length} total · V1 requires D_UTIL >= 80% cited in Part I)`);
    for (const dc of deepCards) {
      lines.push(`- \`[${dc.id}]\` (${dc.stage} · RCS ${dc.rcs_score}/10) ${dc.title}`);
    }
  }

  // Cross-Stage Anchor Overlap Map (with case/space/hyphen normalization: "Isaac Lab" == "IsaacLab")
  const anchorMap = new Map();
  for (const ev of evidence) {
    for (const anc of (ev.anchors || [])) {
      const norm = normalizeAnchorKey(anc);
      if (norm.length < 2) continue;
      if (!anchorMap.has(norm)) {
        anchorMap.set(norm, { label: String(anc).trim(), stages: new Set(), ids: [] });
      }
      const slot = anchorMap.get(norm);
      slot.stages.add(ev.stage);
      if (!slot.ids.includes(ev.id)) slot.ids.push(ev.id);
    }
  }
  const crossAnchors = Array.from(anchorMap.values())
    .filter((v) => v.stages.size >= 2)
    .sort((a, b) => (b.stages.size - a.stages.size) || (b.ids.length - a.ids.length) || a.label.localeCompare(b.label));
  if (crossAnchors.length > 0) {
    lines.push("\n### Cross-Stage Anchor Overlap Map (Use These to Triangulate Across Sources)");
    for (const ca of crossAnchors.slice(0, 15)) {
      const stList = Array.from(ca.stages).sort((a, b) => STAGE_ORDER.indexOf(a) - STAGE_ORDER.indexOf(b)).join(", ");
      const idList = ca.ids.map((x) => `\`[${x}]\``).join(" ");
      lines.push(`- **${ca.label}** (spans ${stList}): ${idList}`);
    }
  }

  lines.push("\n## Writing Attention Allocation");
  for (const st of weightedOrder) {
    const wi = sw[st] || { weight: 2, tier: "SUPPORT", share: 0.2 };
    const hint = wi.tier === "CORE"
      ? "深度机制拆解 + 跨文献定量对比表 + 工程/局限评析"
      : (wi.tier === "SUPPORT" ? "跨源交叉印证与支撑综合" : "2-3 条高信噪比外围信号");
    lines.push(`- \`${st}\` ${STAGE_REGISTRY[st].short} — **${wi.tier}** (\`w=${wi.weight}\`, 占比 \`${Math.round(wi.share * 100)}%\`) → ${hint}`);
  }

  lines.push("\n## D1 · External Evidence Store (Grouped by Weight Priority)");
  for (const st of weightedOrder) {
    const wi = sw[st] || { weight: 2, tier: "SUPPORT", share: 0.2 };
    const stItems = evidence.filter((e) => e.stage === st).sort((a, b) => b.rcs_score - a.rcs_score);
    lines.push(`\n### ${st} · ${STAGE_REGISTRY[st].name} [${wi.tier} | w=${wi.weight} | ${Math.round(wi.share * 100)}%]`);
    if (stItems.length === 0) {
      lines.push(`- *(无证据条目 — 缺口说明: ${state.stage_gaps?.[st] || "未记录"})*`);
      continue;
    }
    for (const ev of stItems) {
      const tag = ev.read_depth === "deep" ? "DEEP READ" : (ev.degraded_reason ? "DEGRADED" : "SNIPPET");
      lines.push(`- **[${ev.id}]** \`[${tag}]\` ${ev.title} (RCS: ${ev.rcs_score}/10 | Date: ${ev.date || "N/A"} | Authority: ${ev.authority || "N/A"})`);
      lines.push(`  - Source: ${ev.source}${ev.snapshot_sha256 ? ` (snapshot: ${ev.snapshot_sha256.slice(0, 12)})` : ""}`);
      lines.push(`  - Verbatim Quote: "${ev.quote}"`);
      if (ev.summary) lines.push(`  - Summary: ${ev.summary}`);
      if (ev.read_depth === "deep") {
        lines.push(`  - Method / Mechanism: ${ev.method_details}`);
        lines.push(`  - Key Metrics / Specs: ${ev.key_metrics}`);
        lines.push(`  - Limitations / Bounds: ${ev.limitations}`);
      } else if (ev.degraded_reason) {
        lines.push(`  - Degraded to Snippet: ${ev.degraded_reason}`);
      }
    }
  }

  if (state.mode === "M2") {
    lines.push("\n## D2 · Verified Local Asset Profile (Ready-to-Paste Table for Part II §1)");
    lines.push("| 本地事实 ID | 本地文件锚点 | 维度 | 当前实现/方案摘要 |");
    lines.push("| --- | --- | --- | --- |");
    for (const lp of localProfile) {
      lines.push(`| \`[${lp.id}]\` | \`[LOCAL:${lp.file}:${lp.lines}]\` | \`${lp.category}\` | ${lp.summary.replace(/\|/g, "/")} |`);
    }
    lines.push("\n## X1 · Bidirectional Cross-ID Matrix (Ready-to-Paste Table for Part II §2)");
    lines.push("| 编号 | 维度 | 优先级 | 实证等级 | 外部证据锚点 | 本地文件锚点 | 核心判断 |");
    lines.push("| --- | --- | --- | --- | --- | --- | --- |");
    for (const cf of cross) {
      const extStr = cf.ext_ids.map((x) => `\`[${x}]\``).join(" ");
      const locStr = cf.local_refs.map((x) => `\`[LOCAL:${x}]\``).join(" ");
      lines.push(`| \`[${cf.id}]\` | \`${cf.type}\` | \`${cf.priority}\` | \`${cf.tier}\` | ${extStr} | ${locStr} | ${cf.finding.replace(/\|/g, "/")} |`);
    }
    lines.push("\n### X1 Action & Verification Details");
    for (const cf of cross) {
      lines.push(`- **[${cf.id}]** [${cf.type} | ${cf.priority} | ${cf.tier}] ${cf.ext_ids.map((x) => `[${x}]`).join(", ")} ↔ ${cf.local_refs.map((x) => `\`[LOCAL:${x}]\``).join(", ")}`);
      lines.push(`  - Finding: ${cf.finding}`);
      lines.push(`  - Action: ${cf.action}`);
      if (cf.verify_step) lines.push(`  - Verify: ${cf.verify_step}`);
    }
  }

  if (state.critic_enabled || critiqueLog.length > 0) {
    lines.push("\n## R1 · Critic Follow-Up & Conclusion Evolution Log (Ready-to-Paste Table for Part I `结论演化与反证核查`)");
    if (critiqueLog.length === 0) {
      lines.push("- *(尚未登记 R1 批判性追查项：DEEP 档位要求在定稿前先执行 1 轮轻量批判追查，经 `zr_log_critique` 登记 ≥2 项并补采 3–6 张高精补证卡)*");
    } else {
      lines.push("| 追查编号 | 类型 | 初版判断 | 追查核心问题 | 核查结论 | 补证锚点 | 结论演化说明 |");
      lines.push("| --- | --- | --- | --- | --- | --- | --- |");
      for (const c of critiqueLog) {
        const fIds = (c.followup_ev_ids || []).map((x) => `\`[${x}]\``).join(" ") || "-";
        lines.push(`| \`[${c.id}]\` | \`${c.type}\` | ${c.initial_claim.replace(/\|/g, "/")} | ${c.question.replace(/\|/g, "/")} | \`${c.verdict}\` | ${fIds} | ${(c.resolution || "(待补查)").replace(/\|/g, "/")} |`);
      }
    }
  }

  if (state.cross_domain || xdomCards.length > 0) {
    lines.push("\n## XDOM · Cross-Domain Analogical Transfer Cards (Ready-to-Paste for Part I `跨领域同构机制启发` · ALL tagged `INFERRED_HYPOTHESIS`)");
    if (state.cross_domain_hints?.length) {
      lines.push(`- **User Adjacent Domain Hints**: ${state.cross_domain_hints.join(", ")}`);
    }
    if (xdomCards.length === 0) {
      lines.push("- *(尚未登记跨领域启发卡：请先抽象本领域 2–3 个核心瓶颈，映射相邻水平领域，抓取一手机制原文并经 `zr_add_cross_domain` 入库 ≥2 张 `[XD-###]` 卡片)*");
    } else {
      lines.push("| 编号 | 相邻领域 | 对应本领域瓶颈 | 结构同构映射 | 可迁移假设 (`INFERRED_HYPOTHESIS`) | 失效边界 / 不可照搬差异 |");
      lines.push("| --- | --- | --- | --- | --- | --- |");
      for (const xd of xdomCards) {
        const pIds = (xd.primary_ev_ids || []).map((x) => `\`[${x}]\``).join(" ");
        lines.push(`| \`[${xd.id}]\` | ${xd.source_domain.replace(/\|/g, "/")} | ${xd.target_bottleneck.replace(/\|/g, "/")} (${pIds}) | ${xd.isomorphic_mapping.replace(/\|/g, "/")} | ${xd.transfer_hypothesis.replace(/\|/g, "/")} | ${xd.mismatch_bounds.replace(/\|/g, "/")} |`);
      }
      lines.push("\n### XDOM Source Quotes");
      for (const xd of xdomCards) {
        lines.push(`- **\`[${xd.id}]\`** (${xd.source_domain} · ${xd.mechanism_title} · RCS ${xd.rcs_score}/10 · \`INFERRED_HYPOTHESIS\`) — ${xd.source}${xd.snapshot_sha256 ? ` (snapshot: ${xd.snapshot_sha256.slice(0, 12)})` : ""}`);
        lines.push(`  - Verbatim Quote: "${xd.quote}"`);
      }
    }
  }

  const outPath = path.join(state.run_dir, "synthesis_context.md");
  writeTextAtomic(outPath, lines.join("\n") + "\n");
  appendRunTrace(state.run_dir, "EXPORT_CONTEXT", {
    deep_cards: deepCards.length,
    cross_stage_anchors: crossAnchors.length,
    evidence_count: evidence.length,
    critiques: critiqueLog.length,
    cross_domain_cards: xdomCards.length
  });
  return {
    path: outPath,
    report_path: path.join(state.outputs_dir, "report.md"),
    mode: state.mode,
    deep_cards: deepCards.length,
    cross_stage_anchors: crossAnchors.length,
    critiques: critiqueLog.length,
    cross_domain_cards: xdomCards.length,
    content: lines.join("\n")
  };
}

function formatSourceMd(source, authority = "") {
  const src = String(source || "").trim().replace(/\|/g, "/");
  const auth = String(authority || "").trim().replace(/\|/g, "/");
  if (/^https?:\/\//i.test(src)) {
    let label = src;
    try {
      const parsed = new URL(src);
      const host = parsed.hostname.replace(/^www\./, "");
      const p = parsed.pathname.replace(/\/+$/, "");
      if (host) {
        if (p && p.length <= 34) label = host + p;
        else if (p) {
          const parts = p.split("/").filter(Boolean);
          let tail = parts.slice(0, 2).join("/");
          if (tail.length > 30) tail = tail.slice(0, 27) + "…";
          label = `${host}/${tail}${parts.length > 2 ? "/…" : ""}`;
        } else {
          label = host;
        }
      }
    } catch {}
    if (label.length > 52) label = label.slice(0, 49) + "…";
    const link = `[${label}](${src})`;
    return auth ? `${link} · ${auth}` : link;
  }
  if (src && auth) return `${src} · ${auth}`;
  return src || auth || "-";
}

function stripAutoAppendix(mdText) {
  const idx = mdText.indexOf(APPENDIX_MARKER);
  return (idx !== -1 ? mdText.slice(0, idx) : mdText).trimEnd();
}

function computeCitationCoverage(mdText, validIds, validXdIds = new Set()) {
  return computeSentenceCitationCoverage(mdText, validIds, validXdIds);
}

/**
 * Independent Claim-Level Citation Precision Audit (`claims_audit.json`).
 * - Called without `verdicts`: extracts up to `maxClaims` cited sentences from Part I alongside
 *   their cited D1/XDOM card excerpts so an independent read-only Verifier subagent can grade them.
 * - Called with `verdicts`: records SUPPORTED / PARTIAL / UNSUPPORTED judgments and computes CITE_PREC.
 */
export function auditClaims(runDir, verdictsInput = null, maxClaims = 25) {
  return withRunLock(path.resolve(runDir), () => {
    const state = loadRunState(runDir);
    const auditPath = path.join(state.run_dir, "claims_audit.json");
    const evidence = readJsonSafe(path.join(state.run_dir, "evidence_store.json"), []);
    const xdomCards = readJsonSafe(path.join(state.run_dir, "cross_domain_store.json"), []);
    const reportPath = path.join(state.outputs_dir, "report.md");
    const reportRaw = readTextSafe(reportPath, "");
    if (!reportRaw.trim()) {
      throw new Error(`Cannot audit claims: ${reportPath} does not exist or is empty. Write report.md first.`);
    }

    const bodyText = stripAutoAppendix(reportRaw);
    const p2Match = bodyText.match(PART2_HEADING_LINE_RE);
    const part1Text = p2Match ? bodyText.slice(0, p2Match.index).trimEnd() : bodyText;
    const part1Sha = sha256Hex(Buffer.from(part1Text, "utf8"));

    const verdicts = Array.isArray(verdictsInput) && verdictsInput.length > 0 ? verdictsInput : null;
    if (!verdicts) {
      const claims = extractCitedClaimsForAudit(
        part1Text,
        evidence,
        xdomCards,
        Math.max(5, Math.min(40, Number(maxClaims) || 25)),
        (sha) => readSnapshot(state.run_dir, sha)
      );
      const payload = {
        version: VERSION,
        report_sha256: part1Sha,
        extracted_at: utcNow(),
        status: claims.length === 0 ? "EMPTY" : "PENDING",
        total_claims: claims.length,
        evaluated: 0,
        supported: 0,
        partial: 0,
        unsupported: 0,
        cite_precision: null,
        claims: claims.map((c) => ({ ...c, verdict: "PENDING", reason: "" }))
      };
      writeJsonAtomic(auditPath, payload);
      appendTrace(state.run_dir, "AUDIT_CLAIMS", { action: "extract", total_claims: claims.length, report_sha256: part1Sha.slice(0, 12) });
      return payload;
    }

    const existing = readJsonSafe(auditPath, null);
    if (!existing || !Array.isArray(existing.claims) || existing.claims.length === 0) {
      throw new Error("No pending claims_audit.json found. Call zr_audit_claims without verdicts first to extract claims from report.md.");
    }
    if (existing.report_sha256 && existing.report_sha256 !== part1Sha) {
      throw new Error("STALE claims_audit.json: report.md Part I changed since extraction. Call zr_audit_claims without verdicts to re-extract before submitting verdicts.");
    }

    const byId = new Map(existing.claims.map((c) => [c.claim_id, c]));
    for (let i = 0; i < verdicts.length; i++) {
      const v = verdicts[i] || {};
      const cid = String(v.claim_id || v.id || "").trim().toUpperCase();
      const verdict = String(v.verdict || "").trim().toUpperCase();
      const reason = String(v.reason || "").trim();
      const target = byId.get(cid);
      if (!target) throw new Error(`Verdict #${i + 1}: unknown claim_id "${cid}" not in claims_audit.json.`);
      if (!CLAIM_VERDICTS.includes(verdict)) {
        throw new Error(`Verdict #${i + 1}: invalid verdict "${v.verdict}" (must be ${CLAIM_VERDICTS.join(" | ")}).`);
      }
      target.verdict = verdict;
      target.reason = reason;
      target.audited_at = utcNow();
    }

    const evaluatedClaims = existing.claims.filter((c) => CLAIM_VERDICTS.includes(c.verdict));
    const supported = evaluatedClaims.filter((c) => c.verdict === "SUPPORTED").length;
    const partial = evaluatedClaims.filter((c) => c.verdict === "PARTIAL").length;
    const unsupported = evaluatedClaims.filter((c) => c.verdict === "UNSUPPORTED").length;
    const allEvaluated = evaluatedClaims.length === existing.total_claims;
    const precision = evaluatedClaims.length > 0 ? Number(((supported + 0.5 * partial) / evaluatedClaims.length).toFixed(4)) : 0;
    const pass = allEvaluated && evaluatedClaims.length > 0 && precision >= DEFAULT_CITE_PREC_THRESHOLD && unsupported === 0;

    existing.evaluated = evaluatedClaims.length;
    existing.supported = supported;
    existing.partial = partial;
    existing.unsupported = unsupported;
    existing.cite_precision = precision;
    existing.status = !allEvaluated ? "INCOMPLETE" : (pass ? "PASS" : "NEEDS_PATCH");
    existing.updated_at = utcNow();
    writeJsonAtomic(auditPath, existing);
    appendTrace(state.run_dir, "AUDIT_CLAIMS", {
      action: "verdicts",
      evaluated: evaluatedClaims.length,
      supported,
      partial,
      unsupported,
      cite_precision: precision,
      status: existing.status
    });
    return existing;
  });
}

function countMarkdownTables(mdText) {
  let cnt = 0;
  const lines = mdText.split(/\r?\n/);
  let inCode = false;
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i].trim();
    if (s.startsWith("```")) { inCode = !inCode; continue; }
    if (inCode) continue;
    if (s.includes("|") && i + 1 < lines.length && /^\|?[\s:-]+\|[\s|:-]+$/.test(lines[i + 1].trim())) {
      cnt += 1;
    }
  }
  return cnt;
}

function buildAppendixMarkdown(state, evidence, cross, critiqueLog = [], xdomCards = []) {
  const sw = state.stage_weights || {};
  const lines = [
    "",
    "",
    APPENDIX_MARKER,
    "---",
    "",
    "## Part III · 证据原文库与待人工核验清单（系统自动生成）",
    "",
    "### A. 检索源权重与证据索引（D1）",
    "| ID | 阶段 / 级别 | 纵深 | 标题与来源 | RCS | 日期 |",
    "| --- | --- | --- | --- | --- | --- |"
  ];

  for (const st of state.active_stages) {
    const wi = sw[st] || { weight: 2, tier: "SUPPORT" };
    const stItems = evidence.filter((e) => e.stage === st);
    if (stItems.length === 0) {
      const gap = (state.stage_gaps?.[st] || "无记录").replace(/\|/g, "/");
      lines.push(`| - | \`${st}\` \`${wi.tier}\` | - | *(阶段缺口：${gap})* | - | - |`);
      continue;
    }
    for (const e of stItems) {
      const rd = e.read_depth === "deep" ? "DEEP" : (e.degraded_reason ? "DEGRADED" : "SNIPPET");
      const srcDisp = formatSourceMd(e.source, e.authority);
      const snapTag = e.snapshot_sha256 ? ` · \`sha256:${e.snapshot_sha256.slice(0, 8)}\`` : "";
      lines.push(`| \`[${e.id}]\` | \`${st}\` \`${wi.tier}\` | \`${rd}\` | **${e.title.replace(/\|/g, "/")}** — ${srcDisp}${snapTag} | ${e.rcs_score}/10 | ${e.date || "-"} |`);
    }
  }

  lines.push("", "### B. 关键原文逐字摘录与深读卡片（Quotes & Deep-Read Cards）");
  for (const e of evidence) {
    const rdTok = e.read_depth === "deep" ? "DEEP" : (e.degraded_reason ? "DEGRADED" : "SNIPPET");
    const stName = STAGE_REGISTRY[e.stage]?.short || e.stage;
    const srcDisp = formatSourceMd(e.source, e.authority);
    const snapMeta = e.snapshot_sha256 ? ` · 快照 \`${e.snapshot_sha256.slice(0, 12)}\`` : "";
    lines.push(
      "",
      `#### \`[${e.id}]\` \`${rdTok}\` · ${e.title}`,
      `- **元信息**：\`${e.stage}\` ${stName} · RCS \`${e.rcs_score}/10\` · \`${e.date || "-"}\` · ${srcDisp}${snapMeta}`,
      "",
      `> ${String(e.quote || "").replace(/\n+/g, " ").trim()}`,
      ""
    );
    if (e.read_depth === "deep") {
      lines.push(`- **核心机制 / 条款**：${e.method_details || ""}`);
      lines.push(`- **定量指标 / 参数**：${e.key_metrics || ""}`);
      lines.push(`- **局限与边界**：${e.limitations || ""}`);
    } else if (e.degraded_reason) {
      lines.push(`- **深读降级说明**：${e.degraded_reason}`);
    } else if (e.summary) {
      lines.push(`- **要点摘要**：${e.summary}`);
    }
  }

  if (xdomCards.length > 0) {
    lines.push("", "### B2. 跨领域同构机制启发卡片（XDOM · `INFERRED_HYPOTHESIS`）");
    for (const xd of xdomCards) {
      const srcDisp = formatSourceMd(xd.source, xd.authority);
      const snapMeta = xd.snapshot_sha256 ? ` · 快照 \`${xd.snapshot_sha256.slice(0, 12)}\`` : "";
      const pIds = (xd.primary_ev_ids || []).map((x) => `\`[${x}]\``).join(" ");
      lines.push(
        "",
        `#### \`[${xd.id}]\` \`INFERRED_HYPOTHESIS\` · ${xd.source_domain} — ${xd.mechanism_title}`,
        `- **元信息**：相邻领域 \`${xd.source_domain}\` · RCS \`${xd.rcs_score}/10\` · 锚定瓶颈 ${pIds} · ${srcDisp}${snapMeta}`,
        "",
        `> ${String(xd.quote || "").replace(/\n+/g, " ").trim()}`,
        "",
        `- **对应本领域瓶颈**：${xd.target_bottleneck}`,
        `- **结构同构映射**：${xd.isomorphic_mapping}`,
        `- **可迁移假设**：${xd.transfer_hypothesis}`,
        `- **失效边界（不可照搬差异）**：${xd.mismatch_bounds}`
      );
    }
  }

  lines.push("", "### C. 待人工核验清单（Verification Gap Checklist）");
  for (const [st, reason] of Object.entries(state.stage_gaps || {}).sort()) {
    lines.push(`- [ ] **阶段缺口 \`${st}\`**：${reason}`);
  }
  for (const c of critiqueLog) {
    if (c.verdict === "OPEN" || c.verdict === "REVISED" || c.verdict === "REFUTED") {
      lines.push(`- [ ] **R1 批判核查 \`[${c.id}]\`** (\`${c.type}\` | \`${c.verdict}\`)：${c.question} → ${c.resolution || "待人工进一步验证"}`);
    }
  }
  for (const xd of xdomCards) {
    lines.push(`- [ ] **跨领域启发验证 \`[${xd.id}]\`** (\`${xd.source_domain}\` · \`INFERRED_HYPOTHESIS\`)：验证「${xd.transfer_hypothesis}」在失效边界「${xd.mismatch_bounds}」下的可行性`);
  }
  for (const e of evidence) {
    if (e.degraded_reason) {
      lines.push(`- [ ] **深读降级 \`${e.id}\`**（${e.title}）：${e.degraded_reason}（建议人工补充查阅全文）`);
    }
  }
  if (state.mode === "M2") {
    for (const c of cross) {
      if (c.tier === "INFERRED_HYPOTHESIS" || c.tier === "LAB_CHECK_REQUIRED") {
        const extMd = (c.ext_ids || []).map((x) => `\`[${x}]\``).join(" ");
        lines.push(`- [ ] **\`[${c.id}]\`** (\`${c.tier}\` | \`${c.priority}\`)：${c.finding} — 锚点 ${extMd} ↔ \`${c.local_refs.join(", ")}\``);
        if (c.verify_step) lines.push(`  - 建议验证动作：${c.verify_step}`);
      }
    }
  }
  lines.push("- [ ] 抽查正文中高权重核心源 (`CORE`) 的关键指标与上方原文摘录是否一致。");
  if (state.mode === "M2") {
    lines.push("- [ ] 核对 Part II 中 `P0` 优先改造项与团队实际算力/排期约束。");
  }
  lines.push("");
  return lines.join("\n");
}

function buildOutputsReadme(state, evidence, cross, vr, manifest) {
  const sw = state.stage_weights || {};
  const stageCounts = {};
  const stageDeepCounts = {};
  for (const e of evidence) {
    stageCounts[e.stage] = (stageCounts[e.stage] || 0) + 1;
    if (e.read_depth === "deep") stageDeepCounts[e.stage] = (stageDeepCounts[e.stage] || 0) + 1;
  }

  const modeDesc = state.mode === "M1"
    ? "M1 空目录模式（仅输出领域调研 + 证据附录）"
    : "M2 非空目录模式（合并输出领域调研 + 双向锚定项目演进建议 + 证据附录）";

  const lines = [
    `# zResearch 交付总览：${state.topic}`,
    "",
    "## 1. 交付文件清单（固定 3 件套）",
    "| 文件 | 用途 | 推荐打开方式 |",
    "| --- | --- | --- |",
    `| [\`report.html\`](report.html) | **统一单色工程规格书 HTML**（含悬停阶段权重条、可筛选 Part III 证据卡、引用抽屉与 SHA-256 封存标） | DSH 内置预览 / 浏览器打开 / 打印导出 PDF |`,
    "| [`report.md`](report.md) | **完整合并版 Markdown 源文件**（与 HTML 100% 同源） | 任意 Markdown 编辑器 |",
    "| [`README.md`](README.md) | 本交付总览、阶段权重与 V1 校验评分卡 | 首页导读 |",
    "",
    `> 内容寻址快照（\`../snapshots/*.txt\`）与防篡改哈希封存清单（\`../manifest.json\`，\`seal_sha256: ${manifest?.seal_sha256?.slice(0, 16) || "pending"}\`）保存在上一级运行目录中，支持离线审计。`,
    "",
    "## 2. 运行摘要与注意力权重分配",
    `- **运行 ID**：\`${state.run_id}\``,
    `- **工作模式**：\`${state.mode}\` — ${modeDesc}`,
    `- **研究深度 / 权重模板**：\`${state.depth}\` · \`${state.weight_profile}\`（时间窗：\`${state.time_window || "不限"}\`）`,
    `- **校验状态**：**${vr.status}**（Iter \`${vr.iteration}/${state.max_loops}\` · 生成时间 \`${utcNow()}\`）`,
    "",
    "| 阶段 | 权重 | 优先级 | 占比 | 总实采 / 配额 | 深读 / 要求 | 缺口说明 |",
    "| --- | --- | --- | --- | --- | --- | --- |"
  ];

  for (const st of state.active_stages) {
    const wi = sw[st] || { weight: 2, tier: "SUPPORT", share: 0.2, quota: 2, deep_quota: 0 };
    const cnt = stageCounts[st] || 0;
    const dcnt = stageDeepCounts[st] || 0;
    const gap = state.stage_gaps?.[st] || "-";
    lines.push(`| \`${st}\` ${STAGE_REGISTRY[st].short} | \`w=${wi.weight}\` | \`${wi.tier}\` | ${Math.round(wi.share * 100)}% | ${cnt}/${wi.quota} | ${dcnt}/${wi.deep_quota} | ${gap} |`);
  }

  lines.push(
    "",
    "## 3. V1 自动化校验指标（Verification Gate）",
    "| 校验指标 | 测量值 | 约束目标 | 结果 |",
    "| --- | --- | --- | --- |",
    `| 统一报告 \`report.md\` 存在性 | ${vr.report_exists} | REQUIRED | ${vr.report_exists ? "PASS" : "FAIL"} |`,
    `| 无效/悬空外部引用数 | ${vr.invalid_citations.length} | == 0 | ${vr.invalid_citations.length === 0 ? "PASS" : "FAIL"} |`,
    `| 引文原文落地核验 (\`Q_GRD\`) | ${vr.quote_grounding_str || "N/A"} | 100% VERBATIM (≥0.90) | ${vr.quote_grounding_ok !== false ? "PASS" : "FAIL"} |`,
    `| 快照来源溯源 (\`Provenance\`) | ${vr.provenance_str || "N/A"} | DEEP = engine_fetch / host_tool | ${vr.quote_grounding_ok !== false ? "PASS" : "FAIL"} |`,
    `| Part I 句子级引用覆盖率 (\`C_COV\`) | ${(vr.c_cov * 100).toFixed(1)}% (${vr.cited_blocks}/${vr.substantive_blocks} 句) | >= ${Math.round(state.cov_threshold * 100)}% | ${vr.c_cov >= state.cov_threshold ? "PASS" : "FAIL"} |`,
    `| 权重配额达成度 (\`Q_k\`) | ${vr.quota_met_stages}/${state.active_stages.length} 阶段达标 | ALL MEET QUOTA OR LOGGED | ${vr.under_quota_stages.length === 0 ? "PASS" : "FAIL"} |`,
    `| 资料深读纵深达标度 (\`D_k\`) | ${vr.deep_read_summary} | DEPTH GATE (\`${state.depth}\` + SNAPSHOT) | ${vr.under_deep_stages.length === 0 ? "PASS" : "FAIL"} |`,
    `| Part I 深读证据利用率 (\`D_UTIL\`) | ${vr.deep_util_str} | >= ${Math.round(DEFAULT_DEEP_UTIL_THRESHOLD * 100)}% | ${vr.deep_util_ok ? "PASS" : "FAIL"} |`,
    `| 论断支持度核查 (\`CITE_PREC\`) | ${vr.cite_prec_str || "N/A"} | >= ${Math.round(DEFAULT_CITE_PREC_THRESHOLD * 100)}% · 0 UNSUPPORTED | ${vr.cite_prec_ok !== false ? "PASS" : "FAIL"} |`,
    `| 双模结构合规性 (\`M1\`/\`M2\`) | ${vr.mode_check_detail} | MODE INVARIANT | ${vr.mode_check_ok ? "PASS" : "FAIL"} |`,
    `| 本地路径与行号真实性 (\`P_VAL\`) | ${vr.p_val_str} | == 1.00 (M2) / N/A (M1) | ${vr.p_val_ok ? "PASS" : "FAIL"} |`,
    ...(state.critic_enabled ? [`| R1 批判性追查与结论修订 (\`DEEP\`) | ${vr.critic_summary} | >=${CRITIC_MIN_TARGETS} 已结项 · >=${CRITIC_MIN_FOLLOWUP_CARDS} 补证卡 | ${vr.critic_ok ? "PASS" : "FAIL"} |`] : []),
    ...(state.cross_domain ? [`| XDOM 跨领域同构机制启发 (\`DEEP Opt-in\`) | ${vr.xdom_summary} | >=${XDOM_MIN_CARDS} 卡片 · INFERRED_HYPOTHESIS | ${vr.xdom_ok ? "PASS" : "FAIL"} |`] : []),
    `| 隐私防线阻断校验 (\`P0\`) | ${vr.privacy_ok !== false ? "0 未整改泄漏" : `${vr.unresolved_privacy_alerts?.length || vr.privacy_alerts.length} 项阻断`} | == 0 UNRESOLVED | ${vr.privacy_ok !== false ? "PASS" : "FAIL"} |`,
    `| 哈希封存 (\`manifest.json\`) | \`${manifest?.seal_sha256?.slice(0, 16) || "N/A"}\` | SHA-256 SEALED | ${manifest?.seal_sha256 ? "PASS" : "WARN"} |`
  );

  if (vr.issues.length > 0) {
    lines.push("", "## 4. 未关闭的校验项");
    vr.issues.forEach((iss, i) => lines.push(`${i + 1}. ${iss}`));
  } else if (state.mode === "M2" && cross.length > 0) {
    lines.push("", "## 4. 核心演进建议速览（Part II 摘要）");
    for (const c of cross) {
      lines.push(`- **\`[${c.id}]\`** (\`${c.type}\` | \`${c.priority}\` | \`${c.tier}\`)：${c.finding}`);
    }
  }
  return lines.join("\n") + "\n";
}

function pruneOutputsToThreeFiles(outDir) {
  const allowed = new Set(["README.md", "report.md", "report.html"]);
  if (!fs.existsSync(outDir)) return;
  for (const fn of fs.readdirSync(outDir)) {
    if (!allowed.has(fn)) {
      const p = path.join(outDir, fn);
      try {
        if (fs.statSync(p).isFile()) fs.unlinkSync(p);
      } catch {}
    }
  }
}

export function verifyRun(runDir) {
  return withRunLock(path.resolve(runDir), () => {
    const state = loadRunState(runDir);
    const evidence = readJsonSafe(path.join(state.run_dir, "evidence_store.json"), []);
    const localProfile = readJsonSafe(path.join(state.run_dir, "local_profile.json"), []);
    const cross = readJsonSafe(path.join(state.run_dir, "cross_findings.json"), []);
    const critiqueLog = readJsonSafe(path.join(state.run_dir, "critique_log.json"), []);
    const xdomCards = readJsonSafe(path.join(state.run_dir, "cross_domain_store.json"), []);
    const sw = state.stage_weights || {};
    const validExtIds = new Set(evidence.map((e) => e.id));
    const validXdIds = new Set(xdomCards.map((x) => x.id));
    const reportPath = path.join(state.outputs_dir, "report.md");

    const issues = [];
    const reportRaw = readTextSafe(reportPath, "");
    const reportExists = fs.existsSync(reportPath) && reportRaw.trim().length > 120;
    if (!reportExists) {
      issues.push(`Missing or empty unified report: ${reportPath}`);
    }

    const bodyText = reportExists ? stripAutoAppendix(reportRaw) : "";
    const p2Match = bodyText.match(PART2_HEADING_LINE_RE);
    const part1Text = p2Match ? bodyText.slice(0, p2Match.index).trimEnd() : bodyText;
    const part2Text = p2Match ? bodyText.slice(p2Match.index).trim() : "";

    const depth = String(state.depth || "standard").toLowerCase();
    const minBlocks = DEPTH_MIN_BLOCKS[depth] ?? 14;
    const minTables = DEPTH_MIN_TABLES[depth] ?? 0;

    const invalidCitations = [];
    const citedStages = new Set();
    const part1CitedIds = new Set();
    let cov = { ratio: 0, cited: 0, substantive: 0 };
    let part1Tables = 0;

    if (reportExists) {
      cov = computeCitationCoverage(part1Text, validExtIds, validXdIds);
      part1Tables = countMarkdownTables(part1Text);
      for (const cid of extractBracketCitations(part1Text)) {
        if (!cid.startsWith("XD-") && validExtIds.has(cid)) part1CitedIds.add(cid);
      }
      for (const cid of extractBracketCitations(bodyText)) {
        if (cid.startsWith("XD-")) continue;
        if (!validExtIds.has(cid)) {
          if (!invalidCitations.includes(cid)) invalidCitations.push(cid);
        } else {
          citedStages.add(cid.split("-", 1)[0]);
        }
      }
      if (cov.substantive < minBlocks) {
        issues.push(`report.md Part I is too brief (${cov.substantive} substantive blocks; depth '${depth}' requires >= ${minBlocks}).`);
      }
      if (minTables > 0 && part1Tables < minTables) {
        issues.push(`report.md Part I has ${part1Tables} comparison table(s); depth '${depth}' requires >= ${minTables} structured Markdown comparison/decision table(s).`);
      }
      if (cov.ratio < state.cov_threshold) {
        issues.push(`Part I citation coverage C_COV=${(cov.ratio * 100).toFixed(1)}% is below threshold ${Math.round(state.cov_threshold * 100)}%.`);
      }
    }

    // D_UTIL gate
    const allDeepIds = evidence.filter((e) => e.read_depth === "deep").map((e) => e.id);
    const uncitedDeepIds = allDeepIds.filter((cid) => !part1CitedIds.has(cid));
    let deepUtilOk = true;
    let deepUtilRatio = 1.0;
    let deepUtilStr = "N/A (0 deep cards)";
    let deepUtilShort = "";
    if (allDeepIds.length > 0) {
      const used = allDeepIds.length - uncitedDeepIds.length;
      deepUtilRatio = used / allDeepIds.length;
      deepUtilStr = `${(deepUtilRatio * 100).toFixed(1)}% (${used}/${allDeepIds.length})`;
      deepUtilShort = `${Math.round(deepUtilRatio * 100)}%`;
      if (reportExists && allDeepIds.length >= 2 && deepUtilRatio < DEFAULT_DEEP_UTIL_THRESHOLD) {
        deepUtilOk = false;
        const sample = uncitedDeepIds.slice(0, 8).join(", ") + (uncitedDeepIds.length > 8 ? "..." : "");
        issues.push(`Part I deep-evidence utilization D_UTIL=${(deepUtilRatio * 100).toFixed(1)}% (${used}/${allDeepIds.length}) is below ${Math.round(DEFAULT_DEEP_UTIL_THRESHOLD * 100)}%. Uncited DEEP cards: ${sample}.`);
      }
    }

    // Q_k & D_k quotas
    const stageCounts = {};
    const stageDeepCounts = {};
    const stageDegradedCounts = {};
    for (const e of evidence) {
      stageCounts[e.stage] = (stageCounts[e.stage] || 0) + 1;
      if (e.read_depth === "deep") stageDeepCounts[e.stage] = (stageDeepCounts[e.stage] || 0) + 1;
      else if (e.degraded_reason) stageDegradedCounts[e.stage] = (stageDegradedCounts[e.stage] || 0) + 1;
    }

    const underQuota = [];
    const underDeep = [];
    const uncitedStages = [];
    let totalDeepReq = 0;
    let totalDeepActual = 0;
    let totalDegraded = 0;

    for (const st of state.active_stages) {
      const wi = sw[st] || { tier: "SUPPORT", quota: getStageQuota(depth, "SUPPORT"), deep_quota: getStageDeepQuota(depth, "SUPPORT") };
      const cnt = stageCounts[st] || 0;
      const dcnt = stageDeepCounts[st] || 0;
      const deg = stageDegradedCounts[st] || 0;
      const hasGap = Boolean(state.stage_gaps && state.stage_gaps[st]);

      totalDeepReq += wi.deep_quota;
      totalDeepActual += dcnt;
      totalDegraded += deg;

      if (cnt < wi.quota && !hasGap) underQuota.push(`${st} [${wi.tier}] (${cnt}/${wi.quota})`);
      if (wi.deep_quota > 0 && (dcnt + deg) < wi.deep_quota && !hasGap) underDeep.push(`${st} [${wi.tier}] (deep ${dcnt}/${wi.deep_quota})`);
      if (cnt > 0 && reportExists && !citedStages.has(st)) uncitedStages.push(st);
    }

    if (underQuota.length > 0) issues.push(`Stage(s) below weighted evidence quota: ${underQuota.join(", ")}.`);
    if (underDeep.length > 0) issues.push(`Stage(s) below depth '${depth}' deep-read quota: ${underDeep.join(", ")}.`);
    if (uncitedStages.length > 0) issues.push(`Stage(s) collected evidence in D1 but were never cited in report.md: ${uncitedStages.join(", ")}.`);

    const deepReadSummary = totalDeepReq === 0
      ? `N/A (quick, ${totalDeepActual} deep)`
      : (totalDegraded > 0 ? `${totalDeepActual}/${totalDeepReq} deep (+${totalDegraded} degraded)` : `${totalDeepActual}/${totalDeepReq} deep`);

    // Mode M1/M2 & P_VAL check
    let modeCheckOk = true;
    let modeCheckDetail = "";
    let pValOk = true;
    let pValStr = "N/A (M1)";
    const hasPart2 = Boolean(p2Match);
    const allLocalRefs = Array.from(bodyText.matchAll(/\[LOCAL:([^\]\s]+)\]/g), (m) => m[1]);
    const p2LocalRefs = Array.from(part2Text.matchAll(/\[LOCAL:([^\]\s]+)\]/g), (m) => m[1]);

    if (state.mode === "M1") {
      if (hasPart2 || allLocalRefs.length > 0) {
        modeCheckOk = false;
        modeCheckDetail = "VIOLATION: Part II / [LOCAL:] found in M1 empty mode";
        issues.push("N-01 violation: Workspace is empty (M1); remove Part II and [LOCAL:] anchors.");
      } else {
        modeCheckDetail = "M1 OK (Part I only, Part II bypassed)";
      }
    } else {
      if (localProfile.length === 0) issues.push("D2 empty in M2 mode: register local facts via zr_add_local_fact.");
      if (cross.length === 0) issues.push("X1 empty in M2 mode: register cross findings via zr_add_cross_finding.");
      if (!hasPart2) {
        modeCheckOk = false;
        modeCheckDetail = "MISSING Part II in M2 mode";
        issues.push("Mode M2 requires a '## Part II · 项目演进与调整建议' section inside outputs/report.md.");
      } else {
        modeCheckDetail = "M2 OK (Part I + Part II unified)";
      }

      if (p2LocalRefs.length === 0) {
        pValOk = false;
        pValStr = "0.00 (no [LOCAL:path] anchors in Part II)";
        issues.push("N-03 violation: Mode M2 Part II must anchor recommendations with [LOCAL:rel/path:Lstart-Lend].");
      } else {
        let validCnt = 0;
        const badRefs = [];
        const wsAbs = path.resolve(state.workspace_dir);
        const lineCountCache = new Map();
        for (const ref of p2LocalRefs) {
          const lm = ref.match(/:L?(\d+)(?:-L?(\d+))?$/i);
          const fpath = ref.replace(/:L?\d+(?:-L?\d+)?$/i, "").replace(/^\.?\//, "");
          const full = path.resolve(wsAbs, fpath);
          if (!full.startsWith(wsAbs + path.sep) || !fs.existsSync(full) || !fs.statSync(full).isFile()) {
            badRefs.push(`${ref} (missing file)`);
            continue;
          }
          if (lm) {
            if (!lineCountCache.has(full)) {
              lineCountCache.set(full, Math.max(fs.readFileSync(full, "utf8").split(/\r?\n/).length, 1));
            }
            const totalL = lineCountCache.get(full);
            const ls = Number(lm[1]);
            const le = lm[2] ? Number(lm[2]) : ls;
            if (ls < 1 || le < ls || le > totalL) {
              badRefs.push(`${ref} (out of bounds 1..${totalL})`);
              continue;
            }
          }
          validCnt += 1;
        }
        pValStr = `${(validCnt / p2LocalRefs.length).toFixed(2)} (${validCnt}/${p2LocalRefs.length})`;
        if (badRefs.length > 0) {
          pValOk = false;
          issues.push(`P_VAL < 1.00: Invalid local anchor(s) in Part II: ${badRefs.join(", ")}`);
        }
      }
      if (hasPart2 && !extractBracketCitations(part2Text).some((id) => !id.startsWith("XD-"))) {
        issues.push("N-03 violation: Part II must cite external evidence IDs [S*-###] alongside [LOCAL:...].");
      }
      if (hasPart2 && !/\b(VERIFIED_FACT|INFERRED_HYPOTHESIS|LAB_CHECK_REQUIRED)\b/.test(part2Text)) {
        issues.push("Mode M2 Part II missing certainty tiers (VERIFIED_FACT / INFERRED_HYPOTHESIS / LAB_CHECK_REQUIRED).");
      }
    }

    if (invalidCitations.length > 0) {
      issues.push(`Hallucinated/unknown citation ID(s) not in D1: ${invalidCitations.join(", ")}`);
    }

    // Check any hallucinated [XD-###] citations
    const invalidXdCitations = [];
    const citedXdIds = new Set();
    if (reportExists) {
      for (const xid of extractBracketCitations(bodyText)) {
        if (!xid.startsWith("XD-")) continue;
        if (!validXdIds.has(xid)) {
          if (!invalidXdCitations.includes(xid)) invalidXdCitations.push(xid);
        } else {
          citedXdIds.add(xid);
        }
      }
      if (invalidXdCitations.length > 0) {
        issues.push(`Hallucinated/unknown cross-domain ID(s) not in cross_domain_store: ${invalidXdCitations.join(", ")}`);
      }
    }

    // R1 · DEEP Critic Follow-Up gate (automatic for depth === 'deep')
    const criticEnabled = state.critic_enabled !== undefined ? Boolean(state.critic_enabled) : (depth === "deep");
    const resolvedCritiques = critiqueLog.filter((c) => c.verdict && c.verdict !== "OPEN" && String(c.resolution || "").trim().length >= 10);
    const criticEvIds = new Set(evidence.filter((e) => e.origin === "critic" || Boolean(e.follow_up_id)).map((e) => e.id));
    for (const c of resolvedCritiques) {
      for (const fid of (c.followup_ev_ids || [])) {
        if (validExtIds.has(fid)) criticEvIds.add(fid);
      }
    }
    const hasCriticSection = reportExists && /(结论演化|反证核查|批判性追查|Critique\s*&?\s*Falsification|Conclusion\s+Evolution)/i.test(part1Text);
    let criticOk = true;
    let criticSummary = "N/A (non-DEEP)";
    if (criticEnabled) {
      criticSummary = `${resolvedCritiques.length}/${critiqueLog.length} resolved · ${criticEvIds.size} follow-up cards`;
      if (resolvedCritiques.length < CRITIC_MIN_TARGETS) {
        criticOk = false;
        issues.push(`DEEP R1 Critic gate: need >= ${CRITIC_MIN_TARGETS} resolved critique targets in critique_log.json (got ${resolvedCritiques.length}/${critiqueLog.length}). Run zr_log_critique, do targeted re-search, then resolve verdicts.`);
      }
      if (criticEvIds.size < CRITIC_MIN_FOLLOWUP_CARDS) {
        criticOk = false;
        issues.push(`DEEP R1 Critic gate: need >= ${CRITIC_MIN_FOLLOWUP_CARDS} targeted follow-up evidence cards (got ${criticEvIds.size}). Add follow-up cards via zr_add_evidence with follow_up_id='C-001' (or link followup_ev_ids in zr_log_critique).`);
      }
      if (reportExists && !hasCriticSection) {
        criticOk = false;
        issues.push("DEEP R1 Critic gate: Part I must include a '结论演化与反证核查' section documenting initial claims, targeted re-search findings, and revised conclusions.");
      }
    }

    // XDOM · Cross-Domain Analogical Transfer gate (opt-in ONLY for depth === 'deep')
    const crossDomainEnabled = Boolean(state.cross_domain) && depth === "deep";
    const hasXdomSection = reportExists && /(跨领域同构机制启发|跨领域启发|Cross-Domain\s+(?:Analogical\s+)?Transfer)/i.test(part1Text);
    let xdomOk = true;
    let xdomSummary = "N/A (disabled)";
    if (crossDomainEnabled) {
      xdomSummary = `${xdomCards.length} cards (${citedXdIds.size} cited)`;
      if (xdomCards.length < XDOM_MIN_CARDS) {
        xdomOk = false;
        issues.push(`XDOM Cross-Domain gate: cross_domain is enabled; register >= ${XDOM_MIN_CARDS} validated [XD-###] transfer cards via zr_add_cross_domain (got ${xdomCards.length}).`);
      }
      if (reportExists && !hasXdomSection) {
        xdomOk = false;
        issues.push("XDOM Cross-Domain gate: Part I must include a dedicated '跨领域同构机制启发' section isolated from verified primary-domain facts.");
      }
      if (reportExists && xdomCards.length >= XDOM_MIN_CARDS && citedXdIds.size < XDOM_MIN_CARDS) {
        xdomOk = false;
        issues.push(`XDOM Cross-Domain gate: cite at least ${XDOM_MIN_CARDS} [XD-###] cards inside Part I's cross-domain section (cited ${citedXdIds.size}).`);
      }
      if (reportExists && hasXdomSection && !/\bINFERRED_HYPOTHESIS\b/.test(part1Text)) {
        xdomOk = false;
        issues.push("XDOM Cross-Domain gate: cross-domain transfer proposals in Part I must be explicitly tagged `INFERRED_HYPOTHESIS`.");
      }
    }

    // v1.4 Quote Grounding (Q_GRD), Provenance & Stage-Aware Snapshot-Bound DEEP re-verification
    const isPreV14Run = Boolean(state.engine_version && /^1\.[0-3]\./.test(String(state.engine_version)));
    let qGrdChecked = 0;
    let qGrdPassed = 0;
    const ungroundedQuotes = [];
    const unsnapshottedDeep = [];
    const provCounts = { engine_fetch: 0, host_tool: 0, agent_supplied: 0, legacy: 0 };
    for (const card of [...evidence, ...xdomCards]) {
      const sha = String(card.snapshot_sha256 || "").trim().toLowerCase();
      const stageMinBytes = isPreV14Run ? 200 : getStageDeepMinBytes(card.stage || "XDOM");
      if (card.read_depth === "deep") {
        if (!sha) {
          unsnapshottedDeep.push(card.id);
          continue;
        }
      }
      if (sha) {
        qGrdChecked += 1;
        const snapObj = readSnapshot(state.run_dir, sha);
        if (!snapObj || !snapObj.integrity_ok) {
          ungroundedQuotes.push(`${card.id} (missing/corrupted snapshot ${sha.slice(0, 8)})`);
          continue;
        }
        const rawProv = snapObj.meta?.provenance || card.snapshot_provenance || "";
        const snapProv = rawProv || (isPreV14Run ? "legacy" : "agent_supplied");
        if (provCounts[snapProv] !== undefined) provCounts[snapProv] += 1;
        const snapLen = Buffer.byteLength(snapObj.content, "utf8");
        if (card.read_depth === "deep") {
          if (snapLen < stageMinBytes) {
            unsnapshottedDeep.push(`${card.id} (snapshot ${snapLen}B < ${stageMinBytes}B)`);
            continue;
          }
          if (snapProv !== "legacy" && !TRUSTED_DEEP_PROVENANCES.includes(snapProv)) {
            unsnapshottedDeep.push(`${card.id} (untrusted provenance '${snapProv}')`);
            continue;
          }
        }
        const qRes = verifyQuoteAgainstSnapshot(card.quote, snapObj.content, DEFAULT_QUOTE_GROUNDING_THRESHOLD);
        if (qRes.ok) {
          qGrdPassed += 1;
        } else {
          ungroundedQuotes.push(`${card.id} (${qRes.status}, score=${qRes.score})`);
        }
      }
    }
    const quoteGroundingOk = ungroundedQuotes.length === 0 && unsnapshottedDeep.length === 0;
    const quoteGroundingRatio = qGrdChecked > 0 ? Number((qGrdPassed / qGrdChecked).toFixed(4)) : 1.0;
    const quoteGroundingStr = qGrdChecked > 0
      ? `${Math.round(quoteGroundingRatio * 100)}% (${qGrdPassed}/${qGrdChecked})`
      : "N/A (0 snapshots)";
    const provenanceStr = qGrdChecked > 0
      ? `engine_fetch=${provCounts.engine_fetch}, host_tool=${provCounts.host_tool}, agent_supplied=${provCounts.agent_supplied}${provCounts.legacy > 0 ? `, legacy=${provCounts.legacy}` : ""}`
      : "N/A (0 snapshots)";
    if (unsnapshottedDeep.length > 0) {
      issues.push(`DEEP snapshot/provenance gate failed for card(s): ${unsnapshottedDeep.join(", ")}.`);
    }
    if (ungroundedQuotes.length > 0) {
      issues.push(`Quote Grounding (Q_GRD) failed for card(s) not matching captured snapshot verbatim (>= ${DEFAULT_QUOTE_GROUNDING_THRESHOLD}): ${ungroundedQuotes.join(", ")}.`);
    }

    // v1.4 Claim-Level Citation Precision (CITE_PREC) gate: requires full evaluation + matching report_sha256
    const claimsAudit = readJsonSafe(path.join(state.run_dir, "claims_audit.json"), null);
    const currentPart1Sha = reportExists ? sha256Hex(Buffer.from(part1Text, "utf8")) : "";
    let citePrecOk = true;
    let citePrecRatio = null;
    let citePrecStr = depth === "deep" ? "PENDING (DEEP required)" : "N/A (optional)";
    if (claimsAudit && claimsAudit.total_claims > 0) {
      const isStale = Boolean(claimsAudit.report_sha256 && currentPart1Sha && claimsAudit.report_sha256 !== currentPart1Sha);
      const isIncomplete = Number(claimsAudit.evaluated || 0) < Number(claimsAudit.total_claims || 0);
      if (isStale) {
        citePrecOk = false;
        citePrecStr = "STALE (report edited)";
        issues.push("Claim Audit gate: STALE claims_audit.json — report.md Part I changed after audit extraction. Re-run zr_audit_claims.");
      } else if (isIncomplete) {
        citePrecOk = false;
        citePrecStr = `INCOMPLETE (${claimsAudit.evaluated}/${claimsAudit.total_claims})`;
        issues.push(`Claim Audit gate: INCOMPLETE (${claimsAudit.evaluated}/${claimsAudit.total_claims} claims evaluated). Submit verdicts for ALL extracted claims before PASS.`);
      } else {
        citePrecRatio = Number(claimsAudit.cite_precision || 0);
        citePrecStr = `${Math.round(citePrecRatio * 100)}% (${claimsAudit.supported}S/${claimsAudit.partial}P/${claimsAudit.unsupported}U)`;
        if (citePrecRatio < DEFAULT_CITE_PREC_THRESHOLD || claimsAudit.unsupported > 0) {
          citePrecOk = false;
          const badClaims = (claimsAudit.claims || [])
            .filter((c) => c.verdict === "UNSUPPORTED")
            .slice(0, 5)
            .map((c) => `${c.claim_id}(${(c.cited_ids || []).join(",")})`)
            .join(", ");
          issues.push(
            `Claim-level Citation Precision gate (CITE_PREC=${Math.round(citePrecRatio * 100)}%, unsupported=${claimsAudit.unsupported}): requires >= ${Math.round(DEFAULT_CITE_PREC_THRESHOLD * 100)}% and 0 UNSUPPORTED claims.${badClaims ? ` Fix: ${badClaims}` : ""}`
          );
        }
      }
    } else if (depth === "deep" && reportExists) {
      citePrecOk = false;
      issues.push("DEEP Claim Audit gate: run independent Verifier via zr_audit_claims (extract cited claims with raw snapshot passages, grade ALL claims in fresh context, then record verdicts) before PASS.");
    }

    // Hardened P0 Privacy gate from trace.jsonl (blocking when a stage leak was never remediated with a clean query)
    const privacyAlerts = [];
    const lastStageQueryClean = new Map();
    const traceRaw = readTextSafe(path.join(state.run_dir, "trace.jsonl"), "");
    for (const ln of traceRaw.split(/\r?\n/)) {
      if (!ln.trim()) continue;
      try {
        const rec = JSON.parse(ln);
        if (rec.event === "QUERY") {
          const stKey = rec.data?.stage || "GLOBAL";
          const hasWarn = Boolean(rec.data?.privacy_warnings?.length);
          lastStageQueryClean.set(stKey, !hasWarn);
          if (hasWarn) privacyAlerts.push(rec.data);
        } else if (rec.event === "WEB_CAPTURE_BLOCKED") {
          privacyAlerts.push(rec.data);
        }
      } catch {}
    }
    const unresolvedPrivacyAlerts = state.mode === "M2"
      ? privacyAlerts.filter((a) => !a.stage || lastStageQueryClean.get(a.stage) !== true)
      : [];
    const privacyOk = unresolvedPrivacyAlerts.length === 0;
    if (!privacyOk) {
      issues.push(
        `P0 Privacy Wall violation: ${unresolvedPrivacyAlerts.length} unresolved outbound local token/secret leak(s) detected in M2 mode. Sanitize queries and re-check with zr_log_query.`
      );
    }

    state.verify_iterations = (Number(state.verify_iterations) || 0) + 1;
    const status = issues.length === 0 ? "PASS" : "NEEDS_PATCH";
    state.status = status;
    state.last_rendered_at = utcNow();
    state.last_verify = {
      status,
      c_cov: Number(cov.ratio.toFixed(4)),
      deep_util: Number(deepUtilRatio.toFixed(4)),
      deep_util_short: deepUtilShort,
      quote_grounding_ok: quoteGroundingOk,
      quote_grounding_ratio: quoteGroundingRatio,
      quote_grounding_str: quoteGroundingStr,
      provenance_str: provenanceStr,
      cite_prec_ok: citePrecOk,
      cite_prec_ratio: citePrecRatio,
      cite_prec_str: citePrecStr,
      privacy_ok: privacyOk,
      p_val_str: pValStr,
      deep_read_summary: deepReadSummary,
      critic_ok: criticOk,
      critic_summary: criticSummary,
      xdom_ok: xdomOk,
      xdom_summary: xdomSummary,
      issue_count: issues.length,
      verified_at: utcNow()
    };

    const result = {
      status,
      iteration: state.verify_iterations,
      report_exists: reportExists,
      invalid_citations: invalidCitations,
      invalid_xd_citations: invalidXdCitations,
      c_cov: cov.ratio,
      cited_blocks: cov.cited,
      substantive_blocks: cov.substantive,
      quote_grounding_ok: quoteGroundingOk,
      quote_grounding_ratio: quoteGroundingRatio,
      quote_grounding_str: quoteGroundingStr,
      provenance_str: provenanceStr,
      cite_prec_ok: citePrecOk,
      cite_prec_ratio: citePrecRatio,
      cite_prec_str: citePrecStr,
      part1_tables: part1Tables,
      quota_met_stages: state.active_stages.length - underQuota.length,
      under_quota_stages: underQuota,
      under_deep_stages: underDeep,
      deep_read_summary: deepReadSummary,
      deep_util_ok: deepUtilOk,
      deep_util_ratio: deepUtilRatio,
      deep_util_str: deepUtilStr,
      deep_util_short: deepUtilShort,
      mode_check_ok: modeCheckOk,
      mode_check_detail: modeCheckDetail,
      p_val_ok: pValOk,
      p_val_str: pValStr,
      critic_enabled: criticEnabled,
      critic_ok: criticOk,
      critic_summary: criticSummary,
      cross_domain: crossDomainEnabled,
      xdom_ok: xdomOk,
      xdom_summary: xdomSummary,
      privacy_ok: privacyOk,
      privacy_alerts: privacyAlerts,
      unresolved_privacy_alerts: unresolvedPrivacyAlerts,
      issues
    };

    // 1. Write Part III appendix idempotently into report.md
    if (reportExists) {
      writeTextAtomic(reportPath, bodyText + buildAppendixMarkdown(state, evidence, cross, critiqueLog, xdomCards));
    }

    // 2. Render unified monochrome report.html (pass provisional state; we update seal right after)
    const verifyBadgeParts = [
      status,
      `C_COV ${Math.round(cov.ratio * 100)}%`,
      ...(deepUtilShort ? [`D_UTIL ${deepUtilShort}`] : []),
      ...(qGrdChecked > 0 ? [`Q_GRD ${Math.round(quoteGroundingRatio * 100)}%`] : []),
      ...(citePrecRatio !== null ? [`CITE_PREC ${Math.round(citePrecRatio * 100)}%`] : []),
      `P_VAL ${pValStr.split(" ")[0]}`
    ];
    const verifyBadge = verifyBadgeParts.join(" · ");

    if (reportExists) {
      renderUnifiedReport(state.run_dir, state, evidence, verifyBadge, cross, xdomCards);
    }

    // 3. Persist state + README.md + seal tamper-evident manifest.json
    writeJsonAtomic(path.join(state.run_dir, "state.json"), state);
    writeTextAtomic(path.join(state.outputs_dir, "README.md"), buildOutputsReadme(state, evidence, cross, result, null));
    pruneOutputsToThreeFiles(state.outputs_dir);

    const manifest = sealRunManifest(state.run_dir, state, result);
    state.manifest_seal = manifest.seal_sha256;
    writeJsonAtomic(path.join(state.run_dir, "state.json"), state);
    // Refresh README & HTML with the final seal digest, then re-seal cleanly so manifest matches 100%
    writeTextAtomic(path.join(state.outputs_dir, "README.md"), buildOutputsReadme(state, evidence, cross, result, manifest));
    if (reportExists) {
      renderUnifiedReport(state.run_dir, state, evidence, verifyBadge, cross, xdomCards);
    }
    const finalManifest = sealRunManifest(state.run_dir, state, result);
    _manifestCheckCache.delete(state.run_dir);
    _runSummaryCache.delete(state.run_dir);
    result.manifest_seal = finalManifest.seal_sha256;
    result.snapshot_count = Object.keys(finalManifest.snapshots || {}).length;

    appendTrace(state.run_dir, "VERIFY", {
      status,
      iteration: state.verify_iterations,
      c_cov: Number(cov.ratio.toFixed(4)),
      d_util: Number(deepUtilRatio.toFixed(4)),
      p_val: pValStr,
      issue_count: issues.length,
      manifest_seal: finalManifest.seal_sha256
    });

    return result;
  });
}

function createTraceSummaryEntry(ino) {
  return {
    ino,
    offset: 0,
    mtimeMs: 0,
    total: 0,
    hasActivity: false,
    latest: null,
    recent: [],
    stageActivity: new Set(),
    hasWave4Event: false,
    lastEvent: null
  };
}

function applyTraceRecord(entry, rec) {
  if (!rec || !rec.event) return;
  entry.total += 1;
  if (TRACE_RESEARCH_EVENTS.has(rec.event)) entry.hasActivity = true;
  if (rec.event === "STAGE_GUIDE" || rec.event === "QUERY" || rec.event === "ADD_EVIDENCE") {
    const stage = rec.data?.stage;
    if (stage) entry.stageActivity.add(String(stage));
  }
  if (rec.event === "CRITIQUE" || rec.event === "ADD_CROSS_DOMAIN") entry.hasWave4Event = true;
  entry.latest = rec;
  entry.lastEvent = rec.event;
  entry.recent.push(rec);
  if (entry.recent.length > TRACE_RECENT_LIMIT) {
    entry.recent.splice(0, entry.recent.length - TRACE_RECENT_LIMIT);
  }
}

function emptyTraceSummary() {
  return {
    total: 0,
    has_activity: false,
    latest_trace: null,
    recent_trace: [],
    stage_activity: new Set(),
    has_wave4_event: false,
    last_event: null
  };
}

function traceSummaryView(entry, limit) {
  const n = Math.max(1, Number(limit) || 30);
  return {
    total: entry.total,
    has_activity: entry.hasActivity,
    latest_trace: entry.latest,
    recent_trace: entry.recent.slice(-n),
    stage_activity: entry.stageActivity,
    has_wave4_event: entry.hasWave4Event,
    last_event: entry.lastEvent
  };
}

function readRunTraceSummary(runDir, limit = 30) {
  const tracePath = path.join(runDir, "trace.jsonl");
  let stat;
  try {
    stat = fs.statSync(tracePath);
  } catch {
    _traceSummaryCache.delete(runDir);
    return emptyTraceSummary();
  }
  let entry = _traceSummaryCache.get(runDir);
  const reset = !entry
    || entry.ino !== stat.ino
    || stat.size < entry.offset
    || (stat.size === entry.offset && stat.mtimeMs !== entry.mtimeMs);
  if (reset) {
    entry = createTraceSummaryEntry(stat.ino);
    setBoundedCache(_traceSummaryCache, runDir, entry);
  }
  if (stat.size > entry.offset) {
    const length = stat.size - entry.offset;
    const buf = Buffer.allocUnsafe(length);
    let fd;
    try {
      fd = fs.openSync(tracePath, "r");
      let read = 0;
      while (read < length) {
        const n = fs.readSync(fd, buf, read, length - read, entry.offset + read);
        if (n <= 0) break;
        read += n;
      }
      const lastNl = read > 0 ? buf.lastIndexOf(10, read - 1) : -1;
      if (lastNl >= 0) {
        const text = buf.subarray(0, lastNl + 1).toString("utf8");
        for (const line of text.split(/\r?\n/)) {
          if (!line.trim()) continue;
          try {
            const rec = JSON.parse(line);
            if (rec && rec.event) applyTraceRecord(entry, rec);
          } catch {}
        }
        entry.offset += lastNl + 1;
      }
    } catch {
      // Keep the previous summary if the trace is temporarily unreadable.
    } finally {
      if (fd !== undefined) fs.closeSync(fd);
    }
  }
  entry.mtimeMs = stat.mtimeMs;
  return traceSummaryView(entry, limit);
}

function computeCurrentWave(state, stageProgress, traceSummary, hasMd) {
  if (state.status === "PASS") return "DONE";
  const totalCollected = stageProgress.reduce((a, s) => a + (s.collected || 0), 0);
  if (!traceSummary.has_activity && totalCollected === 0 && !hasMd) return "IDLE";
  if (hasMd) return "SYNTHESIS";
  const checkTier = (tier) => {
    const items = stageProgress.filter((s) => s.tier === tier);
    if (items.length === 0) return true;
    return items.every((s) => (s.collected >= s.quota && (s.deep + s.degraded) >= s.deep_quota) || Boolean(s.gap));
  };
  if (!checkTier("CORE")) return "WAVE 1 (CORE)";
  if (!checkTier("SUPPORT")) return "WAVE 2 (SUPPORT)";
  if (!checkTier("SCAN")) return "WAVE 3 (SCAN)";
  if (state.critic_enabled || state.cross_domain) {
    const hasWave4Ev = traceSummary.has_wave4_event;
    const hasExportAfter = traceSummary.last_event === "EXPORT_CONTEXT";
    if (!hasExportAfter || hasWave4Ev) {
      return state.cross_domain ? "WAVE 4 (R1 ∥ XDOM)" : "WAVE 4 (R1 CRITIC)";
    }
  }
  return "SYNTHESIS";
}

export function listWorkspaceRuns(workspaceDir) {
  const absWs = path.resolve(workspaceDir || process.cwd());
  const arDir = path.join(absWs, ".zresearch");
  if (!fs.existsSync(arDir) || !fs.statSync(arDir).isDirectory()) return [];

  const runs = [];
  for (const name of fs.readdirSync(arDir)) {
    if (!name.startsWith("run_")) continue;
    const rDir = path.join(arDir, name);
    const sig = [
      statStamp(path.join(rDir, "state.json")),
      statStamp(path.join(rDir, "session_link.json")),
      statStamp(path.join(rDir, "evidence_store.json")),
      statStamp(path.join(rDir, "trace.jsonl")),
      statStamp(path.join(rDir, "manifest.json")),
      statStamp(path.join(rDir, "outputs", "report.html")),
      statStamp(path.join(rDir, "outputs", "report.md"))
    ].join("|");
    const cached = _runSummaryCache.get(rDir);
    if (cached && cached.sig === sig) {
      runs.push({ ...cached.entry });
      continue;
    }

    const st = readJsonSafe(path.join(rDir, "state.json"));
    if (!st) continue;
    const link = readJsonSafe(path.join(rDir, "session_link.json"), null);
    if (link && link.session_id) st.session_id = link.session_id;
    const ev = readJsonSafe(path.join(rDir, "evidence_store.json"), []);
    const hasHtml = fs.existsSync(path.join(rDir, "outputs", "report.html"));
    const hasMd = fs.existsSync(path.join(rDir, "outputs", "report.md"));
    const hasManifest = fs.existsSync(path.join(rDir, "manifest.json"));
    const manifest = hasManifest ? readJsonSafe(path.join(rDir, "manifest.json")) : null;
    const traceSummary = readRunTraceSummary(rDir, 5);
    const stageProg = (st.active_stages || []).map((s) => {
      const wi = st.stage_weights?.[s] || { tier: "SUPPORT", quota: 2, deep_quota: 0 };
      const stEv = ev.filter((e) => e.stage === s);
      return {
        stage: s,
        tier: wi.tier,
        collected: stEv.length,
        quota: wi.quota,
        deep: stEv.filter((e) => e.read_depth === "deep").length,
        deep_quota: wi.deep_quota,
        degraded: stEv.filter((e) => Boolean(e.degraded_reason)).length,
        gap: st.stage_gaps?.[s] || null
      };
    });
    const entry = {
      run_id: st.run_id,
      run_dir: rDir,
      workspace_dir: absWs,
      workspace_name: path.basename(absWs) || absWs,
      session_id: st.session_id || null,
      topic: st.topic,
      mode: st.mode,
      depth: st.depth,
      status: st.status,
      has_activity: traceSummary.has_activity || ev.length > 0,
      current_wave: computeCurrentWave(st, stageProg, traceSummary, hasMd),
      weight_profile: st.weight_profile,
      created_at: st.created_at,
      active_stages: st.active_stages || [],
      evidence_count: ev.length,
      deep_count: ev.filter((e) => e.read_depth === "deep").length,
      has_html: hasHtml,
      last_verify: st.last_verify || null,
      manifest_seal: manifest?.seal_sha256 || st.manifest_seal || null
    };
    setBoundedCache(_runSummaryCache, rDir, { sig, entry });
    runs.push({ ...entry });
  }
  if (runs.length > 0) {
    rememberWorkspace(absWs);
  }
  runs.sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
  return runs;
}

export function listAllKnownRuns(extraWorkspaces = []) {
  const candidates = new Set();
  for (const w of extraWorkspaces || []) {
    if (w && typeof w === "string" && w.trim()) {
      candidates.add(path.resolve(w.trim()));
    }
  }
  for (const w of readKnownWorkspaces()) {
    candidates.add(path.resolve(w));
  }

  const byRunDir = new Map();
  for (const ws of candidates) {
    try {
      const items = listWorkspaceRuns(ws);
      for (const r of items) {
        if (!byRunDir.has(r.run_dir)) byRunDir.set(r.run_dir, r);
      }
    } catch {}
  }
  const merged = Array.from(byRunDir.values());
  merged.sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")));
  return merged;
}

export function getRunDetail(runDir, opts = {}) {
  const state = loadRunState(runDir);
  const evidence = readJsonSafe(path.join(state.run_dir, "evidence_store.json"), []);
  const localProfile = readJsonSafe(path.join(state.run_dir, "local_profile.json"), []);
  const cross = readJsonSafe(path.join(state.run_dir, "cross_findings.json"), []);
  const critiqueLog = readJsonSafe(path.join(state.run_dir, "critique_log.json"), []);
  const xdomCards = readJsonSafe(path.join(state.run_dir, "cross_domain_store.json"), []);
  const claimsAudit = readJsonSafe(path.join(state.run_dir, "claims_audit.json"), null);
  const anchors = readJsonSafe(path.join(state.run_dir, "anchors.json"), { all_anchors: [], by_stage: {} });
  const manifestSig = [
    statStamp(path.join(state.run_dir, "manifest.json")),
    statStamp(path.join(state.run_dir, "state.json")),
    statStamp(path.join(state.run_dir, "evidence_store.json")),
    statStamp(path.join(state.run_dir, "outputs", "report.md")),
    statStamp(path.join(state.run_dir, "outputs", "report.html")),
    statStamp(path.join(state.run_dir, "outputs", "README.md")),
    statStamp(path.join(state.run_dir, "snapshots", "index.json")),
    statStamp(path.join(state.run_dir, "snapshots")),
    snapshotFilesStatStamp(state.run_dir)
  ].join("|");
  let manifestCheck;
  const cachedMf = _manifestCheckCache.get(state.run_dir);
  if (!opts.forceVerifyManifest && cachedMf && cachedMf.sig === manifestSig) {
    manifestCheck = cachedMf.result;
  } else {
    manifestCheck = verifyRunManifest(state.run_dir);
    setBoundedCache(_manifestCheckCache, state.run_dir, { sig: manifestSig, result: manifestCheck });
  }
  const snapIndex = readJsonSafe(path.join(state.run_dir, "snapshots", "index.json"), {});
  const traceSummary = readRunTraceSummary(state.run_dir, 40);
  const hasMd = fs.existsSync(path.join(state.outputs_dir, "report.md"));

  const stageProgress = state.active_stages.map((st) => {
    const wi = state.stage_weights[st] || { weight: 2, tier: "SUPPORT", share: 0.2, quota: 2, deep_quota: 0 };
    const stEv = evidence.filter((e) => e.stage === st);
    const stageTraceActive = traceSummary.stage_activity.has(st);
    return {
      stage: st,
      short: STAGE_REGISTRY[st]?.short || st,
      name: STAGE_REGISTRY[st]?.name || st,
      tier: wi.tier,
      weight: wi.weight,
      share: wi.share,
      collected: stEv.length,
      quota: wi.quota,
      deep: stEv.filter((e) => e.read_depth === "deep").length,
      deep_quota: wi.deep_quota,
      degraded: stEv.filter((e) => Boolean(e.degraded_reason)).length,
      gap: state.stage_gaps?.[st] || null,
      started: stageTraceActive || stEv.length > 0
    };
  });

  const currentWave = computeCurrentWave(state, stageProgress, traceSummary, hasMd);

  return {
    state,
    session_id: state.session_id || null,
    has_activity: traceSummary.has_activity || evidence.length > 0,
    current_wave: currentWave,
    recent_trace: traceSummary.recent_trace,
    latest_trace: traceSummary.latest_trace,
    trace_total: traceSummary.total,
    stage_progress: stageProgress,
    evidence_count: evidence.length,
    deep_count: evidence.filter((e) => e.read_depth === "deep").length,
    degraded_count: evidence.filter((e) => Boolean(e.degraded_reason)).length,
    quote_grounded_count: evidence.filter((e) => e.quote_grounding?.status === "VERIFIED").length,
    critic_evidence_count: evidence.filter((e) => e.origin === "critic" || Boolean(e.follow_up_id)).length,
    critique_count: critiqueLog.length,
    critique_resolved_count: critiqueLog.filter((c) => c.verdict && c.verdict !== "OPEN").length,
    cross_domain_count: xdomCards.length,
    claims_audit: claimsAudit ? {
      status: claimsAudit.status,
      total_claims: claimsAudit.total_claims,
      evaluated: claimsAudit.evaluated,
      supported: claimsAudit.supported,
      partial: claimsAudit.partial,
      unsupported: claimsAudit.unsupported,
      cite_precision: claimsAudit.cite_precision
    } : null,
    critique_log: critiqueLog,
    cross_domain_cards: xdomCards,
    snapshot_count: Object.keys(snapIndex).length,
    local_fact_count: localProfile.length,
    cross_finding_count: cross.length,
    anchor_count: (anchors.all_anchors || []).length,
    has_html: fs.existsSync(path.join(state.outputs_dir, "report.html")),
    has_md: hasMd,
    manifest: manifestCheck
  };
}

export { verifyRunManifest };
