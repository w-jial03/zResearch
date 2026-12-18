/**
 * Shared constants, stage registry, quota/depth matrices, and weight profiles
 * for zresearch (ZR-WF-001 v1.4).
 */

export const VERSION = "1.4.0";
export const SPEC_ID = "ZR-WF-001";

export const DEFAULT_MAX_LOOPS = 2;
export const DEFAULT_COV_THRESHOLD = 0.65;
export const DEFAULT_DEEP_UTIL_THRESHOLD = 0.80;
export const DEFAULT_QUOTE_GROUNDING_THRESHOLD = 0.90;
export const DEFAULT_DEEP_SNAPSHOT_MIN_BYTES = 800;
export const STAGE_DEEP_MIN_BYTES = {
  S1: 800, S2: 2000, S3: 2000, S4: 2000, S5: 2000, S6: 2000,
  S7: 800, S8: 800, S9: 800, "S*": 1500, XDOM: 1500
};
export function getStageDeepMinBytes(stage) {
  return STAGE_DEEP_MIN_BYTES[String(stage || "").toUpperCase()] ?? DEFAULT_DEEP_SNAPSHOT_MIN_BYTES;
}
export const TRUSTED_DEEP_PROVENANCES = ["engine_fetch", "host_tool"];
export const QUOTE_MIN_CHARS_EN = 40;
export const QUOTE_MIN_CHARS_CJK = 20;
export const QUOTE_MAX_SPLICE_SPAN = 2000;
export const DEFAULT_CITE_PREC_THRESHOLD = 0.85;
export const DEFAULT_MAX_LOCAL_FILES = 120;
export const DEFAULT_MAX_FILE_BYTES = 102400;
export const DEFAULT_MIN_RCS = 5.0;
export const DEFAULT_MIN_AUTH = 5.5;
export const DEFAULT_MAX_CONCURRENT_WORKERS = 4;

export const CRITIC_MIN_TARGETS = 2;
export const CRITIC_MIN_FOLLOWUP_CARDS = 3;
export const XDOM_MIN_CARDS = 2;
export const CRITIQUE_TYPES = ["CONTRADICTION", "FALSIFICATION", "BLIND_SPOT", "M2_MIGRATION"];
export const CRITIQUE_VERDICTS = ["OPEN", "CONFIRMED", "REVISED", "REFUTED"];
export const CLAIM_VERDICTS = ["SUPPORTED", "PARTIAL", "UNSUPPORTED"];

export const APPENDIX_MARKER = "<!-- ZR-APPENDIX-START -->";

export const TIER_ORDER = { CORE: 0, SUPPORT: 1, SCAN: 2 };

export const QUOTA_MATRIX = {
  quick:    { CORE: 4,  SUPPORT: 2, SCAN: 1 },
  standard: { CORE: 8,  SUPPORT: 3, SCAN: 1 },
  deep:     { CORE: 12, SUPPORT: 5, SCAN: 2 }
};

export const DEEP_READ_MATRIX = {
  quick:    { CORE: 1, SUPPORT: 0, SCAN: 0 },
  standard: { CORE: 4, SUPPORT: 1, SCAN: 0 },
  deep:     { CORE: 6, SUPPORT: 2, SCAN: 0 }
};

export const DEPTH_MIN_BLOCKS = {
  quick: 10,
  standard: 20,
  deep: 30
};

export const DEPTH_MIN_TABLES = {
  quick: 0,
  standard: 1,
  deep: 2
};

