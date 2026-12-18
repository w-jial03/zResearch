# Contributing

感谢你改进 zResearch。

## 开发环境

- Node.js 20+（DSH 插件）
- Python 3.6+（通用 Skill）
- 本地 DSH 0.3.0-rc.2 或更新版本（用于插件冒烟测试）

项目没有第三方 npm 依赖，也不要求 Python 第三方包。

## 本地检查

提交前至少运行：

```bash
cd packages/zresearch
npm test
npm run build
npm run build:preview

cd ../../skills/zresearch-workflow
python3 -m py_compile scripts/zr_engine.py scripts/grounding_core.py scripts/render_spec_html.py
tmp="$(mktemp -d)"
python3 scripts/zr_engine.py preflight --workspace "$tmp" --topic "evidence grounded research"
rm -rf "$tmp"

# Skill init 冲突保护
tmp="$(mktemp -d)"
python3 scripts/zr_engine.py init --workspace "$tmp" --topic "collision smoke" --run-id ZR-CI --depth quick --stages S2 > /dev/null
python3 scripts/zr_engine.py init --workspace "$tmp" --topic "collision smoke" --run-id ZR-CI --depth quick --stages S2 > /dev/null
test "$(find "$tmp/.zresearch" -maxdepth 1 -type d -name 'run_ZR-CI*' | wc -l)" -eq 2
rm -rf "$tmp"

# 共享来源目录同步
cmp references/source_directory.json ../../packages/zresearch/data/source_directory.json
```

如果修改了 `src/client/`、UI 文案或 `package.json` 的版本号，必须同时提交重新生成的 `lib/client.js` 和 `preview_ui.html`。

## Pull Request 约定

- 保持改动聚焦，不要在一个 PR 中混入无关的重构。
- 新增或修改的校验逻辑应同时补充回归测试。
- 不要提交 `.zresearch/`、`.env`、本地绝对路径、真实姓名/工号、内部项目名或未脱敏的截图/录屏。
- 新代码默认以 Apache-2.0 贡献；不需要额外签署 CLA。

## 安全与隐私

提交前请阅读 [`SECURITY.md`](SECURITY.md)。如果你发现的是安全问题，不要开公开 Issue，按安全流程私下报告。
