#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
zResearch Workflow Deterministic Engine (ZR-WF-001 v1.4)
Zero external dependencies; compatible with Python 3.6+.

Core capabilities:
- Strict read-only pre-flight checklist with 6 core settings & 3-tier stage priorities (CORE / SUPPORT / SCAN)
- Weighted 3-wave attention & depth-gated deep-reading quotas (Q_k / D_k) with auto-inferred DEEP/SNIPPET
- Wave-level parallel subagent concurrency safety (configurable W_MAX, fcntl.flock + atomic JSON writes)
- Curated 466-URL multi-domain source directory matching (references/source_directory.json)
- Dual-mode routing: M1 (empty workspace) vs M2 (non-empty workspace)
- RCS-scored verbatim evidence store (D1), line-bounds-verified local profiling (D2, batch-capable),
  bidirectional cross-identification (X1, batch-capable + ready-to-paste tables), privacy guard (P0)
- Automated verification gate (V1) & fixed 3-file delivery package in outputs/:
  1) README.md     (run summary, priority/quota table, verification scorecard, human checklist)
  2) report.md     (unified Markdown: Part I Research [+ Part II Advisory if M2] + O3 Appendix)
  3) report.html   (unified monochrome engineering spec-sheet HTML rendered from report.md)
"""

import argparse
import contextlib
import datetime
import json
import os
import re
import sys
import tempfile

sys.dont_write_bytecode = True
_SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if _SCRIPT_DIR not in sys.path:
    sys.path.insert(0, _SCRIPT_DIR)

import grounding_core as gc

try:
    import fcntl
except ImportError:
    fcntl = None

VERSION = "1.4.1"

DEFAULT_MAX_LOOPS = 2          # N1
DEFAULT_COV_THRESHOLD = 0.65   # theta_cov
DEFAULT_DEEP_UTIL_THRESHOLD = 0.80  # D_UTIL: min fraction of DEEP cards cited in Part I
DEFAULT_MAX_LOCAL_FILES = 120  # F1
DEFAULT_MAX_FILE_BYTES = 102400
DEFAULT_MIN_RCS = 5.0
DEFAULT_MAX_CONCURRENT_WORKERS = 4  # W_MAX

CRITIC_MIN_TARGETS = 2
CRITIC_MIN_FOLLOWUP_CARDS = 3
XDOM_MIN_CARDS = 2
CRITIQUE_TYPES = ("CONTRADICTION", "FALSIFICATION", "BLIND_SPOT", "M2_MIGRATION")
CRITIQUE_VERDICTS = ("OPEN", "CONFIRMED", "REVISED", "REFUTED")

APPENDIX_MARKER = "<!-- ZR-APPENDIX-START -->"
TIER_ORDER = {"CORE": 0, "SUPPORT": 1, "SCAN": 2}

# Dynamic per-stage evidence quota based on (depth, weight_tier)
QUOTA_MATRIX = {
    "quick":    {"CORE": 4,  "SUPPORT": 2, "SCAN": 1},
    "standard": {"CORE": 8,  "SUPPORT": 3, "SCAN": 1},
    "deep":     {"CORE": 12, "SUPPORT": 5, "SCAN": 2}
}

# Dynamic per-stage deep-read (full-text / source inspection) quota based on (depth, weight_tier)
DEEP_READ_MATRIX = {
    "quick":    {"CORE": 1, "SUPPORT": 0, "SCAN": 0},
    "standard": {"CORE": 4, "SUPPORT": 1, "SCAN": 0},
    "deep":     {"CORE": 6, "SUPPORT": 2, "SCAN": 0}
}

DEPTH_MIN_BLOCKS = {
    "quick": 10,
    "standard": 20,
    "deep": 30
}

DEPTH_MIN_TABLES = {
    "quick": 0,
    "standard": 1,
    "deep": 2
}

# Built-in domain weight profiles (1=SCAN, 2=SUPPORT, 3=CORE)
WEIGHT_PROFILES = {
    "algorithm_model": {
        "label": "算法与模型研究 (Algorithm / Model)",
        "keywords": ["模型", "算法", "神经网络", "大模型", "llm", "transformer", "agent", "rl", "reinforcement", "diffusion", "vlm", "training", "inference", "optimization", "architecture", "benchmark", "sota", "quantization", "rag"],
        "weights": {"S1": 2, "S2": 3, "S3": 3, "S4": 1, "S5": 1, "S6": 3, "S7": 1, "S8": 1, "S9": 2, "S*": 2}
    },
    "engineering_system": {
        "label": "工程架构与系统落地 (Engineering / System)",
        "keywords": ["系统", "工程", "框架", "部署", "架构", "数据库", "编译器", "引擎", "平台", "工具链", "运维", "开源", "kubernetes", "runtime", "sdk", "cli", "infra", "performance", "latency"],
        "weights": {"S1": 2, "S2": 1, "S3": 3, "S4": 2, "S5": 1, "S6": 2, "S7": 3, "S8": 1, "S9": 3, "S*": 2}
    },
    "standard_industry": {
        "label": "标准协议、产业与合规驱动 (Standards / Industry / IP)",
        "keywords": ["标准", "协议", "专利", "频谱", "合规", "法规", "监管", "白皮书", "通信", "芯片", "硬件", "3gpp", "ieee", "itu", "ietf", "rfc", "patent", "sep", "regulation", "policy", "chip", "semiconductor"],
        "weights": {"S1": 3, "S2": 2, "S3": 1, "S4": 3, "S5": 3, "S6": 1, "S7": 2, "S8": 2, "S9": 1, "S*": 2}
    },
    "product_market": {
        "label": "产品竞品与商业化调研 (Product / Market)",
        "keywords": ["产品", "竞品", "商业", "市场", "定价", "方案选型", "客户", "生态", "saas", "pricing", "competitor", "datasheet", "market", "go-to-market"],
        "weights": {"S1": 3, "S2": 1, "S3": 2, "S4": 1, "S5": 2, "S6": 2, "S7": 3, "S8": 2, "S9": 2, "S*": 2}
    },
    "balanced": {
        "label": "通用均衡配置 (Balanced Default)",
        "keywords": [],
        "weights": {"S1": 2, "S2": 2, "S3": 2, "S4": 2, "S5": 2, "S6": 1, "S7": 1, "S8": 1, "S9": 1, "S*": 2}
    }
}

IGNORED_DIRS = set([
    ".git", ".hg", ".svn", "node_modules", "__pycache__", ".venv", "venv",
    "env", "dist", "build", "target", ".zresearch", ".idea", ".vscode",
    ".pytest_cache", ".mypy_cache"
])

IGNORED_EMPTY_FILES = set([
    ".gitkeep", ".keep", ".ds_store", "thumbs.db", "desktop.ini"
])

STAGE_REGISTRY = {
    "S1": {
        "name": "新闻与产业动态 (News & Industry Signals)",
        "channels": "权威科技媒体、厂商官方发布、融资/并购动态、行业峰会新闻",
        "authority_rubric": "一手厂商/权威媒体(8-10) > 专业行业媒体(5-7) > 转载/营销软文(1-4, 应过滤)",
        "anchor_hint": "提取关键术语、标杆厂商/研究机构、最新产品代号与时间线节点 (A1)",
        "deep_read_guide": "打开一手新闻或官方公告全文（勿止于搜索摘要），提取真实发布参数/商业数据、路线图时间节点与披露的前提限制。"
    },
    "S2": {
        "name": "学术论文与综述 (Academic Papers & Preprints)",
        "channels": "arXiv、IEEE Xplore、ACM DL、Nature/Science、Semantic Scholar",
        "authority_rubric": "顶会/顶刊或高引综述(8-10) > 同行评审期刊/会议(6-8) > 较新预印本(4-6, 需核实)",
        "anchor_hint": "提取主流算法/架构名称、代表性锚点论文、附带的开源代码链接 (A2)",
        "deep_read_guide": "打开论文正文（优先 arXiv HTML/PDF 关键章节，禁止只看 Abstract），挖出：①核心方法/架构机制、②实验表格/消融定量对比、③原文自述 Limitations 与失效边界。"
    },
    "S3": {
        "name": "开源与工程项目 (OSS & Engineering Repos)",
        "channels": "GitHub、Hugging Face、ModelScope、Gitee、官方文档",
        "authority_rubric": "活跃维护+高Star+清晰开源协议(8-10) > 论文官方复现仓库(6-8) > 久未维护/无文档(1-4)",
        "anchor_hint": "提取主流框架/参考实现、依赖技术栈、开源协议限制与可复用模块 (A3)",
        "deep_read_guide": "打开真实仓库 README、核心目录/依赖配置与近期 Release/Issues，挖出：①真实架构与技术栈、②硬件/算力依赖与开源协议、③已知工程限制与活跃度。"
    },
    "S4": {
        "name": "技术标准与白皮书 (Standards & Technical Specs)",
        "channels": "ISO/IEC、国标平台、IETF/RFC、IEEE、SAE、HL7、行业白皮书",
        "authority_rubric": "正式冻结标准(9-10) > 标准组织工作组草案/白皮书(7-8) > 单厂商倡议(4-6)",
        "anchor_hint": "提取标准编号、关键接口/指标约束与演进路标 (A4)",
        "deep_read_guide": "打开标准目录/条款正文或白皮书核心章节，挖出：①标准号与冻结/生效状态、②强制性指标或接口约束、③合规落地前提。"
    },
    "S5": {
        "name": "专利与知识产权 (Patents & IP Landscape)",
        "channels": "Google Patents、USPTO、EPO、CNIPA、专利检索分析报告",
        "authority_rubric": "已授权核心同族专利(8-10) > 公开实审申请(6-8) > 泛化外围专利(3-5)",
        "anchor_hint": "提取核心权属人、关键权利要求保护范围、技术壁垒与规避设计方向 (A5)",
        "deep_read_guide": "打开专利详情页（勿只看标题），挖出：①独立权利要求 (Claim 1) 核心保护边界、②法律状态与同族覆盖、③规避设计切入点。"
    },
    "S6": {
        "name": "基准评测与数据集 (Benchmarks & Datasets)",
        "channels": "PapersWithCode、Hugging Face Datasets、权威评测榜单与测试规范",
        "authority_rubric": "社区公认基准+可复现协议(8-10) > 领域专用数据集(6-8) > 私有/小规模自测(3-5)",
        "anchor_hint": "提取核心评测指标、公开数据集名称与协议、当前 SOTA 基线数值 (A6)",
        "deep_read_guide": "打开榜单页或 Dataset Card 正文，挖出：①评测协议/样本规模/数据授权、②当前 SOTA 具体数值与测试条件、③已知数据偏差或污染风险。"
    },
    "S7": {
        "name": "产品竞品与规格书 (Products & Datasheets)",
        "channels": "竞品官方文档、芯片/硬件 Datasheet、API 规格与商业落地案例",
        "authority_rubric": "官方规格书/第三方实测(8-10) > 公开客户案例(6-7) > 宣传稿(2-4)",
        "anchor_hint": "提取竞品核心性能参数、功耗/算力/成本边界与商业化成熟度 (A7)",
        "deep_read_guide": "打开官方 Datasheet / API 文档 / 定价页，挖出：①标称性能/吞吐/功耗/价格具体数字、②部署依赖与 SLA 约束、③与替代方案的硬指标边界。"
    },
    "S8": {
        "name": "政策法规与安全合规 (Policy, Regulation & Safety)",
        "channels": "监管机构法规、安全与数据合规标准、行业准入指南",
        "authority_rubric": "已生效法律法规/国家标准(9-10) > 征求意见稿/行业指南(6-8) > 评论解读(3-5)",
        "anchor_hint": "提取强制准入红线、合规与安全约束及潜在政策风险 (A8)",
        "deep_read_guide": "打开法规/指南原文条款，挖出：①生效日期与适用辖区、②强制合规红线与量化门槛、③豁免条件或违规成本。"
    },
    "S9": {
        "name": "专家社区与踩坑实录 (Expert Forums & Postmortems)",
        "channels": "一线工程师博客、GitHub Issues/Discussions、Hacker News、专业论坛",
        "authority_rubric": "带复现代码/实测数据的深度复盘(8-10) > 一线开发者经验(6-7) > 情绪化讨论(1-3)",
        "anchor_hint": "提取论文未提及的工程瓶颈、复现踩坑点与实战调优经验 (A9)",
        "deep_read_guide": "打开完整技术复盘或 Issue 讨论串，挖出：①踩坑根因与触发条件、②复现环境与实测性能变化、③已验证的规避或修复方案。"
    },
    "S*": {
        "name": "自定义扩展槽位 (Custom Track Slot)",
        "channels": "用户在 Brief 中指定的垂直站点、会议或内部知识库",
        "authority_rubric": "依据用户定义信源权重评估 (1-10)",
        "anchor_hint": "提取领域专属实体与自定义参考锚点 (A*)",
        "deep_read_guide": "打开自定义信源原始全文，提取核心机制、定量数据与适用边界。"
    }
}

STAGE_ORDER = ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S*"]


def utc_now():
    return datetime.datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")


def read_text(path):
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        return f.read()


def write_text(path, content):
    abs_path = os.path.abspath(path)
    parent = os.path.dirname(abs_path)
    if parent and not os.path.exists(parent):
        os.makedirs(parent)
    fd, tmp_path = tempfile.mkstemp(prefix=".tmp_zr_", dir=parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(content)
            f.flush()
        os.replace(tmp_path, abs_path)
    except Exception:
        try:
            if os.path.exists(tmp_path):
                os.unlink(tmp_path)
        except Exception:
            pass
        raise


@contextlib.contextmanager
def run_dir_lock(run_dir, exclusive=True):
    """Cross-process advisory file lock for safe parallel subagent access to run_dir."""
    if not fcntl or not run_dir or not os.path.isdir(run_dir):
        yield
        return
    lock_path = os.path.join(os.path.abspath(run_dir), ".zr_engine.lock")
    lf = open(lock_path, "a+")
    try:
        fcntl.flock(lf.fileno(), fcntl.LOCK_EX if exclusive else fcntl.LOCK_SH)
        yield
    finally:
        try:
            fcntl.flock(lf.fileno(), fcntl.LOCK_UN)
        finally:
            lf.close()


def read_json(path):
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def write_json(path, data):
    write_text(path, json.dumps(data, ensure_ascii=False, indent=2) + "\n")


def append_trace(run_dir, event_type, payload):
    trace_path = os.path.join(run_dir, "trace.jsonl")
    record = {
        "ts": utc_now(),
        "event": event_type,
        "data": payload
    }
    with open(trace_path, "a", encoding="utf-8") as f:
        f.write(json.dumps(record, ensure_ascii=False) + "\n")


def get_skill_root():
    return os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def weight_to_tier(w):
    if w >= 3:
        return "CORE"
    if w == 2:
        return "SUPPORT"
    return "SCAN"


def default_objective_for(topic):
    if topic:
        return "全面梳理「{}」最新进展与技术路线；若工作目录非空，结合本地资产输出演进建议。".format(topic)
    return "（选填：全面梳理该领域最新进展与重点问题；若工作目录非空，结合本地资产输出演进建议）"


def _kw_in_context(kw, ctx):
    """Match pure-ASCII keywords on token boundaries to prevent false hits (e.g. 'rl' in 'world', 'rag' in 'storage')."""
    if re.match(r"^[a-z0-9_\-\s]+$", kw):
        return bool(re.search(r"(?<![a-z0-9])" + re.escape(kw) + r"(?![a-z0-9])", ctx))
    return kw in ctx


def infer_weight_profile(topic, objective=""):
    """Auto-select a sensible weight profile based on topic and user-supplied objective keywords."""
    ctx = ((topic or "") + " " + (objective or "")).lower()
    # Strip generic Chinese research-adverb phrases so '系统梳理/系统性调研' does not hijack engineering_system
    ctx = re.sub(r"系统(?:性地?|梳理|调研|总结|分析|综述)", " ", ctx)
    best_name = "balanced"
    best_hits = 0
    for pname in ("algorithm_model", "engineering_system", "standard_industry", "product_market"):
        kws = WEIGHT_PROFILES[pname]["keywords"]
        hits = sum(1 for kw in kws if _kw_in_context(kw, ctx))
        if hits > best_hits:
            best_hits = hits
            best_name = pname
    return best_name


def parse_weights_override(raw_str):
    """Parse strings like 'S2:CORE,S3:CORE,S5:SCAN' or 'S2=3,S5=1' into 3-tier weights (1..3)."""
    overrides = {}
    if not raw_str:
        return overrides
    tier_map = {"CORE": 3, "HIGH": 3, "SUPPORT": 2, "SUPP": 2, "MED": 2, "MEDIUM": 2, "SCAN": 1, "LOW": 1}
    for part in re.split(r"[,;，；\s]+", raw_str.strip()):
        if not part:
            continue
        m = re.match(r"^(S\d+|S\*)\s*[:=]\s*([A-Za-z0-9]+)$", part.strip(), re.I)
        if not m:
            continue
        code = m.group(1).upper()
        val_s = m.group(2).upper()
        if code not in STAGE_REGISTRY:
            continue
        if val_s in tier_map:
            overrides[code] = tier_map[val_s]
        elif val_s.isdigit():
            v = int(val_s)
            overrides[code] = max(1, min(3, v))
    return overrides


def resolve_stage_weights(active_stages, profile_name="auto", topic="", objective="", brief_weights=None, cli_override=""):
    """Compute final per-stage 3-tier weights (3=CORE, 2=SUPPORT, 1=SCAN), shares, and quotas."""
    if not profile_name or profile_name == "auto":
        profile_name = infer_weight_profile(topic, objective)
    if profile_name not in WEIGHT_PROFILES:
        profile_name = "balanced"

    base_map = WEIGHT_PROFILES[profile_name]["weights"]
    final_weights = {}
    for st in active_stages:
        final_weights[st] = int(base_map.get(st, 2))

    if brief_weights:
        for st, val in brief_weights.items():
            if st in final_weights:
                final_weights[st] = max(1, min(3, int(val)))

    for st, val in parse_weights_override(cli_override).items():
        if st in final_weights:
            final_weights[st] = val

    total_w = float(sum(final_weights.values())) or 1.0
    details = {}
    for st in active_stages:
        w = final_weights[st]
        tier = weight_to_tier(w)
        details[st] = {
            "weight": w,
            "tier": tier,
            "share": round(float(w) / total_w, 4)
        }
    return profile_name, details


def get_stage_quota(depth, tier):
    d = str(depth or "standard").lower()
    row = QUOTA_MATRIX.get(d, QUOTA_MATRIX["standard"])
    return int(row.get(tier, 2))


def get_stage_deep_quota(depth, tier):
    d = str(depth or "standard").lower()
    row = DEEP_READ_MATRIX.get(d, DEEP_READ_MATRIX["standard"])
    return min(int(row.get(tier, 0)), get_stage_quota(d, tier))


def compute_execution_order(active_stages, stage_weights):
    """Order stages into 3 attention waves: Wave 1 CORE -> Wave 2 SUPPORT -> Wave 3 SCAN."""
    return sorted(
        active_stages,
        key=lambda st: (
            TIER_ORDER.get(stage_weights.get(st, {}).get("tier", "SUPPORT"), 1),
            -int(stage_weights.get(st, {}).get("weight", 2)),
            STAGE_ORDER.index(st)
        )
    )


def strip_inline_comment(val):
    in_single = False
    in_double = False
    for idx, ch in enumerate(val):
        if ch == "'" and not in_double:
            in_single = not in_single
        elif ch == '"' and not in_single:
            in_double = not in_double
        elif ch == "#" and not in_single and not in_double:
            if idx == 0 or val[idx - 1].isspace():
                return val[:idx].strip()
    return val.strip()


def parse_yaml_scalar(raw):
    val = strip_inline_comment(raw).strip()
    if not val:
        return ""
    if val.startswith("[") and val.endswith("]"):
        inner = val[1:-1].strip()
        if not inner:
            return []
        items = []
        for part in inner.split(","):
            p = part.strip().strip('"').strip("'")
            if p:
                items.append(p)
        return items
    if (val.startswith('"') and val.endswith('"')) or (val.startswith("'") and val.endswith("'")):
        return val[1:-1]
    if val.lower() in ("true", "false"):
        return val.lower() == "true"
    if re.match(r"^-?\d+$", val):
        return int(val)
    return val


def parse_brief(brief_path):
    """Parse research.brief.md including optional per-stage weights (e.g., [w=3] or (CORE))."""
    text = read_text(brief_path)
    meta = {}
    body = text

    fm_match = re.match(r"^---\s*\n(.*?)\n---\s*\n(.*)$", text, re.S)
    if fm_match:
        fm_block = fm_match.group(1)
        body = fm_match.group(2)
        for line in fm_block.splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith("#"):
                continue
            if ":" in stripped:
                key, val = stripped.split(":", 1)
                meta[key.strip().lower()] = parse_yaml_scalar(val)

    body_clean = re.sub(r"<!--.*?-->", "", body, flags=re.S)
    sections = {}
    current_title = "_intro"
    sections[current_title] = []
    for line in body_clean.splitlines():
        h2 = re.match(r"^##\s+(.+?)\s*$", line)
        if h2:
            current_title = h2.group(1).strip()
            sections[current_title] = []
        else:
            sections[current_title].append(line)

    def find_section(keywords):
        for title, lines in sections.items():
            tl = title.lower()
            for kw in keywords:
                if kw in tl:
                    return "\n".join(lines).strip()
        return ""

    objective = find_section(["核心目标", "objective", "goal"])
    tracks_text = find_section(["搜索来源", "递进搜索来源", "tracks", "sources"])
    focus_text = find_section(["重点关注问题", "focus", "questions"])
    exclusions_text = find_section(["边界与排除", "exclusion", "constraints", "boundaries"])

    checkbox_source = tracks_text if tracks_text else body_clean
    active_stages = []
    brief_weights = {}
    custom_track_desc = ""
    tier_lookup = {"CORE": 3, "HIGH": 3, "SUPPORT": 2, "SUPP": 2, "MED": 2, "SCAN": 1, "LOW": 1}

    for line in checkbox_source.splitlines():
        m = re.match(r"^\s*[-*]\s*\[([ xX])\]\s*`?(S\d+|S\*)`?\b(.*)$", line)
        if m:
            checked = m.group(1).lower() == "x"
            code = m.group(2).upper()
            desc = m.group(3).strip()
            if checked and code in STAGE_REGISTRY:
                if code not in active_stages:
                    active_stages.append(code)
                if code == "S*":
                    custom_track_desc = desc
                wm = re.search(r"w\s*[:=]\s*(\d)", desc, re.I)
                if wm:
                    brief_weights[code] = max(1, min(3, int(wm.group(1))))
                else:
                    tm = re.search(r"\b(CORE|SUPPORT|SUPP|SCAN|HIGH|MED|LOW)\b", desc, re.I)
                    if tm:
                        brief_weights[code] = tier_lookup[tm.group(1).upper()]

    active_stages = [s for s in STAGE_ORDER if s in active_stages]

    # Backward compat: fold any legacy Section 3 focus questions into objective
    focus_questions = []
    for line in focus_text.splitlines():
        q = re.sub(r"^\s*(\d+[.)]|[-*])\s*", "", line).strip()
        if q:
            focus_questions.append(q)
    if focus_questions:
        fq_block = "重点关注：" + "；".join(focus_questions)
        objective = (objective + "\n" + fq_block).strip() if objective else fq_block

    exclusions = []
    for line in exclusions_text.splitlines():
        e = re.sub(r"^\s*[-*]\s*", "", line).strip()
        if e:
            exclusions.append(e)

    errors = []
    if not meta.get("topic"):
        errors.append("Missing required Frontmatter field: 'topic'")
    objective_is_default = False
    if not objective and meta.get("topic"):
        objective = default_objective_for(meta["topic"])
        objective_is_default = True
    if not active_stages:
        errors.append("At least one source track (S1..S9 or S*) must be checked with [x]")

    if not meta.get("id"):
        meta["id"] = "ZR-" + datetime.datetime.utcnow().strftime("%Y%m%d-%H%M%S")
    if not meta.get("depth"):
        meta["depth"] = "standard"

    return {
        "meta": meta,
        "objective": objective,
        "objective_is_default": objective_is_default,
        "active_stages": active_stages,
        "brief_weights": brief_weights,
        "custom_track_desc": custom_track_desc,
        "exclusions": exclusions,
        "errors": errors
    }


def classify_file(rel_path):
    ext = os.path.splitext(rel_path)[1].lower()
    if ext in (".py", ".c", ".cpp", ".cc", ".h", ".hpp", ".rs", ".go", ".java", ".js", ".ts", ".m", ".sh", ".cu"):
        return "code"
    if ext in (".md", ".txt", ".rst", ".tex", ".doc", ".docx", ".pdf"):
        return "doc"
    if ext in (".yaml", ".yml", ".json", ".toml", ".ini", ".cfg", ".conf", ".env"):
        return "config"
    if ext in (".pt", ".pth", ".onnx", ".safetensors", ".bin", ".h5", ".ckpt", ".tflite"):
        return "model"
    if ext in (".csv", ".tsv", ".parquet", ".npy", ".npz", ".mat"):
        return "data"
    return "other"


def is_probably_text(path):
    try:
        with open(path, "rb") as f:
            chunk = f.read(2048)
        return b"\x00" not in chunk
    except Exception:
        return False


def scan_workspace(workspace_dir, brief_abs_path=None, max_files=DEFAULT_MAX_LOCAL_FILES, create_if_missing=False):
    ws_abs = os.path.abspath(workspace_dir)
    existed = os.path.exists(ws_abs)
    if not existed:
        if create_if_missing:
            os.makedirs(ws_abs)
            existed = True
        else:
            return {
                "workspace_dir": ws_abs,
                "exists": False,
                "mode": "M1",
                "file_count": 0,
                "truncated": False,
                "max_files_limit": max_files,
                "files": [],
                "privacy_watch_tokens": []
            }

    files = []
    truncated = False
    sensitive_tokens = set()

    for root, dirs, filenames in os.walk(ws_abs):
        dirs[:] = sorted([d for d in dirs if d not in IGNORED_DIRS and not d.startswith(".zresearch")])
        for fname in sorted(filenames):
            if fname.lower() in IGNORED_EMPTY_FILES:
                continue
            full_path = os.path.abspath(os.path.join(root, fname))
            if brief_abs_path and full_path == os.path.abspath(brief_abs_path):
                continue
            rel_path = os.path.relpath(full_path, ws_abs).replace("\\", "/")
            if rel_path.startswith(".zresearch/"):
                continue

            if len(files) >= max_files:
                truncated = True
                break

            try:
                size = os.path.getsize(full_path)
            except OSError:
                size = 0

            cat = classify_file(rel_path)
            is_text = is_probably_text(full_path) and size <= DEFAULT_MAX_FILE_BYTES * 5
            line_count = 0
            if is_text:
                try:
                    with open(full_path, "r", encoding="utf-8", errors="replace") as f:
                        line_count = sum(1 for _ in f)
                except Exception:
                    line_count = 0

            files.append({
                "path": rel_path,
                "category": cat,
                "bytes": size,
                "lines": line_count,
                "is_text": is_text
            })

            stem = os.path.splitext(fname)[0]
            if len(stem) >= 6 and stem.lower() not in ("readme", "license", "makefile", "config", "architecture", "design", "index"):
                sensitive_tokens.add(stem)

        if truncated:
            break

    mode = "M1" if len(files) == 0 else "M2"
    all_watch_tokens = gc.extract_content_privacy_tokens(ws_abs, files, existing_tokens=sensitive_tokens)
    return {
        "workspace_dir": ws_abs,
        "exists": existed,
        "mode": mode,
        "file_count": len(files),
        "truncated": truncated,
        "max_files_limit": max_files,
        "files": files,
        "privacy_watch_tokens": all_watch_tokens
    }


def extract_seed_anchors(parsed_brief):
    anchors = []
    topic = parsed_brief["meta"].get("topic", "")
    if topic:
        anchors.append(topic)
    combined = topic + " " + parsed_brief.get("objective", "") + " " + " ".join(parsed_brief.get("focus_questions", []))
    for tok in re.findall(r"\b[A-Z0-9][A-Za-z0-9\-\./]{1,18}\b", combined):
        if tok not in anchors and len(tok) >= 2 and not tok.isdigit():
            anchors.append(tok)
    return anchors[:15]


def load_source_directory():
    path = os.path.join(get_skill_root(), "references", "source_directory.json")
    if os.path.isfile(path):
        try:
            return read_json(path)
        except Exception:
            return {}
    return {}


def rank_sources_for_topic(stage, topic, anchors, limit=12, languages=None):
    sd = load_source_directory()
    track = sd.get("tracks", {}).get(stage, {})
    sources = track.get("sources", [])
    if not sources:
        return [], "", 0

    ctx = (topic + " " + " ".join(anchors or [])).lower()
    domain_specs = {
        "ai": {
            "kws": ["ai", "llm", "agent", "transformer", "model", "ml", "dl", "neural", "rag", "diffusion", "vlm", "embedding", "大模型", "智能体", "深度学习", "算法", "量化", "人工智能"],
            "tags": set(["ai", "llm", "ml", "agent", "nlp", "vision", "multimodal", "rag", "eval", "weights"])
        },
        "systems": {
            "kws": ["system", "cloud", "k8s", "kubernetes", "database", "compiler", "distributed", "linux", "kernel", "runtime", "web", "backend", "infra", "devops", "系统", "架构", "数据库", "云原生", "编译器", "分布式", "后端"],
            "tags": set(["systems", "cloud", "k8s", "database", "distributed", "linux", "kernel", "web", "compiler", "infra", "software", "devtools", "observability"])
        },
        "hardware": {
            "kws": ["chip", "gpu", "cpu", "fpga", "asic", "semiconductor", "eda", "riscv", "embedded", "mcu", "sensor", "analog", "optics", "芯片", "半导体", "硬件", "嵌入式", "传感器", "光刻"],
            "tags": set(["hardware", "semiconductor", "chip", "gpu", "cpu", "fpga", "eda", "embedded", "mcu", "riscv", "analog", "optics", "datasheet", "memory", "interconnect"])
        },
        "bio": {
            "kws": ["bio", "protein", "gene", "genomics", "clinical", "medical", "pharma", "drug", "healthcare", "生物", "医药", "临床", "基因", "蛋白", "医疗", "制药"],
            "tags": set(["bio", "medical", "pharma", "clinical", "genomics", "protein", "healthcare", "life-science"])
        },
        "energy_materials": {
            "kws": ["energy", "battery", "solar", "grid", "climate", "material", "chemistry", "catalyst", "physics", "能源", "电池", "光伏", "材料", "化学", "储能", "催化"],
            "tags": set(["energy_materials", "energy", "materials", "battery", "chemistry", "climate", "grid", "physics", "geospatial"])
        },
        "auto_robotics": {
            "kws": ["robot", "robotics", "autonomous", "vehicle", "ev", "uav", "drone", "lidar", "aerospace", "机器人", "具身", "自动驾驶", "汽车", "无人机", "航空"],
            "tags": set(["auto_robotics", "robotics", "autonomous", "ev", "aerospace", "lidar", "industrial"])
        },
        "finance_biz": {
            "kws": ["finance", "fintech", "market", "saas", "pricing", "payment", "economics", "startup", "enterprise", "金融", "商业", "市场", "竞品", "定价", "企业", "投资"],
            "tags": set(["finance_biz", "finance", "fintech", "market", "saas", "pricing", "payment", "economics", "startup", "enterprise", "vc", "trade"])
        },
        "security": {
            "kws": ["security", "cyber", "crypto", "privacy", "vulnerability", "cve", "safety", "compliance", "regulation", "law", "policy", "安全", "隐私", "合规", "加密", "漏洞", "法规", "监管"],
            "tags": set(["security", "cyber", "crypto", "privacy", "vulnerability", "safety", "compliance", "law", "policy", "legal", "audit"])
        },
        "telecom": {
            "kws": ["telecom", "wireless", "network", "spectrum", "ran", "ethernet", "optical", "通信", "网络", "频谱", "无线", "光通信"],
            "tags": set(["telecom", "wireless", "network", "spectrum", "mobile", "dsp", "protocol", "rfc"])
        },
        "cn": {
            "kws": ["中国", "国内", "中文", "国标", "cnipa", "工信部", "药监"],
            "tags": set(["cn"])
        }
    }

    generic_tags = set(["general", "all", "global"])
    matched_domains = set()
    for dname, spec in domain_specs.items():
        if any(kw in ctx for kw in spec["kws"]):
            matched_domains.add(dname)

    has_cjk = bool(re.search(r"[\u4e00-\u9fff]", topic or ""))
    langs = [str(x).lower() for x in (languages or ["zh", "en"])]
    soft_cn = has_cjk and ("zh" in langs) and ("cn" not in matched_domains)

    scored = []
    for idx, src in enumerate(sources):
        src_tags = set(t.lower() for t in src.get("tags", []))
        domain_hits = 0
        for dname in matched_domains:
            if src_tags.intersection(domain_specs[dname]["tags"]):
                domain_hits += 1
        cn_soft_bonus = 1 if (soft_cn and "cn" in src_tags) else 0
        generic_bonus = 1 if src_tags.intersection(generic_tags) else 0
        tier_bonus = 2 if src.get("tier") == "T1" else 0
        score = domain_hits * 6 + generic_bonus + tier_bonus + cn_soft_bonus
        scored.append((-score, idx, src))

    scored.sort(key=lambda x: (x[0], x[1]))
    top = [x[2] for x in scored[:limit]]
    return top, track.get("query_hint", ""), len(sources)


def build_brief_markdown(topic, objective, stages, stage_weights,
                         depth="standard", time_window="2024-2026", languages=None,
                         max_workers=DEFAULT_MAX_CONCURRENT_WORKERS,
                         exclusions=None, custom_source=""):
    if not languages:
        languages = ["zh", "en"]
    stage_set = set(stages)
    lang_str = ", ".join(['"{}"'.format(x) for x in languages])

    lines = [
        "---",
        'topic: "{}"'.format(topic.replace('"', '\\"')),
        "depth: {}".format(depth),
        "max_workers: {}".format(max(1, int(max_workers))),
        'time_window: "{}"'.format(time_window),
        "language: [{}]".format(lang_str),
        "---",
        "",
        "# 研究描述（Research Brief）",
        "",
        "## 1. 核心目标与重点问题（选填）",
        objective.strip(),
        "",
        "## 2. 搜索来源与优先级（CORE 核心深挖 | SUPPORT 辅助支撑 | SCAN 轻量扫描）"
    ]
    for code in STAGE_ORDER:
        mark = "x" if code in stage_set else " "
        w_info = stage_weights.get(code)
        w_tag = " [{}]".format(w_info["tier"]) if w_info else ""
        if code == "S*":
            extra = "：" + custom_source if custom_source else ""
            lines.append("- [{}] `{}` {}{}{}".format(mark, code, STAGE_REGISTRY[code]["name"], w_tag, extra))
        else:
            lines.append("- [{}] `{}` {}{}".format(mark, code, STAGE_REGISTRY[code]["name"], w_tag))

    if exclusions:
        lines.append("")
        lines.append("## 3. 边界与排除项（选填）")
        for e in exclusions:
            lines.append("- {}".format(e))

    return "\n".join(lines) + "\n"


# ─────────────────────────────────────────────────────────────────────────────
# CLI Command Handlers
# ─────────────────────────────────────────────────────────────────────────────

def cmd_preflight(args):
    """Strict read-only pre-flight inspection printing full confirmation checklist + 3-wave plan."""
    ws_abs = os.path.abspath(args.workspace)
    brief_abs = os.path.abspath(args.brief) if args.brief else None
    manifest = scan_workspace(ws_abs, brief_abs, max_files=args.max_files, create_if_missing=False)
    sd = load_source_directory()
    tracks_meta = sd.get("tracks", {})

    topic = args.topic or "（待用户填写/确认）"
    objective_is_default = not bool(args.objective)
    objective = args.objective or default_objective_for(args.topic)
    depth = args.depth or "standard"
    time_window = args.time_window or "2024-2026"
    languages = [x.strip() for x in re.split(r"[,;\s]+", args.language or "zh,en") if x.strip()]
    max_workers = args.max_workers if args.max_workers is not None else DEFAULT_MAX_CONCURRENT_WORKERS
    default_stages = ["S1", "S2", "S3", "S4", "S5"]
    if args.stages:
        parsed_st = [s.strip().upper() for s in re.split(r"[,;\s]+", args.stages) if s.strip()]
        default_stages = [s for s in STAGE_ORDER if s in parsed_st] or default_stages
    brief_weights = {}
    profile_arg = args.weight_profile or "auto"
    exclusions = []
    custom_desc = ""

    if brief_abs and os.path.isfile(brief_abs):
        parsed = parse_brief(brief_abs)
        if parsed["meta"].get("topic"):
            topic = parsed["meta"]["topic"]
        if parsed["objective"]:
            objective = parsed["objective"]
            objective_is_default = bool(parsed.get("objective_is_default", False))
        if parsed["meta"].get("depth"):
            depth = parsed["meta"]["depth"]
        if parsed["meta"].get("time_window"):
            time_window = parsed["meta"]["time_window"]
        if parsed["meta"].get("language"):
            lv = parsed["meta"]["language"]
            languages = lv if isinstance(lv, list) else [str(lv)]
        if args.max_workers is None and parsed["meta"].get("max_workers") is not None:
            try:
                max_workers = int(parsed["meta"]["max_workers"])
            except Exception:
                pass
        if parsed["meta"].get("weight_profile"):
            profile_arg = str(parsed["meta"]["weight_profile"])
        if parsed["active_stages"]:
            default_stages = parsed["active_stages"]
        brief_weights = parsed.get("brief_weights", {})
        if parsed["exclusions"]:
            exclusions = parsed["exclusions"]
        custom_desc = parsed.get("custom_track_desc", "")
    max_workers = max(1, int(max_workers))

    profile_name, stage_weights = resolve_stage_weights(
        default_stages, profile_name=profile_arg, topic=topic,
        objective="" if objective_is_default else objective,
        brief_weights=brief_weights, cli_override=args.weights or ""
    )
    exec_order = compute_execution_order(default_stages, stage_weights)
    active_set = set(default_stages)

    print("=== zResearch 调研启动前确认清单 (PRE-FLIGHT CHECKLIST · v{}) ===".format(VERSION))
    print("请完整展示以下清单给用户，待用户确认或修改核心项后再执行 `init`：\n")
    print("| 核心配置项 | 当前检测 / 建议值 |")
    print("| --- | --- |")
    print("| **1. 研究主题 (Topic)** | {} |".format(topic))
    print("| **2. 工作目录 (Workspace)** | `{}` |".format(ws_abs))
    if not manifest.get("exists", True):
        print("| **目录存在性警告** | **目录当前不存在**（未做任何写入！确认后将自动新建为空目录 `M1`；若已有项目请先检查路径拼写） |")
    if manifest["mode"] == "M1":
        print("| **自动识别模式 (W_MODE)** | `M1` 空目录探索 → 报告仅包含 Part I（领域调研）+ Part III 附录（跳过项目建议） |")
    else:
        preview = ", ".join([f["path"] for f in manifest["files"][:5]])
        if manifest["file_count"] > 5:
            preview += " 等共 {} 个文件".format(manifest["file_count"])
        print("| **自动识别模式 (W_MODE)** | `M2` 非空目录（{}）→ 统一报告包含 Part I + Part II（双向锚定演进建议）+ Part III 附录 |".format(preview))
    print("| **3. 核心目标与重点问题** | {} |".format(objective.replace("\n", " ")))
    depth_desc = {
        "quick": "快扫级（CORE 4收/1深读 · SUPPORT 2收/0深读 · SCAN 1收/0深读；无批判追查）",
        "standard": "标准级（CORE 8收/4深读 · SUPPORT 3收/1深读 · SCAN 1收/0深读；常规主力）",
        "deep": "深研级（CORE 12收/6深读 · SUPPORT 5收/2深读 · SCAN 2收/0深读；内置 1 轮 R1 批判性追查 + 可选 XDOM 跨领域启发）"
    }.get(depth, depth)
    cross_domain = (depth == "deep") and bool(getattr(args, "cross_domain", False))
    raw_xh = getattr(args, "cross_domain_hints", "") or ""
    xd_hints = [x.strip() for x in re.split(r"[,，;；]+", raw_xh) if x.strip()] if cross_domain else []
    print("| **4. 研究深度 (Depth)** | `{}` — {} |".format(depth, depth_desc))
    if depth == "deep":
        xdom_txt = "已开启（{}）".format(", ".join(xd_hints) if xd_hints else "由 AI 按核心瓶颈自动推断 2–3 个相邻领域") if cross_domain else "未开启（可加 `--cross-domain` 开启）"
        print("| **DEEP 专属增强 (Wave 4)** | 内置 `R1` 批判追查（补 3–6 卡 + 结论演化） · 跨领域启发 `XDOM`: {} |".format(xdom_txt))
    mw_desc = "单 Agent 顺序执行（已关闭并行子 Agent）" if max_workers == 1 else "单波次最多并行 {} 个子 Agent（超出自动分批，无子 Agent 宿主自动降级）".format(max_workers)
    print("| **5. 最大并发子 Agent (W_MAX)** | `{}` — {} |".format(max_workers, mw_desc))
    print("| **6. 3 波次执行顺序** | `{}`（自动推荐：`{}`） |".format(" → ".join(exec_order), WEIGHT_PROFILES[profile_name]["label"]))
    print("| **时间窗口 / 语种（选填）** | `{}` · `{}` |".format(time_window, ", ".join(languages)))
    print("| **固定交付产物 (3 Files)** | `outputs/report.html` + `outputs/report.md` + `outputs/README.md` |")
    print("")
    print("**搜索来源与优先级（支持勾选与三档调整 `CORE / SUPPORT / SCAN`）：**")
    print("| 勾选 | 阶段 | 优先级 | 占比 | 总配额 / 深读配额 | 执行波次 | 内置权威地址 |")
    print("| --- | --- | --- | --- | --- | --- | --- |")
    for code in STAGE_ORDER:
        checked = code in active_set
        cnt = len(tracks_meta.get(code, {}).get("sources", []))
        cnt_str = "{} 个".format(cnt) if cnt > 0 else "自定义"
        if checked:
            wi = stage_weights[code]
            quota = get_stage_quota(depth, wi["tier"])
            dq = get_stage_deep_quota(depth, wi["tier"])
            q_str = "≥{} 条（含 ≥{} 篇深读）".format(quota, dq) if dq > 0 else "≥{} 条（摘要级）".format(quota)
            wave_txt = "Wave 1 核心深挖" if wi["tier"] == "CORE" else ("Wave 2 辅助支撑" if wi["tier"] == "SUPPORT" else "Wave 3 轻量扫描")
            print("| `[x]` | `{}` {} | `{}` | {:.0%} | {} | {} | {} |".format(
                code, STAGE_REGISTRY[code]["name"].split(" (")[0], wi["tier"], wi["share"], q_str, wave_txt, cnt_str
            ))
        else:
            base_tier = weight_to_tier(WEIGHT_PROFILES[profile_name]["weights"].get(code, 1))
            print("| `[ ]` | `{}` {} | *(未选, 默认 {})* | - | - | 按需勾选 | {} |".format(
                code, STAGE_REGISTRY[code]["name"].split(" (")[0], base_tier, cnt_str
            ))

    if exclusions:
        print("\n**自定义排除项：**")
        for e in exclusions:
            print("- {}".format(e))
    print("\n> 回复「确认」即按此配置开跑；也可直接口头调整（如「加选 S6/S9，S2/S3/S6 设 CORE，其余 SCAN，深度 deep，最大并发 2」）。")


def cmd_init(args):
    ws_abs = os.path.abspath(args.workspace)
    brief_abs = None
    explicit_brief_file = False

    if args.brief:
        brief_abs = os.path.abspath(args.brief)
        explicit_brief_file = True
        if not os.path.isfile(brief_abs):
            print("[ERROR] Brief file not found: {}".format(brief_abs), file=sys.stderr)
            sys.exit(1)
        parsed = parse_brief(brief_abs)
    else:
        if not args.topic:
            print("[ERROR] Provide either --brief <path> OR --topic.", file=sys.stderr)
            sys.exit(1)
        stages = [s.strip().upper() for s in re.split(r"[,;\s]+", args.stages or "S1,S2,S3,S4,S5") if s.strip()]
        stages = [s for s in STAGE_ORDER if s in stages]
        langs = [x.strip() for x in re.split(r"[,;\s]+", args.language or "zh,en") if x.strip()]
        focus_qs = [x.strip() for x in (args.focus or "").split(";;") if x.strip()]
        objective_val = (args.objective or "").strip()
        objective_is_default = not bool(objective_val)
        if not objective_val:
            objective_val = default_objective_for(args.topic)
        if focus_qs:
            objective_val = objective_val + "\n重点关注：" + "；".join(focus_qs)
            objective_is_default = False
        excls = [x.strip() for x in (args.exclusions or "").split(";;") if x.strip()]
        tmp_id = args.run_id or ("ZR-" + datetime.datetime.utcnow().strftime("%Y%m%d-%H%M%S"))
        parsed = {
            "meta": {
                "id": tmp_id,
                "topic": args.topic,
                "depth": args.depth or "standard",
                "weight_profile": args.weight_profile or "auto",
                "time_window": args.time_window or "2024-2026",
                "language": langs,
                "max_loops": args.max_loops,
                "max_workers": args.max_workers if args.max_workers is not None else DEFAULT_MAX_CONCURRENT_WORKERS
            },
            "objective": objective_val,
            "objective_is_default": objective_is_default,
            "active_stages": stages,
            "brief_weights": {},
            "custom_track_desc": args.custom_source or "",
            "exclusions": excls,
            "errors": [] if stages else ["At least one valid stage (S1..S9 or S*) is required"]
        }

    if parsed["errors"]:
        print("[ERROR] Brief validation failed (P1):", file=sys.stderr)
        for err in parsed["errors"]:
            print("  - " + err, file=sys.stderr)
        sys.exit(1)

    depth = str(parsed["meta"].get("depth", "standard")).lower()
    is_deep_plus = (depth == "deep+")
    if is_deep_plus:
        depth = "deep"
    raw_mw = args.max_workers if args.max_workers is not None else parsed["meta"].get("max_workers", DEFAULT_MAX_CONCURRENT_WORKERS)
    try:
        max_workers = max(1, int(raw_mw))
    except Exception:
        max_workers = DEFAULT_MAX_CONCURRENT_WORKERS
    profile_arg = args.weight_profile if (args.weight_profile and args.weight_profile != "auto") else str(parsed["meta"].get("weight_profile", "auto"))
    profile_name, stage_weights = resolve_stage_weights(
        parsed["active_stages"],
        profile_name=profile_arg,
        topic=parsed["meta"]["topic"],
        objective="" if parsed.get("objective_is_default", False) else parsed["objective"],
        brief_weights=parsed.get("brief_weights", {}),
        cli_override=args.weights or ""
    )
    for st in parsed["active_stages"]:
        stage_weights[st]["quota"] = get_stage_quota(depth, stage_weights[st]["tier"])
        stage_weights[st]["deep_quota"] = get_stage_deep_quota(depth, stage_weights[st]["tier"])
    exec_order = compute_execution_order(parsed["active_stages"], stage_weights)

    manifest = scan_workspace(ws_abs, brief_abs, max_files=args.max_files, create_if_missing=True)
    run_id = re.sub(r"[^A-Za-z0-9_\-]", "_", str(parsed["meta"]["id"]))
    if args.out:
        run_dir = os.path.abspath(args.out)
    else:
        run_root = os.path.join(ws_abs, ".zresearch")
        os.makedirs(run_root, exist_ok=True)
        base_run_id = run_id
        run_dir = ""
        for attempt in range(1000):
            candidate_id = base_run_id if attempt == 0 else "{}-{}".format(base_run_id, attempt + 1)
            candidate_dir = os.path.join(run_root, "run_" + candidate_id)
            try:
                os.makedirs(candidate_dir)
            except FileExistsError:
                continue
            run_id = candidate_id
            run_dir = os.path.abspath(candidate_dir)
            break
        if not run_dir:
            print("[ERROR] Unable to allocate a unique zResearch run directory", file=sys.stderr)
            sys.exit(1)
    outputs_dir = os.path.join(run_dir, "outputs")
    if not os.path.exists(outputs_dir):
        os.makedirs(outputs_dir)

    stored_brief = os.path.join(run_dir, "research.brief.md")
    if explicit_brief_file and brief_abs:
        write_text(stored_brief, read_text(brief_abs))
    else:
        brief_md = build_brief_markdown(
            topic=parsed["meta"]["topic"],
            objective=parsed["objective"],
            stages=parsed["active_stages"],
            stage_weights=stage_weights,
            depth=depth,
            time_window=parsed["meta"].get("time_window", "2024-2026"),
            languages=parsed["meta"].get("language", ["zh", "en"]),
            max_workers=max_workers,
            exclusions=parsed["exclusions"],
            custom_source=parsed["custom_track_desc"]
        )
        write_text(stored_brief, brief_md)
        brief_abs = stored_brief

    seed_anchors = extract_seed_anchors(parsed)
    critic_enabled = (depth == "deep")
    cross_domain = (depth == "deep") and bool(is_deep_plus or getattr(args, "cross_domain", False) or parsed["meta"].get("cross_domain", False))
    raw_xh = getattr(args, "cross_domain_hints", "") or parsed["meta"].get("cross_domain_hints", "")
    if isinstance(raw_xh, list):
        xd_hints = [str(x).strip() for x in raw_xh if str(x).strip()] if cross_domain else []
    else:
        xd_hints = [x.strip() for x in re.split(r"[,，;；]+", str(raw_xh or "")) if x.strip()] if cross_domain else []
    state = {
        "spec_version": "ZR-WF-001",
        "engine_version": VERSION,
        "run_id": run_id,
        "created_at": utc_now(),
        "brief_path": stored_brief,
        "workspace_dir": ws_abs,
        "run_dir": run_dir,
        "outputs_dir": outputs_dir,
        "mode": manifest["mode"],
        "topic": parsed["meta"]["topic"],
        "depth": depth,
        "critic_enabled": critic_enabled,
        "cross_domain": cross_domain,
        "cross_domain_hints": xd_hints,
        "weight_profile": profile_name,
        "stage_weights": stage_weights,
        "time_window": parsed["meta"].get("time_window", ""),
        "language": parsed["meta"].get("language", ["zh", "en"]),
        "objective": parsed["objective"],
        "active_stages": parsed["active_stages"],
        "execution_order": exec_order,
        "custom_track_desc": parsed["custom_track_desc"],
        "exclusions": parsed["exclusions"],
        "max_loops": int(parsed["meta"].get("max_loops", args.max_loops)),
        "max_workers": max_workers,
        "cov_threshold": float(args.cov_threshold),
        "verify_iterations": 0,
        "last_verify": {},
        "stage_gaps": {},
        "status": "INITIALIZED"
    }

    write_json(os.path.join(run_dir, "state.json"), state)
    write_json(os.path.join(run_dir, "local_manifest.json"), manifest)
    write_json(os.path.join(run_dir, "anchors.json"), {
        "A0_seed": seed_anchors,
        "by_stage": {},
        "all_anchors": list(seed_anchors)
    })
    write_json(os.path.join(run_dir, "evidence_store.json"), [])
    write_json(os.path.join(run_dir, "local_profile.json"), [])
    write_json(os.path.join(run_dir, "cross_findings.json"), [])
    write_json(os.path.join(run_dir, "critique_log.json"), [])
    write_json(os.path.join(run_dir, "cross_domain_store.json"), [])
    append_trace(run_dir, "INIT", {
        "mode": manifest["mode"],
        "file_count": manifest["file_count"],
        "active_stages": parsed["active_stages"],
        "execution_order": exec_order,
        "weight_profile": profile_name,
        "stage_weights": stage_weights,
        "seed_anchors": seed_anchors
    })

    print("=== zResearch Workflow Initialized (ZR-WF-001 v{}) ===".format(VERSION))
    print("RUN_DIR        : {}".format(run_dir))
    print("TOPIC          : {}".format(state["topic"]))
    print("W_MODE         : {} ({})".format(
        manifest["mode"],
        "EMPTY WORKSPACE -> Unified Report (Part I + Part III Appendix)" if manifest["mode"] == "M1"
        else "NON-EMPTY WORKSPACE ({} files) -> Unified Report (Part I + Part II + Part III Appendix)".format(manifest["file_count"])
    ))
    print("DEPTH / PROFILE: {} | {} ({})".format(depth, profile_name, WEIGHT_PROFILES[profile_name]["label"]))
    print("3-WAVE ORDER   : {} (Wave 1 CORE -> Wave 2 SUPPORT -> Wave 3 SCAN)".format(" -> ".join(exec_order)))
    w1 = [st for st in exec_order if stage_weights[st]["tier"] == "CORE"]
    w2 = [st for st in exec_order if stage_weights[st]["tier"] == "SUPPORT"]
    w3 = [st for st in exec_order if stage_weights[st]["tier"] == "SCAN"]
    print("SUBAGENT PLAN  : (W_MAX = {}, configurable via --max-workers or brief max_workers)".format(max_workers))
    if max_workers == 1:
        print("  - [SINGLE-AGENT] W_MAX=1 configured -> run Wave 1 -> 2 -> 3 sequentially in main agent.")
    elif depth == "quick":
        print("  - [QUICK] Single-agent sequential pass recommended (Wave 1 -> 2 -> 3).")
    else:
        w1_extra = " + 1 read-only D2 local-profiler worker" if manifest["mode"] == "M2" else ""
        w1_slots = len(w1) + (1 if manifest["mode"] == "M2" else 0)
        w1_batch_note = " [split into batches of <= {}]".format(max_workers) if w1_slots > max_workers else ""
        print("  - Wave 1 (Parallel) : 1 worker per CORE track [{}]{}{}".format(", ".join(w1) or "-", w1_extra, w1_batch_note))
        w2_mode = "1 worker per SUPPORT track (<= {} concurrent)".format(max_workers) if depth == "deep" else "1 shared SUPPORT worker"
        print("  - Wave 2 (After W1) : {} [{}] (consumes synced A_k anchors)".format(w2_mode, ", ".join(w2) or "-"))
        print("  - Wave 3 (Light)    : Main agent quick scan [{}] (no per-track spawn needed)".format(", ".join(w3) or "-"))
        print("  - Fallback          : If host lacks subagents, run sequentially (file lock active either way).")
    print("STAGE PRIORITIES:")
    for st in exec_order:
        wi = stage_weights[st]
        print("  - {:3s} : {:7s} ({:4.0%} | quota >= {} | deep-read >= {})".format(
            st, wi["tier"], wi["share"], wi["quota"], wi["deep_quota"]
        ))
    print("SEED ANCHORS   : {}".format(", ".join(seed_anchors)))
    print("DELIVERABLES   : outputs/report.html + outputs/report.md + outputs/README.md (fixed 3 files)")
    print("\nNEXT ACTION (Wave 1 first):")
    print("  python3 \"{}\" stage-guide --run \"{}\" --stage {}".format(
        os.path.abspath(__file__), run_dir, exec_order[0]
    ))


def load_run(run_dir):
    state_path = os.path.join(run_dir, "state.json")
    if not os.path.isfile(state_path):
        print("[ERROR] Not a valid run directory (missing state.json): {}".format(run_dir), file=sys.stderr)
        sys.exit(1)
    return read_json(state_path)


def cmd_status(args):
    run_dir = os.path.abspath(args.run)
    state = load_run(run_dir)
    evidence = read_json(os.path.join(run_dir, "evidence_store.json"))
    local_profile = read_json(os.path.join(run_dir, "local_profile.json"))
    cross = read_json(os.path.join(run_dir, "cross_findings.json"))
    anchors = read_json(os.path.join(run_dir, "anchors.json"))
    sw = state.get("stage_weights", {})

    counts = {}
    deep_counts = {}
    degraded_counts = {}
    for ev in evidence:
        st = ev.get("stage", "?")
        counts[st] = counts.get(st, 0) + 1
        if ev.get("read_depth") == "deep":
            deep_counts[st] = deep_counts.get(st, 0) + 1
        elif ev.get("degraded_reason"):
            degraded_counts[st] = degraded_counts.get(st, 0) + 1

    print("=== zResearch Status ===")
    print("TOPIC    : {}".format(state["topic"]))
    print("W_MODE   : {} | DEPTH: {} | PROFILE: {}".format(state["mode"], state.get("depth", "standard"), state.get("weight_profile", "balanced")))
    print("ANCHORS  : {} total".format(len(anchors.get("all_anchors", []))))
    print("STAGES (3-Wave Order: CORE -> SUPPORT -> SCAN):")
    exec_order = state.get("execution_order") or compute_execution_order(state["active_stages"], sw)
    next_missing = None
    for st in exec_order:
        c = counts.get(st, 0)
        dc = deep_counts.get(st, 0)
        deg = degraded_counts.get(st, 0)
        wi = sw.get(st, {"weight": 2, "tier": "SUPPORT", "quota": 2, "deep_quota": 0})
        quota = wi.get("quota", 2)
        dq = wi.get("deep_quota", get_stage_deep_quota(state.get("depth", "standard"), wi.get("tier", "SUPPORT")))
        gap = state.get("stage_gaps", {}).get(st)
        deep_ok = (dc + deg) >= dq
        if c >= quota and deep_ok:
            mark = "DONE ({}/{} | deep {}/{})".format(c, quota, dc, dq)
        elif gap:
            mark = "GAP ({}/{} | deep {}/{} — {})".format(c, quota, dc, dq, gap)
        else:
            mark = "PENDING ({}/{} | deep {}/{})".format(c, quota, dc, dq)
            if next_missing is None:
                next_missing = st
        print("  - {:3s} [w={} {:7s}] : {}".format(st, wi["weight"], wi["tier"], mark))

    if state["mode"] == "M2":
        print("D2 LOCAL : {} verified local facts".format(len(local_profile)))
        print("X1 CROSS : {} bidirectional findings".format(len(cross)))
    else:
        print("D2/X1    : BYPASSED (M1 Empty Workspace)")

    rep_md = os.path.join(state["outputs_dir"], "report.md")
    print("REPORT.MD: {}".format("EXISTS" if os.path.isfile(rep_md) else "MISSING"))

    print("\nRECOMMENDED NEXT STEP:")
    if next_missing:
        print("  Run stage-guide & collect evidence for stage {}".format(next_missing))
    elif state["mode"] == "M2" and len(local_profile) == 0:
        print("  Run inspect-local & add-local-fact to build D2 local profile")
    elif state["mode"] == "M2" and len(cross) == 0:
        print("  Run add-cross-finding to build X1 (D1 x D2) matrix")
    elif not os.path.isfile(rep_md):
        print("  Run export-context, then draft outputs/report.md")
    else:
        print("  Run verify --run \"{}\"".format(run_dir))


def cmd_stage_guide(args):
    run_dir = os.path.abspath(args.run)
    state = load_run(run_dir)
    stage = args.stage.upper()
    if stage not in STAGE_REGISTRY:
        print("[ERROR] Unknown stage '{}'. Valid: {}".format(stage, ", ".join(STAGE_ORDER)), file=sys.stderr)
        sys.exit(1)

    anchors = read_json(os.path.join(run_dir, "anchors.json"))
    info = STAGE_REGISTRY[stage]
    wi = state.get("stage_weights", {}).get(stage, {"weight": 2, "tier": "SUPPORT", "share": 0.2, "quota": 2, "deep_quota": 0})
    tier = wi["tier"]
    depth = str(state.get("depth", "standard")).lower()
    quota = wi.get("quota", get_stage_quota(depth, tier))
    deep_quota = wi.get("deep_quota", get_stage_deep_quota(depth, tier))
    url_limit = 12 if tier == "CORE" else (6 if tier == "SUPPORT" else 4)

    top_urls, query_hint, total_urls = rank_sources_for_topic(
        stage, state["topic"], anchors.get("all_anchors", []), limit=url_limit,
        languages=state.get("language", ["zh", "en"])
    )

    effort_guide = {
        "CORE":    "高权重核心源：执行 3-5 条多角度深度查询，对 Top 资料打开原文深读（支持独立子 Agent 并行执行，避免污染主上下文）。",
        "SUPPORT": "中权重支撑源：执行 2-3 条精准查询，围绕 Wave 1 核心源锚点做补充印证与必要深读。",
        "SCAN":    "低权重扫描源：仅执行 1 条高信噪比快扫查询，获取关键信号即可，切勿消耗过多精力分散主线注意力。"
    }[tier]

    print("=== STAGE GUIDE: {} — {} ===".format(stage, info["name"]))
    print("TOPIC          : {}".format(state["topic"]))
    print("OBJECTIVE      : {}".format(state.get("objective", "").replace("\n", " | ")))
    print("PRIORITY TIER  : {} (share {:.0%} | quota >= {} | DEEP-READ >= {})".format(
        tier, wi.get("share", 0), quota, deep_quota
    ))
    print("EFFORT BUDGET  : {}".format(effort_guide))
    if deep_quota > 0:
        print("DEEP-READ REQ  : 本阶段至少 {} 篇最高分资料必须打开原文深读，并在 add-evidence 中填齐 --method-details / --key-metrics / --limitations（引擎自动标为 DEEP）".format(deep_quota))
        print("DEEP-READ GUIDE: {}".format(info.get("deep_read_guide", "")))
        if depth == "deep" and tier == "CORE":
            print("FOLLOW-UP REQ  : [DEEP 档位] 对 Top-1 核心资料额外做 1 轮引文/上下游追踪（查它引用了谁或被谁改进）。")
        print("PAYWALL FALLBK : 若原文遇付费墙/反爬无法打开，省略深读三槽位并填写 --degraded-reason \"<原因>\" 优雅降级。")
    else:
        print("DEEP-READ REQ  : 本阶段允许摘要级摘录（无需填深读三槽位，自动记为 SNIPPET）。")
    print("TIME WINDOW    : {}".format(state.get("time_window") or "不限"))
    print("CHANNELS       : {}".format(info["channels"]))
    if query_hint:
        print("QUERY STRATEGY : {}".format(query_hint))
    if stage == "S*" and state.get("custom_track_desc"):
        print("CUSTOM SPEC    : {}".format(state["custom_track_desc"]))
    print("RCS RUBRIC     : {}".format(info["authority_rubric"]))
    print("ANCHOR EXTRACT : {}".format(info["anchor_hint"]))
    print("CURRENT ANCHORS (A_prev):")
    for a in anchors.get("all_anchors", [])[:20]:
        print("  * {}".format(a))
    if top_urls:
        print("\nSOURCE POLICY  : Seeds below are starting hints, NOT a whitelist — actively discover high-authority primary/official sources beyond this list, and filter EVERY candidate (in-list or newly discovered) strictly by RCS (REL + AUTH + REC >= 5.0).")
        print("CURATED SEED URLS (top {} of {} starting hints in references/source_directory.md):".format(
            len(top_urls), total_urls
        ))
        for src in top_urls:
            sp = src.get("site_pattern", "site:" + src["domain"])
            print("  - [{}] {:28s} | {:32s} | {}".format(
                src.get("tier", "T2"), src["name"][:28], sp[:32], src["url"]
            ))
    if state.get("exclusions"):
        print("EXCLUSIONS     : " + " ; ".join(state["exclusions"]))
    if state["mode"] == "M2":
        print("\n[P0 PRIVACY WALL] NEVER include local private filenames, proprietary code, or internal metrics in public search queries! Batch-check stage queries via: log-query --stage {} --queries \"q1;;q2\"".format(stage))

    print("\nOPERATOR DAG CHECKLIST (DETAIL B):")
    if state["mode"] == "M2":
        print("  1. Follow EFFORT BUDGET above using TOPIC + OBJECTIVE + A_prev + curated site: domains (batch-check queries once via log-query --queries)")
    else:
        print("  1. Follow EFFORT BUDGET above using TOPIC + OBJECTIVE + A_prev + curated site: domains (M1: log-query skipped)")
    print("  2. Score each kept result with RCS (1-10) & extract a VERBATIM QUOTE (deep-read >= {} full texts)".format(deep_quota))
    print("  3. Save >= {} item(s) via add-evidence (or --json-file batch; log-gap if reliable sources are scarce)".format(quota))


def cmd_capture(args):
    """Fetch URL (or ingest --file/--stdin), enforce P0 privacy wall, persist SHA-256 snapshot & print section index."""
    run_dir = os.path.abspath(args.run)
    state = load_run(run_dir)
    manifest = read_json(os.path.join(run_dir, "local_manifest.json"))
    watch_tokens = manifest.get("privacy_watch_tokens", []) if state["mode"] == "M2" else []

    snap_sha = str(getattr(args, "snapshot_sha256", "") or "").strip().lower()
    final_url = str(getattr(args, "url", "") or "").strip()
    title = str(getattr(args, "title", "") or "").strip()
    status_code = 200
    reused = False
    clean_text = ""

    if snap_sha:
        existing = gc.read_snapshot(run_dir, snap_sha)
        if not existing or not existing["integrity_ok"]:
            print("[ERROR] Snapshot not found or corrupted: {}".format(snap_sha), file=sys.stderr)
            sys.exit(1)
        clean_text = existing["content"]
        final_url = existing["meta"].get("url") or final_url
        status_code = int(existing["meta"].get("status_code", 200))
        reused = True
    elif getattr(args, "file", None) or getattr(args, "stdin", False):
        if getattr(args, "file", None):
            raw_body = read_text(os.path.abspath(args.file))
            prov = "host_tool"
        else:
            raw_body = sys.stdin.read()
            prov = "agent_supplied"
        is_html = bool(re.search(r"<html|<body|<p>|<h1>", raw_body[:2000], re.I))
        clean_text = gc.html_to_readable_text(raw_body) if is_html else raw_body
        snap = gc.store_snapshot(run_dir, final_url or "local://ingested", clean_text, title=title, status_code=200, provenance=prov)
        snap_sha = snap["sha256"]
    else:
        if not final_url or not re.match(r"^https?://", final_url, re.I):
            print("[ERROR] capture requires --url http(s)://..., --snapshot-sha256, --file, or --stdin", file=sys.stderr)
            sys.exit(1)
        # P0 Privacy Wall block on outbound URL in M2 mode
        if watch_tokens:
            leaks = gc.check_privacy_leak(final_url, watch_tokens)
            if leaks:
                append_trace(run_dir, "WEB_CAPTURE_BLOCKED", {"url": final_url, "leaked_tokens": leaks})
                print("[P0 PRIVACY BLOCKED] Outbound URL leaks local token(s)/secret(s): {}".format(", ".join(leaks)), file=sys.stderr)
                sys.exit(2)
        cached = gc.find_snapshot_by_url(run_dir, final_url)
        if cached:
            clean_text = cached["content"]
            snap_sha = cached["meta"]["sha256"]
            final_url = cached["meta"].get("url") or final_url
            status_code = int(cached["meta"].get("status_code", 200))
            reused = True
        else:
            from urllib.request import Request, urlopen
            from urllib.error import HTTPError
            req = Request(final_url, headers={"User-Agent": "Mozilla/5.0 (compatible; zResearch/1.4)"})
            try:
                with urlopen(req, timeout=25) as resp:
                    status_code = int(getattr(resp, "status", 200) or 200)
                    final_url = resp.geturl() or final_url
                    ct = str(resp.headers.get("Content-Type", "") or "")
                    raw_bytes = resp.read(2 * 1024 * 1024)
                    raw_body = raw_bytes.decode("utf-8", errors="replace")
                    is_html = ("html" in ct.lower()) or (ct == "")
            except HTTPError as he:
                status_code = int(he.code)
                append_trace(run_dir, "WEB_CAPTURE", {"url": final_url, "status_code": status_code, "ok": False})
                print("[CAPTURE FAILED status={}] HTTP {} fetching {}. If paywalled, record --degraded-reason.".format(status_code, status_code, final_url), file=sys.stderr)
                sys.exit(2)
            clean_text = gc.html_to_readable_text(raw_body) if is_html else raw_body
            snap = gc.store_snapshot(run_dir, final_url, clean_text, title=title, status_code=status_code, provenance="engine_fetch")
            snap_sha = snap["sha256"]

    total_lines, sections = gc.index_document_sections(clean_text)
    append_trace(run_dir, "WEB_CAPTURE", {
        "url": final_url, "title": title, "status_code": status_code,
        "ok": True, "snapshot_sha256": snap_sha, "total_lines": total_lines, "cached": reused
    })
    lines = clean_text.splitlines()
    s = max(1, int(getattr(args, "start", 1) or 1))
    end_req = int(getattr(args, "end", 0) or 0)
    e = min(len(lines), max(s, min(s + 259, end_req if end_req > 0 else (s + 179))))
    print("[SNAPSHOT sha256={} | status={} | {} lines / {}B | cached={}]".format(
        snap_sha, status_code, total_lines, len(clean_text.encode("utf-8")), reused
    ))
    if sections:
        print("SECTIONS:")
        for sec in sections:
            print("  L{}: {}".format(sec["line"], sec["heading"]))
    print("")
    for idx in range(s - 1, e):
        print("{}: {}".format(idx + 1, lines[idx]))


def cmd_log_query(args):
    run_dir = os.path.abspath(args.run)
    state = load_run(run_dir)
    manifest = read_json(os.path.join(run_dir, "local_manifest.json"))
    stage = args.stage.upper()
    raw_queries = []
    if getattr(args, "queries", None):
        raw_queries.extend([q.strip() for q in args.queries.split(";;") if q.strip()])
    if getattr(args, "query", None):
        q = args.query.strip()
        if q:
            raw_queries.append(q)
    if not raw_queries:
        print("[ERROR] Provide --query \"...\" or --queries \"q1;;q2\"", file=sys.stderr)
        sys.exit(1)

    all_warnings = []
    watch_tokens = manifest.get("privacy_watch_tokens", []) if state["mode"] == "M2" else []
    for query in raw_queries:
        warnings = gc.check_privacy_leak(query, watch_tokens) if state["mode"] == "M2" else []
        for tok in warnings:
            if tok not in all_warnings:
                all_warnings.append(tok)
        append_trace(run_dir, "QUERY", {
            "stage": stage,
            "query": query,
            "privacy_warnings": warnings,
            "blocked": bool(warnings)
        })

    if all_warnings:
        print("[P0 PRIVACY BLOCKED] Query matched local token(s)/secret(s): {}. Sanitize before searching!".format(", ".join(all_warnings)), file=sys.stderr)
        sys.exit(2)
    elif state["mode"] == "M1":
        print("[OK] Logged {} query(ies) for {} (M1: no local files, P0 scan skipped).".format(len(raw_queries), stage))
    else:
        print("[OK] Checked & logged {} query(ies) for {} (P0 clean).".format(len(raw_queries), stage))


def _insert_evidence_item(run_dir, state, seed_dir, evidence, anchors_data, item, allow_low_rcs=False):
    stage = str(item.get("stage", "")).upper().strip()
    if stage not in STAGE_REGISTRY:
        raise ValueError("Invalid stage '{}'".format(stage))
    title = str(item.get("title", "")).strip()
    source = str(item.get("source", "")).strip()
    quote = str(item.get("quote", "")).strip()
    date_str = str(item.get("date", "") or "").strip()
    authority_str = str(item.get("authority", "") or "").strip()
    if not title or not source or not quote:
        raise ValueError("Evidence requires non-empty 'title', 'source', and 'quote'")

    raw_rel_in = item.get("rel_score") if item.get("rel_score") is not None else item.get("rcs")
    try:
        raw_rel = float(raw_rel_in if raw_rel_in is not None else 7.5)
    except Exception:
        raise ValueError("Invalid rel_score / rcs value")
    if raw_rel < 1 or raw_rel > 10:
        raise ValueError("rel_score / rcs must be between 1 and 10")

    rcs_eval = gc.compute_engine_rcs(
        stage=stage, source=source, authority=authority_str, date_str=date_str,
        time_window=state.get("time_window", "2024-2026"),
        rel_score=raw_rel, rel_reason=item.get("rel_reason", ""), seed_dir=seed_dir
    )
    rcs = rcs_eval["score"]
    if stage != "S9" and rcs_eval["breakdown"]["auth"] < gc.DEFAULT_MIN_AUTH and not allow_low_rcs:
        raise ValueError("Source authority AUTH={} < hard gate {} (RCS={}). Low-credibility blogs/content farms rejected outside S9.".format(
            rcs_eval["breakdown"]["auth"], gc.DEFAULT_MIN_AUTH, rcs
        ))
    if rcs < DEFAULT_MIN_RCS and not allow_low_rcs:
        bd = rcs_eval["breakdown"]
        raise ValueError("Engine-computed RCS={} (REL={}, AUTH={}, REC={}) < {}. Low-credibility / outdated source rejected.".format(
            rcs, bd["rel"], bd["auth"], bd["rec"], DEFAULT_MIN_RCS
        ))

    method_details = str(item.get("method_details", "") or "").strip()
    key_metrics = str(item.get("key_metrics", "") or "").strip()
    limitations = str(item.get("limitations", "") or "").strip()
    degraded_reason = str(item.get("degraded_reason", "") or "").strip()

    explicit_rd = str(item.get("read_depth") or "").lower().strip()
    if explicit_rd and explicit_rd not in ("snippet", "deep"):
        raise ValueError("read_depth must be 'snippet' or 'deep' (or omit to auto-infer from deep slots)")

    has_any_deep_slot = bool(method_details or key_metrics or limitations)
    if explicit_rd == "deep" or has_any_deep_slot:
        missing = []
        if len(method_details) < 12:
            missing.append("method_details (>=12 chars)")
        if len(key_metrics) < 5:
            missing.append("key_metrics (>=5 chars, or 'N/A - 定性原文')")
        if len(limitations) < 8:
            missing.append("limitations (>=8 chars)")
        if missing:
            raise ValueError(
                "DEEP-READ card requires all 3 full-text extraction slots! Missing/too-short: {}.".format(", ".join(missing))
            )
        read_depth = "deep"
    else:
        read_depth = "snippet"

    # Snapshot resolution with explicit provenance tracking
    snap_sha = str(item.get("snapshot_sha256", "") or "").strip().lower()
    snap_bytes = int(item.get("snapshot_bytes", 0) or 0)
    snap_text = ""
    snap_prov = ""
    raw_text_in = str(item.get("raw_text", "") or "").strip()
    if raw_text_in:
        if read_depth == "deep" and not snap_sha:
            raise ValueError(
                "DEEP-READ card requires provenance in {} (got 'agent_supplied'). Inline --raw-text can only ground SNIPPET cards — fetch via 'capture --url' or 'capture --file' first.".format(
                    "/".join(gc.TRUSTED_DEEP_PROVENANCES)
                )
            )
        snap = gc.store_snapshot(run_dir, source, raw_text_in, title=title, provenance="agent_supplied")
        snap_sha = snap["sha256"]
        snap_bytes = snap["bytes"]
        snap_text = raw_text_in
        snap_prov = snap["provenance"]
    elif snap_sha:
        snap_obj = gc.read_snapshot(run_dir, snap_sha)
        if not snap_obj or not snap_obj["integrity_ok"]:
            raise ValueError("snapshot_sha256 '{}' not found or corrupted. Run 'capture' first.".format(snap_sha))
        snap_text = snap_obj["content"]
        snap_bytes = len(snap_text.encode("utf-8"))
        snap_prov = snap_obj.get("meta", {}).get("provenance") or "agent_supplied"

    # Canonical URL deduplication (never merge distinct URLs by title)
    canon_src = gc.canonicalize_source_key(source)
    is_url_src = bool(re.match(r"^(arxiv:|doi:|github:|url:)", canon_src))
    existing = None
    for cand in evidence:
        if cand["stage"] != stage:
            continue
        c_canon = cand.get("canonical_source") or gc.canonicalize_source_key(cand["source"])
        if is_url_src:
            if c_canon == canon_src:
                existing = cand
                break
        else:
            if c_canon == canon_src or (len(title) >= 18 and cand["title"].lower() == title.lower()):
                existing = cand
                break

    if (not snap_sha) and existing and existing.get("snapshot_sha256"):
        ex_snap = gc.read_snapshot(run_dir, existing["snapshot_sha256"])
        if ex_snap and ex_snap["integrity_ok"]:
            snap_sha = existing["snapshot_sha256"]
            snap_text = ex_snap["content"]
            snap_bytes = len(snap_text.encode("utf-8"))
            snap_prov = ex_snap.get("meta", {}).get("provenance") or existing.get("snapshot_provenance") or "agent_supplied"

    # v1.4 Hard Gate 1: DEEP cards MUST bind a trusted engine/host-captured snapshot meeting stage-aware byte threshold
    stage_min_bytes = gc.get_stage_deep_min_bytes(stage)
    if read_depth == "deep":
        if not snap_sha or snap_bytes < stage_min_bytes:
            raise ValueError(
                "DEEP-READ card ({}) requires a captured --snapshot-sha256 (>= {}B, got {}B). Run 'capture --url' first (or omit 3 deep slots and pass --degraded-reason if paywalled/short).".format(
                    stage, stage_min_bytes, snap_bytes
                )
            )
        if snap_prov not in gc.TRUSTED_DEEP_PROVENANCES:
            raise ValueError(
                "DEEP-READ card requires provenance in {} (got '{}'). Inline --raw-text / capture --stdin can only ground SNIPPET cards — fetch via 'capture --url' or 'capture --file' first.".format(
                    "/".join(gc.TRUSTED_DEEP_PROVENANCES), snap_prov
                )
            )

    # v1.4 Hard Gate 2 & 3: Quote Grounding (informativeness + ellipsis span/order) + Boundary/Context Metric Grounding
    quote_grounding = {"status": "NO_SNAPSHOT", "score": None, "segments_checked": 0}
    metrics_grounding = {"status": "NO_SNAPSHOT", "checked": 0, "matched": 0, "missing": []}
    if snap_text:
        q_chk = gc.verify_quote_against_snapshot(quote, snap_text, gc.QUOTE_GROUNDING_THRESHOLD)
        if not q_chk["ok"]:
            bad = (q_chk["unmatched_segments"] or [{}])[0]
            reason_txt = (bad.get("reason", "") + ". ") if bad.get("reason") else ""
            raise ValueError(
                "Quote Grounding FAILED ({}, score={} < {}). {}Quote must be an informative verbatim excerpt from snapshot {}. Unmatched: '{}'".format(
                    q_chk["status"], q_chk["score"], gc.QUOTE_GROUNDING_THRESHOLD, reason_txt, snap_sha[:10], bad.get("segment", quote[:80])
                )
            )
        quote_grounding = {"status": "VERIFIED", "score": q_chk["score"], "segments_checked": q_chk["segments_checked"]}
        if read_depth == "deep":
            m_chk = gc.verify_metrics_against_snapshot(key_metrics, snap_text, quote_anchor_pos=q_chk.get("match_pos", -1))
            if not m_chk["ok"]:
                raise ValueError(
                    "DEEP Metric Grounding FAILED ({}/{} numbers verified with boundary & context in snapshot {}; need >= {:.0%}). Missing/mismatched: {}".format(
                        m_chk["matched"], m_chk["checked"], snap_sha[:10], m_chk.get("threshold", 0.8), ", ".join(m_chk["missing"])
                    )
                )
            metrics_grounding = {"status": m_chk["status"], "checked": m_chk["checked"], "matched": m_chk["matched"], "missing": m_chk["missing"]}

    raw_anchors = item.get("anchors", [])
    if isinstance(raw_anchors, str):
        raw_anchors = [a.strip() for a in re.split(r"[,;，；]", raw_anchors) if a.strip()]
    elif not isinstance(raw_anchors, list):
        raw_anchors = []

    def _merge_anchors():
        by_stage = anchors_data.setdefault("by_stage", {})
        st_list = by_stage.setdefault(stage, [])
        all_list = anchors_data.setdefault("all_anchors", [])
        st_keys = set(gc.normalize_anchor_key(x) for x in st_list)
        all_keys = set(gc.normalize_anchor_key(x) for x in all_list)
        for a in raw_anchors:
            nk = gc.normalize_anchor_key(a)
            if not nk:
                continue
            if nk not in st_keys:
                st_keys.add(nk)
                st_list.append(a)
            if nk not in all_keys:
                all_keys.add(nk)
                all_list.append(a)

    if existing is not None:
        existing["canonical_source"] = canon_src
        existing["rcs_score"] = max(existing.get("rcs_score", 0), rcs)
        existing["rcs_breakdown"] = rcs_eval["breakdown"]
        if quote_grounding["status"] == "VERIFIED" or not existing.get("snapshot_sha256"):
            existing["quote"] = quote
            existing["quote_grounding"] = quote_grounding
        if snap_sha:
            existing["snapshot_sha256"] = snap_sha
            existing["snapshot_bytes"] = snap_bytes
            existing["snapshot_provenance"] = snap_prov or existing.get("snapshot_provenance", "")
        if read_depth == "deep":
            existing["read_depth"] = "deep"
            existing["method_details"] = method_details
            existing["key_metrics"] = key_metrics
            existing["limitations"] = limitations
            existing["metrics_grounding"] = metrics_grounding
            existing["degraded_reason"] = ""
            if item.get("summary"):
                existing["summary"] = str(item.get("summary")).strip()
            ex_keys = set(gc.normalize_anchor_key(x) for x in existing.setdefault("anchors", []))
            for a in raw_anchors:
                nk = gc.normalize_anchor_key(a)
                if nk and nk not in ex_keys:
                    ex_keys.add(nk)
                    existing["anchors"].append(a)
            _merge_anchors()
            return existing["id"], "upgraded"
        _merge_anchors()
        return existing["id"], "duplicate"

    stage_count = sum(1 for e in evidence if e["stage"] == stage) + 1
    ev_id = "{}-{:03d}".format(stage, stage_count)
    follow_up_id = str(item.get("follow_up_id") or item.get("critique_id") or "").strip().upper()
    origin = "critic" if follow_up_id else ("critic" if str(item.get("origin", "wave")).strip().lower() == "critic" else "wave")

    record = {
        "id": ev_id,
        "stage": stage,
        "origin": origin,
        "follow_up_id": follow_up_id,
        "title": title,
        "source": source,
        "canonical_source": canon_src,
        "date": date_str,
        "authority": authority_str,
        "rcs_score": rcs,
        "rcs_breakdown": rcs_eval["breakdown"],
        "read_depth": read_depth,
        "quote": quote,
        "quote_grounding": quote_grounding,
        "metrics_grounding": metrics_grounding if read_depth == "deep" else {"status": "N/A", "checked": 0, "matched": 0, "missing": []},
        "summary": str(item.get("summary", "")).strip(),
        "method_details": method_details,
        "key_metrics": key_metrics,
        "limitations": limitations,
        "degraded_reason": degraded_reason,
        "snapshot_sha256": snap_sha,
        "snapshot_bytes": snap_bytes,
        "snapshot_provenance": snap_prov if snap_sha else "",
        "anchors": raw_anchors,
        "added_at": utc_now()
    }
    evidence.append(record)
    _merge_anchors()
    return ev_id, "created"


def cmd_add_evidence(args):
    run_dir = os.path.abspath(args.run)
    state = load_run(run_dir)
    seed_dir = load_source_directory()
    ev_path = os.path.join(run_dir, "evidence_store.json")
    anc_path = os.path.join(run_dir, "anchors.json")
    evidence = read_json(ev_path)
    anchors_data = read_json(anc_path)

    if args.json_file:
        loaded = read_json(os.path.abspath(args.json_file))
        items = loaded if isinstance(loaded, list) else [loaded]
    elif args.stdin:
        loaded = json.loads(sys.stdin.read())
        items = loaded if isinstance(loaded, list) else [loaded]
    else:
        items = [{
            "stage": args.stage,
            "title": args.title,
            "source": args.source,
            "date": args.date or "",
            "authority": args.authority or "",
            "rel_score": getattr(args, "rel_score", None),
            "rel_reason": getattr(args, "rel_reason", "") or "",
            "rcs": args.rcs,
            "read_depth": args.read_depth,
            "quote": args.quote,
            "summary": args.summary or "",
            "method_details": args.method_details or "",
            "key_metrics": args.key_metrics or "",
            "limitations": args.limitations or "",
            "degraded_reason": args.degraded_reason or "",
            "snapshot_sha256": getattr(args, "snapshot_sha256", "") or "",
            "raw_text": getattr(args, "raw_text", "") or "",
            "anchors": args.anchors or "",
            "origin": getattr(args, "origin", "wave") or "wave",
            "follow_up_id": getattr(args, "follow_up_id", "") or ""
        }]

    added_ids = []
    upgraded_ids = []
    dup_ids = []
    allow_low = bool(getattr(args, "allow_low_rcs", False))
    for idx, item in enumerate(items, 1):
        try:
            ev_id, status_flag = _insert_evidence_item(run_dir, state, seed_dir, evidence, anchors_data, item, allow_low_rcs=allow_low)
            if status_flag == "created":
                added_ids.append(ev_id)
            elif status_flag == "upgraded":
                upgraded_ids.append(ev_id)
            else:
                dup_ids.append(ev_id)
        except ValueError as e:
            print("[ERROR] Item #{}: {}".format(idx, e), file=sys.stderr)
            sys.exit(1)

    write_json(ev_path, evidence)
    write_json(anc_path, anchors_data)
    append_trace(run_dir, "ADD_EVIDENCE", {"added": added_ids, "upgraded": upgraded_ids, "duplicates": dup_ids})

    print("[OK] Added {} card(s): {} | upgraded to DEEP: {} | duplicates skipped: {}".format(
        len(added_ids), ", ".join(added_ids) or "none",
        ", ".join(upgraded_ids) or "none", len(dup_ids)
    ))


def cmd_log_gap(args):
    run_dir = os.path.abspath(args.run)
    state = load_run(run_dir)
    stage = args.stage.upper()
    if stage not in STAGE_REGISTRY:
        print("[ERROR] Unknown stage '{}'".format(stage), file=sys.stderr)
        sys.exit(1)
    state.setdefault("stage_gaps", {})[stage] = args.reason.strip()
    write_json(os.path.join(run_dir, "state.json"), state)
    append_trace(run_dir, "STAGE_GAP", {"stage": stage, "reason": args.reason.strip()})
    print("[OK] Logged gap for {}: {}".format(stage, args.reason.strip()))


def cmd_inspect_local(args):
    run_dir = os.path.abspath(args.run)
    state = load_run(run_dir)
    if state["mode"] != "M2":
        print("[INFO] W_MODE is M1 (empty workspace). Local inspection is bypassed.")
        return

    manifest = read_json(os.path.join(run_dir, "local_manifest.json"))
    if not args.file:
        print("=== LOCAL WORKSPACE MANIFEST (D2) — {} files ===".format(manifest["file_count"]))
        for f in manifest["files"]:
            print("  [{:6s}] {:45s} ({} lines, {} bytes)".format(
                f["category"], f["path"], f["lines"], f["bytes"]
            ))
        if manifest.get("truncated"):
            print("  ... truncated at F1={} files".format(manifest["max_files_limit"]))
        return

    rel = args.file.replace("\\", "/").lstrip("./")
    full = os.path.abspath(os.path.join(state["workspace_dir"], rel))
    ws_abs = os.path.abspath(state["workspace_dir"])
    if not full.startswith(ws_abs + os.sep) and full != ws_abs:
        print("[ERROR] Path escapes workspace boundary: {}".format(rel), file=sys.stderr)
        sys.exit(1)
    if not os.path.isfile(full):
        print("[ERROR] File not found in workspace: {}".format(rel), file=sys.stderr)
        sys.exit(1)

    lines = read_text(full).splitlines()
    start = max(1, args.start)
    end = min(len(lines), args.end if args.end else start + 199)
    print("=== FILE: {} (L{}-L{} of {}) ===".format(rel, start, end, len(lines)))
    for idx in range(start, end + 1):
        print("{:4d} | {}".format(idx, lines[idx - 1]))


def _insert_local_fact(profile, ws_abs, item):
    rel = str(item.get("file", "")).replace("\\", "/").lstrip("./").strip()
    lines_raw = str(item.get("lines", "")).strip()
    category = str(item.get("category", "")).strip()
    summary = str(item.get("summary", "")).strip()
    if not rel or not lines_raw or not category or not summary:
        raise ValueError("Local fact requires 'file', 'lines', 'category', and 'summary'")

    full = os.path.abspath(os.path.join(ws_abs, rel))
    if not (full.startswith(ws_abs + os.sep) and os.path.isfile(full)):
        raise ValueError("Verified path check failed (P_VAL): file does not exist in workspace: {}".format(rel))

    total_lines = len(read_text(full).splitlines())
    m = re.match(r"^L?(\d+)(?:-L?(\d+))?$", lines_raw)
    if not m:
        raise ValueError("--lines must look like '10-25' or '12' (got '{}')".format(lines_raw))
    l_start = int(m.group(1))
    l_end = int(m.group(2)) if m.group(2) else l_start
    if l_start < 1 or l_end < l_start or l_start > max(total_lines, 1):
        raise ValueError("Line range {}-{} out of bounds for {} ({} lines)".format(
            l_start, l_end, rel, total_lines))
    l_end = min(l_end, max(total_lines, 1))

    lid = "L-{:03d}".format(len(profile) + 1)
    entry = {
        "id": lid,
        "file": rel,
        "lines": "L{}-L{}".format(l_start, l_end),
        "category": category,
        "summary": summary,
        "added_at": utc_now()
    }
    profile.append(entry)
    return entry


def cmd_add_local_fact(args):
    run_dir = os.path.abspath(args.run)
    state = load_run(run_dir)
    if state["mode"] != "M2":
        print("[ERROR] Cannot add local facts in M1 (empty workspace) mode.", file=sys.stderr)
        sys.exit(1)

    if getattr(args, "json_file", None):
        loaded = read_json(os.path.abspath(args.json_file))
        items = loaded if isinstance(loaded, list) else [loaded]
    elif getattr(args, "stdin", False):
        loaded = json.loads(sys.stdin.read())
        items = loaded if isinstance(loaded, list) else [loaded]
    else:
        items = [{
            "file": args.file,
            "lines": args.lines,
            "category": args.category,
            "summary": args.summary
        }]

    ws_abs = os.path.abspath(state["workspace_dir"])
    lp_path = os.path.join(run_dir, "local_profile.json")
    profile = read_json(lp_path)
    added = []
    for idx, item in enumerate(items, 1):
        try:
            entry = _insert_local_fact(profile, ws_abs, item)
            added.append(entry)
        except ValueError as e:
            print("[ERROR] Local fact #{}: {}".format(idx, e), file=sys.stderr)
            sys.exit(1)

    write_json(lp_path, profile)
    for entry in added:
        append_trace(run_dir, "ADD_LOCAL_FACT", {"id": entry["id"], "file": entry["file"], "lines": entry["lines"]})
    if len(added) == 1:
        e = added[0]
        print("[OK] Added verified local fact [{}]: {}:{}".format(e["id"], e["file"], e["lines"]))
    else:
        print("[OK] Added {} verified local facts: {}".format(len(added), ", ".join(e["id"] for e in added)))


def _insert_cross_finding(findings, valid_ext, profile_map, item):
    ftype = str(item.get("type", "")).upper().strip()
    if ftype not in ("GAP", "CONFLICT", "OPPORTUNITY", "RISK"):
        raise ValueError("--type must be GAP, CONFLICT, OPPORTUNITY, or RISK")

    prio = str(item.get("priority", "")).upper().strip()
    if prio not in ("P0", "P1", "P2"):
        raise ValueError("--priority must be P0, P1, or P2")

    tier = str(item.get("tier", "")).upper().strip()
    if tier not in ("VERIFIED_FACT", "INFERRED_HYPOTHESIS", "LAB_CHECK_REQUIRED"):
        raise ValueError("--tier must be VERIFIED_FACT, INFERRED_HYPOTHESIS, or LAB_CHECK_REQUIRED")

    raw_ext = item.get("ext_ids", "")
    if isinstance(raw_ext, list):
        ext_ids = [str(x).strip().strip("[]") for x in raw_ext if str(x).strip()]
    else:
        ext_ids = [x.strip().strip("[]") for x in re.split(r"[,;，；\s]+", str(raw_ext)) if x.strip()]
    if not ext_ids:
        raise ValueError("Bidirectional anchor requires at least one valid --ext-ids")
    missing_ext = [x for x in ext_ids if x not in valid_ext]
    if missing_ext:
        raise ValueError("Unknown external evidence ID(s): {}".format(", ".join(missing_ext)))

    raw_loc = item.get("local_ids", "")
    if isinstance(raw_loc, list):
        local_ids = [str(x).strip().strip("[]") for x in raw_loc if str(x).strip()]
    else:
        local_ids = [x.strip().strip("[]") for x in re.split(r"[,;，；\s]+", str(raw_loc)) if x.strip()]
    if not local_ids:
        raise ValueError("Bidirectional anchor requires at least one valid --local-ids")
    missing_loc = [x for x in local_ids if x not in profile_map]
    if missing_loc:
        raise ValueError("Unknown local fact ID(s): {}".format(", ".join(missing_loc)))

    finding_txt = str(item.get("finding", "")).strip()
    action_txt = str(item.get("action", "")).strip()
    if not finding_txt or not action_txt:
        raise ValueError("Cross finding requires non-empty 'finding' and 'action'")

    xid = "X-{:03d}".format(len(findings) + 1)
    local_refs = ["{}:{}".format(profile_map[lid]["file"], profile_map[lid]["lines"]) for lid in local_ids]
    entry = {
        "id": xid,
        "type": ftype,
        "priority": prio,
        "ext_ids": ext_ids,
        "local_ids": local_ids,
        "local_refs": local_refs,
        "tier": tier,
        "finding": finding_txt,
        "action": action_txt,
        "verify_step": str(item.get("verify_step", "") or "").strip(),
        "added_at": utc_now()
    }
    findings.append(entry)
    return entry


def cmd_add_cross_finding(args):
    run_dir = os.path.abspath(args.run)
    state = load_run(run_dir)
    if state["mode"] != "M2":
        print("[ERROR] Cross-identification (X1) is disabled in M1 (empty workspace) mode.", file=sys.stderr)
        sys.exit(1)

    if getattr(args, "json_file", None):
        loaded = read_json(os.path.abspath(args.json_file))
        items = loaded if isinstance(loaded, list) else [loaded]
    elif getattr(args, "stdin", False):
        loaded = json.loads(sys.stdin.read())
        items = loaded if isinstance(loaded, list) else [loaded]
    else:
        items = [{
            "type": args.type,
            "priority": args.priority,
            "ext_ids": args.ext_ids,
            "local_ids": args.local_ids,
            "tier": args.tier,
            "finding": args.finding,
            "action": args.action,
            "verify_step": args.verify_step or ""
        }]

    evidence = read_json(os.path.join(run_dir, "evidence_store.json"))
    valid_ext = set(e["id"] for e in evidence)
    profile = read_json(os.path.join(run_dir, "local_profile.json"))
    profile_map = dict((p["id"], p) for p in profile)
    cf_path = os.path.join(run_dir, "cross_findings.json")
    findings = read_json(cf_path)

    added = []
    for idx, item in enumerate(items, 1):
        try:
            entry = _insert_cross_finding(findings, valid_ext, profile_map, item)
            added.append(entry)
        except ValueError as e:
            print("[ERROR] Cross finding #{}: {}".format(idx, e), file=sys.stderr)
            sys.exit(1)

    write_json(cf_path, findings)
    for entry in added:
        append_trace(run_dir, "ADD_CROSS_FINDING", {
            "id": entry["id"], "type": entry["type"], "ext_ids": entry["ext_ids"],
            "local_refs": entry["local_refs"], "tier": entry["tier"]
        })
    if len(added) == 1:
        e = added[0]
        print("[OK] Added cross finding [{}] ({} / {}) anchoring [{}] <-> [{}]".format(
            e["id"], e["type"], e["priority"], ", ".join(e["ext_ids"]), ", ".join(e["local_refs"])
        ))
    else:
        print("[OK] Added {} cross findings: {}".format(len(added), ", ".join(e["id"] for e in added)))


def cmd_log_critique(args):
    run_dir = os.path.abspath(args.run)
    load_run(run_dir)
    crit_path = os.path.join(run_dir, "critique_log.json")
    evidence = read_json(os.path.join(run_dir, "evidence_store.json"))
    valid_ext = set(e["id"] for e in evidence)
    log = read_json(crit_path) if os.path.isfile(crit_path) else []

    if args.json_file:
        loaded = read_json(os.path.abspath(args.json_file))
        items = loaded if isinstance(loaded, list) else [loaded]
    elif args.stdin:
        loaded = json.loads(sys.stdin.read())
        items = loaded if isinstance(loaded, list) else [loaded]
    else:
        items = [{
            "id": args.id or "",
            "type": args.type or "",
            "initial_claim": args.initial_claim or "",
            "question": args.question or "",
            "related_ev_ids": args.related_ev_ids or "",
            "verdict": args.verdict or "",
            "resolution": args.resolution or "",
            "followup_ev_ids": args.followup_ev_ids or ""
        }]

    def _parse_ids(raw):
        if isinstance(raw, list):
            return [str(x).strip().strip("[]") for x in raw if str(x).strip()]
        return [x.strip().strip("[]") for x in re.split(r"[,;\s]+", str(raw or "")) if x.strip()]

    saved = []
    for idx, it in enumerate(items, 1):
        req_id = str(it.get("id") or "").strip().upper()
        existing = next((c for c in log if c["id"] == req_id), None) if req_id else None
        rel_ids = _parse_ids(it.get("related_ev_ids"))
        fup_ids = _parse_ids(it.get("followup_ev_ids"))
        for eid in rel_ids + fup_ids:
            if eid not in valid_ext:
                print("[ERROR] Critique #{}: unknown evidence ID '{}' not in D1.".format(idx, eid), file=sys.stderr)
                sys.exit(1)
        if existing:
            if it.get("type"):
                t = str(it["type"]).strip().upper()
                if t not in CRITIQUE_TYPES:
                    print("[ERROR] Critique #{}: invalid type '{}'.".format(idx, t), file=sys.stderr)
                    sys.exit(1)
                existing["type"] = t
            if it.get("initial_claim"):
                existing["initial_claim"] = str(it["initial_claim"]).strip()
            if it.get("question"):
                existing["question"] = str(it["question"]).strip()
            if rel_ids:
                existing["related_ev_ids"] = list(dict.fromkeys(existing.get("related_ev_ids", []) + rel_ids))
            if fup_ids:
                existing["followup_ev_ids"] = list(dict.fromkeys(existing.get("followup_ev_ids", []) + fup_ids))
            if it.get("resolution"):
                existing["resolution"] = str(it["resolution"]).strip()
            if it.get("verdict"):
                v = str(it["verdict"]).strip().upper()
                if v not in CRITIQUE_VERDICTS:
                    print("[ERROR] Critique #{}: invalid verdict '{}'.".format(idx, v), file=sys.stderr)
                    sys.exit(1)
                existing["verdict"] = v
            if existing.get("verdict", "OPEN") != "OPEN" and len(existing.get("resolution", "")) < 10:
                print("[ERROR] Critique {}: verdict '{}' requires resolution (>=10 chars).".format(existing["id"], existing["verdict"]), file=sys.stderr)
                sys.exit(1)
            existing["updated_at"] = utc_now()
            saved.append(existing)
        else:
            t = str(it.get("type") or "").strip().upper()
            if t not in CRITIQUE_TYPES:
                print("[ERROR] Critique #{}: invalid type '{}' (expected {}).".format(idx, t, "/".join(CRITIQUE_TYPES)), file=sys.stderr)
                sys.exit(1)
            claim = str(it.get("initial_claim") or "").strip()
            q = str(it.get("question") or "").strip()
            if len(claim) < 8 or len(q) < 8:
                print("[ERROR] Critique #{}: initial_claim (>=8 chars) and question (>=8 chars) are required.".format(idx), file=sys.stderr)
                sys.exit(1)
            v = str(it.get("verdict") or "OPEN").strip().upper()
            if v not in CRITIQUE_VERDICTS:
                print("[ERROR] Critique #{}: invalid verdict '{}'.".format(idx, v), file=sys.stderr)
                sys.exit(1)
            res_txt = str(it.get("resolution") or "").strip()
            if v != "OPEN" and len(res_txt) < 10:
                print("[ERROR] Critique #{}: resolved verdict '{}' requires resolution (>=10 chars).".format(idx, v), file=sys.stderr)
                sys.exit(1)
            cid = "C-{:03d}".format(len(log) + 1)
            entry = {
                "id": cid, "type": t, "initial_claim": claim, "question": q,
                "related_ev_ids": rel_ids, "followup_ev_ids": fup_ids,
                "verdict": v, "resolution": res_txt,
                "created_at": utc_now(), "updated_at": utc_now()
            }
            log.append(entry)
            saved.append(entry)

    write_json(crit_path, log)
    resolved_cnt = sum(1 for c in log if c.get("verdict", "OPEN") != "OPEN")
    append_trace(run_dir, "CRITIQUE", {"ids": [c["id"] for c in saved], "resolved": resolved_cnt, "total": len(log)})
    print("[OK] R1 critique log updated: {} (resolved {}/{})".format(
        ", ".join("{}({}:{})".format(c["id"], c["type"], c["verdict"]) for c in saved), resolved_cnt, len(log)
    ))


def cmd_add_cross_domain(args):
    run_dir = os.path.abspath(args.run)
    state = load_run(run_dir)
    seed_dir = load_source_directory()
    xd_path = os.path.join(run_dir, "cross_domain_store.json")
    evidence = read_json(os.path.join(run_dir, "evidence_store.json"))
    valid_ext = set(e["id"] for e in evidence)
    store = read_json(xd_path) if os.path.isfile(xd_path) else []

    if args.json_file:
        loaded = read_json(os.path.abspath(args.json_file))
        items = loaded if isinstance(loaded, list) else [loaded]
    elif args.stdin:
        loaded = json.loads(sys.stdin.read())
        items = loaded if isinstance(loaded, list) else [loaded]
    else:
        items = [{
            "source_domain": args.source_domain or "",
            "target_bottleneck": args.target_bottleneck or "",
            "primary_ev_ids": args.primary_ev_ids or "",
            "mechanism_title": args.mechanism_title or "",
            "source": args.source or "",
            "date": args.date or "",
            "authority": args.authority or "",
            "rel_score": getattr(args, "rel_score", None),
            "rcs": args.rcs if args.rcs is not None else 8.0,
            "quote": args.quote or "",
            "snapshot_sha256": getattr(args, "snapshot_sha256", "") or "",
            "raw_text": getattr(args, "raw_text", "") or "",
            "isomorphic_mapping": args.isomorphic_mapping or "",
            "transfer_hypothesis": args.transfer_hypothesis or "",
            "mismatch_bounds": args.mismatch_bounds or ""
        }]

    saved = []
    for idx, it in enumerate(items, 1):
        sd = str(it.get("source_domain") or "").strip()
        tb = str(it.get("target_bottleneck") or "").strip()
        mt = str(it.get("mechanism_title") or it.get("title") or "").strip()
        src = str(it.get("source") or it.get("url") or "").strip()
        q = str(it.get("quote") or "").strip()
        mp = str(it.get("isomorphic_mapping") or "").strip()
        hyp = str(it.get("transfer_hypothesis") or "").strip()
        mb = str(it.get("mismatch_bounds") or "").strip()
        date_str = str(it.get("date", "") or "").strip()
        auth_str = str(it.get("authority", "") or "").strip()
        raw_rel_in = it.get("rel_score") if it.get("rel_score") is not None else it.get("rcs", 8.0)
        raw_rel = float(raw_rel_in if raw_rel_in is not None else 8.0)
        raw_pids = it.get("primary_ev_ids", "")
        pids = [str(x).strip().strip("[]") for x in raw_pids] if isinstance(raw_pids, list) else [x.strip().strip("[]") for x in re.split(r"[,;\s]+", str(raw_pids or "")) if x.strip()]
        if not sd or len(tb) < 10 or not mt or not src or not q or len(mp) < 15 or len(hyp) < 12 or len(mb) < 12 or not pids:
            print("[ERROR] Cross-domain #{}: requires source_domain, target_bottleneck(>=10), primary_ev_ids, mechanism_title, source, quote, isomorphic_mapping(>=15), transfer_hypothesis(>=12), mismatch_bounds(>=12).".format(idx), file=sys.stderr)
            sys.exit(1)
        rcs_eval = gc.compute_engine_rcs("S2", src, auth_str, date_str, state.get("time_window", "2024-2026"), raw_rel, seed_dir=seed_dir)
        rcs = rcs_eval["score"]
        if rcs < DEFAULT_MIN_RCS or rcs > 10.0:
            print("[ERROR] Cross-domain #{}: Engine-computed RCS={} must be in [5.0, 10.0].".format(idx, rcs), file=sys.stderr)
            sys.exit(1)
        for pid in pids:
            if pid not in valid_ext:
                print("[ERROR] Cross-domain #{}: unknown primary_ev_id '{}' not in D1.".format(idx, pid), file=sys.stderr)
                sys.exit(1)

        if rcs_eval["breakdown"]["auth"] < gc.DEFAULT_MIN_AUTH:
            print("[ERROR] Cross-domain #{}: AUTH={} < hard gate {}.".format(idx, rcs_eval["breakdown"]["auth"], gc.DEFAULT_MIN_AUTH), file=sys.stderr)
            sys.exit(1)

        snap_sha = str(it.get("snapshot_sha256", "") or "").strip().lower()
        snap_bytes = 0
        snap_text = ""
        snap_prov = ""
        if str(it.get("raw_text", "") or "").strip():
            snap = gc.store_snapshot(run_dir, src, str(it.get("raw_text")), title=mt, provenance="agent_supplied")
            snap_sha = snap["sha256"]
            snap_bytes = snap["bytes"]
            snap_text = str(it.get("raw_text"))
            snap_prov = snap["provenance"]
        elif snap_sha:
            so = gc.read_snapshot(run_dir, snap_sha)
            if not so or not so["integrity_ok"]:
                print("[ERROR] Cross-domain #{}: snapshot_sha256 '{}' not found or corrupted.".format(idx, snap_sha), file=sys.stderr)
                sys.exit(1)
            snap_text = so["content"]
            snap_bytes = len(snap_text.encode("utf-8"))
            snap_prov = so.get("meta", {}).get("provenance") or "agent_supplied"

        q_grd = {"status": "NO_SNAPSHOT", "score": None, "segments_checked": 0}
        if snap_text:
            qc = gc.verify_quote_against_snapshot(q, snap_text, gc.QUOTE_GROUNDING_THRESHOLD)
            if not qc["ok"]:
                print("[ERROR] Cross-domain #{}: Quote Grounding FAILED ({}, score={} < {}).".format(idx, qc["status"], qc["score"], gc.QUOTE_GROUNDING_THRESHOLD), file=sys.stderr)
                sys.exit(1)
            q_grd = {"status": "VERIFIED", "score": qc["score"], "segments_checked": qc["segments_checked"]}

        xid = "XD-{:03d}".format(len(store) + 1)
        entry = {
            "id": xid, "source_domain": sd, "target_bottleneck": tb, "primary_ev_ids": pids,
            "mechanism_title": mt, "source": src, "canonical_source": gc.canonicalize_source_key(src),
            "date": date_str, "authority": auth_str, "rcs_score": rcs, "rcs_breakdown": rcs_eval["breakdown"],
            "quote": q, "quote_grounding": q_grd, "isomorphic_mapping": mp, "transfer_hypothesis": hyp,
            "mismatch_bounds": mb, "tier": "INFERRED_HYPOTHESIS",
            "snapshot_sha256": snap_sha, "snapshot_bytes": snap_bytes,
            "snapshot_provenance": snap_prov if snap_sha else "", "added_at": utc_now()
        }
        store.append(entry)
        saved.append(entry)

    write_json(xd_path, store)
    append_trace(run_dir, "ADD_CROSS_DOMAIN", {"ids": [x["id"] for x in saved], "domains": list(dict.fromkeys(x["source_domain"] for x in saved))})
    print("[OK] Added {} cross-domain transfer card(s) [INFERRED_HYPOTHESIS]: {} (total: {})".format(
        len(saved), ", ".join("{}({})".format(x["id"], x["source_domain"]) for x in saved), len(store)
    ))


def cmd_export_context(args):
    run_dir = os.path.abspath(args.run)
    state = load_run(run_dir)
    evidence = read_json(os.path.join(run_dir, "evidence_store.json"))
    anchors = read_json(os.path.join(run_dir, "anchors.json"))
    local_profile = read_json(os.path.join(run_dir, "local_profile.json"))
    cross = read_json(os.path.join(run_dir, "cross_findings.json"))
    crit_path = os.path.join(run_dir, "critique_log.json")
    xd_path = os.path.join(run_dir, "cross_domain_store.json")
    critique_log = read_json(crit_path) if os.path.isfile(crit_path) else []
    xdom_cards = read_json(xd_path) if os.path.isfile(xd_path) else []
    sw = state.get("stage_weights", {})

    # Order stages by descending weight so writing naturally prioritizes CORE tracks!
    weighted_order = sorted(
        state["active_stages"],
        key=lambda st: (-sw.get(st, {}).get("weight", 2), STAGE_ORDER.index(st))
    )

    depth = str(state.get("depth", "standard")).lower()
    depth_writing_guide = {
        "quick": "快速决策简报：聚焦高信号结论、1 张核心路线对比表与明确边界（>= 10 个实质分析块，DEEP 卡片利用率 >= 80%）。",
        "standard": "标准深度技术分析：包含技术谱系与演进脉络、各 CORE 阶段机制深拆、跨文献定量对比表（注明指标可比性）、跨源交叉验证及选型决策矩阵（>= 20 个实质分析块，>= 1 张对比表，DEEP 卡片利用率 >= 80%）。",
        "deep": "专著级深度综合研究：按主题/技术路线重组（严禁按阶段流水账式逐条复述），深入拆解核心算法/工程机制、完整跨文献定量基准对齐表（含数据集/指标口径差异）、跨源三角印证（论文↔工程↔标准/专利/产业）、场景化选型决策矩阵及未解争议分析（>= 30 个实质分析块，>= 2 张对比表，DEEP 卡片利用率 >= 80%）。"
    }

    lines = [
        "# zResearch Synthesis Context Packet (Weight-Prioritized)",
        "- **Topic**: {}".format(state["topic"]),
        "- **W_MODE**: {}".format(state["mode"]),
        "- **Depth**: `{}`".format(depth),
        "- **Weight Profile**: `{}`".format(state.get("weight_profile", "balanced")),
        "- **Objective**: {}".format(state["objective"].replace("\n", " | ")),
        "- **Accumulated Anchors**: {}".format(", ".join(anchors.get("all_anchors", []))),
    ]
    if state.get("exclusions"):
        lines.append("- **Exclusions**: {}".format(" ; ".join(state["exclusions"])))
    lines.extend([
        "",
        "## Pre-Synthesis Analytical Scaffolding (READ BEFORE DRAFTING PART I)",
        "- **Depth Target (`{}`)**: {}".format(depth, depth_writing_guide.get(depth, depth_writing_guide["standard"])),
        "- **Anti-Shallow Discipline**: Do NOT merely paraphrase cards one by one in stage order. Group by technical routes/themes, unpack concrete mechanisms & numbers from DEEP cards, compare conflicting claims across sources, and state metric comparability caveats."
    ])

    # 1. Must-Synthesize Deep Cards Checklist (enforced by D_UTIL >= 80% in verify)
    deep_cards = [e for e in evidence if e.get("read_depth") == "deep"]
    deep_cards.sort(key=lambda x: (-sw.get(x["stage"], {}).get("weight", 2), -x.get("rcs_score", 0), x["id"]))
    if deep_cards:
        lines.append("\n### Must-Synthesize DEEP Cards ({} total · V1 requires D_UTIL >= 80% cited in Part I)".format(len(deep_cards)))
        for dc in deep_cards:
            lines.append("- `[{}]` ({} · RCS {}/10) {}".format(dc["id"], dc["stage"], dc["rcs_score"], dc["title"]))

    # 2. Cross-Stage Anchor Overlap Map (normalized: "Isaac Lab" == "IsaacLab")
    anchor_map = {}
    for ev in evidence:
        for anc in (ev.get("anchors") or []):
            norm = gc.normalize_anchor_key(anc)
            if len(norm) < 2:
                continue
            slot = anchor_map.setdefault(norm, {"label": str(anc).strip(), "stages": set(), "ids": []})
            slot["stages"].add(ev["stage"])
            if ev["id"] not in slot["ids"]:
                slot["ids"].append(ev["id"])
    cross_anchors = [v for v in anchor_map.values() if len(v["stages"]) >= 2]
    cross_anchors.sort(key=lambda x: (-len(x["stages"]), -len(x["ids"]), x["label"].lower()))
    if cross_anchors:
        lines.append("\n### Cross-Stage Anchor Overlap Map (Use These to Triangulate Across Sources)")
        for ca in cross_anchors[:15]:
            st_list = ", ".join(sorted(ca["stages"], key=lambda s: STAGE_ORDER.index(s) if s in STAGE_ORDER else 99))
            id_list = " ".join("`[{}]`".format(x) for x in ca["ids"])
            lines.append("- **{}** (spans {}): {}".format(ca["label"], st_list, id_list))

    lines.extend([
        "",
        "## Writing Attention Allocation (Follow Strictly to Prevent Focus Dilution)"
    ])
    for st in weighted_order:
        wi = sw.get(st, {"weight": 2, "tier": "SUPPORT", "share": 0.2})
        depth_hint = "深度机制拆解 + 跨文献定量对比表 + 工程/局限评析" if wi["tier"] == "CORE" else ("跨源交叉印证与支撑综合" if wi["tier"] == "SUPPORT" else "2-3 条高信噪比外围信号")
        lines.append("- `{}` {} — **{}** (`w={}`, 占比 `{:.0%}`) → 建议篇幅：{}".format(
            st, STAGE_REGISTRY[st]["name"].split(" (")[0], wi["tier"], wi["weight"], wi.get("share", 0), depth_hint
        ))

    lines.append("\n## D1 · External Evidence Store (Grouped by Weight Priority)")
    for st in weighted_order:
        wi = sw.get(st, {"weight": 2, "tier": "SUPPORT", "share": 0.2})
        st_items = [e for e in evidence if e["stage"] == st]
        st_items.sort(key=lambda x: x.get("rcs_score", 0), reverse=True)
        lines.append("\n### {} · {} [{} | w={} | {:.0%}]".format(
            st, STAGE_REGISTRY[st]["name"], wi["tier"], wi["weight"], wi.get("share", 0)
        ))
        if not st_items:
            gap = state.get("stage_gaps", {}).get(st, "未记录缺口原因")
            lines.append("- *(无证据条目 — 缺口说明: {})*".format(gap))
            continue
        for ev in st_items:
            rd_tag = "DEEP READ" if ev.get("read_depth") == "deep" else "SNIPPET"
            lines.append("- **[{}]** `[{}]` {} (RCS: {}/10 | Date: {} | Authority: {})".format(
                ev["id"], rd_tag, ev["title"], ev["rcs_score"], ev["date"] or "N/A", ev["authority"] or "N/A"
            ))
            lines.append("  - Source: {}".format(ev["source"]))
            lines.append("  - Verbatim Quote: \"{}\"".format(ev["quote"]))
            if ev.get("summary"):
                lines.append("  - Summary: {}".format(ev["summary"]))
            if ev.get("read_depth") == "deep":
                lines.append("  - Method / Mechanism: {}".format(ev.get("method_details", "")))
                lines.append("  - Key Metrics / Specs: {}".format(ev.get("key_metrics", "")))
                lines.append("  - Limitations / Bounds: {}".format(ev.get("limitations", "")))
            elif ev.get("degraded_reason"):
                lines.append("  - Degraded to Snippet: {}".format(ev["degraded_reason"]))

    if state["mode"] == "M2":
        lines.append("\n## D2 · Verified Local Asset Profile (Ready-to-Paste Table for Part II §1)")
        lines.append("| 本地事实 ID | 本地文件锚点 | 维度 | 当前实现/方案摘要 |")
        lines.append("| --- | --- | --- | --- |")
        for lp in local_profile:
            lines.append("| `[{}]` | `[LOCAL:{}:{}]` | `{}` | {} |".format(
                lp["id"], lp["file"], lp["lines"], lp["category"], lp["summary"].replace("|", "/")
            ))

        lines.append("\n## X1 · Bidirectional Cross-ID Matrix (Ready-to-Paste Table for Part II §2)")
        lines.append("| 编号 | 维度 | 优先级 | 实证等级 | 外部证据锚点 | 本地文件锚点 | 核心判断 |")
        lines.append("| --- | --- | --- | --- | --- | --- | --- |")
        for cf in cross:
            ext_str = " ".join(["`[{}]`".format(x) for x in cf["ext_ids"]])
            loc_str = " ".join(["`[LOCAL:{}]`".format(x) for x in cf["local_refs"]])
            lines.append("| `[{}]` | `{}` | `{}` | `{}` | {} | {} | {} |".format(
                cf["id"], cf["type"], cf["priority"], cf["tier"], ext_str, loc_str, cf["finding"].replace("|", "/")
            ))

        lines.append("\n### X1 Action & Verification Details")
        for cf in cross:
            ext_str = ", ".join(["[{}]".format(x) for x in cf["ext_ids"]])
            loc_str = ", ".join(["`[LOCAL:{}]`".format(x) for x in cf["local_refs"]])
            lines.append("- **[{}]** [{} | {} | {}] {} ↔ {}".format(
                cf["id"], cf["type"], cf["priority"], cf["tier"], ext_str, loc_str
            ))
            lines.append("  - Finding: {}".format(cf["finding"]))
            lines.append("  - Action: {}".format(cf["action"]))
            if cf.get("verify_step"):
                lines.append("  - Verify: {}".format(cf["verify_step"]))

    if state.get("critic_enabled") or critique_log:
        lines.append("\n## R1 · Critic Follow-Up Evolution Log (Ready-to-Paste Table for Part I `结论演化与反证核查`)")
        lines.append("| 追查编号 | 类型 | 初版判断 | 追查核心问题 | 核查结论 | 补证锚点 | 结论演化说明 |")
        lines.append("| --- | --- | --- | --- | --- | --- | --- |")
        for c in critique_log:
            fids = " ".join(["`[{}]`".format(x) for x in c.get("followup_ev_ids", [])]) or "-"
            lines.append("| `[{}]` | `{}` | {} | {} | `{}` | {} | {} |".format(
                c["id"], c["type"], c["initial_claim"].replace("|", "/"), c["question"].replace("|", "/"),
                c.get("verdict", "OPEN"), fids, (c.get("resolution") or "(待补查)").replace("|", "/")
            ))

    if state.get("cross_domain") or xdom_cards:
        lines.append("\n## XDOM · Cross-Domain Analogical Transfer Cards (ALL tagged `INFERRED_HYPOTHESIS`)")
        lines.append("| 编号 | 相邻领域 | 对应本领域瓶颈 | 结构同构映射 | 可迁移假设 (`INFERRED_HYPOTHESIS`) | 失效边界 |")
        lines.append("| --- | --- | --- | --- | --- | --- |")
        for xd in xdom_cards:
            pids = " ".join(["`[{}]`".format(x) for x in xd.get("primary_ev_ids", [])])
            lines.append("| `[{}]` | {} | {} ({}) | {} | {} | {} |".format(
                xd["id"], xd["source_domain"].replace("|", "/"), xd["target_bottleneck"].replace("|", "/"),
                pids, xd["isomorphic_mapping"].replace("|", "/"), xd["transfer_hypothesis"].replace("|", "/"),
                xd["mismatch_bounds"].replace("|", "/")
            ))

    out_path = os.path.join(run_dir, "synthesis_context.md")
    write_text(out_path, "\n".join(lines) + "\n")
    print("[OK] Exported weight-prioritized context to: {}".format(out_path))
    print("  Next: Draft unified report at {}".format(os.path.join(state["outputs_dir"], "report.md")))
    if state["mode"] == "M1":
        print("  (Mode M1: write Part I ONLY; do NOT write Part II project advisory)")
    else:
        print("  (Mode M2: write BOTH Part I Research AND Part II Project Advisory inside outputs/report.md)")


def strip_auto_appendix(md_text):
    idx = md_text.find(APPENDIX_MARKER)
    if idx != -1:
        return md_text[:idx].rstrip()
    return md_text.rstrip()


def compute_citation_coverage(md_text, valid_ids, valid_xd_ids=None):
    return gc.compute_sentence_citation_coverage(md_text, valid_ids, valid_xd_ids)


def cmd_audit_claims(args):
    """Extract cited claims from Part I OR record independent Verifier verdicts -> CITE_PREC."""
    run_dir = os.path.abspath(args.run)
    load_run(run_dir)
    audit_path = os.path.join(run_dir, "claims_audit.json")
    evidence = read_json(os.path.join(run_dir, "evidence_store.json"))
    xd_path = os.path.join(run_dir, "cross_domain_store.json")
    xdom_cards = read_json(xd_path) if os.path.isfile(xd_path) else []
    report_path = os.path.join(run_dir, "outputs", "report.md")
    if not os.path.isfile(report_path):
        print("[ERROR] report.md not found at {}".format(report_path), file=sys.stderr)
        sys.exit(1)

    body_text = strip_auto_appendix(read_text(report_path))
    p2_m = gc.PART2_HEADING_LINE_RE.search(body_text)
    part1_text = body_text[:p2_m.start()].rstrip() if p2_m else body_text
    part1_sha = gc.sha256_hex(part1_text.encode("utf-8"))

    verdicts = None
    if getattr(args, "verdicts_file", None):
        loaded = read_json(os.path.abspath(args.verdicts_file))
        verdicts = loaded if isinstance(loaded, list) else loaded.get("verdicts", [])
    elif getattr(args, "stdin", False):
        loaded = json.loads(sys.stdin.read())
        verdicts = loaded if isinstance(loaded, list) else loaded.get("verdicts", [])

    if not verdicts:
        max_c = max(5, min(40, int(getattr(args, "max_claims", 25) or 25)))
        claims = gc.extract_cited_claims_for_audit(
            part1_text, evidence, xdom_cards, max_claims=max_c,
            snapshot_loader=lambda sha: gc.read_snapshot(run_dir, sha)
        )
        payload = {
            "version": VERSION,
            "report_sha256": part1_sha,
            "extracted_at": utc_now(),
            "status": "EMPTY" if not claims else "PENDING",
            "total_claims": len(claims),
            "evaluated": 0, "supported": 0, "partial": 0, "unsupported": 0,
            "cite_precision": None,
            "claims": [dict(c, verdict="PENDING", reason="") for c in claims]
        }
        write_json(audit_path, payload)
        append_trace(run_dir, "AUDIT_CLAIMS", {"action": "extract", "total_claims": len(claims), "report_sha256": part1_sha[:12]})
        print("[CLAIMS EXTRACTED: {} hash-sampled claims -> {} (report_sha256={})]".format(len(claims), audit_path, part1_sha[:12]))
        for c in claims:
            print("- {} ({}): {}".format(c["claim_id"], ",".join(c["cited_ids"]), c["claim_text"]))
            for k in c["cited_cards"]:
                pass_txt = ""
                if k.get("evidence_passages"):
                    pass_txt = " | raw_passages=" + " || ".join(str(p)[:180] for p in k["evidence_passages"])
                print("    [{}] (prov={}, grd={}) quote=\"{}\"{}".format(
                    k["id"], k.get("snapshot_provenance", "none"), k.get("quote_grounded", "N/A"), str(k.get("quote", ""))[:160], pass_txt
                ))
        return

    if not os.path.isfile(audit_path):
        print("[ERROR] Run 'audit-claims' without --verdicts-file first.", file=sys.stderr)
        sys.exit(1)
    existing = read_json(audit_path)
    if existing.get("report_sha256") and existing["report_sha256"] != part1_sha:
        print("[ERROR] STALE claims_audit.json: report.md Part I changed since extraction. Re-run 'audit-claims' without verdicts first.", file=sys.stderr)
        sys.exit(1)
    by_id = dict((c["claim_id"], c) for c in existing.get("claims", []))
    for idx, v in enumerate(verdicts, 1):
        cid = str(v.get("claim_id") or v.get("id") or "").strip().upper()
        verd = str(v.get("verdict") or "").strip().upper()
        if cid not in by_id:
            print("[ERROR] Verdict #{}: unknown claim_id '{}'".format(idx, cid), file=sys.stderr)
            sys.exit(1)
        if verd not in gc.CLAIM_VERDICTS:
            print("[ERROR] Verdict #{}: invalid verdict '{}' (expected SUPPORTED|PARTIAL|UNSUPPORTED)".format(idx, verd), file=sys.stderr)
            sys.exit(1)
        by_id[cid]["verdict"] = verd
        by_id[cid]["reason"] = str(v.get("reason", "")).strip()
        by_id[cid]["audited_at"] = utc_now()

    eval_c = [c for c in existing["claims"] if c.get("verdict") in gc.CLAIM_VERDICTS]
    sup = sum(1 for c in eval_c if c["verdict"] == "SUPPORTED")
    par = sum(1 for c in eval_c if c["verdict"] == "PARTIAL")
    uns = sum(1 for c in eval_c if c["verdict"] == "UNSUPPORTED")
    all_eval = (len(eval_c) == int(existing.get("total_claims", len(existing["claims"]))))
    prec = round((sup + 0.5 * par) / float(len(eval_c)), 4) if eval_c else 0.0
    if not all_eval:
        st = "INCOMPLETE"
    else:
        st = "PASS" if (eval_c and prec >= gc.CITE_PREC_THRESHOLD and uns == 0) else "NEEDS_PATCH"
    existing.update({
        "evaluated": len(eval_c), "supported": sup, "partial": par, "unsupported": uns,
        "cite_precision": prec, "status": st, "updated_at": utc_now()
    })
    write_json(audit_path, existing)
    append_trace(run_dir, "AUDIT_CLAIMS", {"action": "verdicts", "evaluated": len(eval_c), "total": existing["total_claims"], "cite_precision": prec, "unsupported": uns, "status": st})
    print("[CLAIM AUDIT {}] CITE_PREC={:.0%} ({}S / {}P / {}U; evaluated {}/{})".format(st, prec, sup, par, uns, len(eval_c), existing["total_claims"]))


def _format_source_md(source, authority=""):
    src = str(source or "").strip().replace("|", "/")
    auth = str(authority or "").strip().replace("|", "/")
    if re.match(r"^https?://", src, re.I):
        label = src
        try:
            from urllib.parse import urlparse
            parsed = urlparse(src)
            host = (parsed.netloc or "").replace("www.", "")
            path = (parsed.path or "").rstrip("/")
            if host:
                if path and len(path) <= 34:
                    label = host + path
                elif path:
                    parts = [p for p in path.split("/") if p]
                    tail = "/".join(parts[:2])
                    if len(tail) > 30:
                        tail = tail[:27] + "…"
                    label = host + "/" + tail + ("/…" if len(parts) > 2 else "")
                else:
                    label = host
        except Exception:
            pass
        if len(label) > 52:
            label = label[:49] + "…"
        link = "[{}]({})".format(label, src)
        return "{} · {}".format(link, auth) if auth else link
    if src and auth:
        return "{} · {}".format(src, auth)
    return src or auth or "-"


def _count_markdown_tables(md_text):
    cnt = 0
    lines = md_text.splitlines()
    in_code = False
    for i, raw in enumerate(lines):
        s = raw.strip()
        if s.startswith("```"):
            in_code = not in_code
            continue
        if in_code:
            continue
        if "|" in s and i + 1 < len(lines) and re.match(r"^\|?[\s:-]+\|[\s|:-]+$", lines[i + 1].strip()):
            cnt += 1
    return cnt


def build_appendix_markdown(state, evidence, cross, xdom_cards=None):
    """Auto-generated O3 Appendix appended idempotently to outputs/report.md."""
    sw = state.get("stage_weights", {})
    xd_list = list(xdom_cards or [])
    lines = [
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
    ]
    for st in state["active_stages"]:
        wi = sw.get(st, {"weight": 2, "tier": "SUPPORT"})
        st_items = [e for e in evidence if e["stage"] == st]
        if not st_items:
            gap = state.get("stage_gaps", {}).get(st, "无记录")
            lines.append("| - | `{}` `{}` | - | *(阶段缺口：{})* | - | - |".format(
                st, wi["tier"], gap.replace("|", "/")
            ))
            continue
        for e in st_items:
            rd = "DEEP" if e.get("read_depth") == "deep" else ("DEGRADED" if e.get("degraded_reason") else "SNIPPET")
            src_disp = _format_source_md(e.get("source", ""), e.get("authority", ""))
            title_cell = "**{}** — {}".format(e["title"].replace("|", "/"), src_disp)
            lines.append("| `[{}]` | `{}` `{}` | `{}` | {} | {}/10 | {} |".format(
                e["id"], st, wi["tier"], rd, title_cell, e["rcs_score"], e["date"] or "-"
            ))

    lines.append("")
    lines.append("### B. 关键原文逐字摘录与深读卡片（Quotes & Deep-Read Cards）")
    for e in evidence:
        rd_tok = "DEEP" if e.get("read_depth") == "deep" else ("DEGRADED" if e.get("degraded_reason") else "SNIPPET")
        st_name = STAGE_REGISTRY.get(e["stage"], {}).get("name", e["stage"]).split(" (")[0]
        src_disp = _format_source_md(e.get("source", ""), e.get("authority", ""))
        lines.append("")
        lines.append("#### `[{}]` `{}` · {}".format(e["id"], rd_tok, e["title"]))
        lines.append("- **元信息**：`{}` {} · RCS `{}/10` · `{}` · {}".format(
            e["stage"], st_name, e["rcs_score"], e["date"] or "-", src_disp
        ))
        lines.append("")
        lines.append("> {}".format(str(e.get("quote", "")).replace("\n", " ").strip()))
        lines.append("")
        if e.get("read_depth") == "deep":
            lines.append("- **核心机制 / 条款**：{}".format(e.get("method_details", "")))
            lines.append("- **定量指标 / 参数**：{}".format(e.get("key_metrics", "")))
            lines.append("- **局限与边界**：{}".format(e.get("limitations", "")))
        elif e.get("degraded_reason"):
            lines.append("- **深读降级说明**：{}".format(e["degraded_reason"]))
        elif e.get("summary"):
            lines.append("- **要点摘要**：{}".format(e["summary"]))

    if xd_list:
        lines.append("")
        lines.append("### B2. 跨领域同构机制启发卡片（XDOM · `INFERRED_HYPOTHESIS`）")
        for xd in xd_list:
            src_disp = _format_source_md(xd.get("source", ""), xd.get("authority") or xd.get("source_domain", ""))
            snap_meta = " · 快照 `{}`".format(xd["snapshot_sha256"][:12]) if xd.get("snapshot_sha256") else ""
            p_ids = " ".join("`[{}]`".format(x) for x in xd.get("primary_ev_ids", []))
            lines.append("")
            lines.append("#### `[{}]` `INFERRED_HYPOTHESIS` · {} — {}".format(
                xd["id"], xd.get("source_domain", ""), xd.get("mechanism_title", "")
            ))
            lines.append("- **元信息**：相邻领域 `{}` · RCS `{}/10` · 锚定瓶颈 {} · {}{}".format(
                xd.get("source_domain", ""), xd.get("rcs_score", 8.0), p_ids or "-", src_disp, snap_meta
            ))
            lines.append("")
            lines.append("> {}".format(str(xd.get("quote", "")).replace("\n", " ").strip()))
            lines.append("")
            lines.append("- **对应本领域瓶颈**：{}".format(xd.get("target_bottleneck", "")))
            lines.append("- **结构同构映射**：{}".format(xd.get("isomorphic_mapping", "")))
            lines.append("- **可迁移假设**：{}".format(xd.get("transfer_hypothesis", "")))
            lines.append("- **失效边界（不可照搬差异）**：{}".format(xd.get("mismatch_bounds", "")))

    lines.append("")
    lines.append("### C. 待人工核验清单（Verification Gap Checklist）")
    if state.get("stage_gaps"):
        for st, reason in sorted(state["stage_gaps"].items()):
            lines.append("- [ ] **阶段缺口 `{}`**：{}".format(st, reason))
    for xd in xd_list:
        lines.append("- [ ] **跨领域启发验证 `[{}]`** (`{}` · `INFERRED_HYPOTHESIS`)：验证「{}」在失效边界「{}」下的可行性".format(
            xd["id"], xd.get("source_domain", ""), xd.get("transfer_hypothesis", ""), xd.get("mismatch_bounds", "")
        ))
    degraded_evs = [e for e in evidence if e.get("degraded_reason")]
    for e in degraded_evs:
        lines.append("- [ ] **深读降级 `{}`**（{}）：{}（建议人工补充查阅全文）".format(
            e["id"], e["title"], e["degraded_reason"]
        ))
    if state["mode"] == "M2":
        pending = [c for c in cross if c["tier"] in ("INFERRED_HYPOTHESIS", "LAB_CHECK_REQUIRED")]
        for c in pending:
            ext_md = " ".join("`[{}]`".format(x) for x in c.get("ext_ids", []))
            lines.append("- [ ] **`[{}]`** (`{}` | `{}`)：{} — 锚点 {} ↔ `{}`".format(
                c["id"], c["tier"], c["priority"], c["finding"],
                ext_md, ", ".join(c["local_refs"])
            ))
            if c.get("verify_step"):
                lines.append("  - 建议验证动作：{}".format(c["verify_step"]))
    lines.append("- [ ] 抽查正文中高权重核心源 (`CORE`) 的关键指标与上方原文摘录是否一致。")
    if state["mode"] == "M2":
        lines.append("- [ ] 核对 Part II 中 `P0` 优先改造项与团队实际算力/排期约束。")
    lines.append("")
    return "\n".join(lines)


def build_outputs_readme(state, evidence, cross, verify_result):
    """Generate the fixed outputs/README.md executive summary & audit card."""
    sw = state.get("stage_weights", {})
    stage_counts = {}
    stage_deep_counts = {}
    for e in evidence:
        stage_counts[e["stage"]] = stage_counts.get(e["stage"], 0) + 1
        if e.get("read_depth") == "deep":
            stage_deep_counts[e["stage"]] = stage_deep_counts.get(e["stage"], 0) + 1

    mode_desc = "M1 空目录模式（仅输出领域调研 + 证据附录）" if state["mode"] == "M1" else "M2 非空目录模式（合并输出领域调研 + 双向锚定项目演进建议 + 证据附录）"

    lines = [
        "# zResearch 交付总览：{}".format(state["topic"]),
        "",
        "## 1. 交付文件清单（固定 3 件套）",
        "| 文件 | 用途 | 推荐打开方式 |",
        "| --- | --- | --- |",
        "| [`report.html`](report.html) | **统一单色工程规格书 HTML**（含 Part I" + (" + Part II 演进建议" if state["mode"] == "M2" else "") + " + 证据附录 + 点击引用弹出原文与深读抽屉） | 浏览器直接打开 / 打印导出 PDF |",
        "| [`report.md`](report.md) | **完整合并版 Markdown 源文件**（与 HTML 100% 同源，便于二次编辑或入库） | 任意 Markdown 编辑器 |",
        "| [`README.md`](README.md) | 本交付总览、阶段权重与深读达标卡 | 首页导读 |",
        "",
        "> 机器审计原始记录（`research.brief.md`、`evidence_store.json`、`local_profile.json`、`cross_findings.json`、`trace.jsonl`）保存在上一级运行目录 `../` 中，不污染交付目录。",
        "",
        "## 2. 运行摘要与注意力权重分配",
        "- **运行 ID**：`{}`".format(state["run_id"]),
        "- **工作模式**：`{}` — {}".format(state["mode"], mode_desc),
        "- **研究深度 / 权重模板**：`{}` · `{}`（时间窗：`{}`）".format(
            state.get("depth", "standard"), state.get("weight_profile", "balanced"), state.get("time_window") or "不限"
        ),
        "- **校验状态**：**{}**（Iter `{}/{}` · 生成时间 `{}`）".format(
            verify_result["status"], verify_result["iteration"], state["max_loops"], utc_now()
        ),
        "",
        "| 阶段 | 权重 | 优先级 | 占比 | 总实采 / 配额 | 深读 / 要求 | 缺口说明 |",
        "| --- | --- | --- | --- | --- | --- | --- |"
    ]
    for st in state["active_stages"]:
        wi = sw.get(st, {"weight": 2, "tier": "SUPPORT", "share": 0.2, "quota": 2, "deep_quota": 0})
        cnt = stage_counts.get(st, 0)
        dcnt = stage_deep_counts.get(st, 0)
        dq = wi.get("deep_quota", get_stage_deep_quota(state.get("depth", "standard"), wi.get("tier", "SUPPORT")))
        gap = state.get("stage_gaps", {}).get(st, "-")
        lines.append("| `{}` {} | `w={}` | `{}` | {:.0%} | {}/{} | {}/{} | {} |".format(
            st, STAGE_REGISTRY[st]["name"].split(" (")[0], wi["weight"], wi["tier"],
            wi.get("share", 0), cnt, wi.get("quota", 2), dcnt, dq, gap
        ))

    lines.extend([
        "",
        "## 3. V1 自动化校验指标（Verification Gate）",
        "| 校验指标 | 测量值 | 约束目标 | 结果 |",
        "| --- | --- | --- | --- |",
        "| 统一报告 `report.md` 存在性 | {} | REQUIRED | {} |".format(
            verify_result["report_exists"], "PASS" if verify_result["report_exists"] else "FAIL"
        ),
        "| 无效/悬空外部引用数 | {} | == 0 | {} |".format(
            len(verify_result["invalid_citations"]),
            "PASS" if len(verify_result["invalid_citations"]) == 0 else "FAIL"
        ),
        "| 引文原文落地核验 (`Q_GRD`) | {} | 100% VERBATIM (≥0.90) | {} |".format(
            verify_result.get("quote_grounding_str", "N/A"),
            "PASS" if verify_result.get("quote_grounding_ok", True) else "FAIL"
        ),
        "| 快照来源溯源 (`Provenance`) | {} | DEEP = engine_fetch / host_tool | {} |".format(
            verify_result.get("provenance_str", "N/A"),
            "PASS" if verify_result.get("quote_grounding_ok", True) else "FAIL"
        ),
        "| Part I 句子级引用覆盖率 (`C_COV`) | {:.1%} ({}/{} 句) | >= {:.0%} | {} |".format(
            verify_result["c_cov"], verify_result["cited_blocks"], verify_result["substantive_blocks"],
            state["cov_threshold"],
            "PASS" if verify_result["c_cov"] >= state["cov_threshold"] else "FAIL"
        ),
        "| 权重配额达成度 (`Q_k`) | {}/{} 阶段达标 | ALL MEET QUOTA OR LOGGED | {} |".format(
            verify_result["quota_met_stages"], len(state["active_stages"]),
            "PASS" if not verify_result["under_quota_stages"] else "FAIL"
        ),
        "| 资料深读纵深达标度 (`D_k`) | {} | DEPTH GATE (`{}` + SNAPSHOT) | {} |".format(
            verify_result["deep_read_summary"], state.get("depth", "standard"),
            "PASS" if not verify_result["under_deep_stages"] else "FAIL"
        ),
        "| Part I 深读证据利用率 (`D_UTIL`) | {} | >= {:.0%} | {} |".format(
            verify_result.get("deep_util_str", "N/A"),
            DEFAULT_DEEP_UTIL_THRESHOLD,
            "PASS" if verify_result.get("deep_util_ok", True) else "FAIL"
        ),
        "| 论断支持度核查 (`CITE_PREC`) | {} | >= {:.0%} · 0 UNSUPPORTED | {} |".format(
            verify_result.get("cite_prec_str", "N/A"),
            gc.CITE_PREC_THRESHOLD,
            "PASS" if verify_result.get("cite_prec_ok", True) else "FAIL"
        ),
        "| 双模结构合规性 (`M1`/`M2`) | {} | MODE INVARIANT | {} |".format(
            verify_result["mode_check_detail"],
            "PASS" if verify_result["mode_check_ok"] else "FAIL"
        ),
        "| 本地路径与行号真实性 (`P_VAL`) | {} | == 1.00 (M2) / N/A (M1) | {} |".format(
            verify_result["p_val_str"],
            "PASS" if verify_result["p_val_ok"] else "FAIL"
        ),
        "| 隐私防线阻断校验 (`P0`) | {} | == 0 UNRESOLVED | {} |".format(
            "0 未整改泄漏" if verify_result.get("privacy_ok", True) else "{} 项阻断".format(len(verify_result.get("unresolved_privacy_alerts", []))),
            "PASS" if verify_result.get("privacy_ok", True) else "FAIL"
        )
    ])

    if verify_result["issues"]:
        lines.append("\n## 4. 未关闭的校验项")
        for idx, iss in enumerate(verify_result["issues"], 1):
            lines.append("{}. {}".format(idx, iss))
    elif state["mode"] == "M2" and cross:
        lines.append("\n## 4. 核心演进建议速览（Part II 摘要）")
        for c in cross:
            lines.append("- **`[{}]`** (`{}` | `{}` | `{}`)：{}".format(
                c["id"], c["type"], c["priority"], c["tier"], c["finding"]
            ))

    return "\n".join(lines) + "\n"


def _render_unified_html(run_dir, state, evidence, verify_result, cross=None, xdom_cards=None):
    script_dir = os.path.dirname(os.path.abspath(__file__))
    if script_dir not in sys.path:
        sys.path.insert(0, script_dir)
    try:
        import render_spec_html
    except Exception as e:
        print("[WARN] Could not import render_spec_html: {}".format(e), file=sys.stderr)
        return None
    state["last_rendered_at"] = utc_now()
    parts = [verify_result["status"], "C_COV {:.0%}".format(verify_result["c_cov"])]
    du = verify_result.get("deep_util_short")
    if du:
        parts.append("D_UTIL {}".format(du))
    if verify_result.get("quote_grounding_str") and verify_result.get("quote_grounding_str") != "N/A (0 snapshots)":
        parts.append("Q_GRD {:.0%}".format(verify_result.get("quote_grounding_ratio", 1.0)))
    if verify_result.get("cite_prec_ratio") is not None:
        parts.append("CITE_PREC {:.0%}".format(verify_result["cite_prec_ratio"]))
    parts.append("P_VAL {}".format(verify_result["p_val_str"].split(" ")[0]))
    summary = " · ".join(parts)
    return render_spec_html.render_unified_report(run_dir, state, evidence, summary, cross=cross, xdom_cards=xdom_cards)


def _prune_outputs_to_three_files(out_dir):
    """Ensure outputs/ strictly contains only README.md, report.md, report.html."""
    allowed = set(["README.md", "report.md", "report.html"])
    if not os.path.isdir(out_dir):
        return
    for fname in os.listdir(out_dir):
        if fname not in allowed:
            p = os.path.join(out_dir, fname)
            if os.path.isfile(p):
                try:
                    os.remove(p)
                except OSError:
                    pass


def cmd_verify(args):
    run_dir = os.path.abspath(args.run)
    state = load_run(run_dir)
    evidence = read_json(os.path.join(run_dir, "evidence_store.json"))
    local_profile = read_json(os.path.join(run_dir, "local_profile.json"))
    cross = read_json(os.path.join(run_dir, "cross_findings.json"))
    sw = state.get("stage_weights", {})

    valid_ext_ids = set(e["id"] for e in evidence)
    out_dir = state["outputs_dir"]
    report_path = os.path.join(out_dir, "report.md")

    # Backward-compatible merge if an Agent wrote legacy report.research.md / advisory.project.md
    if not os.path.isfile(report_path):
        legacy_o1 = os.path.join(out_dir, "report.research.md")
        legacy_o2 = os.path.join(out_dir, "advisory.project.md")
        if os.path.isfile(legacy_o1):
            merged = read_text(legacy_o1).rstrip()
            if state["mode"] == "M2" and os.path.isfile(legacy_o2):
                merged += "\n\n---\n\n## Part II · 项目演进与调整建议\n\n" + read_text(legacy_o2).strip()
            write_text(report_path, merged + "\n")

    issues = []
    report_exists = os.path.isfile(report_path) and len(read_text(report_path).strip()) > 120
    if not report_exists:
        issues.append("Missing or empty unified report: {}".format(report_path))

    crit_path = os.path.join(run_dir, "critique_log.json")
    xd_path = os.path.join(run_dir, "cross_domain_store.json")
    critique_log = read_json(crit_path) if os.path.isfile(crit_path) else []
    xdom_cards = read_json(xd_path) if os.path.isfile(xd_path) else []
    valid_xd_ids = set(x["id"] for x in xdom_cards)

    body_text = strip_auto_appendix(read_text(report_path)) if report_exists else ""
    part2_match = gc.PART2_HEADING_LINE_RE.search(body_text)
    if part2_match:
        part1_text = body_text[:part2_match.start()].rstrip()
        part2_text = body_text[part2_match.start():].strip()
    else:
        part1_text = body_text
        part2_text = ""

    invalid_citations = []
    c_cov, cited_blocks, substantive_blocks = 0.0, 0, 0
    depth = str(state.get("depth", "standard")).lower()
    min_blocks = DEPTH_MIN_BLOCKS.get(depth, 14)
    min_tables = DEPTH_MIN_TABLES.get(depth, 0)
    cited_stages = set()
    part1_cited_ids = set()
    part1_tables = 0

    if report_exists:
        # Compute external citation coverage on Part I (including valid [XD-###] citations)
        c_cov, cited_blocks, substantive_blocks = compute_citation_coverage(part1_text, valid_ext_ids, valid_xd_ids)
        part1_tables = _count_markdown_tables(part1_text)
        for cid in gc.extract_bracket_citations(part1_text):
            if not cid.startswith("XD-") and cid in valid_ext_ids:
                part1_cited_ids.add(cid)
        for cid in gc.extract_bracket_citations(body_text):
            if cid.startswith("XD-"):
                continue
            if cid not in valid_ext_ids and cid not in invalid_citations:
                invalid_citations.append(cid)
            elif cid in valid_ext_ids:
                cited_stages.add(cid.split("-", 1)[0])
        if substantive_blocks < min_blocks:
            issues.append("report.md Part I is too brief ({} substantive blocks; depth '{}' requires >= {}). Deepen mechanism dissection, quantitative comparison, and cross-source synthesis.".format(
                substantive_blocks, depth, min_blocks
            ))
        if min_tables > 0 and part1_tables < min_tables:
            issues.append("report.md Part I has {} comparison table(s); depth '{}' requires >= {} structured Markdown comparison/decision table(s).".format(
                part1_tables, depth, min_tables
            ))
        if c_cov < state["cov_threshold"]:
            issues.append("Part I citation coverage C_COV={:.1%} is below threshold {:.0%}. Bind claims to [S*-###].".format(
                c_cov, state["cov_threshold"]
            ))

    # Deep-card utilization gate (D_UTIL): ensure DEEP full-text reads are actually synthesized in Part I
    all_deep_ids = [e["id"] for e in evidence if e.get("read_depth") == "deep"]
    uncited_deep_ids = [cid for cid in all_deep_ids if cid not in part1_cited_ids]
    deep_util_ok = True
    deep_util_ratio = 1.0
    deep_util_str = "N/A (0 deep cards)"
    deep_util_short = ""
    if all_deep_ids:
        used_deep = len(all_deep_ids) - len(uncited_deep_ids)
        deep_util_ratio = float(used_deep) / float(len(all_deep_ids))
        deep_util_str = "{:.1%} ({}/{})".format(deep_util_ratio, used_deep, len(all_deep_ids))
        deep_util_short = "{:.0%}".format(deep_util_ratio)
        if report_exists and len(all_deep_ids) >= 2 and deep_util_ratio < DEFAULT_DEEP_UTIL_THRESHOLD:
            deep_util_ok = False
            sample_uncited = ", ".join(uncited_deep_ids[:8]) + ("..." if len(uncited_deep_ids) > 8 else "")
            issues.append("Part I deep-evidence utilization D_UTIL={:.1%} ({}/{}) is below {:.0%}. Weave neglected DEEP cards into Part I analysis: {}.".format(
                deep_util_ratio, used_deep, len(all_deep_ids), DEFAULT_DEEP_UTIL_THRESHOLD, sample_uncited
            ))

    # Weighted stage quota, deep-read gate (D_k) & citation check
    stage_counts = {}
    stage_deep_counts = {}
    stage_degraded_counts = {}
    for e in evidence:
        st_e = e["stage"]
        stage_counts[st_e] = stage_counts.get(st_e, 0) + 1
        if e.get("read_depth") == "deep":
            stage_deep_counts[st_e] = stage_deep_counts.get(st_e, 0) + 1
        elif e.get("degraded_reason"):
            stage_degraded_counts[st_e] = stage_degraded_counts.get(st_e, 0) + 1

    under_quota_stages = []
    under_deep_stages = []
    uncited_stages = []
    total_deep_req = 0
    total_deep_actual = 0
    total_degraded = 0

    for st in state["active_stages"]:
        wi = sw.get(st, {"weight": 2, "tier": "SUPPORT", "quota": get_stage_quota(depth, "SUPPORT"), "deep_quota": get_stage_deep_quota(depth, "SUPPORT")})
        tier_s = wi.get("tier", "SUPPORT")
        quota = wi.get("quota", get_stage_quota(depth, tier_s))
        deep_quota = wi.get("deep_quota", get_stage_deep_quota(depth, tier_s))
        cnt = stage_counts.get(st, 0)
        dcnt = stage_deep_counts.get(st, 0)
        deg = stage_degraded_counts.get(st, 0)
        has_gap = st in state.get("stage_gaps", {})

        total_deep_req += deep_quota
        total_deep_actual += dcnt
        total_degraded += deg

        if cnt < quota and not has_gap:
            under_quota_stages.append("{} [{}] ({}/{})".format(st, tier_s, cnt, quota))
        if deep_quota > 0 and (dcnt + deg) < deep_quota and not has_gap:
            under_deep_stages.append("{} [{}] (deep {}/{})".format(st, tier_s, dcnt, deep_quota))
        if cnt > 0 and report_exists and st not in cited_stages:
            uncited_stages.append(st)

    if under_quota_stages:
        issues.append("Stage(s) below weighted evidence quota: {}. Add evidence or call log-gap.".format(
            ", ".join(under_quota_stages)
        ))
    if under_deep_stages:
        issues.append("Stage(s) below depth '{}' full-text deep-read requirement: {}. Open full source and fill --method-details / --key-metrics / --limitations (or record --degraded-reason / log-gap if paywalled).".format(
            depth, ", ".join(under_deep_stages)
        ))
    if uncited_stages:
        issues.append("Stage(s) collected evidence in D1 but were never cited in report.md: {}.".format(
            ", ".join(uncited_stages)
        ))

    if total_deep_req == 0:
        deep_read_summary = "N/A (quick, {} deep)".format(total_deep_actual)
    elif total_degraded > 0:
        deep_read_summary = "{}/{} deep (+{} degraded)".format(total_deep_actual, total_deep_req, total_degraded)
    else:
        deep_read_summary = "{}/{} deep".format(total_deep_actual, total_deep_req)

    # Mode-specific structure, D2/X1 registration & strict line-bounds P_VAL check
    mode_check_ok = True
    mode_check_detail = ""
    p_val_ok = True
    p_val_str = "N/A (M1)"

    has_part2 = bool(part2_match)
    all_local_refs = re.findall(r"\[LOCAL:([^\]\s]+)\]", body_text)
    part2_local_refs = re.findall(r"\[LOCAL:([^\]\s]+)\]", part2_text)

    if state["mode"] == "M1":
        if has_part2 or all_local_refs:
            mode_check_ok = False
            mode_check_detail = "VIOLATION: Part II / [LOCAL:] found in M1 empty mode"
            issues.append("N-01 violation: Workspace is empty (M1); remove Part II project advisory and [LOCAL:] anchors.")
        else:
            mode_check_detail = "M1 OK (Part I only, Part II bypassed)"
    else:
        if len(local_profile) == 0:
            issues.append("D2 empty in M2 mode: register verified local facts via add-local-fact before drafting Part II.")
        if len(cross) == 0:
            issues.append("X1 empty in M2 mode: register bidirectional findings via add-cross-finding so Part III checklist is populated.")

        if not has_part2:
            mode_check_ok = False
            mode_check_detail = "MISSING Part II in M2 mode"
            issues.append("Mode M2 requires a '## Part II · 项目演进与调整建议' section inside outputs/report.md.")
        else:
            mode_check_detail = "M2 OK (Part I + Part II unified)"

        if not part2_local_refs:
            p_val_ok = False
            p_val_str = "0.00 (no [LOCAL:path] anchors in Part II)"
            issues.append("N-03 violation: Mode M2 Part II must anchor recommendations with [LOCAL:rel/path:Lstart-Lend].")
        else:
            valid_cnt = 0
            bad_refs = []
            ws_abs = os.path.abspath(state["workspace_dir"])
            line_count_cache = {}
            for ref in part2_local_refs:
                lm = re.search(r":L?(\d+)(?:-L?(\d+))?$", ref)
                fpath = re.sub(r":L?\d+(?:-L?\d+)?$", "", ref).lstrip("./")
                full = os.path.abspath(os.path.join(ws_abs, fpath))
                if not (full.startswith(ws_abs + os.sep) and os.path.isfile(full)):
                    bad_refs.append(ref + " (missing file)")
                    continue
                if lm:
                    if full not in line_count_cache:
                        line_count_cache[full] = max(len(read_text(full).splitlines()), 1)
                    total_l = line_count_cache[full]
                    ls = int(lm.group(1))
                    le = int(lm.group(2)) if lm.group(2) else ls
                    if ls < 1 or le < ls or le > total_l:
                        bad_refs.append("{} (line out of bounds 1..{})".format(ref, total_l))
                        continue
                valid_cnt += 1
            ratio = float(valid_cnt) / float(len(part2_local_refs))
            p_val_str = "{:.2f} ({}/{})".format(ratio, valid_cnt, len(part2_local_refs))
            if bad_refs:
                p_val_ok = False
                issues.append("P_VAL < 1.00: Invalid local anchor(s) in Part II: {}".format(", ".join(bad_refs)))

        if has_part2 and not any((not cid.startswith("XD-")) for cid in gc.extract_bracket_citations(part2_text)):
            issues.append("N-03 violation: Part II itself must cite external evidence IDs [S*-###] alongside [LOCAL:...].")

        if has_part2 and not re.search(r"\b(VERIFIED_FACT|INFERRED_HYPOTHESIS|LAB_CHECK_REQUIRED)\b", part2_text):
            issues.append("Mode M2 Part II missing certainty tiers (VERIFIED_FACT / INFERRED_HYPOTHESIS / LAB_CHECK_REQUIRED).")

    if invalid_citations:
        issues.append("Hallucinated/unknown citation ID(s) not in D1: {}".format(", ".join(invalid_citations)))

    # R1 Critic Follow-Up (automatic in DEEP) & XDOM Cross-Domain Transfer (opt-in in DEEP)
    invalid_xd = []
    cited_xd = set()
    if report_exists:
        for xid in gc.extract_bracket_citations(body_text):
            if not xid.startswith("XD-"):
                continue
            if xid not in valid_xd_ids:
                if xid not in invalid_xd:
                    invalid_xd.append(xid)
            else:
                cited_xd.add(xid)
        if invalid_xd:
            issues.append("Hallucinated/unknown cross-domain ID(s): {}".format(", ".join(invalid_xd)))

    critic_enabled = bool(state.get("critic_enabled", depth == "deep"))
    resolved_crit = [c for c in critique_log if c.get("verdict", "OPEN") != "OPEN" and len(str(c.get("resolution", "")).strip()) >= 10]
    critic_ev_ids = set(e["id"] for e in evidence if e.get("origin") == "critic" or e.get("follow_up_id"))
    for c in resolved_crit:
        for fid in c.get("followup_ev_ids", []):
            if fid in valid_ext_ids:
                critic_ev_ids.add(fid)
    has_critic_sec = report_exists and bool(re.search(r"(结论演化|反证核查|批判性追查|Critique\s*&?\s*Falsification|Conclusion\s+Evolution)", part1_text, re.I))
    if critic_enabled:
        if len(resolved_crit) < CRITIC_MIN_TARGETS:
            issues.append("DEEP R1 Critic gate: need >= {} resolved critique targets via log-critique (got {}/{}).".format(CRITIC_MIN_TARGETS, len(resolved_crit), len(critique_log)))
        if len(critic_ev_ids) < CRITIC_MIN_FOLLOWUP_CARDS:
            issues.append("DEEP R1 Critic gate: need >= {} targeted follow-up evidence cards (got {}).".format(CRITIC_MIN_FOLLOWUP_CARDS, len(critic_ev_ids)))
        if report_exists and not has_critic_sec:
            issues.append("DEEP R1 Critic gate: Part I must include a '结论演化与反证核查' section.")

    cross_domain_enabled = bool(state.get("cross_domain", False)) and (depth == "deep")
    has_xdom_sec = report_exists and bool(re.search(r"(跨领域同构机制启发|跨领域启发|Cross-Domain\s+(?:Analogical\s+)?Transfer)", part1_text, re.I))
    if cross_domain_enabled:
        if len(xdom_cards) < XDOM_MIN_CARDS:
            issues.append("XDOM Cross-Domain gate: need >= {} validated [XD-###] cards via add-cross-domain (got {}).".format(XDOM_MIN_CARDS, len(xdom_cards)))
        if report_exists and not has_xdom_sec:
            issues.append("XDOM Cross-Domain gate: Part I must include a dedicated '跨领域同构机制启发' section.")
        if report_exists and len(xdom_cards) >= XDOM_MIN_CARDS and len(cited_xd) < XDOM_MIN_CARDS:
            issues.append("XDOM Cross-Domain gate: cite at least {} [XD-###] cards in Part I (cited {}).".format(XDOM_MIN_CARDS, len(cited_xd)))
        if report_exists and has_xdom_sec and not re.search(r"\bINFERRED_HYPOTHESIS\b", part1_text):
            issues.append("XDOM Cross-Domain gate: cross-domain proposals must be tagged `INFERRED_HYPOTHESIS`.")

    # v1.4 Quote Grounding (Q_GRD), Provenance & Stage-Aware Snapshot-Bound DEEP re-verification
    is_pre_v14 = bool(re.match(r"^1\.[0-3]\.", str(state.get("engine_version", "") or "")))
    q_grd_checked = 0
    q_grd_passed = 0
    ungrounded_quotes = []
    unsnapshotted_deep = []
    prov_counts = {"engine_fetch": 0, "host_tool": 0, "agent_supplied": 0, "legacy": 0}
    for card in (list(evidence) + list(xdom_cards)):
        sha = str(card.get("snapshot_sha256", "") or "").strip().lower()
        stage_min_b = 200 if is_pre_v14 else gc.get_stage_deep_min_bytes(card.get("stage", "XDOM"))
        if card.get("read_depth") == "deep" and not sha:
            unsnapshotted_deep.append(card["id"])
            continue
        if sha:
            q_grd_checked += 1
            so = gc.read_snapshot(run_dir, sha)
            if not so or not so["integrity_ok"]:
                ungrounded_quotes.append("{} (missing/corrupted snapshot)".format(card["id"]))
                continue
            raw_prov = so.get("meta", {}).get("provenance") or card.get("snapshot_provenance") or ""
            s_prov = raw_prov or ("legacy" if is_pre_v14 else "agent_supplied")
            if s_prov in prov_counts:
                prov_counts[s_prov] += 1
            s_len = len(so["content"].encode("utf-8"))
            if card.get("read_depth") == "deep":
                if s_len < stage_min_b:
                    unsnapshotted_deep.append("{} (snapshot {}B < {}B)".format(card["id"], s_len, stage_min_b))
                    continue
                if s_prov != "legacy" and s_prov not in gc.TRUSTED_DEEP_PROVENANCES:
                    unsnapshotted_deep.append("{} (untrusted provenance '{}')".format(card["id"], s_prov))
                    continue
            qr = gc.verify_quote_against_snapshot(card.get("quote", ""), so["content"], gc.QUOTE_GROUNDING_THRESHOLD)
            if qr["ok"]:
                q_grd_passed += 1
            else:
                ungrounded_quotes.append("{} ({}, score={})".format(card["id"], qr["status"], qr["score"]))

    quote_grounding_ok = (not ungrounded_quotes) and (not unsnapshotted_deep)
    quote_grounding_ratio = (float(q_grd_passed) / float(q_grd_checked)) if q_grd_checked > 0 else 1.0
    quote_grounding_str = "{:.0%} ({}/{})".format(quote_grounding_ratio, q_grd_passed, q_grd_checked) if q_grd_checked > 0 else "N/A (0 snapshots)"
    provenance_str = "engine_fetch={}, host_tool={}, agent_supplied={}{}".format(
        prov_counts["engine_fetch"], prov_counts["host_tool"], prov_counts["agent_supplied"],
        (", legacy={}".format(prov_counts["legacy"]) if prov_counts["legacy"] > 0 else "")
    ) if q_grd_checked > 0 else "N/A (0 snapshots)"
    if unsnapshotted_deep:
        issues.append("DEEP snapshot/provenance gate failed for card(s): {}.".format(", ".join(unsnapshotted_deep)))
    if ungrounded_quotes:
        issues.append("Quote Grounding (Q_GRD) failed for card(s) not matching snapshot verbatim: {}.".format(", ".join(ungrounded_quotes)))

    # v1.4 Claim-Level Citation Precision (CITE_PREC) gate: requires full evaluation + matching report_sha256
    audit_path = os.path.join(run_dir, "claims_audit.json")
    claims_audit = read_json(audit_path) if os.path.isfile(audit_path) else None
    cur_part1_sha = gc.sha256_hex(part1_text.encode("utf-8")) if report_exists else ""
    cite_prec_ok = True
    cite_prec_ratio = None
    cite_prec_str = "PENDING (DEEP required)" if depth == "deep" else "N/A (optional)"
    if claims_audit and int(claims_audit.get("total_claims", 0)) > 0:
        is_stale = bool(claims_audit.get("report_sha256") and cur_part1_sha and claims_audit["report_sha256"] != cur_part1_sha)
        is_incomplete = int(claims_audit.get("evaluated", 0)) < int(claims_audit.get("total_claims", 0))
        if is_stale:
            cite_prec_ok = False
            cite_prec_str = "STALE (report edited)"
            issues.append("Claim Audit gate: STALE claims_audit.json — report.md Part I changed after audit extraction. Re-run 'audit-claims'.")
        elif is_incomplete:
            cite_prec_ok = False
            cite_prec_str = "INCOMPLETE ({}/{})".format(claims_audit.get("evaluated", 0), claims_audit.get("total_claims", 0))
            issues.append("Claim Audit gate: INCOMPLETE ({}/{} claims evaluated). Grade ALL extracted claims before PASS.".format(
                claims_audit.get("evaluated", 0), claims_audit.get("total_claims", 0)
            ))
        else:
            cite_prec_ratio = float(claims_audit.get("cite_precision") or 0.0)
            cite_prec_str = "{:.0%} ({}S/{}P/{}U)".format(
                cite_prec_ratio, claims_audit.get("supported", 0), claims_audit.get("partial", 0), claims_audit.get("unsupported", 0)
            )
            if cite_prec_ratio < gc.CITE_PREC_THRESHOLD or int(claims_audit.get("unsupported", 0)) > 0:
                cite_prec_ok = False
                issues.append("Claim-level Citation Precision gate (CITE_PREC={:.0%}, unsupported={}): requires >= {:.0%} and 0 UNSUPPORTED.".format(
                    cite_prec_ratio, claims_audit.get("unsupported", 0), gc.CITE_PREC_THRESHOLD
                ))
    elif depth == "deep" and report_exists:
        cite_prec_ok = False
        issues.append("DEEP Claim Audit gate: run independent Verifier via 'audit-claims' (extract claims with raw snapshot passages, grade ALL claims, record verdicts) before PASS.")

    privacy_alerts = []
    last_stage_clean = {}
    trace_path = os.path.join(run_dir, "trace.jsonl")
    if os.path.isfile(trace_path):
        for line in read_text(trace_path).splitlines():
            if not line.strip():
                continue
            try:
                rec = json.loads(line)
                ev_t = rec.get("event")
                d = rec.get("data", {})
                if ev_t == "QUERY":
                    sk = d.get("stage", "GLOBAL")
                    has_w = bool(d.get("privacy_warnings"))
                    last_stage_clean[sk] = not has_w
                    if has_w:
                        privacy_alerts.append(d)
                elif ev_t == "WEB_CAPTURE_BLOCKED":
                    privacy_alerts.append(d)
            except Exception:
                pass
    unresolved_privacy = [a for a in privacy_alerts if (not a.get("stage")) or (last_stage_clean.get(a.get("stage")) is not True)] if state["mode"] == "M2" else []
    privacy_ok = len(unresolved_privacy) == 0
    if not privacy_ok:
        issues.append("P0 Privacy Wall violation: {} unresolved outbound local token/secret leak(s) in M2 mode. Sanitize and re-run log-query.".format(len(unresolved_privacy)))

    state["verify_iterations"] = int(state.get("verify_iterations", 0)) + 1
    status = "PASS" if not issues else "NEEDS_PATCH"
    state["status"] = status
    state["last_verify"] = {
        "status": status,
        "c_cov": round(c_cov, 4),
        "deep_util": round(deep_util_ratio, 4),
        "deep_util_short": deep_util_short,
        "quote_grounding_ok": quote_grounding_ok,
        "quote_grounding_str": quote_grounding_str,
        "provenance_str": provenance_str,
        "cite_prec_ok": cite_prec_ok,
        "cite_prec_str": cite_prec_str,
        "privacy_ok": privacy_ok,
        "p_val_str": p_val_str,
        "verified_at": utc_now()
    }
    write_json(os.path.join(run_dir, "state.json"), state)

    result = {
        "status": status,
        "iteration": state["verify_iterations"],
        "report_exists": report_exists,
        "invalid_citations": invalid_citations,
        "c_cov": c_cov,
        "cited_blocks": cited_blocks,
        "substantive_blocks": substantive_blocks,
        "quote_grounding_ok": quote_grounding_ok,
        "quote_grounding_ratio": quote_grounding_ratio,
        "quote_grounding_str": quote_grounding_str,
        "provenance_str": provenance_str,
        "cite_prec_ok": cite_prec_ok,
        "cite_prec_ratio": cite_prec_ratio,
        "cite_prec_str": cite_prec_str,
        "quota_met_stages": len(state["active_stages"]) - len(under_quota_stages),
        "under_quota_stages": under_quota_stages,
        "under_deep_stages": under_deep_stages,
        "deep_read_summary": deep_read_summary,
        "deep_util_ok": deep_util_ok,
        "deep_util_str": deep_util_str,
        "deep_util_short": deep_util_short,
        "mode_check_ok": mode_check_ok,
        "mode_check_detail": mode_check_detail,
        "p_val_ok": p_val_ok,
        "p_val_str": p_val_str,
        "privacy_ok": privacy_ok,
        "privacy_alerts": privacy_alerts,
        "unresolved_privacy_alerts": unresolved_privacy,
        "issues": issues
    }

    # 1. Idempotently attach auto-generated Part III Appendix to outputs/report.md
    if report_exists:
        final_md = body_text + build_appendix_markdown(state, evidence, cross, xdom_cards=xdom_cards)
        write_text(report_path, final_md)

    # 2. Render unified single outputs/report.html
    html_out = _render_unified_html(run_dir, state, evidence, result, cross=cross, xdom_cards=xdom_cards) if report_exists else None

    # 3. Generate fixed outputs/README.md
    readme_path = os.path.join(out_dir, "README.md")
    write_text(readme_path, build_outputs_readme(state, evidence, cross, result))

    # 4. Enforce exact 3-file cleanliness in outputs/
    _prune_outputs_to_three_files(out_dir)

    append_trace(run_dir, "VERIFY", {
        "status": status,
        "iteration": state["verify_iterations"],
        "c_cov": round(c_cov, 4),
        "d_util": round(deep_util_ratio, 4),
        "p_val": p_val_str,
        "issue_count": len(issues),
        "deliverables": ["README.md", "report.md", "report.html"] if html_out else ["README.md"]
    })

    print("=== V1 VERIFICATION GATE RESULT: {} (iter {}/{}) ===".format(
        status, state["verify_iterations"], state["max_loops"]
    ))
    print("W_MODE       : {} ({})".format(state["mode"], mode_check_detail))
    print("C_COV        : {:.1%} ({}/{} sentences) [target >= {:.0%}]".format(
        c_cov, cited_blocks, substantive_blocks, state["cov_threshold"]
    ))
    print("Q_GRD        : {} ({})".format(quote_grounding_str, "PASS" if quote_grounding_ok else "FAIL"))
    print("DEEP_READ    : {}".format(deep_read_summary))
    print("D_UTIL       : {} [target >= {:.0%}]".format(deep_util_str, DEFAULT_DEEP_UTIL_THRESHOLD))
    print("CITE_PREC    : {} ({})".format(cite_prec_str, "PASS" if cite_prec_ok else "FAIL"))
    print("P_VAL        : {}".format(p_val_str))
    print("P0 PRIVACY   : {}".format("PASS (0 unresolved)" if privacy_ok else "BLOCKED ({} unresolved)".format(len(unresolved_privacy))))
    print("DELIVERABLES : {} -> [README.md, report.md, report.html]".format(out_dir))
    if issues:
        print("\nISSUES TO FIX (L1 LOOP):")
        for idx, iss in enumerate(issues, 1):
            print("  {}. {}".format(idx, iss))
        if state["verify_iterations"] >= state["max_loops"]:
            print("\n[NOTICE] Reached max_loops (N1={}). Deliver the 3 files with README.md noting remaining gaps.".format(
                state["max_loops"]
            ))
        sys.exit(2)
    else:
        print("\n[ALL CHECKS PASSED] Fixed 3-file package ready in: {}".format(out_dir))


def cmd_render_html(args):
    run_dir = os.path.abspath(args.run)
    state = load_run(run_dir)
    evidence = read_json(os.path.join(run_dir, "evidence_store.json"))
    cross_path = os.path.join(run_dir, "cross_findings.json")
    cross = read_json(cross_path) if os.path.isfile(cross_path) else []
    lv = state.get("last_verify") or {}
    saved = {
        "status": lv.get("status", state.get("status", "DRAFT")),
        "c_cov": float(lv.get("c_cov", 0.0)),
        "deep_util_short": lv.get("deep_util_short", ""),
        "p_val_str": lv.get("p_val_str", "N/A")
    }
    out = _render_unified_html(run_dir, state, evidence, saved, cross=cross)
    if out:
        print("[OK] Rendered unified HTML spec sheet: {}".format(out))
    else:
        print("[WARN] Could not render report.html (check outputs/report.md)")


def build_parser():
    p = argparse.ArgumentParser(description="zResearch Workflow Engine (ZR-WF-001 v{})".format(VERSION))
    sub = p.add_subparsers(dest="cmd")

    p_pre = sub.add_parser("preflight", help="Strict read-only workspace scan & interactive confirmation checklist")
    p_pre.add_argument("--workspace", required=True)
    p_pre.add_argument("--brief")
    p_pre.add_argument("--topic")
    p_pre.add_argument("--objective")
    p_pre.add_argument("--stages", help="Comma-separated stages to preview, e.g., S1,S2,S3,S4,S5")
    p_pre.add_argument("--weight-profile", default="auto", help="auto|algorithm_model|engineering_system|standard_industry|product_market|balanced")
    p_pre.add_argument("--weights", help="3-tier overrides, e.g. 'S2:CORE,S3:CORE,S5:SCAN'")
    p_pre.add_argument("--depth", default="standard")
    p_pre.add_argument("--cross-domain", action="store_true", help="DEEP depth only: enable cross-domain analogical transfer (XDOM)")
    p_pre.add_argument("--cross-domain-hints", default="", help="Optional comma-separated adjacent domains for XDOM")
    p_pre.add_argument("--time-window", default="2024-2026")
    p_pre.add_argument("--language", default="zh,en")
    p_pre.add_argument("--max-workers", type=int, default=None, help="Max concurrent subagents per wave (default: 4; 1=sequential)")
    p_pre.add_argument("--max-files", type=int, default=DEFAULT_MAX_LOCAL_FILES)

    p_init = sub.add_parser("init", help="Initialize run from brief file OR confirmed CLI parameters")
    p_init.add_argument("--workspace", required=True)
    p_init.add_argument("--brief")
    p_init.add_argument("--topic")
    p_init.add_argument("--objective", help="Optional core objective & focus questions (auto-derived from topic if omitted)")
    p_init.add_argument("--stages", default="S1,S2,S3,S4,S5")
    p_init.add_argument("--weight-profile", default="auto")
    p_init.add_argument("--weights", help="3-tier overrides, e.g. 'S2:CORE,S3:CORE,S5:SCAN'")
    p_init.add_argument("--depth", default="standard")
    p_init.add_argument("--cross-domain", action="store_true", help="DEEP depth only: enable cross-domain analogical transfer (XDOM)")
    p_init.add_argument("--cross-domain-hints", default="", help="Optional comma-separated adjacent domains for XDOM")
    p_init.add_argument("--time-window", default="2024-2026")
    p_init.add_argument("--language", default="zh,en")
    p_init.add_argument("--focus", help="Optional extra focus questions (folded into objective)")
    p_init.add_argument("--exclusions", help="Optional exclusions separated by ';;'")
    p_init.add_argument("--custom-source")
    p_init.add_argument("--run-id")
    p_init.add_argument("--out")
    p_init.add_argument("--max-loops", type=int, default=DEFAULT_MAX_LOOPS)
    p_init.add_argument("--max-workers", type=int, default=None, help="Max concurrent subagents per wave (default: 4; 1=sequential)")
    p_init.add_argument("--cov-threshold", type=float, default=DEFAULT_COV_THRESHOLD)
    p_init.add_argument("--max-files", type=int, default=DEFAULT_MAX_LOCAL_FILES)

    p_stat = sub.add_parser("status", help="Show current run status and next action")
    p_stat.add_argument("--run", required=True)

    p_guide = sub.add_parser("stage-guide", help="Show weighted effort budget, anchors, and curated seed URLs for a stage")
    p_guide.add_argument("--run", required=True)
    p_guide.add_argument("--stage", required=True)

    p_cap = sub.add_parser("capture", help="Capture URL (or --file/--stdin) into content-addressed SHA-256 snapshot with section index & P0 privacy block")
    p_cap.add_argument("--run", required=True)
    p_cap.add_argument("--url", default="")
    p_cap.add_argument("--title", default="")
    p_cap.add_argument("--snapshot-sha256", default="", help="Read line slice from an existing SHA-256 snapshot")
    p_cap.add_argument("--file", help="Ingest local downloaded text/HTML file into SHA-256 snapshot store")
    p_cap.add_argument("--stdin", action="store_true", help="Ingest fetched text/HTML from stdin into SHA-256 snapshot store")
    p_cap.add_argument("--start", type=int, default=1)
    p_cap.add_argument("--end", type=int, default=0)

    p_q = sub.add_parser("log-query", help="Check/log public search query(ies) with hardened P0 privacy block (required in M2)")
    p_q.add_argument("--run", required=True)
    p_q.add_argument("--stage", required=True)
    p_q.add_argument("--query", help="Single public search query")
    p_q.add_argument("--queries", help="Batch public search queries separated by ';;'")

    p_ev = sub.add_parser("add-evidence", help="Add or upgrade evidence card(s) to D1 (engine-computed RCS, Quote Grounding, snapshot-bound DEEP)")
    p_ev.add_argument("--run", required=True)
    p_ev.add_argument("--stage")
    p_ev.add_argument("--title")
    p_ev.add_argument("--source")
    p_ev.add_argument("--date")
    p_ev.add_argument("--authority")
    p_ev.add_argument("--rel-score", type=float, default=None, help="Relevance score [1..10]; engine computes RCS = 0.45*REL + 0.35*AUTH + 0.20*REC")
    p_ev.add_argument("--rel-reason", default="", help="Optional 1-sentence relevance justification")
    p_ev.add_argument("--rcs", type=float, help="Backward-compatible alias for --rel-score")
    p_ev.add_argument("--read-depth", default=None, choices=["snippet", "deep"], help="Optional/deprecated: auto-inferred as 'deep' when all 3 deep slots are filled")
    p_ev.add_argument("--quote")
    p_ev.add_argument("--summary")
    p_ev.add_argument("--method-details", help="Deep-read slot 1: core mechanism/architecture/clauses/Claim 1")
    p_ev.add_argument("--key-metrics", help="Deep-read slot 2: quantitative benchmarks/specs/cost (verified against snapshot)")
    p_ev.add_argument("--limitations", help="Deep-read slot 3: assumptions/limitations/failure bounds")
    p_ev.add_argument("--degraded-reason", help="Optional reason why full-text read was blocked (paywall/anti-bot)")
    p_ev.add_argument("--snapshot-sha256", default="", help="64-hex SHA-256 returned by capture (REQUIRED for DEEP cards)")
    p_ev.add_argument("--raw-text", default="", help="Optional inline raw text to auto-store as SHA-256 snapshot")
    p_ev.add_argument("--anchors")
    p_ev.add_argument("--origin", default="wave", choices=["wave", "critic"], help="Mark follow-up evidence cards from DEEP R1 critic pass")
    p_ev.add_argument("--follow-up-id", default="", help="Optional R1 critique ID (e.g. C-001)")
    p_ev.add_argument("--json-file")
    p_ev.add_argument("--stdin", action="store_true")
    p_ev.add_argument("--allow-low-rcs", action="store_true", help="Allow storing evidence with rcs < 5.0")

    p_gap = sub.add_parser("log-gap", help="Record an explicit gap for a stage (fail-soft N-04)")
    p_gap.add_argument("--run", required=True)
    p_gap.add_argument("--stage", required=True)
    p_gap.add_argument("--reason", required=True)

    p_loc = sub.add_parser("inspect-local", help="List or read line-numbered files in workspace (M2)")
    p_loc.add_argument("--run", required=True)
    p_loc.add_argument("--file")
    p_loc.add_argument("--start", type=int, default=1)
    p_loc.add_argument("--end", type=int, default=0)

    p_lf = sub.add_parser("add-local-fact", help="Register path-verified local fact(s) into D2 (M2, supports --json-file/--stdin)")
    p_lf.add_argument("--run", required=True)
    p_lf.add_argument("--file")
    p_lf.add_argument("--lines")
    p_lf.add_argument("--category")
    p_lf.add_argument("--summary")
    p_lf.add_argument("--json-file")
    p_lf.add_argument("--stdin", action="store_true")

    p_cf = sub.add_parser("add-cross-finding", help="Register bidirectional X1 finding(s) (D1 x D2, M2, supports --json-file/--stdin)")
    p_cf.add_argument("--run", required=True)
    p_cf.add_argument("--type")
    p_cf.add_argument("--priority")
    p_cf.add_argument("--ext-ids")
    p_cf.add_argument("--local-ids")
    p_cf.add_argument("--tier")
    p_cf.add_argument("--finding")
    p_cf.add_argument("--action")
    p_cf.add_argument("--verify-step", default="")
    p_cf.add_argument("--json-file")
    p_cf.add_argument("--stdin", action="store_true")

    p_cr = sub.add_parser("log-critique", help="Register or resolve R1 DEEP Critic Follow-Up target(s) (supports --json-file/--stdin)")
    p_cr.add_argument("--run", required=True)
    p_cr.add_argument("--id", default="")
    p_cr.add_argument("--type", default="")
    p_cr.add_argument("--initial-claim", default="")
    p_cr.add_argument("--question", default="")
    p_cr.add_argument("--related-ev-ids", default="")
    p_cr.add_argument("--verdict", default="")
    p_cr.add_argument("--resolution", default="")
    p_cr.add_argument("--followup-ev-ids", default="")
    p_cr.add_argument("--json-file")
    p_cr.add_argument("--stdin", action="store_true")

    p_xd = sub.add_parser("add-cross-domain", help="Register validated XDOM Cross-Domain Transfer card(s) for DEEP+cross-domain (supports --json-file/--stdin)")
    p_xd.add_argument("--run", required=True)
    p_xd.add_argument("--source-domain", default="")
    p_xd.add_argument("--target-bottleneck", default="")
    p_xd.add_argument("--primary-ev-ids", default="")
    p_xd.add_argument("--mechanism-title", default="")
    p_xd.add_argument("--source", default="")
    p_xd.add_argument("--date", default="")
    p_xd.add_argument("--authority", default="")
    p_xd.add_argument("--rel-score", type=float, default=None)
    p_xd.add_argument("--rcs", type=float, default=8.0)
    p_xd.add_argument("--quote", default="")
    p_xd.add_argument("--snapshot-sha256", default="")
    p_xd.add_argument("--raw-text", default="")
    p_xd.add_argument("--isomorphic-mapping", default="")
    p_xd.add_argument("--transfer-hypothesis", default="")
    p_xd.add_argument("--mismatch-bounds", default="")
    p_xd.add_argument("--json-file")
    p_xd.add_argument("--stdin", action="store_true")

    p_ac = sub.add_parser("audit-claims", help="Independent Claim-Level Citation Precision audit (extract claims or record verdicts -> CITE_PREC)")
    p_ac.add_argument("--run", required=True)
    p_ac.add_argument("--max-claims", type=int, default=25)
    p_ac.add_argument("--verdicts-file", help="JSON file with list of {claim_id, verdict, reason}")
    p_ac.add_argument("--stdin", action="store_true", help="Read verdicts JSON from stdin")

    p_exp = sub.add_parser("export-context", help="Export weight-prioritized synthesis_context.md")
    p_exp.add_argument("--run", required=True)

    p_ver = sub.add_parser("verify", help="Run V1 verification gate and generate fixed 3-file package (README.md, report.md, report.html)")
    p_ver.add_argument("--run", required=True)

    p_html = sub.add_parser("render-html", help="Render outputs/report.md into unified monochrome outputs/report.html")
    p_html.add_argument("--run", required=True)

    return p


def main():
    parser = build_parser()
    args = parser.parse_args()
    if not args.cmd:
        parser.print_help()
        sys.exit(1)

    handlers = {
        "preflight": cmd_preflight,
        "init": cmd_init,
        "status": cmd_status,
        "stage-guide": cmd_stage_guide,
        "capture": cmd_capture,
        "log-query": cmd_log_query,
        "add-evidence": cmd_add_evidence,
        "log-gap": cmd_log_gap,
        "inspect-local": cmd_inspect_local,
        "add-local-fact": cmd_add_local_fact,
        "add-cross-finding": cmd_add_cross_finding,
        "log-critique": cmd_log_critique,
        "add-cross-domain": cmd_add_cross_domain,
        "audit-claims": cmd_audit_claims,
        "export-context": cmd_export_context,
        "verify": cmd_verify,
        "render-html": cmd_render_html
    }
    exclusive_cmds = set([
        "log-query", "add-evidence", "log-gap",
        "add-local-fact", "add-cross-finding",
        "log-critique", "add-cross-domain", "audit-claims",
        "export-context", "verify", "render-html"
    ])
    shared_cmds = set(["status", "stage-guide", "inspect-local"])
    run_arg = getattr(args, "run", None)
    if run_arg and args.cmd in exclusive_cmds:
        with run_dir_lock(run_arg, exclusive=True):
            handlers[args.cmd](args)
    elif run_arg and args.cmd in shared_cmds:
        with run_dir_lock(run_arg, exclusive=False):
            handlers[args.cmd](args)
    else:
        handlers[args.cmd](args)


if __name__ == "__main__":
    main()
