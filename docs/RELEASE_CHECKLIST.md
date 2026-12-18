# Release checklist

用于每次公开版本发布前逐项确认。

## Naming and metadata

- [ ] 项目名、仓库名、DSH 包名、npm scope 与插件行 id 已统一，且 npm 包名未被占用。
- [ ] `package.json` 的 `version`、`engines.dsh`、`repository`、`homepage`、`bugs` 已填写。
- [ ] DSH 的 `locale/en.json`、`locale/zh.json` 和图标已检查。
- [ ] README 中的安装命令、包名、版本号和实际产物一致。

## Privacy

- [ ] `git status --short` 中没有 `.zresearch/`、`.env`、`*.tgz`、`*.zip`、`*.mp4`。
- [ ] 截图、录屏和 PDF 均使用演示工作区，且不含真实姓名、工号、内网域名、本机路径、其他工作区名或内部项目名。
- [ ] 已运行 `git grep -nE '/home/|@[a-z0-9.-]+\.intra|ghp_|github_pat_|sk-'` 并处理所有命中。
- [ ] 提交使用的 git user.name 与 user.email 是公开身份，不使用公司邮箱。

## Verification

- [ ] `npm test` 通过。
- [ ] `npm run build` 后 `git diff --exit-code -- lib/client.js` 通过。
- [ ] `npm run build:preview` 后生成文件已同步。
- [ ] Python 文件可编译，`preflight` 冒烟通过。
- [ ] `npm pack` 生成的 `.tgz` 在干净的 DSH profile 中安装成功，`--dump-config` 能看到插件行。
- [ ] Skill 压缩包只包含 `SKILL.md`、`scripts/`、`references/`、`templates/`、`README.md`、`LICENSE`。

## Publish

- [ ] 创建版本 tag（例如 `v1.4.0`）。
- [ ] GitHub Release 附上插件 `.tgz`、Skill `.zip` 和脱敏演示链接。
- [ ] npm 发布仅在包名确定后进行，且使用 `--access public`。
- [ ] 发布后从全新 profile 按 README 重新安装验证一次。