export const WEIGHT_PROFILES = {
  algorithm_model: {
    label: "算法与模型研究 (Algorithm / Model)",
    keywords: [
      "模型", "算法", "神经网络", "大模型", "llm", "transformer", "agent",
      "rl", "reinforcement", "diffusion", "vlm", "training", "inference",
      "optimization", "architecture", "benchmark", "sota", "quantization", "rag"
    ],
    weights: { S1: 2, S2: 3, S3: 3, S4: 1, S5: 1, S6: 3, S7: 1, S8: 1, S9: 2, "S*": 2 }
  },
  engineering_system: {
    label: "工程架构与系统落地 (Engineering / System)",
    keywords: [
      "系统", "工程", "框架", "部署", "架构", "数据库", "编译器", "引擎",
      "平台", "工具链", "运维", "开源", "kubernetes", "runtime", "sdk",
      "cli", "infra", "performance", "latency"
    ],
    weights: { S1: 2, S2: 1, S3: 3, S4: 2, S5: 1, S6: 2, S7: 3, S8: 1, S9: 3, "S*": 2 }
  },
  standard_industry: {
    label: "标准协议、产业与合规驱动 (Standards / Industry / IP)",
    keywords: [
      "标准", "协议", "专利", "频谱", "合规", "法规", "监管", "白皮书",
      "通信", "芯片", "硬件", "3gpp", "ieee", "itu", "ietf", "rfc",
      "patent", "sep", "regulation", "policy", "chip", "semiconductor"
    ],
    weights: { S1: 3, S2: 2, S3: 1, S4: 3, S5: 3, S6: 1, S7: 2, S8: 2, S9: 1, "S*": 2 }
  },
  product_market: {
    label: "产品竞品与商业化调研 (Product / Market)",
    keywords: [
      "产品", "竞品", "商业", "市场", "定价", "方案选型", "客户", "生态",
      "saas", "pricing", "competitor", "datasheet", "market", "go-to-market"
    ],
    weights: { S1: 3, S2: 1, S3: 2, S4: 1, S5: 2, S6: 2, S7: 3, S8: 2, S9: 2, "S*": 2 }
  },
  balanced: {
    label: "通用均衡配置 (Balanced Default)",
    keywords: [],
    weights: { S1: 2, S2: 2, S3: 2, S4: 2, S5: 2, S6: 1, S7: 1, S8: 1, S9: 1, "S*": 2 }
  },
  custom: {
    label: "自定义注意力配置 (Custom)",
    keywords: [],
    weights: { S1: 2, S2: 2, S3: 2, S4: 2, S5: 2, S6: 1, S7: 1, S8: 1, S9: 1, "S*": 2 }
  }
};

