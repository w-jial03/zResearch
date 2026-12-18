/**
 * Native DeepSeek Harness Browser UI Workbench (`zresearch`).
 * Uses DSH shell-provided `react`, registers into official additive slots:
 *   - `conversation.session.header.actions` (quiet native trigger button)
 *   - `sidebar.footer.action` (always-visible trigger beside Settings)
 *   - `conversation.input.dock` (non-blocking in-session live progress strip)
 *   - `shell.overlay` (3-tab Pre-Flight Studio / Live 3-Wave Progress & Trace / Spec Viewer)
 */

import { WORKBENCH_CSS } from "./styles.js";

const STAGE_ORDER = ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9"];
const STAGE_FALLBACK = {
  S1: { short: "新闻与产业动态", name: "新闻与产业动态 (News)" },
  S2: { short: "学术论文与综述", name: "学术论文与综述 (Papers)" },
  S3: { short: "开源与工程项目", name: "开源与工程项目 (OSS)" },
  S4: { short: "技术标准与白皮书", name: "技术标准与白皮书 (Standards)" },
  S5: { short: "专利与知识产权", name: "专利与知识产权 (Patents)" },
  S6: { short: "基准评测与数据集", name: "基准评测与数据集 (Benchmarks)" },
  S7: { short: "产品竞品与规格书", name: "产品竞品与规格书 (Products)" },
  S8: { short: "政策法规与安全合规", name: "政策法规与安全合规 (Policy)" },
  S9: { short: "专家社区与踩坑实录", name: "专家社区与踩坑实录 (Forums)" }
};

const QUOTA_MATRIX = {
  quick: { CORE: 4, SUPPORT: 2, SCAN: 1 },
  standard: { CORE: 8, SUPPORT: 3, SCAN: 1 },
  deep: { CORE: 12, SUPPORT: 5, SCAN: 2 }
};
const DEEP_MATRIX = {
  quick: { CORE: 1, SUPPORT: 0, SCAN: 0 },
  standard: { CORE: 4, SUPPORT: 1, SCAN: 0 },
  deep: { CORE: 6, SUPPORT: 2, SCAN: 0 }
};

const TIER_CYCLE = { CORE: "SUPPORT", SUPPORT: "SCAN", SCAN: "CORE" };
const TIER_WEIGHT = { CORE: 3, SUPPORT: 2, SCAN: 1 };
const WEIGHT_PROFILE_LABELS = {
  algorithm_model: "算法与模型研究",
  engineering_system: "工程架构与系统",
  standard_industry: "标准协议与专利",
  product_market: "产品竞品与市场",
  balanced: "通用均衡配置",
  custom: "自定义配置"
};

const DOCK_ACK_KEY = "zresearch_dock_ack_v1";
const DOCK_DONE_AUTO_HIDE_MS = 12000;
const DOCK_RECENT_DONE_WINDOW_MS = 90000;

function readDockAckedSet() {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(DOCK_ACK_KEY) : null;
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr : []);
  } catch {
    return new Set();
  }
}

function persistDockAcked(runId) {
  if (!runId) return;
  try {
    if (typeof localStorage === "undefined") return;
    const set = readDockAckedSet();
    set.add(runId);
    localStorage.setItem(DOCK_ACK_KEY, JSON.stringify(Array.from(set).slice(-80)));
  } catch {}
}

function buildLaunchPrompt(st) {
  const isDeep = String(st.depth || "").toLowerCase() === "deep";
  const hasXdom = isDeep && Boolean(st.cross_domain);
  const hints = Array.isArray(st.cross_domain_hints) && st.cross_domain_hints.length > 0
    ? `（优先参考相邻领域：${st.cross_domain_hints.join("、")}）`
    : "（由你基于本领域核心瓶颈自动推断 2–3 个同构相邻领域）";
  return [
    `请使用 zresearch 技能直接执行已初始化的研究任务（跳过 Step 0 确认，目录已创建）：`,
    `- run_dir: ${st.run_dir}`,
    `- topic: ${st.topic}`,
    `- mode: ${st.mode}${st.mode === "M1" ? "（纯领域调研：严禁扫描或引用工作目录本地文件，不执行 D2，仅输出 Part I + Part III，不输出 Part II）" : ""} | depth: ${st.depth} | max_workers: ${st.max_workers}`,
    ...(isDeep ? [`- deep_wave4: 自动执行 1 轮 R1 批判性追查与结论修订（zr_log_critique + 补采 3–6 张高精补证卡 + Part I 输出「结论演化与反证核查」小节）`] : []),
    ...(hasXdom ? [`- cross_domain: 已开启 XDOM 跨领域启发${hints}，请通过 zr_add_cross_domain 入库 ≥2 张带同构映射与失效边界的 [XD-###] 卡片，并在 Part I 独立小节标明 INFERRED_HYPOTHESIS`] : []),
    `- stages: ${(st.active_stages || []).map((s) => `${s}:${st.stage_weights?.[s]?.tier || "SUPPORT"}`).join(", ")}`,
    `请严格按波次调用原生 zr_* 工具（含 zr_stage_guide、zr_web_capture 落盘 SHA-256 快照、zr_add_evidence 逐字原句引文与引擎自动计算 RCS），撰写高深度 Part I${st.mode === "M2" ? " + 双向锚定 Part II" : ""}${isDeep ? "；定稿后调用 zr_audit_claims 由独立上下文 Verifier 核验论断支持度（CITE_PREC ≥ 85%）" : ""}，最后运行 zr_verify 校验并封存 manifest.json。`
  ].join("\n");
}

function formatShortTime(ts) {
  if (!ts) return "--:--:--";
  try {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return String(ts).slice(11, 19) || "--:--:--";
    return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
  } catch {
    return "--:--:--";
  }
}

function mergeRunsByDir(previous, incoming) {
  const byDir = new Map();
  for (const run of previous || []) {
    if (run?.run_dir) byDir.set(run.run_dir, run);
  }
  for (const run of incoming || []) {
    if (run?.run_dir) byDir.set(run.run_dir, run);
  }
  return Array.from(byDir.values()).sort((a, b) =>
    String(b.created_at || "").localeCompare(String(a.created_at || ""))
  );
}

