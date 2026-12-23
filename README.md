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
  <a href="https://w-jial03.github.io/zResearch/"><strong>在线产品页</strong></a>
  · <a href="https://w-jial03.github.io/zResearch/preview.html">交互式 UI 预览</a>
  · <a href="https://github.com/w-jial03/zResearch/releases">下载 Releases</a>
  · <a href="README.en.md">English</a>
</p>

</div>

---

**zResearch**（工作流编号 `ZR-WF-001`）是一款面向 **DeepSeek Harness (DSH)** 的**可验证自动研究与本地项目交叉诊断引擎**。

普通 AI 搜索把几条网页摘要拼成一篇听起来很自信的报告；**zResearch 先把每份原文落盘为 SHA-256 快照，再通过可计算的硬门槛校验每一条引用、每一个指标和每一处本地代码行号，不达标就显式拦截，通过后才封存交付。**

> 本项目为非官方社区项目，与 DeepSeek 无隶属关系，也未获得其背书。

## 界面一览

<table>
  <tr>
    <td width="50%">
      <img src="docs/assets/screenshots/workbench-setup.png" alt="Pre-Flight 六项配置与三波次权重调度" width="100%">
      <br><sub><b>配置与启动</b>：6 项只读 Pre-Flight、9 阶段 3 档注意力权重与 M1/M2 自动路由</sub>
    </td>
    <td width="50%">
      <img src="docs/assets/screenshots/workbench-progress.png" alt="波次进度、KPI 门槛与 SHA-256 清单审计" width="100%">
      <br><sub><b>波次进度与审计</b>：实时追踪 C_COV / D_UTIL / P_VAL 与防篡改 SHA-256 封存</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/assets/screenshots/sealed-report.png" alt="可交互工程规格书与原文证据抽屉" width="100%">
      <br><sub><b>交互式规格书</b>：点击任意 <code>[S2-001]</code> 立即弹出原文快照、深读指标与局限边界</sub>
    </td>
    <td width="50%">
      <img src="docs/assets/screenshots/workbench-dark.png" alt="原生暗色主题与 DEEP 四波次调度" width="100%">
      <br><sub><b>原生明暗主题</b>：100% 继承 DSH <code>--dsw-*</code> Token，DEEP 模式自动启用 R1 追查</sub>
    </td>
  </tr>
</table>

---

## 为什么是 zResearch？

| 常见 AI 调研痛点 | zResearch 的工程化硬约束 |
| --- | --- |
| **模型瞎编引用、篡改数字** | 抓取全文落盘 **SHA-256 快照**，引文经 `Q_GRD ≥ 90%` 原文匹配校验，定量指标经数字边界与上下文共现校验 |
| **低质量营销号混入结论** | 内置 **466 条跨领域高权威起手源**，引擎确定性计算 `RCS` 与独立硬门槛 `AUTH ≥ 5.5`，按规范化 URL 去重 |
| **深读材料没真正写进报告** | 强制检验深读利用率 `D_UTIL ≥ 80%` 与句子引用覆盖 `C_COV ≥ 65%` |
| **DEEP 报告缺乏反证与复核** | `DEEP` 自动触发 **R1 批判追查**、可选 **XDOM 跨领域启发**，并由独立上下文执行哈希绑定 BM25 **Claim Audit**（`CITE_PREC ≥ 85%`） |
| **调研结论与本地代码脱节** | 填入项目目录自动走 **M2 交叉诊断**，在 **P0 内容级隐私墙** 保护下输出 `P_VAL = 1.00` 的行号级演进建议 |

---

## 快速安装

### 方式一：DSH 插件（推荐，零依赖）

**通过 DSH Plugin Market 一键安装**，或使用 CLI 安装最新 Release 离线包：

```bash
dsh plugin --profile web add https://github.com/w-jial03/zResearch/releases/latest/download/zresearch.tgz
dsh web
```

