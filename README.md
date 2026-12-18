# zResearch

<a href="https://w-jial03.github.io/zResearch/">
  <img src="docs/assets/readme-banner.svg" alt="zResearch — 可验证的研究，不靠语气，靠证据" width="100%">
</a>

<p>
  <a href="https://github.com/w-jial03/zResearch/releases">
    <img alt="Latest release" src="https://img.shields.io/github/v/release/w-jial03/zResearch?style=flat-square&amp;sort=semver">
  </a>
  <a href="https://github.com/w-jial03/zResearch/actions/workflows/ci.yml">
    <img alt="CI" src="https://img.shields.io/github/actions/workflow/status/w-jial03/zResearch/ci.yml?branch=main&amp;style=flat-square">
  </a>
  <a href="LICENSE">
    <img alt="License" src="https://img.shields.io/github/license/w-jial03/zResearch?style=flat-square">
  </a>
</p>

可验证自动研究与本地项目交叉诊断引擎，工作流编号 **ZR-WF-001**，当前版本 **1.4.1**。

> 在线产品页：[zResearch · 可验证的研究](https://w-jial03.github.io/zResearch/)

> 本项目是非官方社区项目，与 DeepSeek 无隶属关系，也未获得其背书。DeepSeek Harness 是当前支持的运行宿主之一。

## 两种交付形态

| 形态 | 位置 | 适用场景 | 入口 |
| --- | --- | --- | --- |
| DSH 原生插件 | [`packages/zresearch`](packages/zresearch/README.md) | 在 DeepSeek Harness 中直接调用原生 `zr_*` 工具和 Web 工作台 | 安装离线 `.tgz` 包 |
| 通用 Agent Skill | [`skills/zresearch-workflow`](skills/zresearch-workflow/SKILL.md) | 任意支持 Skill 与子 Agent 的 Agent 运行时，零第三方依赖 | 读取 `SKILL.md` |

两种形态共享同一套 ZR-WF-001 方法论和 466 条跨领域起手源，但执行入口不同：

- DSH 插件使用原生工具，推荐 DSH 用户使用；
- 通用 Skill 使用 Python 3.6+ 的本地 CLI，适合非 DSH Agent。

## 快速开始

### DSH 插件

先获取 GitHub Release 中的离线包，或从源码运行 `npm pack`：

[下载 v1.4.1 离线包](https://github.com/w-jial03/zResearch/releases/download/v1.4.1/zresearch-1.4.1.tgz) · [全部 Releases](https://github.com/w-jial03/zResearch/releases)

```bash
dsh plugin --profile web add ./zresearch-1.4.1.tgz
dsh web
```

离线包已包含 `cordis.patch.yml` 和构建好的 `lib/`，安装后会自动启用。npm 发布后可直接使用 `dsh plugin --profile web add zresearch`；当前推荐使用 Release 离线包。

从源码本地调试：

```bash
cd packages/zresearch
npm test
npm run build
dsh plugin --profile web add .
dsh web
```

### 通用 Skill

将 `skills/zresearch-workflow/` 复制到你的 Agent 的 skills 目录，或直接让 Agent 读取其中的 `SKILL.md`。该 Skill 不依赖 DSH，只要求 Python 3.6+ 和可用的检索能力。

> 第一次运行会先显示严格只读的 6 项 Pre-Flight 确认清单，确认后才创建 `.zresearch/run_<id>/` 并开始检索。请在确认前检查工作目录模式：空目录走 M1 领域调研，非空目录走 M2 本地项目交叉诊断。

## 两种运行模式

| 模式 | 触发方式 | 是否读取本地文件 | 输出 |
| --- | --- | --- | --- |
| **M1** | 工作目录留空，或指向空目录 | 否 | Part I 领域调研 + Part III 证据原文库 |
| **M2** | 工作目录填写非空项目路径 | 是，先经过 P0 隐私检查 | Part I + Part II 项目演进建议 + Part III 证据原文库 |

## 兼容性

| 组件 | 已验证环境 | 说明 |
| --- | --- | --- |
| DSH 插件 | DSH `0.3.0-rc.2`、Node `24.13.1` | `package.json` 声明 `engines.dsh: ^0.3.0-rc.2` |
| Python Skill | Python `3.6.8` | 零第三方依赖 |
| 核心测试 | 插件 `npm test`；Skill `preflight` | 均可在无外部模型调用的本地测试环境运行 |

DSH 的运行时版本会继续演进；升级 DSH 后请先运行插件测试，再更新 `engines.dsh` 与兼容性表。

## 核心能力

- 3 波次加权研究：`CORE → SUPPORT → SCAN`，并发上限可配置。
- 快照溯源：抓取全文后落盘 SHA-256 快照，引用必须与快照原文匹配。
- 严格引文与指标核验：Quote Grounding、数字边界与上下文校验。
- DEEP 增强：自动 R1 批判性追查，可选 XDOM 跨领域同构启发，独立 Claim Audit。
- M2 本地项目交叉诊断：文件名与内容级 P0 隐私墙，行号级本地事实校验。
- 可计算的封存门槛：RCS / AUTH、Q_GRD、D_UTIL、C_COV、CITE_PREC、X1 P_VAL 都在 V1 中显式判定。
- 固定 3 件套交付：`report.html`、`report.md`、`README.md`，并封存 `manifest.json`。

详细能力见[插件 README](packages/zresearch/README.md)与 [Skill 执行协议](skills/zresearch-workflow/SKILL.md)。

## 设计与算法

两张从归档工程蓝图重绘的设计图：

- [系统平面图](docs/assets/system-plan.svg)：输入、Pre-Flight、三波次、证据底座、综合与封存。
- [单阶段算子](docs/assets/stage-operator.svg)：R0 种子、RCS / AUTH、SHA-256 快照、Q_GRD 与 D1 证据卡。

完整设计、算法账本与交互预览见[在线产品页](https://w-jial03.github.io/zResearch/)。

## 安全与隐私

- M1 模式不读取工作目录里的本地文件；M2 会读取本地项目以构建 `D2` 画像，但不会把命中的本地敏感标识符发送到公开网络。
- `zr_web_capture` 和外发查询会经过 P0 内容级隐私检查；这不能替代宿主自身的权限、网络和审批策略。
- 每次运行的 `.zresearch/` 可能包含本地路径、项目片段和第三方全文快照，**不要提交到 Git**，也不要直接分享给不受信任的人。
- 公开仓库中的演示素材必须使用独立演示工作区重新录制或经过完整脱敏；不要放入含真实姓名、工号、内网路径、其他工作区或内部项目名的截图与录屏。
- 发现安全问题时请遵循 [`SECURITY.md`](SECURITY.md)，不要在公开 Issue 中粘贴敏感信息。

## 目录结构

```text
zResearch/
├── packages/
│   └── zresearch/   # DSH 插件包
├── skills/
│   └── zresearch-workflow/  # 通用 Agent Skill
├── docs/                    # 产品页、设计图与发布清单
├── .github/workflows/       # CI
├── CHANGELOG.md
├── CONTRIBUTING.md
├── SECURITY.md
├── LICENSE
└── README.md
```

## 开发与验证

```bash
# 插件（在仓库根目录）
npm test
npm run build
npm run build:preview

# Skill
cd skills/zresearch-workflow
python3 - <<'PY'
from pathlib import Path
for path in Path("scripts").glob("*.py"):
    compile(path.read_text(encoding="utf-8"), str(path), "exec")
PY
tmp="$(mktemp -d)"
python3 scripts/zr_engine.py preflight --workspace "$tmp" --topic "evidence grounded research"
rm -rf "$tmp"
```

`lib/client.js` 和 `preview_ui.html` 是生成文件；修改 `src/client/` 后请重新构建并提交更新。

完整 CI 还会检查生成文件是否同步、Skill 的 init 冲突保护，以及共享来源目录是否一致。

## 参与贡献

- 普通 Bug 或功能建议：提 [GitHub Issue](https://github.com/w-jial03/zResearch/issues)。
- 代码贡献：Fork 后提 Pull Request，先阅读 [CONTRIBUTING.md](CONTRIBUTING.md)。
- 安全问题：按 [SECURITY.md](SECURITY.md) 通过 Security Advisories 私下报告。
- 不需要 CLA；贡献按 Apache-2.0 授权。

## 维护与发布

发布前请逐项完成 [`docs/RELEASE_CHECKLIST.md`](docs/RELEASE_CHECKLIST.md)，包括命名统一、隐私扫描、测试、Release 资产和 npm 发布条件。

## 许可证

Apache License 2.0。详见 [`LICENSE`](LICENSE)。贡献者请同时阅读 [`CONTRIBUTING.md`](CONTRIBUTING.md)。

## English summary

zResearch packages the ZR-WF-001 research workflow in two forms: a native DeepSeek Harness plugin with 15 `zr_*` tools and a web workbench, and a zero-dependency Agent Skill driven by Python 3.6+. It combines provenance-verified SHA-256 snapshots, strict quote and metric grounding, AUTH/RCS gates, DEEP critic follow-up, optional cross-domain transfer, claim auditing, and an M2 privacy wall. The project is an unofficial community effort and is not affiliated with or endorsed by DeepSeek.