function formatTraceEntry(rec) {
  if (!rec || !rec.event) return { cls: "", text: "" };
  const ev = String(rec.event);
  const d = rec.data || {};
  switch (ev) {
    case "INIT":
      return { cls: "", text: `初始化任务 (${d.mode || "M1"} · ${String(d.depth || "standard").toUpperCase()} · ${(d.stages || []).join(",")})` };
    case "SESSION_BOUND":
      return { cls: "is-ev-ok", text: `已绑定配套会话 ${d.session_id ? String(d.session_id).slice(0, 14) : "-"}` };
    case "STAGE_GUIDE":
      return { cls: "", text: `进入 ${d.stage} (${d.tier} · Q≥${d.quota} / D≥${d.deep_quota} · ${d.seeds || 0} 权威种子)` };
    case "QUERY": {
      const warnN = (d.privacy_warnings || []).length;
      return {
        cls: warnN > 0 ? "is-ev-warn" : "",
        text: `${d.stage || ""} 检索词记录 ${(d.queries || []).length} 条${warnN > 0 ? ` · ⚠ ${warnN} 隐私告警` : " · P0 通过"}`
      };
    }
    case "WEB_CAPTURE": {
      const shortUrl = String(d.url || "").replace(/^https?:\/\//i, "").slice(0, 56);
      if (d.ok === false) {
        return { cls: "is-ev-warn", text: `抓取受阻 HTTP ${d.status_code || "?"} · ${shortUrl}` };
      }
      const sha = d.snapshot_sha256 ? ` [${String(d.snapshot_sha256).slice(0, 8)}]` : "";
      return { cls: "is-ev-ok", text: `${d.cached ? "读取快照切片" : "原文抓取落盘"} · ${shortUrl}${sha}` };
    }
    case "ADD_EVIDENCE":
      return { cls: "is-ev-ok", text: `证据入库 ${d.count || (d.ids || []).length || 1} 卡：${(d.ids || []).join(", ")}` };
    case "STAGE_GAP":
      return { cls: "is-ev-warn", text: `${d.stage} 透明缺口：${d.reason || ""}` };
    case "LOCAL_FACT":
      return { cls: "is-ev-ok", text: `M2 本地事实登记：${(d.ids || []).join(", ")}` };
    case "CROSS_FINDING":
    case "ADD_CROSS_FINDING":
      return { cls: "is-ev-ok", text: `M2 交叉识别登记：${(d.ids || []).join(", ")}` };
    case "CRITIQUE":
      return { cls: "is-ev-ok", text: `R1 批判性追查更新：${(d.ids || []).join(", ")}（已结项 ${d.resolved || 0}/${d.total || 0}）` };
    case "ADD_CROSS_DOMAIN":
      return { cls: "is-ev-ok", text: `XDOM 跨领域启发入库：${(d.ids || []).join(", ")} (${(d.domains || []).join(" / ")})` };
    case "WEB_CAPTURE_BLOCKED":
      return { cls: "is-ev-fail", text: `P0 隐私阻断抓取：${(d.leaked_tokens || []).join(", ")}` };
    case "AUDIT_CLAIMS":
      return {
        cls: d.status === "PASS" ? "is-ev-ok" : (d.status === "NEEDS_PATCH" ? "is-ev-fail" : ""),
        text: d.action === "extract"
          ? `提取 ${d.total_claims || 0} 条核心论断待独立核验 (CITE_PREC)`
          : `论断支持度核查 ${d.status} · CITE_PREC ${Math.round((d.cite_precision || 0) * 100)}% (${d.supported || 0}S/${d.partial || 0}P/${d.unsupported || 0}U)`
      };
    case "EXPORT_CONTEXT":
      return { cls: "", text: `导出写作上下文 (${d.deep_cards || 0} 深读卡 · ${d.cross_stage_anchors || 0} 跨轨道锚点${d.critiques ? ` · R1 ${d.critiques}` : ""}${d.cross_domain_cards ? ` · XDOM ${d.cross_domain_cards}` : ""})` };
    case "VERIFY":
      return {
        cls: d.status === "PASS" ? "is-ev-ok" : "is-ev-fail",
        text: `V1 校验 ${d.status} · C_COV ${Math.round((d.c_cov || 0) * 100)}% · D_UTIL ${Math.round((d.d_util || 0) * 100)}% · ${d.issue_count || 0} 待修`
      };
    default:
      return { cls: "", text: JSON.stringify(d).slice(0, 80) };
  }
}

export function createZResearchClient(React) {
  const h = React.createElement;
  const { useState, useEffect, useCallback, useMemo, useRef } = React;

  // Lightweight shared UI state across header trigger, dock strip, and workbench overlay
  const listeners = new Set();
  const uiState = {
    open: false,
    tab: "preflight",
    activeRunDir: "",
    openSource: "",
    openSessionId: "",
    runsCount: 0,
    hasRunning: false,
    hostBridge: null
  };
  const setUi = (patch) => {
    let changed = false;
    for (const [key, value] of Object.entries(patch || {})) {
      if (uiState[key] !== value) {
        uiState[key] = value;
        changed = true;
      }
    }
    if (changed) {
      listeners.forEach((fn) => fn({ ...uiState }));
    }
  };
  const setHostBridge = (bridge) => {
    uiState.hostBridge = bridge;
  };
  const useUiState = () => {
    const [snap, setSnap] = useState(() => ({ ...uiState }));
    useEffect(() => {
      listeners.add(setSnap);
      return () => { listeners.delete(setSnap); };
    }, []);
    return snap;
  };

  function injectStyles() {
    const tagId = "zresearch/workbench.css";
    if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") === null) {
      const tag = document.createElement("style");
      tag.dataset.plugin = "zresearch";
      tag.dataset.pluginCss = tagId;
      tag.textContent = WORKBENCH_CSS;
      document.head.appendChild(tag);
    }
  }

  async function apiJson(path, opts = {}) {
    const resp = await fetch("/api/zresearch" + path, {
      headers: { "Content-Type": "application/json", ...(opts.headers || {}) },
      ...opts
    });
    const data = await resp.json().catch(() => ({ ok: false, error: "HTTP " + resp.status }));
    if (!resp.ok || data.ok === false) {
      throw new Error(data.error || "Request failed: HTTP " + resp.status);
    }
    return data;
  }

  // Crisp 14px SVG Compass / Radar Icon
  function CompassIcon({ size = 14 }) {
    return h("svg", {
      width: size, height: size, viewBox: "0 0 16 16", fill: "none",
      stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round",
      "aria-hidden": "true"
    },
      h("circle", { cx: 8, cy: 8, r: 6.2 }),
      h("polygon", { points: "10.6,5.4 9.1,9.1 5.4,10.6 6.9,6.9", fill: "currentColor", stroke: "none" })
    );
  }

  // Workspace of the current session, used only for scoping in-session polling.
  function resolveActiveWorkspace(props) {
    try {
      if (props.sessionId && uiState.hostBridge?.resolveWorkspaceForSession) {
        const bySess = uiState.hostBridge.resolveWorkspaceForSession(props.sessionId);
        if (bySess) return bySess;
      }
    } catch {}
    return "";
  }

  // 1. Header / Sidebar Trigger Button
  function HeaderTrigger(props) {
    const ui = useUiState();
    const sid = props.sessionId || "";

    return h("button", {
      type: "button",
      className: "zr-trigger" + (ui.open ? " zr-trigger-active" : ""),
      title: "打开 zResearch 自动研究与项目演进工作台 (ZR-WF-001)",
      onClick: () => {
        setUi({
          open: !ui.open,
          openSource: sid ? "session" : "global",
          openSessionId: sid || ""
        });
      }
    },
      h(CompassIcon, { size: 14 }),
      h("span", null, "zResearch"),
      ui.hasRunning ? h("span", { className: "zr-trigger-dot is-running" }) : (ui.runsCount > 0 ? h("span", { className: "zr-trigger-dot" }) : null),
      ui.runsCount > 0 ? h("span", { className: "zr-trigger-count" }, String(ui.runsCount)) : null
    );
  }

  // 2. Non-Blocking In-Session Live Progress Dock (`conversation.input.dock`)
  // Shows only while a run is actively executing, and displays ONCE for 12s upon completion
  // (persisted in localStorage so completed runs never reappear on refresh or next login).
  function SessionProgressDock(props) {
    const sessionId = props.sessionId || "";
    const detectedWs = resolveActiveWorkspace(props);
    const [detail, setDetail] = useState(null);
    const [dismissedRunId, setDismissedRunId] = useState("");
    const seenRunningRef = useRef(new Set());

    const dismissPermanently = useCallback((runId) => {
      if (runId) persistDockAcked(runId);
      setDismissedRunId(runId || "");
      setDetail(null);
    }, []);

    useEffect(() => {
      let alive = true;
      let timer = null;
      let inFlight = false;
      let nextDelay = 15000;
      const refreshGlobalStats = async () => {
        if (typeof document !== "undefined" && document.hidden) return;
        const ws = detectedWs || "";
        try {
          const extraWs = uiState.hostBridge?.listAllWorkspacePaths?.() || [];
          const qs = new URLSearchParams();
          if (ws) qs.set("workspace", ws);
          if (extraWs.length > 0) qs.set("workspaces", extraWs.join("||"));
          const d = await apiJson("/runs?" + qs.toString());
          if (!alive) return;
          const list = d.runs || [];
          setUi({
            runsCount: list.length,
            hasRunning: list.some((r) => r.status === "RUNNING" && r.has_activity)
          });
        } catch {}
      };
      const poll = async () => {
        nextDelay = 15000;
        if (typeof document !== "undefined" && document.hidden) return;
        const ws = detectedWs || "";
        try {
          const extraWs = uiState.hostBridge?.listAllWorkspacePaths?.() || [];
          const qs = new URLSearchParams();
          if (ws) qs.set("workspace", ws);
          if (ws) qs.set("scope", "current");
          else if (extraWs.length > 0) qs.set("workspaces", extraWs.join("||"));
          const d = await apiJson("/runs?" + qs.toString());
          if (!alive) return;
          const list = d.runs || [];

          const acked = readDockAckedSet();
          // Priority 1: run explicitly paired with THIS conversation session
          let matched = sessionId ? list.find((r) => r.session_id === sessionId) : null;
          // Priority 2: active in-progress run in the current scope
          if (!matched) {
            matched = list.find((r) => r.status === "RUNNING" && r.has_activity) || null;
          }
          if (!matched) {
            setDetail(null);
            return;
          }

          if (matched.status === "RUNNING") {
            // Only show dock for active runs (or newly created paired runs), not stale unstarted ones
            if (!matched.has_activity && matched.evidence_count === 0) {
              setDetail(null);
              return;
            }
            seenRunningRef.current.add(matched.run_id);
            nextDelay = 4000;
          } else if (matched.status === "PASS") {
            if (acked.has(matched.run_id)) {
              setDetail(null);
              return;
            }
            const verifiedTs = matched.last_verify?.verified_at ? Date.parse(matched.last_verify.verified_at) : 0;
            const justFinished = seenRunningRef.current.has(matched.run_id)
              || (verifiedTs > 0 && (Date.now() - verifiedTs) <= DOCK_RECENT_DONE_WINDOW_MS);
            if (!justFinished) {
              // Historical completed run from an earlier session/login: silently ack and never show
              persistDockAcked(matched.run_id);
              setDetail(null);
              return;
            }
          } else if (acked.has(matched.run_id)) {
            setDetail(null);
            return;
          }

          const rd = await apiJson("/run?runDir=" + encodeURIComponent(matched.run_dir));
          if (!alive) return;
          setDetail(rd.detail || null);
        } catch {}
      };
      const runCycle = async () => {
        if (inFlight) return;
        inFlight = true;
        try {
          await poll();
        } finally {
          inFlight = false;
          if (alive) {
            timer = setTimeout(runCycle, nextDelay);
          }
        }
      };
      runCycle();
      refreshGlobalStats();
      const globalIv = setInterval(refreshGlobalStats, 15000);
      const onVis = () => {
        if (typeof document !== "undefined" && !document.hidden) {
          if (timer) {
            clearTimeout(timer);
            timer = null;
          }
          runCycle();
          refreshGlobalStats();
        }
      };
      if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", onVis);
      }
      return () => {
        alive = false;
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
        clearInterval(globalIv);
        if (typeof document !== "undefined") {
          document.removeEventListener("visibilitychange", onVis);
        }
      };
    }, [sessionId, detectedWs]);

    // Auto-dismiss once after 12s when a run finishes (PASS) and remember in localStorage
    const currentRunId = detail?.state?.run_id || "";
    const currentStatus = detail?.state?.status || "";
    useEffect(() => {
      if (!currentRunId || currentStatus !== "PASS") return;
      const t = setTimeout(() => {
        dismissPermanently(currentRunId);
      }, DOCK_DONE_AUTO_HIDE_MS);
      return () => clearTimeout(t);
    }, [currentRunId, currentStatus, dismissPermanently]);

    if (!detail || !detail.state) return null;
    const st = detail.state;
    if (dismissedRunId && dismissedRunId === st.run_id) return null;

    const isDone = st.status === "PASS";
    const isIdle = !detail.has_activity && detail.evidence_count === 0;
    const waveLabel = isDone ? "DONE · PASS" : (isIdle ? "待启动" : (detail.current_wave || "RUNNING"));
    const latestFmt = detail.latest_trace ? formatTraceEntry(detail.latest_trace) : null;
    const openWithContext = (tab) => {
      setUi({
        open: true,
        tab,
        activeRunDir: st.run_dir,
        openSource: sessionId ? "session" : "global",
        openSessionId: sessionId || ""
      });
    };

    return h("div", { className: "zr-dock", role: "status", "aria-label": "zResearch 实时进度" },
      h("div", { className: "zr-dock-left" },
        h("span", { className: "zr-trigger-dot" + (isDone ? "" : (isIdle ? "" : " is-running")) }),
        h("span", { className: "zr-status " + (isDone ? "is-pass" : (st.status === "NEEDS_PATCH" ? "is-fail" : (isIdle ? "is-idle" : "is-warn"))) }, waveLabel),
        h("span", { className: "zr-dock-topic", title: st.topic }, st.topic),
        h("div", { className: "zr-dock-pills" },
          (detail.stage_progress || []).slice(0, 5).map((sp) => {
            const done = (sp.collected >= sp.quota && (sp.deep + sp.degraded) >= sp.deep_quota) || Boolean(sp.gap);
            return h("span", {
              key: sp.stage,
              className: "zr-dock-pill" + (done ? " is-done" : ""),
              title: `${sp.stage} ${sp.short} · 实采 ${sp.collected}/${sp.quota} · 深读 ${sp.deep}/${sp.deep_quota}`
            }, `${sp.stage} ${sp.collected}/${sp.quota}`);
          }),
          h("span", { className: "zr-dock-pill", title: "SHA-256 内容寻址原文快照数" }, `快照 ${detail.snapshot_count || 0}`)
        ),
        latestFmt && latestFmt.text
          ? h("span", { className: "zr-dock-trace", title: latestFmt.text }, "· " + latestFmt.text)
          : null
      ),
      h("div", { className: "zr-dock-actions" },
        h("button", {
          type: "button",
          className: "zr-dock-btn",
          onClick: () => {
            if (isDone) dismissPermanently(st.run_id);
            openWithContext("progress");
          }
        }, "进度详情"),
        detail.has_html ? h("button", {
          type: "button",
          className: "zr-dock-btn" + (isDone ? " is-primary" : ""),
          onClick: () => {
            if (isDone) dismissPermanently(st.run_id);
            openWithContext("report");
          }
        }, "规格书") : null,
        h("button", {
          type: "button",
          className: "zr-dock-btn",
          title: "关闭此进度提示",
          onClick: () => dismissPermanently(st.run_id)
        }, "×")
      )
    );
  }

  // 3. Main Elevated Workbench (`shell.overlay`)
  function WorkbenchOverlay() {
    const ui = useUiState();
    const [meta, setMeta] = useState(null);
    const [topic, setTopic] = useState("");
    const [workspace, setWorkspace] = useState("");
    const [objective, setObjective] = useState("");
    const [depth, setDepth] = useState("standard");
    const [crossDomain, setCrossDomain] = useState(false);
    const [maxWorkersText, setMaxWorkersText] = useState("4");
    const maxWorkers = useMemo(() => {
      const n = parseInt(String(maxWorkersText).trim(), 10);
      return Number.isFinite(n) ? Math.max(1, Math.min(8, n)) : 4;
    }, [maxWorkersText]);
    const [timeWindow, setTimeWindow] = useState("2024-2026");
    const [weightProfile, setWeightProfile] = useState("auto");
    const [userEditedWeights, setUserEditedWeights] = useState(false);
    const [selectedStages, setSelectedStages] = useState(["S1", "S2", "S3", "S4", "S5"]);
    const [tierOverrides, setTierOverrides] = useState({ S1: "SUPPORT", S2: "CORE", S3: "CORE", S4: "SUPPORT", S5: "SCAN" });
    const [launchMode, setLaunchMode] = useState("new_session"); // "new_session" | "current_session"
    const [preflight, setPreflight] = useState(null);
    const [runs, setRuns] = useState([]);
    const [runDetail, setRunDetail] = useState(null);
    const [busy, setBusy] = useState(false);
    const [toast, setToast] = useState("");
    const [launchError, setLaunchError] = useState(null); // { message, prompt }
    const [showManifestModal, setShowManifestModal] = useState(false);
    const [manifestText, setManifestText] = useState("");
    const [reportRev, setReportRev] = useState(0);
    const iframeRef = useRef(null);
    const runsRef = useRef([]);
    const tierOverridesRef = useRef(tierOverrides);
    const activeRunWorkspaceRef = useRef("");
    const wasOpenRef = useRef(false);

    useEffect(() => {
      tierOverridesRef.current = tierOverrides;
    }, [tierOverrides]);

    useEffect(() => {
      runsRef.current = runs;
    }, [runs]);

    useEffect(() => {
      const activeWorkspace = runDetail?.state?.workspace_dir;
      if (activeWorkspace) activeRunWorkspaceRef.current = activeWorkspace;
    }, [runDetail?.state?.workspace_dir]);

    const flash = useCallback((msg) => {
      setToast(msg);
      setTimeout(() => setToast((cur) => (cur === msg ? "" : cur)), 3600);
    }, []);

    // Start every open with an empty directory. Empty means M1; the user supplies a path when needed.
    useEffect(() => {
      if (!ui.open) {
        wasOpenRef.current = false;
        return;
      }
      if (wasOpenRef.current) return;
      wasOpenRef.current = true;
      setWorkspace("");
      setLaunchMode("new_session");
    }, [ui.open]);

    // Load host metadata once opened
    useEffect(() => {
      if (!ui.open) return;
      apiJson("/meta").then((d) => {
        setMeta(d);
      }).catch(() => {});
    }, [ui.open]);

    const refreshRuns = useCallback(async (wsOverride, opts = {}) => {
      const ws = wsOverride || workspace || "";
      try {
        const extraWs = uiState.hostBridge?.listAllWorkspacePaths?.() || [];
        const qs = new URLSearchParams();
        if (ws) qs.set("workspace", ws);
        if (opts.scope === "current") qs.set("scope", "current");
        else if (extraWs.length > 0) qs.set("workspaces", extraWs.join("||"));
        const d = await apiJson("/runs?" + qs.toString());
        const list = d.runs || [];
        const next = opts.merge ? mergeRunsByDir(runsRef.current, list) : list;
        runsRef.current = next;
        setRuns(next);
        setUi({
          runsCount: next.length,
          hasRunning: next.some((r) => r.status === "RUNNING" && r.has_activity)
        });
        if (!uiState.activeRunDir && next.length > 0) {
          setUi({ activeRunDir: next[0].run_dir });
        }
      } catch {}
    }, [workspace]);

    const refreshRunDetail = useCallback(async (rDir) => {
      const target = rDir || ui.activeRunDir;
      if (!target) { setRunDetail(null); return; }
      try {
        const d = await apiJson("/run?runDir=" + encodeURIComponent(target));
        setRunDetail(d.detail || null);
      } catch {}
    }, [ui.activeRunDir]);

    const runPreflightCheck = useCallback(async () => {
      const rawWs = workspace.trim();
      try {
        const shouldSendWeights = userEditedWeights || weightProfile !== "auto";
        const wStr = shouldSendWeights
          ? selectedStages.map((s) => `${s}:${tierOverridesRef.current[s] || "SUPPORT"}`).join(",")
          : "";
        const d = await apiJson("/preflight", {
          method: "POST",
          body: JSON.stringify({
            workspace: rawWs,
            storage_workspace: rawWs,
            topic: topic || "研究主题预览",
            objective,
            depth,
            cross_domain: depth === "deep" && crossDomain,
            max_workers: maxWorkers,
            time_window: timeWindow,
            weight_profile: weightProfile,
            stages: selectedStages.join(","),
            weights: wStr
          })
        });
        setPreflight(d.preflight);
        // When in auto mode without manual overrides, mirror backend-inferred tiers
        if (!userEditedWeights && weightProfile === "auto" && d.preflight?.stage_weights) {
          setTierOverrides((cur) => {
            const next = { ...cur };
            let changed = false;
            for (const [st, wi] of Object.entries(d.preflight.stage_weights)) {
              if (wi?.tier && next[st] !== wi.tier) {
                next[st] = wi.tier;
                changed = true;
              }
            }
            return changed ? next : cur;
          });
        }
      } catch {}
    }, [workspace, topic, objective, depth, crossDomain, maxWorkers, timeWindow, weightProfile, userEditedWeights, selectedStages]);

    useEffect(() => {
      if (!ui.open) return;
      refreshRuns();
    }, [ui.open, workspace, refreshRuns]);

    useEffect(() => {
      if (!ui.open || ui.tab !== "preflight") return;
      const t = setTimeout(() => { runPreflightCheck(); }, 400);
      return () => clearTimeout(t);
    }, [ui.open, ui.tab, runPreflightCheck]);

    const activeRunIsTerminal = runDetail?.state?.status === "PASS" && !ui.hasRunning;
    useEffect(() => {
      if (!ui.open || (ui.tab !== "progress" && ui.tab !== "report")) return;
      refreshRunDetail();
      const pollMs = activeRunIsTerminal ? 15000 : 3500;
      const tick = () => {
        if (typeof document !== "undefined" && document.hidden) return;
        refreshRunDetail();
        const activeWs = activeRunWorkspaceRef.current || workspace || "";
        refreshRuns(activeWs || undefined, {
          scope: activeWs ? "current" : "all",
          merge: true
        });
      };
      const iv = setInterval(tick, pollMs);
      const historyIv = setInterval(() => {
        if (typeof document !== "undefined" && document.hidden) return;
        refreshRuns();
      }, 30000);
      const onVis = () => {
        if (typeof document !== "undefined" && !document.hidden) tick();
      };
      if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", onVis);
      }
      return () => {
        clearInterval(iv);
        clearInterval(historyIv);
        if (typeof document !== "undefined") {
          document.removeEventListener("visibilitychange", onVis);
        }
      };
    }, [ui.open, ui.tab, ui.activeRunDir, activeRunIsTerminal, refreshRuns, refreshRunDetail, workspace]);

    // Escape closes overlay
    useEffect(() => {
      if (!ui.open) return;
      const onKey = (e) => {
        if (e.key === "Escape") {
          if (showManifestModal) setShowManifestModal(false);
          else setUi({ open: false });
        }
      };
      document.addEventListener("keydown", onKey);
      return () => document.removeEventListener("keydown", onKey);
    }, [ui.open, showManifestModal]);

    // Live computed attention shares for instant zero-latency UI feedback
    const liveWeights = useMemo(() => {
      const total = selectedStages.reduce((acc, s) => acc + (TIER_WEIGHT[tierOverrides[s] || "SUPPORT"] || 2), 0) || 1;
      const map = {};
      for (const s of selectedStages) {
        const tier = tierOverrides[s] || "SUPPORT";
        const w = TIER_WEIGHT[tier] || 2;
        map[s] = {
          tier,
          weight: w,
          share: w / total,
          quota: (QUOTA_MATRIX[depth] || QUOTA_MATRIX.standard)[tier],
          deep_quota: (DEEP_MATRIX[depth] || DEEP_MATRIX.standard)[tier]
        };
      }
      return map;
    }, [selectedStages, tierOverrides, depth]);

    const liveWaves = useMemo(() => {
      const w = { CORE: [], SUPPORT: [], SCAN: [] };
      for (const s of selectedStages) {
        const t = tierOverrides[s] || "SUPPORT";
        w[t].push(s);
      }
      return w;
    }, [selectedStages, tierOverrides]);

    const canReuseCurrentSession = useMemo(() => {
      return ui.openSource === "session" && Boolean(ui.openSessionId);
    }, [ui.openSource, ui.openSessionId]);

    useEffect(() => {
      if (launchMode === "current_session" && !canReuseCurrentSession) {
        setLaunchMode("new_session");
      }
    }, [launchMode, canReuseCurrentSession]);

    const toggleStage = (st) => {
      setSelectedStages((prev) => {
        if (prev.includes(st)) {
          if (prev.length <= 1) return prev;
          return prev.filter((x) => x !== st);
        }
        const next = [...prev, st].sort((a, b) => STAGE_ORDER.indexOf(a) - STAGE_ORDER.indexOf(b));
        setTierOverrides((cur) => ({ ...cur, [st]: cur[st] || "SUPPORT" }));
        return next;
      });
    };

    const cycleTier = (e, st) => {
      e.stopPropagation();
      setUserEditedWeights(true);
      setWeightProfile("custom");
      if (!selectedStages.includes(st)) toggleStage(st);
      setTierOverrides((cur) => ({ ...cur, [st]: TIER_CYCLE[cur[st] || "SUPPORT"] || "SUPPORT" }));
    };

    const applyProfilePreset = (profKey) => {
      setWeightProfile(profKey);
      if (profKey === "auto") {
        setUserEditedWeights(false);
        return;
      }
      setUserEditedWeights(true);
      if (profKey === "custom") return;
      const prof = meta?.weight_profiles?.[profKey];
      if (!prof || !prof.weights) return;
      const next = {};
      for (const s of STAGE_ORDER) {
        const w = prof.weights[s] ?? 2;
        next[s] = w >= 3 ? "CORE" : (w >= 2 ? "SUPPORT" : "SCAN");
      }
      setTierOverrides(next);
    };

    const dispatchExistingRunToSession = async (st, preferCurrentSession = false) => {
      const prompt = buildLaunchPrompt(st);
      const bridge = uiState.hostBridge;
      if (!bridge || typeof bridge.launchPairedSession !== "function") {
        const errMsg = "当前运行环境未挂载 DSH 会话控制器（仅独立预览模式），请复制启动指令后在会话中粘贴。";
        setLaunchError({ message: errMsg, prompt });
        return false;
      }
      try {
        const res = await bridge.launchPairedSession({
          workspace: st.workspace_dir,
          topic: st.topic,
          runDir: st.run_dir,
          prompt,
          reuseSessionId: preferCurrentSession && canReuseCurrentSession ? (ui.openSessionId || "") : ""
        });
        if (res?.sessionId) {
          try {
            await apiJson("/bind-session", {
              method: "POST",
              body: JSON.stringify({ runDir: st.run_dir, sessionId: res.sessionId })
            });
          } catch {}
        }
        setLaunchError(null);
        await refreshRuns(st.workspace_dir);
        await refreshRunDetail(st.run_dir);
        flash(`已在配套会话启动 ${st.run_id}`);
        setUi({ open: false, activeRunDir: st.run_dir });
        return true;
      } catch (err) {
        const errMsg = `配套会话启动失败：${err?.message || err}`;
        setLaunchError({ message: errMsg, prompt });
        flash(errMsg);
        return false;
      }
    };

    const handleInitAndLaunch = async (dispatchToChat) => {
      const cleanTopic = topic.trim();
      const rawWs = workspace.trim();
      if (!cleanTopic) { flash("请先填写研究主题"); return; }
      setBusy(true);
      setLaunchError(null);
      try {
        const shouldSendWeights = userEditedWeights || weightProfile !== "auto";
        const wStr = shouldSendWeights
          ? selectedStages.map((s) => `${s}:${tierOverrides[s] || "SUPPORT"}`).join(",")
          : "";
        const d = await apiJson("/init", {
          method: "POST",
          body: JSON.stringify({
            workspace: rawWs,
            storage_workspace: rawWs,
            topic: cleanTopic,
            objective: objective.trim(),
            depth,
            cross_domain: depth === "deep" && crossDomain,
            max_workers: maxWorkers,
            time_window: timeWindow.trim(),
            weight_profile: weightProfile,
            stages: selectedStages.join(","),
            weights: wStr
          })
        });
        const st = d.state;
        setUi({ activeRunDir: st.run_dir });
        await refreshRuns(st.workspace_dir || rawWs);
        await refreshRunDetail(st.run_dir);

        if (dispatchToChat) {
          const ok = await dispatchExistingRunToSession(st, launchMode === "current_session" && canReuseCurrentSession);
          if (!ok) {
            // Stay in workbench so user sees exact error & copy fallback
            setUi({ tab: "progress" });
          }
        } else {
          flash(`已初始化运行目录 ${st.run_id}（待启动）`);
          setUi({ tab: "progress" });
        }
      } catch (err) {
        flash("初始化失败：" + (err?.message || err));
      } finally {
        setBusy(false);
      }
    };

    const handleJumpToSession = (sessionId) => {
      if (!sessionId) return;
      const bridge = uiState.hostBridge;
      if (bridge && typeof bridge.openSession === "function") {
        try {
          bridge.openSession(sessionId);
          setUi({ open: false });
          return;
        } catch (err) {
          flash("跳转会话失败：" + (err?.message || err));
          return;
        }
      }
      flash("当前环境不支持直接跳转会话");
    };

    const handleTriggerVerify = async () => {
      if (!ui.activeRunDir) return;
      setBusy(true);
      try {
        const d = await apiJson("/verify", {
          method: "POST",
          body: JSON.stringify({ runDir: ui.activeRunDir })
        });
        setRunDetail(d.detail);
        setReportRev((v) => v + 1);
        await refreshRuns();
        flash(`校验完成：${d.result.status}（规格书与封存清单已刷新）`);
      } catch (err) {
        flash("校验失败：" + (err?.message || err));
      } finally {
        setBusy(false);
      }
    };

    const handleDeleteRun = async (rDir, runIdLabel) => {
      if (!rDir) return;
      if (typeof window !== "undefined" && !window.confirm(`确定删除研究记录 ${runIdLabel || ""}？此操作将移除该运行目录及产物。`)) {
        return;
      }
      setBusy(true);
      try {
        await apiJson("/delete", {
          method: "POST",
          body: JSON.stringify({ runDir: rDir })
        });
        setLaunchError(null);
        setRunDetail(null);
        setUi({ activeRunDir: "" });
        await refreshRuns();
        flash(`已删除记录 ${runIdLabel || ""}`);
      } catch (err) {
        flash("删除失败：" + (err?.message || err));
      } finally {
        setBusy(false);
      }
    };

    const handleCopyMd = async () => {
      if (!ui.activeRunDir) return;
      try {
        const resp = await fetch("/api/zresearch/report?format=md&runDir=" + encodeURIComponent(ui.activeRunDir));
        const txt = await resp.text();
        await navigator.clipboard.writeText(txt);
        flash("已复制完整 report.md 到剪贴板");
      } catch {
        flash("复制失败");
      }
    };

    const handleOpenManifest = async () => {
      if (!ui.activeRunDir) return;
      try {
        const resp = await fetch("/api/zresearch/report?format=manifest&runDir=" + encodeURIComponent(ui.activeRunDir));
        setManifestText(await resp.text());
        setShowManifestModal(true);
      } catch {
        flash("尚未生成 manifest.json");
      }
    };

    if (!ui.open) return null;

    const stagesMeta = meta?.stages || STAGE_FALLBACK;
    const mode = preflight?.mode || "M1";

    // Render Tab 1: Pre-Flight Studio
    const renderPreflightTab = () => h("div", { className: "zr-pf-grid" },
      // Left Form
      h("div", { className: "zr-pf-left" },
        h("div", { className: "zr-field" },
          h("div", { className: "zr-label-row" },
            h("label", { className: "zr-label" }, "1. 研究主题"),
            h("span", { className: "zr-hint" }, "必填")
          ),
          h("input", {
            className: "zr-input",
            value: topic,
            placeholder: "例：具身智能三维物理资产生成 / 端侧大模型量化推理架构 / 固态电池界面演化",
            onChange: (e) => setTopic(e.target.value)
          })
        ),

        h("div", { className: "zr-field" },
          h("div", { className: "zr-label-row" },
            h("div", { style: { display: "flex", alignItems: "baseline", gap: "8px", flexWrap: "wrap" } },
              h("label", { className: "zr-label" }, "2. 工作目录"),
              h("span", { className: "zr-hint" }, "空目录 = 纯调研 · 有文件 = 结合项目给建议")
            ),
            h("span", {
              className: "zr-mode-pill" + (mode === "M2" ? " is-m2" : ""),
              title: mode === "M2"
                ? "目录非空（M2）：输出领域调研报告 + 结合本地项目代码的演进建议 + 证据库"
                : "空目录（M1）：仅输出领域调研报告与证据库，不涉及本地项目"
            },
              mode === "M2"
                ? `结合项目 (M2) · ${preflight?.file_count || 0} 文件`
                : (workspace.trim() === "" ? "纯调研 (M1) · 未绑定项目" : "纯调研 (M1) · 空目录")
            )
          ),
          h("div", { className: "zr-ws-row" },
            h("input", {
              className: "zr-input zr-input-mono",
              value: workspace,
              placeholder: "留空 = 纯调研 (M1)；填项目路径 = 结合本地文件给建议 (M2)",
              onChange: (e) => setWorkspace(e.target.value)
            }),
            h("button", {
              type: "button",
              className: "zr-btn-secondary",
              onClick: () => { runPreflightCheck(); refreshRuns(workspace); }
            }, "扫描")
          ),
          preflight?.workspace_warning
            ? h("div", { className: "zr-warn-box" }, preflight.workspace_warning)
            : null
        ),

        h("div", { className: "zr-field" },
          h("div", { className: "zr-label-row" },
            h("label", { className: "zr-label" }, "3. 核心目标与重点问题"),
            h("span", { className: "zr-hint" }, "选填 · 留空自动拆解且不干扰权重模板")
          ),
          h("textarea", {
            className: "zr-textarea",
            rows: 2,
            value: objective,
            placeholder: "可选：明确要重点对比的维度、关心的工程约束，或希望结合本地项目诊断的瓶颈…",
            onChange: (e) => setObjective(e.target.value)
          })
        ),

        h("div", { className: "zr-row-3" },
          h("div", { className: "zr-field" },
            h("div", { className: "zr-depth-head" },
              h("div", { className: "zr-depth-title" },
                h("label", { className: "zr-label" }, "4. 研究深度"),
                depth === "deep" && crossDomain
                  ? h("span", { className: "zr-hint" }, "已开启跨域启发")
                  : null
              ),
              depth === "deep"
                ? h("button", {
                  type: "button",
                  className: "zr-xdom-pill" + (crossDomain ? " active" : ""),
                  title: crossDomain ? "点击关闭跨领域启发" : "点击开启跨领域启发，从相邻水平领域寻找同构机制灵感",
                  onClick: () => setCrossDomain((v) => !v)
                }, crossDomain ? "✓ 跨域" : "+ 跨域")
                : null
            ),
            h("div", { className: "zr-seg" },
              [
                { key: "quick", label: "QUICK", tip: "快扫摸底" },
                { key: "standard", label: "STANDARD", tip: "常规主力研究" },
                { key: "deep", label: "DEEP", tip: "深研（内置批判追查与结论修订）" }
              ].map((opt) =>
                h("button", {
                  key: opt.key,
                  type: "button",
                  title: opt.tip,
                  className: "zr-seg-btn" + (depth === opt.key ? " active" : ""),
                  onClick: () => {
                    setDepth(opt.key);
                    if (opt.key !== "deep") setCrossDomain(false);
                  }
                }, opt.label)
              )
            )
          ),
          h("div", { className: "zr-field" },
            h("label", { className: "zr-label" }, "5. 最大并发 (1-8)"),
            h("input", {
              type: "number", min: 1, max: 8,
              className: "zr-input zr-input-mono",
              value: maxWorkersText,
              onChange: (e) => {
                const raw = String(e.target.value || "").replace(/[^\d]/g, "");
                if (raw === "") { setMaxWorkersText(""); return; }
                setMaxWorkersText(raw.slice(0, 2));
              },
              onBlur: () => {
                const n = parseInt(String(maxWorkersText).trim(), 10);
                setMaxWorkersText(String(Number.isFinite(n) ? Math.max(1, Math.min(8, n)) : 4));
              }
            })
          ),
          h("div", { className: "zr-field" },
            h("label", { className: "zr-label" }, "时间窗"),
            h("input", {
              className: "zr-input zr-input-mono",
              value: timeWindow,
              placeholder: "2024-2026",
              onChange: (e) => setTimeWindow(e.target.value)
            })
          )
        ),

        h("div", { className: "zr-field" },
          h("div", { className: "zr-label-row" },
            h("div", { style: { display: "flex", alignItems: "baseline", gap: "8px", flexWrap: "wrap" } },
              h("label", { className: "zr-label" }, "6. 检索源与 3 档注意力"),
              h("span", { className: "zr-hint" }, "点击卡片开关 · 点击右侧标签切换 CORE / SUPPORT / SCAN")
            ),
            h("select", {
              className: "zr-select",
              style: { width: "190px", maxWidth: "100%", flexShrink: 0, padding: "3px 8px", fontSize: "11.5px" },
              value: weightProfile,
              onChange: (e) => applyProfilePreset(e.target.value)
            },
              h("option", { value: "auto" },
                weightProfile === "auto" && preflight?.weight_profile
                  ? `自动：${WEIGHT_PROFILE_LABELS[preflight.weight_profile] || preflight.weight_profile}`
                  : "权重预设：自动推断"
              ),
              h("option", { value: "custom" }, WEIGHT_PROFILE_LABELS.custom),
              h("option", { value: "algorithm_model" }, WEIGHT_PROFILE_LABELS.algorithm_model),
              h("option", { value: "engineering_system" }, WEIGHT_PROFILE_LABELS.engineering_system),
              h("option", { value: "standard_industry" }, WEIGHT_PROFILE_LABELS.standard_industry),
              h("option", { value: "product_market" }, WEIGHT_PROFILE_LABELS.product_market),
              h("option", { value: "balanced" }, WEIGHT_PROFILE_LABELS.balanced)
            )
          ),
          h("div", { className: "zr-stage-grid" },
            STAGE_ORDER.map((st) => {
              const on = selectedStages.includes(st);
              const tier = tierOverrides[st] || "SUPPORT";
              const q = (QUOTA_MATRIX[depth] || QUOTA_MATRIX.standard)[tier];
              const dq = (DEEP_MATRIX[depth] || DEEP_MATRIX.standard)[tier];
              const stMeta = stagesMeta[st] || STAGE_FALLBACK[st];
              return h("div", {
                key: st,
                className: "zr-stage-card" + (!on ? " is-off" : " is-on"),
                onClick: () => toggleStage(st),
                title: stMeta.name || st
              },
                h("div", { className: "zr-stage-top" },
                  h("span", { className: "zr-stage-code" }, (on ? "✓ " : "○ ") + st),
                  h("button", {
                    type: "button",
                    className: "zr-tier zr-tier-" + tier.toLowerCase(),
                    onClick: (e) => cycleTier(e, st),
                    title: "点击切换优先级 (CORE / SUPPORT / SCAN)"
                  }, tier)
                ),
                h("div", { className: "zr-stage-name" }, stMeta.short || st),
                h("div", { className: "zr-stage-quota" }, on ? `配额 ${q} · 深读 ≥${dq}` : "未启用")
              );
            })
          )
        )
      ),

      // Right Blueprint Preview & Launch Dock
      h("div", { className: "zr-pf-right" },
        h("div", { className: "zr-card" },
          h("div", { className: "zr-card-head" },
            h("span", { className: "zr-card-title" }, "注意力权重分布"),
            h("span", { className: "zr-hint" }, `${selectedStages.length} 轨道`)
          ),
          h("div", { className: "zr-wbar" },
            selectedStages.map((s) => {
              const lw = liveWeights[s];
              return h("div", {
                key: s,
                className: "zr-wseg zr-wseg-" + lw.tier.toLowerCase(),
                style: { flex: lw.weight },
                title: `${s} ${(stagesMeta[s]?.short || s)} · ${lw.tier} (${Math.round(lw.share * 100)}%)`
              }, `${s} ${Math.round(lw.share * 100)}%`);
            })
          ),
          h("div", { className: "zr-hint" },
            mode === "M2"
              ? "当前判定：目录有文件（M2），输出「领域报告 + 本地项目建议 + 证据库」（已启用本地隐私保护）"
              : "当前判定：空目录（M1），仅输出「领域调研报告 + 证据库」"
          )
        ),

        h("div", { className: "zr-card" },
          h("div", { className: "zr-card-head" },
            h("span", { className: "zr-card-title" }, "波次调度预览"),
            h("span", { className: "zr-hint" }, maxWorkers > 1 && depth !== "quick" ? `并行 ≤${maxWorkers}` : "单线程顺序")
          ),
          h("div", { className: "zr-waves" },
            h("div", { className: "zr-wave-row" },
              h("span", { className: "zr-wave-idx" }, "WAVE 1"),
              h("div", { className: "zr-wave-chips" },
                liveWaves.CORE.length > 0
                  ? liveWaves.CORE.map((s) => h("span", { key: s, className: "zr-chip" }, `${s} CORE`))
                  : h("span", { className: "zr-hint" }, "无 CORE 轨道"),
                mode === "M2" ? h("span", { className: "zr-chip" }, "∥ D2 本地画像") : null
              )
            ),
            h("div", { className: "zr-wave-row" },
              h("span", { className: "zr-wave-idx" }, "WAVE 2"),
              h("div", { className: "zr-wave-chips" },
                liveWaves.SUPPORT.length > 0
                  ? liveWaves.SUPPORT.map((s) => h("span", { key: s, className: "zr-chip" }, `${s} SUPP`))
                  : h("span", { className: "zr-hint" }, "无 SUPPORT 轨道")
              )
            ),
            h("div", { className: "zr-wave-row" },
              h("span", { className: "zr-wave-idx" }, "WAVE 3"),
              h("div", { className: "zr-wave-chips" },
                liveWaves.SCAN.length > 0
                  ? liveWaves.SCAN.map((s) => h("span", { key: s, className: "zr-chip" }, `${s} SCAN`))
                  : h("span", { className: "zr-hint" }, "无 SCAN 轨道")
              )
            ),
            depth === "deep" ? h("div", { className: "zr-wave-row" },
              h("span", { className: "zr-wave-idx" }, "WAVE 4"),
              h("div", { className: "zr-wave-chips" },
                h("span", { className: "zr-chip" }, "R1 批判追查"),
                crossDomain ? h("span", { className: "zr-chip" }, "XD 同构启发") : null
              )
            ) : null
          )
        ),

        h("div", { className: "zr-card" },
          h("div", { className: "zr-card-head" },
            h("span", { className: "zr-card-title" }, "配套会话与封存契约"),
            h("span", { className: "zr-hint" }, "LIVE + SHA-256")
          ),
          h("div", { style: { fontSize: "11.5px", color: "var(--dsw-alias-label-secondary)", lineHeight: 1.65 } },
            "• 启动时自动创建并切入配套研究会话，过程在会话与底部 Dock 实时可见", h("br"),
            "• 原文自动落盘内容寻址快照（snapshots/<sha256>.txt），强制深读 D_UTIL ≥ 80%", h("br"),
            "• 交付固定 3 件套（report.html / report.md / README.md）+ manifest.json 哈希封存"
          )
        ),

        h("div", { className: "zr-actions" },
          h("div", { className: "zr-launch-mode" },
            h("label", null,
              h("input", {
                type: "radio",
                name: "arLaunchMode",
                checked: launchMode === "new_session",
                onChange: () => setLaunchMode("new_session")
              }),
              h("span", null, "新建配套研究会话（推荐）")
            ),
            canReuseCurrentSession ? h("label", null,
              h("input", {
                type: "radio",
                name: "arLaunchMode",
                checked: launchMode === "current_session",
                disabled: !canReuseCurrentSession,
                onChange: () => setLaunchMode("current_session")
              }),
              h("span", null, "复用当前会话")
            ) : null
          ),
          h("button", {
            type: "button",
            className: "zr-btn-primary",
            disabled: busy || !topic.trim(),
            onClick: () => handleInitAndLaunch(true)
          }, busy
            ? "正在创建配套会话并启动…"
            : (launchMode === "current_session" && canReuseCurrentSession
              ? "确认并在当前会话启动研究"
              : "确认并创建配套会话启动研究")),
          h("button", {
            type: "button",
            className: "zr-btn-secondary",
            disabled: busy || !topic.trim(),
            onClick: () => handleInitAndLaunch(false)
          }, "仅创建运行目录与 Brief（稍后手动启动）")
        )
      )
    );

    // Render Tab 2: Live 3-Wave Progress, Session Pairing & Live Trace
    const renderProgressTab = () => {
      const st = runDetail?.state;
      const lv = st?.last_verify;
      const mf = runDetail?.manifest;
      const isIdle = st ? (!runDetail.has_activity && runDetail.evidence_count === 0) : false;
      const traceList = (runDetail?.recent_trace || []).slice().reverse();

      // Honest 4th KPI card value
      let gateTitle = "PENDING";
      let gateSub = "尚未执行 V1 校验";
      let gateColor = "";
      if (st) {
        if (st.status === "PASS" && mf?.ok) {
          gateTitle = "PASS · SEALED";
          gateSub = `sha256:${mf.seal_sha256.slice(0, 10)}`;
          gateColor = "var(--dsw-alias-state-success-primary, #16a34a)";
        } else if (st.status === "NEEDS_PATCH") {
          gateTitle = "NEEDS_PATCH";
          gateSub = `P_VAL ${lv?.p_val_str?.split(" ")[0] || "—"} · ${lv?.issue_count ?? "?"} 项待修`;
          gateColor = "var(--dsw-alias-state-error-primary, #dc2626)";
        } else if (isIdle) {
          gateTitle = "IDLE";
          gateSub = "尚未在会话中开始采集";
          gateColor = "var(--dsw-alias-label-tertiary, #64748b)";
        } else {
          gateTitle = runDetail.current_wave || "RUNNING";
          gateSub = mf?.seal_sha256 ? `sha256:${mf.seal_sha256.slice(0, 10)}` : "实时采集中";
        }
      }

      return h("div", { className: "zr-prog-grid" },
        h("div", { className: "zr-run-list" },
          h("div", { style: { padding: "2px 6px 6px", display: "flex", justifyContent: "space-between", alignItems: "center" } },
            h("span", { className: "zr-card-title" }, `运行历史 (${runs.length})`),
            h("button", { type: "button", className: "zr-icon-btn", style: { height: "22px", fontSize: "10px" }, onClick: () => refreshRuns() }, "刷新")
          ),
          runs.length === 0
            ? h("div", { className: "zr-empty", style: { padding: "24px 10px" } }, "当前工作目录尚无研究记录")
            : runs.map((r) => {
              const rIdle = r.status === "RUNNING" && !r.has_activity && r.evidence_count === 0;
              const badgeCls = r.status === "PASS" ? "is-pass" : (rIdle ? "is-idle" : (r.status === "RUNNING" ? "is-warn" : "is-fail"));
              const badgeTxt = rIdle ? "待启动" : r.status;
              return h("button", {
                key: r.run_dir,
                type: "button",
                className: "zr-run-item" + (ui.activeRunDir === r.run_dir ? " active" : ""),
                onClick: () => { setLaunchError(null); setUi({ activeRunDir: r.run_dir }); refreshRunDetail(r.run_dir); }
              },
                h("div", { className: "zr-run-title" }, r.topic),
                h("div", { className: "zr-run-meta" },
                  h("span", { className: "zr-status " + badgeCls }, badgeTxt),
                  h("span", null, r.mode),
                  h("span", null, `${r.evidence_count} 卡`)
                ),
                h("div", { className: "zr-run-meta" },
                  r.run_id + (r.workspace_name ? " · " + r.workspace_name : "") + (r.session_id ? " · 已绑会话" : "")
                )
              );
            })
        ),

        !st
          ? h("div", { className: "zr-empty" },
            h("div", { style: { fontWeight: 600, color: "var(--dsw-alias-label-primary)" } }, "选择一个运行记录查看 3 波次进度与实时轨迹"),
            h("div", null, "或在「配置与启动」页发起新的 zResearch 调研任务。")
          )
          : h("div", { className: "zr-prog-main" },
            launchError ? h("div", { className: "zr-err-box" },
              h("div", { style: { fontWeight: 600, color: "var(--dsw-alias-state-error-primary, #dc2626)" } }, launchError.message),
              h("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap" } },
                h("button", {
                  type: "button",
                  className: "zr-btn-secondary",
                  onClick: async () => {
                    try { await navigator.clipboard.writeText(launchError.prompt); flash("已复制启动指令，可直接在任意会话粘贴发送"); }
                    catch { flash("剪贴板复制失败"); }
                  }
                }, "复制启动指令"),
                h("button", {
                  type: "button",
                  className: "zr-btn-secondary",
                  disabled: busy,
                  onClick: async () => {
                    setBusy(true);
                    try { await dispatchExistingRunToSession(st, false); }
                    finally { setBusy(false); }
                  }
                }, "重试新建配套会话")
              )
            ) : null,

            h("div", { className: "zr-card" },
              h("div", { className: "zr-card-head", style: { alignItems: "flex-start", gap: "12px" } },
                h("div", { style: { flex: "1 1 auto", minWidth: 0 } },
                  h("div", { style: { fontSize: "15px", fontWeight: 700, color: "var(--dsw-alias-label-primary)" } }, st.topic),
                  h("div", { className: "zr-hint", style: { fontFamily: "var(--dsw-font-mono)", marginTop: "2px", lineHeight: 1.5, wordBreak: "break-word" } },
                    `${st.run_id} · ${st.mode} · ${String(st.depth).toUpperCase()} · ${st.weight_profile} · ${runDetail.anchor_count} 锚点`
                    + (st.critic_enabled ? ` · R1 追查 ${runDetail.critique_resolved_count || 0}/${runDetail.critique_count || 0}` : "")
                    + (st.cross_domain ? ` · XDOM ${runDetail.cross_domain_count || 0} 卡` : "")
                    + (st.session_id ? ` · 会话 ${st.session_id.slice(0, 10)}` : "")
                  )
                ),
                h("div", { style: { display: "flex", alignItems: "center", gap: "6px", flexWrap: "nowrap", flexShrink: 0 } },
                  st.session_id
                    ? h("button", {
                      type: "button",
                      className: "zr-btn-secondary",
                      onClick: () => handleJumpToSession(st.session_id)
                    }, "跳转到配套会话 ↗")
                    : (st.status !== "PASS" ? h("button", {
                      type: "button",
                      className: "zr-btn-primary",
                      style: { width: "auto", height: "32px", padding: "0 14px", fontSize: "12px" },
                      disabled: busy,
                      onClick: async () => {
                        setBusy(true);
                        try { await dispatchExistingRunToSession(st, false); }
                        finally { setBusy(false); }
                      }
                    }, busy ? "启动中…" : "在配套会话启动研究") : null),
                  h("button", {
                    type: "button",
                    className: "zr-btn-secondary",
                    disabled: !runDetail.has_html,
                    title: runDetail.has_html ? "在规格书视图中查看交互式 HTML 报告" : "研究完成并生成报告后可查看",
                    onClick: () => { if (runDetail.has_html) setUi({ tab: "report" }); }
                  }, "查看规格书 HTML"),
                  h("button", {
                    type: "button",
                    className: "zr-btn-secondary",
                    style: { color: "var(--dsw-alias-state-error-primary, #dc2626)" },
                    disabled: busy,
                    onClick: () => handleDeleteRun(st.run_dir, st.run_id)
                  }, "删除记录")
                )
              )
            ),

            isIdle ? h("div", { className: "zr-idle-banner" },
              h("div", null,
                h("div", { style: { fontWeight: 600, fontSize: "12.5px", color: "var(--dsw-alias-label-primary)" } }, "该任务已初始化，但尚未在会话中开始采集"),
                h("div", { className: "zr-hint" }, "点击右侧按钮将自动创建并切入配套研究会话，Agent 将按 3 波次调用 zr_* 工具执行并实时同步进度。")
              ),
              h("div", { style: { display: "flex", gap: "6px" } },
                h("button", {
                  type: "button",
                  className: "zr-btn-primary",
                  style: { width: "auto", height: "32px", padding: "0 14px", fontSize: "12px" },
                  disabled: busy,
                  onClick: async () => {
                    setBusy(true);
                    try { await dispatchExistingRunToSession(st, false); }
                    finally { setBusy(false); }
                  }
                }, busy ? "启动中…" : "立即在配套会话启动"),
                h("button", {
                  type: "button",
                  className: "zr-btn-secondary",
                  onClick: async () => {
                    try { await navigator.clipboard.writeText(buildLaunchPrompt(st)); flash("已复制启动指令"); }
                    catch { flash("复制失败"); }
                  }
                }, "复制指令")
              )
            ) : null,

            h("div", { className: "zr-kpi-grid" },
              h("div", { className: "zr-kpi" },
                h("div", { className: "zr-kpi-k" }, "C_COV 句子引用覆盖"),
                h("div", { className: "zr-kpi-v" }, lv ? `${Math.round((lv.c_cov || 0) * 100)}%` : "—"),
                h("div", { className: "zr-kpi-sub" }, lv?.cite_prec_ratio !== null && lv?.cite_prec_ratio !== undefined ? `CITE_PREC ${Math.round(lv.cite_prec_ratio * 100)}%` : "目标 ≥ 65%")
              ),
              h("div", { className: "zr-kpi" },
                h("div", { className: "zr-kpi-k" }, "D_UTIL 深读利用"),
                h("div", { className: "zr-kpi-v" }, lv?.deep_util_short || "—"),
                h("div", { className: "zr-kpi-sub" }, lv?.quote_grounding_str && lv.quote_grounding_str !== "N/A (0 snapshots)" ? `Q_GRD ${Math.round((lv.quote_grounding_ratio ?? 1) * 100)}%` : "目标 ≥ 80%")
              ),
              h("div", { className: "zr-kpi" },
                h("div", { className: "zr-kpi-k" }, "证据 / 深读 / 快照"),
                h("div", { className: "zr-kpi-v" }, `${runDetail.evidence_count} / ${runDetail.deep_count} / ${runDetail.snapshot_count}`),
                h("div", { className: "zr-kpi-sub" }, runDetail.degraded_count > 0 ? `含 ${runDetail.degraded_count} 降级` : "零降级")
              ),
              h("div", { className: "zr-kpi" },
                h("div", { className: "zr-kpi-k" }, "校验状态 / 封存"),
                h("div", { className: "zr-kpi-v", style: gateColor ? { color: gateColor } : undefined }, gateTitle),
                h("div", { className: "zr-kpi-sub" }, gateSub)
              )
            ),

            h("div", { className: "zr-card", style: { padding: "0", overflow: "hidden" } },
              h("table", { className: "zr-prog-table" },
                h("thead", null,
                  h("tr", null,
                    h("th", null, "阶段"),
                    h("th", null, "优先级"),
                    h("th", null, "总实采 / Q_k"),
                    h("th", null, "深读 / D_k"),
                    h("th", null, "状态 / 缺口")
                  )
                ),
                h("tbody", null,
                  (runDetail.stage_progress || []).map((sp) => {
                    const qPct = Math.min(100, Math.round((sp.collected / Math.max(1, sp.quota)) * 100));
                    const dPct = sp.deep_quota > 0 ? Math.min(100, Math.round((sp.deep / sp.deep_quota) * 100)) : 100;
                    const qOk = sp.collected >= sp.quota || Boolean(sp.gap);
                    const dOk = (sp.deep + sp.degraded) >= sp.deep_quota || Boolean(sp.gap);
                    let statusPill;
                    if (sp.gap) {
                      statusPill = h("span", { className: "zr-status is-warn" }, "GAP: " + sp.gap.slice(0, 18));
                    } else if (qOk && dOk) {
                      statusPill = h("span", { className: "zr-status is-pass" }, "达标");
                    } else if (isIdle) {
                      statusPill = h("span", { className: "zr-status is-idle" }, "待启动");
                    } else if (!sp.started && sp.collected === 0) {
                      statusPill = h("span", { className: "zr-status is-idle" }, "排队中");
                    } else {
                      statusPill = h("span", { className: "zr-status is-warn" }, "采集中");
                    }
                    return h("tr", { key: sp.stage },
                      h("td", null, h("strong", { style: { fontFamily: "var(--dsw-font-mono)" } }, sp.stage), " ", sp.short),
                      h("td", null, h("span", { className: "zr-tier zr-tier-" + sp.tier.toLowerCase(), style: { cursor: "default" } }, `${sp.tier} · ${Math.round(sp.share * 100)}%`)),
                      h("td", { style: { fontFamily: "var(--dsw-font-mono)", fontVariantNumeric: "tabular-nums" } },
                        h("span", { className: "zr-bar-track" }, h("span", { className: "zr-bar-fill" + (qOk ? " is-done" : ""), style: { width: qPct + "%" } })),
                        `${sp.collected}/${sp.quota}`
                      ),
                      h("td", { style: { fontFamily: "var(--dsw-font-mono)", fontVariantNumeric: "tabular-nums" } },
                        h("span", { className: "zr-bar-track" }, h("span", { className: "zr-bar-fill" + (dOk ? " is-done" : ""), style: { width: dPct + "%" } })),
                        `${sp.deep}/${sp.deep_quota}`
                      ),
                      h("td", null, statusPill)
                    );
                  })
                )
              )
            ),

            // Live Execution Trace Timeline (`trace.jsonl`)
            h("div", { className: "zr-card", style: { padding: "0", overflow: "hidden" } },
              h("div", { className: "zr-card-head", style: { padding: "10px 12px", borderBottom: "1px solid var(--dsw-alias-border-l1, rgba(0,0,0,0.06))" } },
                h("span", { className: "zr-card-title" }, `实时执行轨迹（trace.jsonl · 共 ${runDetail.trace_total || traceList.length} 条）`),
                h("span", { className: "zr-hint", style: { fontFamily: "var(--dsw-font-mono)" } }, runDetail.current_wave || "IDLE")
              ),
              traceList.length === 0
                ? h("div", { className: "zr-hint", style: { padding: "12px" } }, "暂无执行事件")
                : h("div", { className: "zr-trace-list" },
                  traceList.map((rec, idx) => {
                    const fmt = formatTraceEntry(rec);
                    return h("div", { key: (rec.ts || "") + "-" + idx, className: "zr-trace-row" },
                      h("span", { className: "zr-trace-ts" }, formatShortTime(rec.ts)),
                      h("span", { className: "zr-trace-ev " + fmt.cls }, rec.event),
                      h("span", { className: "zr-trace-msg", title: fmt.text }, fmt.text)
                    );
                  })
                )
            ),

            mf && mf.seal_sha256 ? h("div", { className: "zr-card" },
              h("div", { className: "zr-card-head" },
                h("span", { className: "zr-card-title" }, "离线防篡改清单审计（manifest.json）"),
                h("span", { className: "zr-status " + (mf.ok ? (st.status === "PASS" ? "is-pass" : "is-warn") : "is-fail") },
                  mf.ok
                    ? (st.status === "PASS" ? `VERIFIED · ${mf.checked} 文件` : `文件一致 · V1 待补齐 (${mf.checked} 文件)`)
                    : `TAMPERED (${mf.mismatches.length})`
                )
              ),
              h("div", { style: { fontFamily: "var(--dsw-font-mono)", fontSize: "11px", color: "var(--dsw-alias-label-secondary)", wordBreak: "break-all" } },
                `SEAL SHA-256: ${mf.seal_sha256} · SNAPSHOTS: ${mf.snapshot_count} · SEALED AT: ${mf.sealed_at}`
              )
            ) : null
          )
      );
    };

    // Render Tab 3: Embedded Spec-Sheet Viewer
    const renderReportTab = () => {
      const reportUrl = ui.activeRunDir ? ("/api/zresearch/report?runDir=" + encodeURIComponent(ui.activeRunDir) + "&v=" + reportRev) : "";
      const mf = runDetail?.manifest;
      const st = runDetail?.state;
      return h("div", { className: "zr-viewer-wrap" },
        h("div", { className: "zr-viewer-bar" },
          h("div", { style: { display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" } },
            h("select", {
              className: "zr-select",
              style: { width: "auto", maxWidth: "340px", height: "28px", padding: "0 8px", fontSize: "12px" },
              value: ui.activeRunDir || "",
              onChange: (e) => { setUi({ activeRunDir: e.target.value }); refreshRunDetail(e.target.value); }
            },
              runs.length === 0 ? h("option", { value: "" }, "暂无可预览报告") : null,
              runs.map((r) => h("option", { key: r.run_dir, value: r.run_dir }, `${r.run_id} · ${r.topic.slice(0, 28)} (${r.status})`))
            ),
            mf?.ok && st?.status === "PASS" ? h("span", { className: "zr-status is-pass" }, `SHA-256 SEALED · ${mf.seal_sha256.slice(0, 10)}`) : null
          ),
          h("div", { style: { display: "flex", alignItems: "center", gap: "6px" } },
            h("button", {
              type: "button",
              className: "zr-icon-btn",
              disabled: busy || !ui.activeRunDir || !runDetail?.has_md,
              title: "手动编辑 report.md 后，点击重新校验 V1 门禁、重绘 HTML 并更新 SHA-256 封存",
              onClick: handleTriggerVerify
            }, busy ? "重绘中…" : "↻ 重校/重绘"),
            h("button", { type: "button", className: "zr-icon-btn", disabled: !ui.activeRunDir || !runDetail?.has_md, onClick: handleCopyMd }, "复制 MD"),
            h("button", { type: "button", className: "zr-icon-btn", disabled: !ui.activeRunDir || !mf?.seal_sha256, onClick: handleOpenManifest }, "Manifest"),
            h("button", {
              type: "button", className: "zr-icon-btn", disabled: !reportUrl || !runDetail?.has_html,
              onClick: () => { try { iframeRef.current?.contentWindow?.print(); } catch { window.open(reportUrl, "_blank"); } }
            }, "打印 / PDF"),
            h("button", {
              type: "button", className: "zr-icon-btn", disabled: !reportUrl || !runDetail?.has_html,
              onClick: () => window.open(reportUrl, "_blank", "noopener,noreferrer")
            }, "新窗口 ↗")
          )
        ),
        !ui.activeRunDir || !runDetail?.has_html
          ? h("div", { className: "zr-empty" },
            h("div", { style: { fontWeight: 600, color: "var(--dsw-alias-label-primary)" } }, "尚无可预览的规格书 HTML"),
            h("div", null, "完成研究并运行 V1 校验后，单色技术规格书将直接在此渲染。")
          )
          : h("iframe", {
            ref: iframeRef,
            className: "zr-viewer-frame",
            src: reportUrl,
            title: "zResearch Technical Spec Sheet"
          })
      );
    };

    return h("div", {
      className: "zr-backdrop",
      onClick: (e) => { if (e.target === e.currentTarget) setUi({ open: false }); }
    },
      h("section", { className: "zr-shell", role: "dialog", "aria-modal": "true", "aria-label": "zResearch Workbench" },
        h("header", { className: "zr-header" },
          h("div", { className: "zr-brand" },
            h("span", { className: "zr-brand-icon" }, h(CompassIcon, { size: 15 })),
            h("span", { className: "zr-brand-title" }, "zResearch"),
            h("span", { className: "zr-spec-tag" }, "ZR-WF-001 · v1.4.1")
          ),
          h("nav", { className: "zr-tabs", role: "tablist" },
            h("button", {
              type: "button", role: "tab",
              className: "zr-tab" + (ui.tab === "preflight" ? " active" : ""),
              onClick: () => setUi({ tab: "preflight" })
            }, "配置与启动"),
            h("button", {
              type: "button", role: "tab",
              className: "zr-tab" + (ui.tab === "progress" ? " active" : ""),
              onClick: () => setUi({ tab: "progress" })
            }, "波次进度", runs.length > 0 ? h("span", { className: "zr-tab-badge" }, String(runs.length)) : null),
            h("button", {
              type: "button", role: "tab",
              className: "zr-tab" + (ui.tab === "report" ? " active" : ""),
              onClick: () => setUi({ tab: "report" })
            }, "规格书与审计")
          ),
          h("div", { className: "zr-header-right" },
            h("button", { type: "button", className: "zr-icon-btn", onClick: () => { refreshRuns(); refreshRunDetail(); } }, "↻ 刷新"),
            h("button", { type: "button", className: "zr-icon-btn", onClick: () => setUi({ open: false }) }, "ESC 关闭")
          )
        ),

        h("div", { className: "zr-body", style: { position: "relative" } },
          ui.tab === "preflight" ? renderPreflightTab() : (ui.tab === "progress" ? renderProgressTab() : renderReportTab()),
          toast ? h("div", { className: "zr-toast" }, toast) : null,
          showManifestModal ? h("div", {
            className: "zr-backdrop",
            style: { position: "absolute", borderRadius: 0 },
            onClick: (e) => { if (e.target === e.currentTarget) setShowManifestModal(false); }
          },
            h("div", { className: "zr-card", style: { width: "min(680px, 92%)", maxHeight: "82%", overflow: "hidden" } },
              h("div", { className: "zr-card-head" },
                h("span", { className: "zr-card-title" }, "manifest.json · SHA-256 防篡改封存清单"),
                h("button", { type: "button", className: "zr-icon-btn", onClick: () => setShowManifestModal(false) }, "关闭")
              ),
              h("pre", {
                style: {
                  margin: 0, padding: "10px", overflow: "auto", maxHeight: "480px",
                  fontFamily: "var(--dsw-font-mono)", fontSize: "11px", lineHeight: 1.5,
                  background: "var(--dsw-alias-bg-base)", borderRadius: "8px",
                  border: "1px solid var(--dsw-alias-border-l1)"
                }
              }, manifestText)
            )
          ) : null
        )
      )
    );
  }

  return { injectStyles, HeaderTrigger, SessionProgressDock, WorkbenchOverlay, setUi, setHostBridge, uiState };
}
