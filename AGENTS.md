# AGENTS.md

本项目是发布到 npm 的 DeepSeek Harness（DSH）插件 `dsh-mcp-link`。用户说 `发布新版本`、`发版` 或 `发布到 npm` 时，按下面的流程执行。

## 发版前

1. 确认在 `main` 且工作区干净；先同步远程：

   ```sh
   git status --short --branch
   git pull --ff-only origin main
   ```

2. 查询 npm 上当前最新版本，不要凭记忆猜：

   ```sh
   NPM_CONFIG_CACHE=$(mktemp -d) npm view dsh-mcp-link version dist-tags --json --registry=https://registry.npmjs.org
   ```

   本机 npm 默认 registry 是 npmmirror，所有 npm 查询和操作都要显式使用 `--registry=https://registry.npmjs.org`。

3. 当前 DSH 版本用 `cordis_inspect` 的 Host `Runtime.getVersion` 确认，不要猜。若这次也包含 DSH 适配，按 `dsh-upgrade-plugin` / `dsh-doc` 的升级流程修改，并同步 `engines.dsh`。

## 版本号和发版说明

版本号遵循 semver，以下位置必须一致：

- `package.json` 的 `version`
- `README.md` 的 `当前版本`
- `RELEASE_NOTES.md` 顶部新章节的版本
- 创建的 git tag：`vX.Y.Z`

在 `RELEASE_NOTES.md` 最顶部插入新版本章节，不改旧章节。格式参考已有条目，至少包含：

```markdown
# dsh-mcp-link X.Y.Z 发版说明

- 发布日期：YYYY-MM-DD
- 版本：X.Y.Z
- 仓库：https://github.com/zdkcomeon/dsh-mcp-link
- npm：https://www.npmjs.com/package/dsh-mcp-link

## 版本概述

一句话说明这次发版的主要内容。

## 主要变化

- 列出用户可感知的变化和修复。

## 兼容性

- 支持的 DSH 范围。
- Node.js 版本要求。
- 是否需要迁移已有配置。

## 安装与升级

给出安装或升级到 `X.Y.Z` 的命令。

## 验证

- `pnpm verify` 的结果。
- 实际运行或 npm 上确认的结果。
```

## 依赖与兼容性约定

- 官方 `@deepseek-ai/*` 的运行时包放 `peerDependencies`；需要与宿主共享实例的包同时保留在 `devDependencies`，供类型检查和独立构建使用。
- 不要把这些官方包放到 `dependencies`。第三方独立依赖仍放 `dependencies`（例如 `yaml`、`smol-toml`）。
- DSH peer 范围要给预发布版本留出匹配分支，例如 `^0.4.0-rc.1`；当前 `engines.dsh` 也是 `^0.4.0-rc.1`。
- 改过依赖后运行 `pnpm install` 更新 `pnpm-lock.yaml`。
- 发版前必须运行 `pnpm verify`，确保 typecheck、build 和全部测试通过。
- `lib/` 是构建产物且被 `.gitignore` 忽略，不要提交；构建脚本和发布流程会生成它。

## 提交、打 tag、自动发布

1. 提交版本改动并推送 `main`：

   ```sh
   git add package.json README.md RELEASE_NOTES.md
   # 如果改了依赖，同时加入 pnpm-lock.yaml 等文件
   git commit -m "chore: release X.Y.Z"
   git push origin main
   ```

2. 创建并推送与 `package.json` 完全一致的 annotated tag：

   ```sh
   git tag -a vX.Y.Z -m "dsh-mcp-link vX.Y.Z"
   git push origin refs/tags/vX.Y.Z
   ```

   推送 `v*` tag 会触发 `.github/workflows/publish.yml`：校验 tag 与 `package.json` 版本一致，运行 `pnpm install --frozen-lockfile` 和 `pnpm verify`，若该版本尚未发布，则执行 `npm publish --registry=https://registry.npmjs.org --access public --provenance`。已发布的版本会被跳过。

