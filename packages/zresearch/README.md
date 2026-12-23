# zResearch · 可验证自动研究工作台

> **不靠模型语气，靠原文快照、硬门槛与 SHA-256 封存。**
>
> 零外部 npm 依赖、零 Python 依赖、原生继承 DeepSeek Harness `--dsw-*` 明暗主题。安装即自动挂载 **15 个原生 `zr_*` 工具**、**内置 `zresearch` Skill** 与 **4 个 Web UI 工作台槽位**。

---

## 为什么选择 zResearch？

| 痛点 | zResearch 的硬核解法 |
| --- | --- |
| **AI 瞎编引用、张冠李戴** | 抓取全文先落盘 **SHA-256 原文快照**，每条引文与定量指标都经 `Q_GRD` 原文匹配校验，拒绝模型转述与伪造数据 |
| **一次性浅搜、遗漏关键文献** | 内置 **466 条跨领域权威起手源**，按 `CORE → SUPPORT → SCAN` 三波次并发推进，自动计算信源可信度（`AUTH ≥ 5.5`） |
| **DEEP 报告只堆材料不反思** | `DEEP` 模式自动触发 **R1 批判性追查**、可选 **XDOM 跨领域启发**，并由独立上下文执行 **Claim Audit 论断审计**（`CITE_PREC ≥ 85%`） |
| **调研结果无法落地到本地项目** | 填入项目目录自动切入 **M2 交叉诊断**，在 **P0 隐私防火墙** 保护下输出逐行锚定的演进建议（`P_VAL = 1.00`） |

---

## 30 秒上手

1. **打开工作台**：在 DSH Web 界面点击 **会话顶栏** 或 **侧栏底部** 的 `zResearch` 入口。
2. **Pre-Flight 确认**：填写研究主题、选择深度（`QUICK` / `STANDARD` / `DEEP`）与检索阶段权重；**留空工作目录走 M1 领域调研，填入项目路径走 M2 交叉诊断**。
3. **跟踪并查看封存报告**：在「波次进度」实时查看各阶段配额与快照数；V1 校验通过后直接在「规格书与审计」页签查阅交互式 `report.html`（点击 `[S2-001]` 即弹出原文快照与深读卡片）。

---

## 两种运行模式

| 模式 | 触发方式 | 本地文件访问 | 交付物 |
| --- | --- | --- | --- |
| **M1 · 领域深度调研** | 工作目录留空或指向空目录 | **不读取**任何本地文件 | Part I 领域调研报告 + Part III 证据原文库 |
| **M2 · 本地项目对标** | 填写非空本地项目路径 | 只读扫描（经 **P0 隐私墙** 拦截敏感标识） | Part I + **Part II 项目演进建议** + Part III 证据原文库 |

> 每次完成均交付固定 3 件套：`report.html`（单色工程规格书，支持引用抽屉与打印 PDF）、`report.md`、`README.md`，并生成防篡改 `manifest.json`（SHA-256 封存）。

---

## 原生能力一览

### 4 个 DSH 原生 UI 槽位
- **会话顶栏入口**：从当前对话一键呼出工作台，支持复用当前会话或新建配套会话。
- **侧栏底部入口**：全局查看跨工作区历史研究与封存状态。
- **输入区实时 Dock**：运行中直接展示当前波次、阶段与证据进度条。
- **3 页签工作台覆盖层**：`配置与启动` · `波次进度` · `规格书与审计`。

### 可计算的 V1 质量门槛（自动把关）
- **信源可信度**：`AUTH ≥ 5.5` 且 `RCS ≥ 5.0`（引擎确定性计算，按规范化 URL 去重）
- **原文与指标接地**：`Q_GRD ≥ 90%`（严格数字边界与上下文共现，拒绝断章取义）
- **深读与引用覆盖**：`D_UTIL ≥ 80%`、`C_COV ≥ 65%`
- **DEEP 论断审计**：`CITE_PREC ≥ 85%` 且 `0 UNSUPPORTED`（哈希绑定正文，改稿自动判 `STALE`）
- **本地锚点真实性**：M2 模式强制 `P_VAL = 1.00`（校验本地文件与真实行号边界）

### 15 个原生工具（支持对话直接驱动）
- **采集与存证**：`zr_preflight` · `zr_init` · `zr_stage_guide` · `zr_web_capture` · `zr_log_query` · `zr_add_evidence` · `zr_log_gap`
- **M2 项目对标**：`zr_inspect_local` · `zr_add_local_fact` · `zr_add_cross_finding`
- **DEEP 追查与审计**：`zr_log_critique` · `zr_add_cross_domain` · `zr_export_context` · `zr_audit_claims` · `zr_verify`

---

## 安全与隐私说明

- **M1 严格零本地读取**；**M2 外发检索前经过 P0 内容级隐私检查**，自动阻断项目专有文件名、`CamelCase` 标识、内网域名及密钥正则（`sk-*` / `ghp_*` 等）。
- 运行目录 `.zresearch/` 包含本地路径与网页快照，**请勿提交至公开仓库**。

---

## 安装与相关链接

```bash
# 从 DSH Plugin Market 一键安装，或命令行安装：
dsh plugin --profile web add https://github.com/w-jial03/zResearch/releases/latest/download/zresearch.tgz
dsh web
```

- 在线产品页 & 交互预览：[w-jial03.github.io/zResearch](https://w-jial03.github.io/zResearch/)
- 源码与发布包：[github.com/w-jial03/zResearch](https://github.com/w-jial03/zResearch) · [Issues](https://github.com/w-jial03/zResearch/issues)
- 兼容性：已验证 DSH `0.3.0-rc.2` / Node `≥ 20` · 许可证：Apache-2.0（非官方社区插件）
