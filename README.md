<div align="center">

<a href="https://w-jial03.github.io/zResearch/">
  <img src="docs/assets/readme-banner.svg" alt="zResearch — 可验证的自动研究，不靠语气，靠证据" width="100%">
</a>

<br>

<p>
  <a href="https://github.com/w-jial03/zResearch/releases">
    <img alt="Latest release" src="https://img.shields.io/github/v/release/w-jial03/zResearch?style=flat-square&amp;color=007dff&amp;sort=semver">
  </a>
  <a href="https://github.com/w-jial03/zResearch/actions/workflows/ci.yml">
    <img alt="CI" src="https://img.shields.io/github/actions/workflow/status/w-jial03/zResearch/ci.yml?branch=main&amp;style=flat-square">
  </a>
  <img alt="Zero Dependencies" src="https://img.shields.io/badge/dependencies-0-0088ff?style=flat-square">
  <a href="LICENSE">
    <img alt="License" src="https://img.shields.io/badge/license-Apache--2.0-0ea5e9?style=flat-square">
  </a>
</p>

<p>
  <a href="https://w-jial03.github.io/zResearch/"><strong>技术主页与算法账本</strong></a>
  · <a href="https://github.com/w-jial03/zResearch/releases">Releases</a>
  · <a href="README.en.md">English</a>
</p>

</div>

---

**zResearch**（工作流规范 `ZR-WF-001`）是一款**可验证自动研究、证据审计与本地项目交叉诊断引擎**，提供 DeepSeek Harness 原生算子插件与跨运行时通用 Agent Skill 两种形态，全程零第三方依赖。

传统 AI 调研靠大语言模型把几条搜索摘要改写成一篇“听起来很自信”的综述；**zResearch 将自动研究工程化为一套带确定性数学门槛的证据流水线：所有外网原文先落盘为内容寻址 SHA-256 快照，再通过确定性信源评分、引文与指标边界接地、R1 批判追查、哈希绑定 BM25 论断审计与 P0 隐私指纹墙逐层把关，不达标即显式拦截，通过 V1 校验后才执行防篡改哈希封存。**

> 本项目为非官方社区项目，与 DeepSeek 无隶属关系，也未获得其背书。

## 系统架构与单阶段算子

<p align="center">
  <a href="docs/assets/system-plan.svg">
    <img src="docs/assets/system-plan.svg" alt="zResearch ZR-WF-001 系统架构平面图" width="100%">
  </a>
</p>

---

## 核心算法与防绕过机制

### 1. 三波次加权注意力调度（`CORE → SUPPORT → SCAN`）
- 将技术调研拆解为 `S1–S9` 九大证据轨道（论文综述、开源工程、技术标准、专利、基准评测、竞品规格、政策法规、专家实录、产业动态），内置 **466 条跨领域高权威 R0 起手源**。
- 按权重档位 `CORE (3x) / SUPPORT (2x) / SCAN (1x)` 自动计算阶段采证配额 `Q_k` 与深读配额 `D_k`，分三波次并发执行并构建跨阶段归一化实体锚点图谱（`A_k`）。

### 2. 确定性信源评分与规范化 URL 去重（`RCS` / `AUTH`）
- 引擎按确定性公式计算每条证据的可信度，杜绝模型自评注水与权威域名重复加分：
  `RCS = 0.45 · REL + 0.35 · AUTH + 0.20 · REC`
- 独立执行 **`AUTH ≥ 5.5`** 与 **`RCS ≥ 5.0`** 双硬门槛（高相关性无法放过低可信博客），并对 arXiv `/abs/`、`/html/`、版本号等镜像 URL 自动规范化合并。

### 3. 溯源绑定快照与严格引文/指标接地（`Q_GRD ≥ 90%`）
- **内容寻址快照 + Provenance 校验**：网页全文落盘为 `snapshots/<sha256>.txt` 并显式标记来源（`engine_fetch` / `host_tool` / `agent_supplied`）；DEEP 证据卡强制要求可信抓取且满足分阶段字节下限（`S2–S6 ≥ 2000B`，`S1/S7–S9 ≥ 800B`），内联文本最多计为 `SNIPPET`。
- **引文接地**：校验中英文信息量下限、`...` 片段先后顺序与 ≤2000 字符跨度约束，拦截模型转述与伪造拼贴。
- **数值边界与上下文共现接地**：对定量指标执行数字边界正则与局部语义上下文共现验证（≤3 个数值要求 100% 命中，>3 个要求 ≥80%），防止子串误匹配（如 `8.3%` 误命中 `58.3%`）及跨语境指标张冠李戴。

### 4. DEEP 辩证追查、跨域同构迁移与哈希绑定 BM25 论断审计
- **R1 批判性追查**：`DEEP` 深度自动对矛盾论断与潜在反例发起定向补证（≥2 追查目标、≥3 补证卡），显式记录 `REVISED` / `REFUTED` / `CONFIRMED` 结论演化轨迹。
- **XDOM 跨领域同构迁移**：`DEEP` 可选开启，强制显式给出同构映射、迁移假设与失效边界（`mismatch_bounds`），并自动标记 `INFERRED_HYPOTHESIS`。
- **防绕过 BM25 论断审计（`CITE_PREC ≥ 85%`）**：以 `report_sha256` 为确定性种子抽样报告论断，通过 **BM25 原文段落召回** 向独立上下文 Verifier 递交快照原始段落而非模型摘要；全量评审通过且 `0 UNSUPPORTED` 方可封存，改稿自动判 `STALE`，未全审自动判 `INCOMPLETE`。