export const STAGE_REGISTRY = {
  S1: {
    short: "新闻与产业动态",
    name: "新闻与产业动态 (News & Industry Signals)",
    channels: "权威科技媒体、厂商官方发布、融资/并购动态、行业峰会新闻",
    authorityRubric: "一手厂商/权威媒体(8-10) > 专业行业媒体(5-7) > 转载/营销软文(1-4, 应过滤)",
    anchorHint: "提取关键术语、标杆厂商/研究机构、最新产品代号与时间线节点 (A1)",
    deepReadGuide: "打开一手新闻或官方公告全文（勿止于搜索摘要），提取真实发布参数/商业数据、路线图时间节点与披露的前提限制。"
  },
  S2: {
    short: "学术论文与综述",
    name: "学术论文与综述 (Academic Papers & Preprints)",
    channels: "arXiv、IEEE Xplore、ACM DL、Nature/Science、Semantic Scholar",
    authorityRubric: "顶会/顶刊或高引综述(8-10) > 同行评审期刊/会议(6-8) > 较新预印本(4-6, 需核实)",
    anchorHint: "提取主流算法/架构名称、代表性锚点论文、附带的开源代码链接 (A2)",
    deepReadGuide: "打开论文正文（优先 arXiv HTML/PDF 关键章节，超 45KB 先索引行号再精读 Method/Experiments/Limitations），禁止只看 Abstract。"
  },
  S3: {
    short: "开源与工程项目",
    name: "开源与工程项目 (OSS & Engineering Repos)",
    channels: "GitHub、Hugging Face、ModelScope、Gitee、官方文档",
    authorityRubric: "活跃维护+高Star+清晰开源协议(8-10) > 论文官方复现仓库(6-8) > 久未维护/无文档(1-4)",
    anchorHint: "提取主流框架/参考实现、依赖技术栈、开源协议限制与可复用模块 (A3)",
    deepReadGuide: "打开真实仓库 README、核心目录/依赖配置与近期 Release/Issues，挖出架构技术栈、硬件依赖/许可与已知工程限制。"
  },
  S4: {
    short: "技术标准与白皮书",
    name: "技术标准与白皮书 (Standards & Technical Specs)",
    channels: "ISO/IEC、国标平台、IETF/RFC、IEEE、SAE、HL7、行业白皮书",
    authorityRubric: "正式冻结标准(9-10) > 标准组织工作组草案/白皮书(7-8) > 单厂商倡议(4-6)",
    anchorHint: "提取标准编号、关键接口/指标约束与演进路标 (A4)",
    deepReadGuide: "打开标准目录/条款正文或白皮书核心章节，挖出标准号与冻结状态、强制性指标或接口约束与合规前提。"
  },
  S5: {
    short: "专利与知识产权",
    name: "专利与知识产权 (Patents & IP Landscape)",
    channels: "Google Patents、USPTO、EPO、CNIPA、专利检索分析报告",
    authorityRubric: "已授权核心同族专利(8-10) > 公开实审申请(6-8) > 泛化外围专利(3-5)",
    anchorHint: "提取核心权属人、关键权利要求保护范围、技术壁垒与规避设计方向 (A5)",
    deepReadGuide: "打开专利详情页（勿只看标题），挖出独立权利要求 (Claim 1) 保护边界、法律状态与规避设计切入点。"
  },
  S6: {
    short: "基准评测与数据集",
    name: "基准评测与数据集 (Benchmarks & Datasets)",
    channels: "PapersWithCode、Hugging Face Datasets、权威评测榜单与测试规范",
    authorityRubric: "社区公认基准+可复现协议(8-10) > 领域专用数据集(6-8) > 私有/小规模自测(3-5)",
    anchorHint: "提取核心评测指标、公开数据集名称与协议、当前 SOTA 基线数值 (A6)",
    deepReadGuide: "打开榜单页或 Dataset Card 正文，挖出评测协议/样本规模/数据授权、当前 SOTA 具体数值及数据偏差风险。"
  },
  S7: {
    short: "产品竞品与规格书",
    name: "产品竞品与规格书 (Products & Datasheets)",
    channels: "竞品官方文档、芯片/硬件 Datasheet、API 规格与商业落地案例",
    authorityRubric: "官方规格书/第三方实测(8-10) > 公开客户案例(6-7) > 宣传稿(2-4)",
    anchorHint: "提取竞品核心性能参数、功耗/算力/成本边界与商业化成熟度 (A7)",
    deepReadGuide: "打开官方 Datasheet / API 文档 / 定价页，挖出性能/吞吐/功耗/价格数字、部署依赖与 SLA 约束。"
  },
  S8: {
    short: "政策法规与安全合规",
    name: "政策法规与安全合规 (Policy, Regulation & Safety)",
    channels: "监管机构法规、安全与数据合规标准、行业准入指南",
    authorityRubric: "已生效法律法规/国家标准(9-10) > 征求意见稿/行业指南(6-8) > 评论解读(3-5)",
    anchorHint: "提取强制准入红线、合规与安全约束及潜在政策风险 (A8)",
    deepReadGuide: "打开法规/指南原文条款，挖出生效日期与适用辖区、强制合规红线与量化门槛、豁免条件或违规成本。"
  },
  S9: {
    short: "专家社区与踩坑实录",
    name: "专家社区与踩坑实录 (Expert Forums & Postmortems)",
    channels: "一线工程师博客、GitHub Issues/Discussions、Hacker News、专业论坛",
    authorityRubric: "带复现代码/实测数据的深度复盘(8-10) > 一线开发者经验(6-7) > 情绪化讨论(1-3)",
    anchorHint: "提取论文未提及的工程瓶颈、复现踩坑点与实战调优经验 (A9)",
    deepReadGuide: "打开完整技术复盘或 Issue 讨论串，挖出踩坑根因与触发条件、复现环境与实测性能变化及规避方案。"
  },
  "S*": {
    short: "自定义扩展槽位",
    name: "自定义扩展槽位 (Custom Track Slot)",
    channels: "用户在 Brief 中指定的垂直站点、会议或内部知识库",
    authorityRubric: "依据用户定义信源权重评估 (1-10)",
    anchorHint: "提取领域专属实体与自定义参考锚点 (A*)",
    deepReadGuide: "打开自定义信源原始全文，提取核心机制、定量数据与适用边界。"
  }
};

export const STAGE_ORDER = ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8", "S9", "S*"];

export const IGNORED_DIRS = new Set([
  ".git", ".hg", ".svn", "node_modules", "__pycache__", ".venv", "venv",
  "env", "dist", "build", "target", ".zresearch", ".idea", ".vscode",
  ".pytest_cache", ".mypy_cache"
]);

export const IGNORED_EMPTY_FILES = new Set([
  ".gitkeep", ".keep", ".ds_store", "thumbs.db", "desktop.ini"
]);

export function weightToTier(weight) {
  const w = Number(weight) || 2;
  if (w >= 3) return "CORE";
  if (w >= 2) return "SUPPORT";
  return "SCAN";
}

export function getStageQuota(depth, tier) {
  const d = QUOTA_MATRIX[String(depth || "standard").toLowerCase()] || QUOTA_MATRIX.standard;
  return d[tier] ?? 2;
}

export function getStageDeepQuota(depth, tier) {
  const d = DEEP_READ_MATRIX[String(depth || "standard").toLowerCase()] || DEEP_READ_MATRIX.standard;
  return d[tier] ?? 0;
}

export function defaultObjectiveFor(topic) {
  return `全面梳理「${topic}」的核心进展、主流路线、关键瓶颈与演进方向`;
}
