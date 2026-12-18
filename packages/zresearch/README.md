# zResearch (ZR-WF-001 · v1.4.1)

<a href="https://w-jial03.github.io/zResearch/">
  <img src="https://raw.githubusercontent.com/w-jial03/zResearch/main/docs/assets/readme-banner.svg" alt="zResearch — 可验证的研究，不靠语气，靠证据" width="100%">
</a>

面向 **DeepSeek Harness (DSH)** 的原生自动研究与本地项目演进对标插件——零 Python 依赖、零外部 npm 依赖、纯 Node ESM + 原生 `--dsw-*` Web UI 工作台。

> 这是非官方社区插件，与 DeepSeek 无隶属关系，也未获得其背书。

> 在线产品页：[zResearch · 可验证的研究](https://w-jial03.github.io/zResearch/)

---

## 核心能力（v1.4.1）

1. **双模自动路由（`M1` 纯领域调研 vs `M2` 本地项目交叉诊断）**
   - 留空或空目录自动走 `M1`（严禁扫描本地文件，仅输出 Part I 领域调研 + Part III 证据原文库）；
   - 指定非空项目目录自动走 `M2`（在升级版 `P0` 内容级隐私防火墙隔离下构建 `D2` 本地资产画像 + `X1 = D1 ⊗ D2` 双向锚定交叉矩阵，`P_VAL = 1.00` 强制校验本地文件存在性与真实行号边界）。
2. **15 个原生 DSH Tool + 内置 `zresearch` Skill + `ctx.web` 复用**
   - 基础与采集：`zr_preflight`、`zr_init`、`zr_stage_guide`（内置 466 个跨领域高权威起手种子，全网开放检索）、`zr_web_capture`（复用 `ctx.web.fetch`，含 `P0` 出站 URL 阻断、同 URL 快照缓存复用与超 45KB 章节行号索引）、`zr_log_query`（内容级专有标识符 + secrets 正则阻断）、`zr_add_evidence`、`zr_log_gap`；
   - M2 对标：`zr_inspect_local`、`zr_add_local_fact`、`zr_add_cross_finding`；
   - DEEP 增强：`zr_log_critique`（`DEEP` 内置 1 轮 R1 批判性追查与结论修订）、`zr_add_cross_domain`（`DEEP` 可选开启 `XDOM` 跨领域同构机制启发，自动标 `INFERRED_HYPOTHESIS`）；
   - 综合、语义审计与封存：`zr_export_context`（含归一化跨阶段锚点图谱）、`zr_audit_claims`（独立上下文 Verifier 论断支持度审计 `CITE_PREC ≥ 85%`）、`zr_verify`。
3. **防绕过真实性核验闭环（Provenance · 严格 Quote/Metric Grounding · 真 AUTH/RCS · BM25 论断审计）**
   - **快照来源溯源（`provenance`）与分阶段 `DEEP` 门槛**：快照显式标记 `engine_fetch` / `host_tool` / `agent_supplied`，`DEEP` 卡强要求可信抓取且满足分阶段字节下限（`S2–S6 ≥ 2000B`，`S1/S7–S9 ≥ 800B`），内联 `raw_text` 最多计为 `SNIPPET`；
   - **严格引文与指标核验（`Q_GRD`）**：引文须满足中英文信息量下限、`...` 拼接顺序与 ≤2000 字跨度约束；指标数字采用数字边界正则 + 局部上下文共现校验（≤3 个数字 100% 命中，>3 个 ≥80%）；
   - **引擎确定性 `RCS` + `AUTH ≥ 5.5` 独立硬门槛**：杜绝高 `REL` 放过低信源博客与权威域名重复加分，并按规范化 URL 去重；
   - **哈希绑定 + 全量评判 + BM25 原文段落审计（`CITE_PREC ≥ 85%`）**：按 `report_sha256` 种子抽样、改稿自动判 `STALE`、未全审自动判 `INCOMPLETE`，Verifier 直接审阅快照原文段落而非模型摘要；`P0` 隐私指纹补齐 `CamelCase`/README 项目名/词频排序与常见环境变量白名单。
4. **DSH 原生风格 Web UI 工作台（100% 继承 `--dsw-*` 明暗主题 Token）**
   - 挂接 4 个官方扩展槽：会话顶栏入口、侧栏底部入口、会话输入区上方实时进度条与全局 3 页签工作台（**配置与启动 / 波次进度 / 规格书与审计**）；
   - 启动任务时自动创建并切入配套会话，全过程透明可追踪，跨工作区历史持久可见。

---

## 安装与使用

### 方式一：GitHub Release 离线包（推荐）

从 [GitHub Release](https://github.com/w-jial03/zResearch/releases/tag/v1.4.1) 下载 `.tgz` 后安装：

```bash
dsh plugin --profile web add ./zresearch-1.4.1.tgz
dsh web
```

> 离线包内置 `cordis.patch.yml`（`dsh.bundle.patch`），安装后自动启用，无需手改任何配置。

当前推荐使用 GitHub Release 离线包；npm 发布后可直接使用 `dsh plugin --profile web add zresearch` 安装。

### 方式二：源码本地调试

在仓库的 `packages/zresearch` 目录中执行：

```bash
npm test
npm run build
dsh plugin --profile web add .
dsh web
```

也可以使用本地 patch 直接加载源码（Web UI 或 Headless）：

```bash
dsh web --patch ./zresearch.patch.yml
dsh --profile headless --patch ./zresearch.patch.yml "使用 zresearch 调研……"
```

### 本地开发构建与测试

```bash
npm run build            # 重新打包 lib/client.js（零第三方依赖）
npm run build:preview    # 重新生成自包含 UI 预览
npm test                 # 引擎、快照封存、HTTP 路由与真实 DSH 加载测试
```

## 兼容性

- 已验证 DSH `0.3.0-rc.2` 与 Node `24.13.1`。
- `package.json` 声明 `engines.dsh: ^0.3.0-rc.2`；升级 DSH 后请重新运行 `npm test`。
- 插件自身零第三方 npm 依赖，零 Python 依赖。

## 安全与隐私

- M1 模式不读取本地工作区；M2 模式会读取本地项目用于 `D2` 画像，但会在检索和外发 URL 前执行 P0 内容级隐私检查。
- `.zresearch/` 中可能保存本机路径、项目片段和第三方全文快照，请不要提交到公开仓库，也不要直接分享。
- 该插件复用 DSH 的工具、网络与审批能力，不能替代宿主自身的权限控制；公开演示必须使用独立演示工作区并彻底脱敏。

## 许可证

Apache License 2.0。详见 [`LICENSE`](LICENSE)。

## 相关链接

- [项目总览](../../README.md)
- [通用 Agent Skill](../../skills/zresearch-workflow/SKILL.md)
- [贡献指南](../../CONTRIBUTING.md)
- [安全问题](../../SECURITY.md)
- [GitHub Issues](https://github.com/w-jial03/zResearch/issues)
