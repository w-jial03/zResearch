# zResearch Workflow (`ZR-WF-001` v1.4)

面向任意 AI Agent（支持波次并行子 Agent，也兼容轻量单 Agent 自动降级）的**傻瓜式、双模式、3 波次聚焦、原文核验可追溯、支持跨领域同构启发的可验证自动研究工作流 Skill 包**。

> 本 Skill 是非官方社区项目，与 DeepSeek 无隶属关系。在 zResearch monorepo 中，配套 DSH 原生插件位于 `../../packages/zresearch`；使用 DSH 时优先安装插件，其他 Agent 环境可直接使用本 Skill。

---

## 核心特性

1. **极简 6 项核心确认 + 3 档优先级（`CORE / SUPPORT / SCAN`）**
   - 启动前运行严格只读 `preflight`（不创建目录，路径拼错显式告警），在对话中展示精简的 **6 项核心配置**（主题、工作目录、目标与重点问题、研究深度、最大并发子 Agent、勾选来源与 `CORE/SUPPORT/SCAN` 优先级），待确认后再开跑，永不修改 Skill 目录。
2. **防绕过真实性核验闭环（`v1.4`：Provenance · 严格 Quote/Metric Grounding · 真 AUTH/RCS · BM25 论断审计）**
   - **`capture` 溯源快照**：落盘 `<run_dir>/snapshots/<sha256>.txt` 并显式标注 `provenance`（`--url` 为 `engine_fetch`、`--file` 为 `host_tool`、`--stdin`/`--raw-text` 为 `agent_supplied`）；`DEEP` 卡强要求可信抓取且满足分阶段字节门槛（`S2–S6 ≥ 2000B`，`S1/S7–S9 ≥ 800B`）；
   - **严格引文与指标核验（`Q_GRD`）**：引文须满足信息量下限与 `...` 顺序/≤2000 字跨度约束；指标采用数字边界正则 + 局部上下文共现校验（≤3 个数字 100%，>3 个 ≥80%）；
   - **引擎确定性 `RCS` + `AUTH ≥ 5.5` 独立硬门槛**：基于 466 种子与域名分级计算真 `RCS ≥ 5.0`，非 `S9` 阶段硬拦 `AUTH < 5.5` 且取消权威域名重复加分，按规范化 URL 安全去重；
   - **哈希绑定 + 全量评判 + BM25 原文段落审计（`audit-claims` → `CITE_PREC ≥ 85%`）**：按 `report_sha256` 种子抽样、改稿自动判 `STALE`、漏审自动判 `INCOMPLETE`，Verifier 直接审阅快照原文段落；`P0` 指纹补齐 `CamelCase`/词频排序/公共环境变量白名单。
3. **研究深度一键联动配额 (`Q_k`)、全文深读 (`D_k`) 与 `DEEP` 高阶增强**
   - `quick`：`CORE` **4 收 / 1 深读**，`SUPPORT` 2 收 / 0 深读，`SCAN` 1 收 / 0 深读（单 Agent 快扫）；
   - `standard`（默认）：`CORE` **8 收 / 4 深读**，`SUPPORT` **3 收 / 1 深读**，`SCAN` 1 收 / 0 深读；
   - `deep`：`CORE` **12 收 / 6 深读 + Top-1 引文追踪**，`SUPPORT` **5 收 / 2 深读**，`SCAN` 2 收 / 0 深读，并**默认内置 1 轮 R1 批判性追查与结论修订** + **独立论断支持度审计 (`CITE_PREC`)**；
   - **`XDOM` 跨领域同构机制启发（独立亮点，仅 `deep` 可选开启 `--cross-domain`）**：从主领域 `D1` 抽象 2–3 个本质瓶颈，自动映射到同构水平相邻领域，实抓一手机制并按 5 槽位防牵强附会门禁入库 `[XD-###]`，全量强标 `INFERRED_HYPOTHESIS` 与实证结论隔离。
4. **波次级子 Agent 并行（并发上限 `W_MAX` 可配，默认 `4`）+ 升级版 `P0` 阻断隐私墙**
   - 主 Agent 充当总控与综合写作，按 `Wave 1 CORE ∥ M2 D2 → 归一化锚点同步 A_k → Wave 2 SUPPORT → Wave 3 SCAN [→ Wave 4 DEEP R1 / XDOM → Verifier]` 派发独立子 Agent；
   - **`M1` 隔离 & `M2` 硬阻断 `P0`**：`M1` 严禁扫本地文件；`M2` 扫描文件名 + 代码内专有标识符 + 内部域名 + secrets 正则，命中即阻断（`log-query` / `capture` 返回非零退出码，`verify` 拦截 `PASS`）。
5. **466 个跨领域权威起手种子（非白名单）+ 固定 3 件套统一交付**
   - 内置 [`references/source_directory.json`](references/source_directory.json) 与 [`references/source_directory.md`](references/source_directory.md)，`S1–S9` 每阶段精选 **50–54 个**均衡覆盖 10 大领域的高权威起点地址（**仅作起点参考而非白名单**）。
   - 每次运行在 `<workspace>/.zresearch/run_<id>/outputs/` 严格只输出 **3 个文件**：`report.html`（含 `GRD✓` 与 `RCS (R/A/T)` 抽屉）、`report.md`、`README.md`。

---

## 目录结构

```text
zresearch-workflow/
├── SKILL.md                          # Agent 执行协议（通用标准 Skill 格式 · v1.4）
├── README.md                         # 本说明文档
├── LICENSE                           # Apache License 2.0
├── references/
│   ├── source_directory.json         # S1-S9 共 466 个跨领域权威检索源（每阶段 50-54 个）
│   └── source_directory.md           # 人类可读版全领域权威检索目录
├── scripts/
│   ├── zr_engine.py                  # 零依赖状态机、并发文件锁、preflight 与 V1 校验引擎 (Python 3.6+)
│   ├── grounding_core.py             # Quote Grounding、真 RCS、规范化 URL 去重、P0 内容指纹与论断抽取 (Python 3.6+)
│   └── render_spec_html.py           # 零依赖统一单色工程规格书 HTML 渲染器 (Python 3.6+)
└── templates/
    ├── research.brief.md             # 精简版可选离线 Brief 模板
    └── report.template.md            # 统一报告结构骨架（Part I + 条件 Part II）
```

---

## 使用方式

无需提前编辑任何 Skill 内部配置文件，直接对你的 Agent 说：

> 请使用 `zresearch-workflow/SKILL.md` 帮我调研「<你的研究主题>」，工作目录是 `<你的工作目录路径>`。

Agent 会先展示 6 项核心配置的确认清单，等你回复「确认」或口头调整后再开跑，完成后直接打开 `outputs/report.html` 即可阅读全部内容。

## 环境与依赖

- Python 3.6+，零第三方 Python 包。
- 需要宿主 Agent 提供可用的检索/网页读取能力；并行子 Agent 是可选加速项，不是硬依赖。
- 首次运行前展示 6 项 Pre-Flight 清单；确认前不会创建运行目录。

## 许可证

Apache License 2.0。详见 [`LICENSE`](LICENSE)。
