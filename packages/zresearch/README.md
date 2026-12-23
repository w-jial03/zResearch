# zResearch · 可验证自动研究与证据审计引擎（ZR-WF-001）

> **把 AI 调研从“提示词生成综述”重构为可计算、防绕过、可离线验签的证据工程流水线。**
>
> 零第三方 npm / Python 依赖，以 15 个确定性原生算子 + 严格 V1 封存门槛运行于 DeepSeek Harness。

---

## 核心算法与防绕过体系

### 1. 三波次加权调度与 R0 起手图谱
- 覆盖 `S1–S9` 九大证据轨道（论文、开源工程、技术标准、专利、基准评测、竞品规格、政策合规、专家实录与产业动态），内置 **466 条跨领域高权威 R0 起手源**。
- 按 `CORE (3x) → SUPPORT (2x) → SCAN (1x)` 分层分配采证配额与深读配额，三波次并发收敛，并提取跨阶段归一化实体锚点图谱（`A_k`）。

### 2. 确定性信源评分与规范化去重（`RCS` / `AUTH`）
- 引擎确定性计算综合可信度：`RCS = 0.45·REL + 0.35·AUTH + 0.20·REC`，杜绝模型自评注水与权威域名重复加分。
- 实施独立硬门槛 **`AUTH ≥ 5.5`** 与 **`RCS ≥ 5.0`**（高相关性也无法放过低可信博客），并对 arXiv `/abs/`·`/html/`·版本号等镜像路径执行规范化 URL 去重。

### 3. 内容寻址溯源快照与严格引文/指标接地（`Q_GRD`）
- 抓取全文强制落盘为 **SHA-256 内容寻址快照**，显式标记来源 `provenance`（`engine_fetch` / `host_tool` / `agent_supplied`）；DEEP 证据卡仅接受可信抓取且满足分阶段字节下限（`S2–S6 ≥ 2000B`，`S1/S7–S9 ≥ 800B`），内联文本最多计为 `SNIPPET`。
- **引文接地**：校验中英文信息量下限、`...` 片段顺序与 ≤2000 字跨度约束，拒绝模型转述或拼凑。
- **指标接地**：采用数字边界正则 + 局部上下文共现校验（≤3 个数字要求 100% 命中，>3 个要求 ≥80%），防止子串误匹配（如 `8.3%` 误匹配 `58.3%`）与跨语境数字嫁接。

### 4. DEEP 辩证追查、跨域同构迁移与 BM25 论断审计
- **R1 批判追查**：`DEEP` 模式自动针对矛盾结论与潜在反例发起定向补证（至少 2 个追查目标、3 张补证卡），显式输出 `REVISED` / `REFUTED` / `CONFIRMED` 演化账本。
- **XDOM 跨领域同构迁移**：`DEEP` 可选开启，强制显式写明同构映射、迁移假设与失效边界，自动标注 `INFERRED_HYPOTHESIS`。
- **哈希绑定 BM25 论断审计（`CITE_PREC ≥ 85%`）**：基于 `report_sha256` 确定性抽样报告论断，通过 **BM25 原文段落召回** 向独立上下文 Verifier 递交原始快照片段而非模型摘要；全量评判通过且 `0 UNSUPPORTED` 方可放行，改稿即自动判 `STALE`，未全审自动判 `INCOMPLETE`。

### 5. M2 双向锚定交叉诊断（`X1 = D1 ⊗ D2`）与 P0 隐私防火墙
- **M1（空目录）**：严格零本地文件扫描，专注领域研究（Part I + Part III）。
- **M2（本地项目）**：构建本地代码资产画像 `D2`，输出双向锚定矩阵 `X1 = D1 ⊗ D2`，强制检验本地文件存在性与真实行号范围（**`P_VAL = 1.00`**）。
- **P0 内容级隐私防火墙**：自动提取项目文件名、`CamelCase` 标识、README 项目名与高频专有词指纹（配合公共环境变量白名单），在外发检索词与抓取 URL 前实时阻断敏感标识、内网域名及密钥正则。

---

## V1 可计算封存门槛（离线防篡改）

| 指标 | 判定逻辑 | 硬门槛 |
| --- | --- | --- |
| **`RCS` / `AUTH`** | 确定性加权评分 + 规范化 URL 去重 | `AUTH ≥ 5.5` 且 `RCS ≥ 5.0` |
| **`Q_GRD`** | 快照原文逐字匹配 + 指标边界上下文共现 | `≥ 90%` |
| **`D_UTIL`** | 报告正文实际引用的 DEEP 卡占比 | `≥ 80%` |
| **`C_COV`** | 带有效证据引用的实质论断句占比 | `≥ 65%` |
| **`CITE_PREC`** | `(SUPPORTED + 0.5×PARTIAL) / 抽样审计论断` | `≥ 85%` 且 `0 UNSUPPORTED`（DEEP） |
| **`X1 · P_VAL`** | 本地文件与真实行号边界校验 | `1.00`（M2） |
| **`manifest.json`** | 交付 3 件套与全部快照 SHA-256 哈希封存 | 任意字节篡改离线检出 |

---

## 原生算子清单（15 Tools）

- **Pre-Flight 与采集存证**：`zr_preflight` · `zr_init` · `zr_stage_guide` · `zr_web_capture` · `zr_log_query` · `zr_add_evidence` · `zr_log_gap`
- **M2 交叉诊断**：`zr_inspect_local` · `zr_add_local_fact` · `zr_add_cross_finding`
- **DEEP 辩证与审计封存**：`zr_log_critique` · `zr_add_cross_domain` · `zr_export_context` · `zr_audit_claims` · `zr_verify`

---

## 快速启动

支持在对话中直接调用 `zresearch` Skill / `zr_*` 算子，或从 DSH 入口呼出只读 Pre-Flight 确认后执行：

```bash
dsh plugin --profile web add https://github.com/w-jial03/zResearch/releases/latest/download/zresearch.tgz
```

- 架构与算法文档：[w-jial03.github.io/zResearch](https://w-jial03.github.io/zResearch/)
- 源码与发布包：[github.com/w-jial03/zResearch](https://github.com/w-jial03/zResearch) · Apache-2.0（非官方社区项目，运行产物 `.zresearch/` 请勿提交至公开仓库）