3. 不要本地 `npm publish`：发布走 npm trusted publishing（GitHub OIDC，workflow 有 `id-token: write`）。不要新增 `NPM_TOKEN` secret。本机旧的 npm token 不可用，也不要尝试用本地登录绕过。

4. 等待 workflow 并确认结果：

   ```sh
   gh run list --repo zdkcomeon/dsh-mcp-link --workflow publish.yml --limit 5
   gh run watch <run-id> --repo zdkcomeon/dsh-mcp-link --exit-status
   NPM_CONFIG_CACHE=$(mktemp -d) npm view dsh-mcp-link version dist-tags --json --registry=https://registry.npmjs.org
   NPM_CONFIG_CACHE=$(mktemp -d) npm view dsh-mcp-link@X.Y.Z engines peerDependencies dependencies --json --registry=https://registry.npmjs.org
   ```

   确认 `latest` 指向新版本，`engines.dsh` 和 peer 范围符合预期。

5. 如需补 GitHub Release，用 `RELEASE_NOTES.md` 中对应版本章节作为说明，例如：

   ```sh
   gh release create vX.Y.Z --repo zdkcomeon/dsh-mcp-link \
     --title "dsh-mcp-link X.Y.Z 发版说明" \
     --notes-file /tmp/release-X.Y.Z.md --verify-tag --latest
   ```

   将对应版本章节从 `RELEASE_NOTES.md` 拆到 `/tmp/release-X.Y.Z.md` 后再执行。

## dsh-market 同步

- `dshmarket.com` 的插件详情页会跳转到 `awesome-dsh-plugin.com`；插件描述保存在 `awesome-dsh-plugin/awesome-dsh-plugin` 的 `data/plugins/zdkcomeon__dsh-mcp-link.yml`，字段是 `description.en` 和 `description.zh`。
- 需要改描述时，从 fork 建分支向上游 `awesome-dsh-plugin` 提 PR，只改这个 YAML，不要手改它生成的 README。规则以对方的 `contributing.md` 为准：英文单行、句号结尾、描述准确，不写营销词；官方 `@deepseek-ai/*` 要声明在 `peerDependencies`。
- 不要改 `dsh-market/dsh-market` 仓库来改插件描述；那个仓库只包含市场客户端逻辑，没有这个插件的条目。
- dsh-market 显示的版本和适用 DSH 版本来自 awesome-dsh-plugin 的 nightly npm 探测（cron 约 UTC 02:23）。npm 发布新版本后会自动刷新，一般不需要手动改；没有 admin 权限时也无法手动触发 workflow。
- 如果描述 PR 已提交，等维护者合并；网站会在合并后的目录构建中更新。

## 常见故障

- workflow 报 `Tag vX.Y.Z does not match package.json version a.b.c`：`package.json` 还没改成 `X.Y.Z`。补上版本号和 `RELEASE_NOTES.md` 章节，提交推送 `main`，再移动 tag 并强制推送：

  ```sh
  git tag -fa vX.Y.Z -m "dsh-mcp-link vX.Y.Z"
  git push --force origin refs/tags/vX.Y.Z
  ```

  这会重新触发 workflow。
- 版本已经在 npm 上：workflow 会跳过发布，不要手动重发。
- 推送含 `.github/workflows/` 的改动被拒绝：GitHub OAuth token 缺少 `workflow` scope，执行 `gh auth refresh -s workflow` 后重试。
- 查看失败日志：`gh run view <run-id> --repo zdkcomeon/dsh-mcp-link --log-failed`。
- npm 认证失败时检查 npmjs 的 Trusted Publisher：用户 `zdkcomeon`、仓库 `dsh-mcp-link`、Workflow filename `publish.yml`，并勾选 `Allow npm publish`。新建的 Trusted Publisher 配置要在 2 天内完成第一次发布，否则会过期。
- `npm view` 可能受本地缓存或 registry 影响；直接读 `https://registry.npmjs.org/dsh-mcp-link`，并显式指定 `--registry=https://registry.npmjs.org`。