> 安装后自动挂载 **15 个原生 `zr_*` 工具**、**内置 `zresearch` Skill** 与 **4 个 Web UI 槽位**，无需任何手工配置。
> 发布至 npm 后也可直接使用 `dsh plugin --profile web add zresearch`。

<details>
<summary>从源码本地调试</summary>

```bash
cd packages/zresearch
npm test
npm run build
dsh plugin --profile web add .
dsh web
```

</details>

### 方式二：通用 Agent Skill（不依赖 DSH）

将 [`skills/zresearch-workflow/`](skills/zresearch-workflow/SKILL.md) 复制到任意支持 Skill 的 Agent 运行时，只需 Python 3.6+（零第三方依赖），即可使用同一套 ZR-WF-001 方法论与 466 条起手源。

---

## 双模路由与交付契约

| 运行模式 | 触发条件 | 读取本地代码 | 最终交付（固定 3 件套 + 哈希封存） |
| --- | --- | --- | --- |
| **M1 · 领域调研** | 工作目录留空或指向空目录 | **否**（严格零扫描） | Part I 领域调研 + Part III 证据原文库 + `manifest.json` |
| **M2 · 项目交叉诊断** | 填写非空本地项目路径 | **是**（先经 P0 隐私墙） | Part I + **Part II 演进建议** + Part III + `manifest.json` |

---

## 核心指标与封存门槛

| 指标 | 定义 | 硬门槛 |
| --- | --- | --- |
| **`RCS` / `AUTH`** | `0.45·REL + 0.35·AUTH + 0.20·REC`（引擎确定性计算） | `AUTH ≥ 5.5` 且 `RCS ≥ 5.0` |
| **`Q_GRD`** | 引文与 SHA-256 快照原文逐字匹配 + 指标边界共现 | `≥ 90%` |
| **`D_UTIL`** | 报告实际引用的 DEEP 卡 / 全部 DEEP 卡 | `≥ 80%` |
| **`C_COV`** | 带证据引用的实质论断句占比 | `≥ 65%` |
| **`CITE_PREC`** | `(SUPPORTED + 0.5×PARTIAL) / 抽样审计论断`（改稿自动判 `STALE`） | `≥ 85%` 且 `0 UNSUPPORTED`（DEEP） |
| **`P_VAL`** | M2 本地文件存在性与真实行号范围校验 | `1.00`（M2） |

完整架构图见 [系统平面图](docs/assets/system-plan.svg) 与 [单阶段算子](docs/assets/stage-operator.svg)，详细插件说明见 [`packages/zresearch/README.md`](packages/zresearch/README.md)。

---

## 安全与隐私

- **M1 严格不读取本地工作区**；**M2 外发检索与网页抓取前均经 P0 隐私检查**，自动阻断私有文件名、`CamelCase` 标识、内网域名及密钥模式。
- 运行产物目录 `.zresearch/` 可能包含本机路径与第三方全文快照，**请勿提交到 Git**，也不要直接分享给不受信任的对象。
- 安全漏洞请通过 [`SECURITY.md`](SECURITY.md) 私下报告。

---

## 仓库结构与本地验证

```text
zResearch/
├── packages/zresearch/        # DSH 原生插件（零外部依赖、15 工具、4 UI 槽位）
├── skills/zresearch-workflow/ # 通用 Python 3.6+ Agent Skill
├── docs/                      # GitHub Pages 产品页、设计蓝图与发布清单
└── .github/workflows/         # CI 与 Release 自动化
```

```bash
npm test            # 引擎、快照防篡改、HTTP 路由与客户端槽位全套校验
npm run build       # 构建 packages/zresearch/lib/client.js
npm run build:preview
```

兼容性：已验证 DSH `0.3.0-rc.2` · Node `20 / 24` · Python `3.6+`。

## 许可证与贡献

Apache License 2.0（详见 [`LICENSE`](LICENSE)）。欢迎提交 [Issue](https://github.com/w-jial03/zResearch/issues) 与 PR（先阅读 [`CONTRIBUTING.md`](CONTRIBUTING.md)）。