### 5. M2 双向交叉诊断（`X1 = D1 ⊗ D2`）与 P0 隐私指纹防火墙
- **双模自动路由**：工作目录留空走 **M1（纯领域研究，严禁扫描本地文件）**；指向本地代码库走 **M2（本地项目交叉诊断）**，构建本地资产画像 `D2` 与双向锚定矩阵 `X1 = D1 ⊗ D2`，强制验证每一处本地文件路径与真实行号边界（**`P_VAL = 1.00`**）。
- **P0 内容级隐私防火墙**：自动从代码库提取文件名、`CamelCase` 类/符号名、README 项目名与高频专有词指纹（配合常见环境变量白名单），在外发检索词与网页抓取前实时阻断专有标识、内网域名及密钥正则。

---

## V1 可计算封存门槛

| 指标 | 计算定义与防绕过机制 | 硬门槛 |
| --- | --- | --- |
| **`RCS` / `AUTH`** | `0.45·REL + 0.35·AUTH + 0.20·REC`（引擎确定性计算 + 规范化 URL 去重） | `AUTH ≥ 5.5` 且 `RCS ≥ 5.0` |
| **`Q_GRD`** | 快照原文逐字接地 + 信息量/跨度约束 + 指标数字边界上下文共现 | `≥ 90%` |
| **`D_UTIL`** | 报告正文实际引用的 DEEP 卡 / 全部 DEEP 证据卡 | `≥ 80%` |
| **`C_COV`** | 带有效证据引用的实质论断句 / 全部实质论断句 | `≥ 65%` |
| **`CITE_PREC`** | `(SUPPORTED + 0.5×PARTIAL) / 抽样审计论断`（BM25 原文召回 + 改稿判 `STALE`） | `≥ 85%` 且 `0 UNSUPPORTED`（DEEP） |
| **`X1 · P_VAL`** | M2 本地文件存在性与真实行号范围校验 | `1.00`（M2） |
| **`manifest.json`** | `report.html` / `report.md` / `README.md` 与全部快照 SHA-256 哈希封存 | 任意单字节篡改离线检出 |

<details>
<summary>查看单阶段算子设计图（Plate II）与可审计交付物示例</summary>

<p align="center">
  <img src="docs/assets/stage-operator.svg" alt="zResearch 单阶段算子示意图" width="100%">
</p>

<table>
  <tr>
    <td width="50%">
      <img src="docs/assets/screenshots/sealed-report.png" alt="SHA-256 封存规格书与原文证据溯源抽屉" width="100%">
      <br><sub><b>可溯源工程规格书</b>：点击任意 <code>[S2-001]</code> 展开原文快照、深读指标、局限与 SHA-256 摘要</sub>
    </td>
    <td width="50%">
      <img src="docs/assets/screenshots/workbench-progress.png" alt="三波次配额进度与 V1 门槛审计状态" width="100%">
      <br><sub><b>V1 门槛与离线清单审计</b>：实时监测 C_COV / D_UTIL / P_VAL 与 manifest 哈希完整性</sub>
    </td>
  </tr>
</table>

</details>

---

## 两种交付形态与快速安装

| 形态 | 入口 | 依赖 | 适用场景 |
| --- | --- | --- | --- |
| **DSH 原生插件** | [`packages/zresearch`](packages/zresearch/README.md) | 零 npm / Python 依赖（Node ≥ 20） | 在 DeepSeek Harness 中以 15 个原生 `zr_*` 算子运行 |
| **通用 Agent Skill** | [`skills/zresearch-workflow`](skills/zresearch-workflow/SKILL.md) | 零第三方依赖（Python 3.6+） | 任意支持 Skill 与子 Agent 的运行时 |

### 安装 DSH 插件

```bash
dsh plugin --profile web add https://github.com/w-jial03/zResearch/releases/latest/download/zresearch.tgz
dsh web
```

<details>
<summary>从源码本地调试与测试验证</summary>

```bash
# 插件测试与构建（仓库根目录）
npm test
npm run build

# 挂载本地源码到 DSH
cd packages/zresearch
dsh plugin --profile web add .
```

</details>

---

## 安全、隐私与仓库结构

- **M1 严格不读取本地文件**；**M2 外发检索与抓取均经过 P0 内容级隐私检查**，这不能替代宿主自身的权限与网络审批策略。
- `.zresearch/` 运行目录包含本地路径与第三方全文快照，**请勿提交至 Git** 或分享给不受信任的对象；安全问题请遵循 [`SECURITY.md`](SECURITY.md)。

```text
zResearch/
├── packages/zresearch/        # DSH 原生插件（15 确定性算子、证据引擎、防篡改封存）
├── skills/zresearch-workflow/ # 零依赖 Python 3.6+ 通用 Agent Skill
├── docs/                      # 技术主页、系统蓝图与发布清单
└── .github/workflows/         # CI 验证与 Release 自动化
```

兼容性：已验证 DSH `0.3.0-rc.2` · Node `20 / 24` · Python `3.6+` · 许可证：Apache License 2.0（[`LICENSE`](LICENSE)）。欢迎提 [Issue](https://github.com/w-jial03/zResearch/issues) 与 PR（先阅读 [`CONTRIBUTING.md`](CONTRIBUTING.md)）。
