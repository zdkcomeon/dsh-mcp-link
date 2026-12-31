# dsh-mcp-link

把 Cursor、Claude Code、Codex CLI、Gemini CLI、VS Code 等 13 种客户端里已有的 MCP 配置，一键接入 DeepSeek Harness；接入后还能测试连接、断线重连。

[![npm version](https://img.shields.io/npm/v/dsh-mcp-link.svg)](https://www.npmjs.com/package/dsh-mcp-link)
[![npm downloads](https://img.shields.io/npm/dm/dsh-mcp-link.svg)](https://www.npmjs.com/package/dsh-mcp-link)
[![node](https://img.shields.io/node/v/dsh-mcp-link.svg)](https://www.npmjs.com/package/dsh-mcp-link)
[![license](https://img.shields.io/npm/l/dsh-mcp-link.svg)](LICENSE)
[![DSH](https://img.shields.io/badge/DSH-0.4.x-blue.svg)](https://github.com/deepseek-ai/deepseek-harness)
[![Publish to npm](https://github.com/zdkcomeon/dsh-mcp-link/actions/workflows/publish.yml/badge.svg)](https://github.com/zdkcomeon/dsh-mcp-link/actions/workflows/publish.yml)

当前版本 `0.4.0` · DSH 0.4.x · Node.js 24.22.3+ · MIT License

npm: [dsh-mcp-link](https://www.npmjs.com/package/dsh-mcp-link) · GitHub: [zdkcomeon/dsh-mcp-link](https://github.com/zdkcomeon/dsh-mcp-link) · 发版说明：[RELEASE_NOTES.md](RELEASE_NOTES.md)

```sh
dsh plugin --profile desktop add dsh-mcp-link   # Web profile 用 --profile web
```

重启 DSH，左侧导航点 `MCP 链接`。

**为什么需要它**：MCP 配置散落在各个客户端里，换到 DSH 要手抄一遍命令、参数、工作目录、环境变量和请求头，漏一个就连不上；接进来之后碰到 `server is disconnected`，又很难判断是配置写错、服务挂了，还是 DSH 侧的连接已经失效。这个插件把扫描、接入、测试、重连放在同一个页面，Agent 也能通过 `mcp_link_reconnect` 自己修。

![MCP 链接主面板](https://raw.githubusercontent.com/zdkcomeon/dsh-mcp-link/main/docs/screenshots/01-overview.png)

## 目录

- [功能](#功能)
- [界面预览](#界面预览)
- [支持的来源](#支持的来源)
- [环境要求](#环境要求)
- [安装](#安装)
- [使用](#使用)
- [实现说明](#实现说明)
- [安全](#安全)
- [限制](#限制)
- [开发](#开发)
- [English](#english)

## 功能

- **统一入口**：左侧导航中的 `MCP 链接` 直接打开主面板；`设置 → MCP 链接` 打开同一份内容。
- **系统配置扫描**：读取 Cursor、Claude Code、Codex CLI、Gemini CLI、VS Code 等客户端的 MCP 配置。
- **来源导航**：系统 MCP 按来源显示为顶部标签页，点击应用名称切换，下方只展示当前来源的服务。
- **已链接识别**：根据传输方式、命令参数或 URL 判断服务是否已经接入 DSH，并在列表中显示 `已链接`。
- **测试连接**：对已接入或扫描到的 MCP 新开一次握手，显示耗时、协议版本、服务信息和工具数量；失败时显示原因和诊断信息。
- **查看工具**：每行提供 `查看工具` 按钮，按需读取并展开工具列表，查看工具名称、标题、描述、服务说明和顶层输入参数；支持按名称或描述筛选，读取工具会新开一次 MCP 握手。
- **一键测试全部**：点击 `已接入 DSH` 标题旁的 `测试全部 MCP`，并发测试当前页面所有可测试的 MCP（已接入、系统和项目）；已链接到同一服务的多行共用一次探测，逐行更新结果并汇总成功和失败数量。
- **隐藏 MCP 行**：每一行都提供 `隐藏` 按钮，隐藏后不再展示，也不会参与单行测试和 `测试全部 MCP`；工具栏的 `显示已隐藏` 可以临时展示并恢复，隐藏状态保存在本机。
- **失败重连**：测试失败时弹框询问是否重连，批量测试时在已接入的 DSH 失败行内直接提供 `重连` 按钮；重连原地重载 mcp-client，完成后自动再测试一次。
- **重连工具**：提供 `mcp_link_reconnect`，Agent 可以根据错误信息直接重连 MCP。
- **一键接入**：把选中的配置写入当前 profile 的 `cordis.patch.yml`，由 DSH Loader 加载。
- **项目 MCP**：从 DSH 左侧工作区列表多选工作区，扫描项目内的 `.mcp.json`、`.cursor/mcp.json`、`.vscode/mcp.json` 等文件；也支持添加自定义路径。
- **新增 MCP**：支持粘贴 JSON 导入，或在图形表单中填写连接信息。
- **编辑 MCP**：修改服务名、传输方式、命令、参数、工作目录、环境变量、URL、请求头和工具调用超时。
- **配置保留**：表单未覆盖的字段会原样保留；未修改的 `!!js` 表达式保留原标签。
- **移除 MCP**：删除当前 profile patch 中由本插件插入的条目，不修改源配置。
- **项目变量替换**：`${workspaceFolder}`、`${workspaceRoot}`、`${projectPath}`、`${cwd}` 会替换为项目路径；`cwd` 会先展开占位符，再解析相对路径。

## 界面预览

以下截图来自测试 profile，实际显示的工作区、来源和 profile 名称以本机为准。点击图片可以查看原图。

### 编辑已接入 MCP

| 编辑 MCP | 新增 MCP |
| --- | --- |
| [![编辑 MCP](https://raw.githubusercontent.com/zdkcomeon/dsh-mcp-link/main/docs/screenshots/02-edit-mcp.png)](https://raw.githubusercontent.com/zdkcomeon/dsh-mcp-link/main/docs/screenshots/02-edit-mcp.png) | [![新增 MCP](https://raw.githubusercontent.com/zdkcomeon/dsh-mcp-link/main/docs/screenshots/03-add-mcp.png)](https://raw.githubusercontent.com/zdkcomeon/dsh-mcp-link/main/docs/screenshots/03-add-mcp.png) |

### JSON 导入与图形配置

| JSON 导入 | 图形配置 |
| --- | --- |
| [![JSON 导入](https://raw.githubusercontent.com/zdkcomeon/dsh-mcp-link/main/docs/screenshots/04-json-import.png)](https://raw.githubusercontent.com/zdkcomeon/dsh-mcp-link/main/docs/screenshots/04-json-import.png) | [![图形配置](https://raw.githubusercontent.com/zdkcomeon/dsh-mcp-link/main/docs/screenshots/05-gui-config.png)](https://raw.githubusercontent.com/zdkcomeon/dsh-mcp-link/main/docs/screenshots/05-gui-config.png) |

## 支持的来源

| 来源 | 默认路径 | 格式 |
| --- | --- | --- |
| Claude Desktop | macOS `~/Library/Application Support/Claude/claude_desktop_config.json`；Windows `%APPDATA%\Claude\...`；Linux `~/.config/Claude/...` | `mcpServers` |
| Claude Code | `~/.claude.json`，项目 `.mcp.json` | `mcpServers`、`projects[].mcpServers` |
| Cursor | `~/.cursor/mcp.json`，项目 `.cursor/mcp.json` | `mcpServers` |
| VS Code | Code User 目录 `mcp.json`，项目 `.vscode/mcp.json` | `servers` / `mcpServers` |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` | `mcpServers` |
| Codex CLI | `~/.codex/config.toml` | `[mcp_servers.*]` |
| Gemini CLI | `~/.gemini/settings.json`，项目 `.gemini/settings.json` | `mcpServers` |
| Cline | VS Code `globalStorage/saoudrizwan.claude-dev/settings/cline_mcp_settings.json` | `mcpServers` |
| Roo Code | VS Code `globalStorage/rooveterinaryinc.roo-cline/settings/mcp_settings.json`，项目 `.roo/mcp.json` | `mcpServers` |
| Continue | `~/.continue/config.yaml`、`config.json` | `mcpServers` |
| OpenCode | `~/.config/opencode/opencode.json`，项目 `opencode.json` | `mcp` |
| Zed | `~/.config/zed/settings.json` | `context_servers` |
| LM Studio | `~/.lmstudio/mcp.json` | `mcpServers` |

缺失的文件会被跳过。文件存在但读取或解析失败时，页面会显示该来源的错误，不影响其他来源。

## 环境要求

- DeepSeek Harness `0.4.0-rc.2` 及之后的 0.4.x 版本；已在 DSH `0.4.0-rc.2` 的 desktop profile 上验证。
- Node.js `24.22.3` 及以上（24.x 系列），或 `26.13.1` 及以上，用于本地构建和测试。
- pnpm 11，用于安装依赖和构建。

## 安装

### 从本地目录安装

```sh
dsh plugin --profile desktop add /absolute/path/to/dsh-mcp-link
```

Web profile 使用 `--profile web`：

```sh
dsh plugin --profile web add /absolute/path/to/dsh-mcp-link
```

安装会把这个包加入 profile 的 `dsh.profile.bundles`，并在 profile 目录中建立依赖。新增 bundle 后需要重启 DSH；只修改 `cordis.patch.yml` 时，HMR 会热加载。

### 从 npm 或 Git 安装

```sh
dsh plugin --profile desktop add dsh-mcp-link
dsh plugin --profile desktop add github:zdkcomeon/dsh-mcp-link
```

从 Git 安装时由 `prepare` 执行构建。pnpm 默认会拦截依赖的构建脚本，需要先在 profile 的构建许可中允许 `dsh-mcp-link`。也可以先在本地构建，再通过本地路径安装：

```sh
pnpm install
pnpm build
```

### 从源码构建

```sh
pnpm install
pnpm build
```

`lib/` 是构建产物，不进入 Git 仓库。

## 使用

### 打开页面

- 点击左侧导航中的 `MCP 链接`，在主面板中打开。
- 或打开 `设置 → MCP 链接`。

两个入口共用同一个控制器和状态，新增、编辑、移除和刷新会同步。

### 接入系统 MCP

1. 在 `系统已有 MCP` 顶部的来源标签中选择 Cursor、Codex CLI、Gemini CLI 等。
2. 找到要接入的服务，点击 `接入 DSH`。
3. 确认 DSH 服务名后点击 `接入`。
4. 接入成功后，服务会出现在 `已接入 DSH`，新的 MCP 工具在新会话中可用。

来源标签会显示该来源的服务数量。已经接入的服务会在标签右侧显示绿色圆点，并在列表中显示 `已链接`。

### 接入项目 MCP

1. 在 `项目 MCP` 中点击 `选择工作区`。
2. 从 DSH 左侧工作区列表中勾选一个或多个工作区。
3. 勾选变化后自动重新扫描项目内的 MCP 配置。
4. 下拉底部的 `添加自定义路径` 可以扫描未登记为工作区的目录。

项目来源中的 workspace 占位符会自动替换为项目路径；`cwd` 的相对路径以项目目录为基准，省略 `cwd` 时默认为项目目录。其他 `${...}` 占位符需要先在源配置中补全。

### 测试连接

`已接入 DSH`、系统 MCP 和项目 MCP 的每一行都有 `测试连接` 按钮。

`已接入 DSH` 标题旁的 `测试全部 MCP` 会测试当前页面中所有可测试的 MCP（已接入、系统和项目服务），不受搜索筛选影响；不可测试的行（配置不完整或传输方式不支持）会被跳过，源配置里已禁用的行仍会测试，已经隐藏的 MCP 不会测试。已链接到同一个 DSH 条目的来源行与对应条目共用一次探测，测试按已接入、系统、项目的顺序最多同时进行 4 个，结果逐行更新。顶部汇总按实际探测的服务计数并显示更新的行数；系统来源标签页上的红色数字表示该来源的连接失败数。存在失败时，汇总会保留到手动关闭或开始下一次测试。批量测试不会逐条弹出重连确认框；已接入 DSH 的连接类失败行会直接显示 `重连` 按钮。批量测试进行中，行内操作以及新增、编辑、移除、刷新等会暂时禁用，结束后恢复。

1. 点击后，Host 会按这条配置新开一个 stdio 子进程或 Streamable HTTP 会话，完成 `initialize` 握手；服务声明 tools 能力时再读取一次 `tools/list`。
2. 成功时该行显示耗时、协商出的协议版本、服务名称和版本、工具数量；鼠标悬停在工具数量上可以看到部分工具名。
3. 失败时显示失败原因和诊断信息，例如命令不存在、进程提前退出、握手超时、HTTP 状态码或 JSON-RPC 错误。

测试使用本机当前的配置和环境变量，但不会复用 DSH 已经建立的长连接。测试通过说明服务本身可以连上；如果工具调用仍然提示 `server is disconnected`，说明 DSH 侧的连接已经失效，可以重连这条 MCP。

### 查看 MCP 工具

每一行操作区的 `查看工具` 按钮会在行下方展开工具列表；首次展开或点击面板里的 `重新读取` 时，会按这条配置新开一次 MCP 握手读取 `tools/list`。

- 每个工具显示名称、标题（如果服务提供）、描述和顶层输入参数；参数显示类型、是否必填、说明和枚举值，无法从 schema 推导出类型时会显示 `类型未声明`。
- 工具较多时可以用面板里的筛选框按工具名称或描述过滤，列表区域限高滚动；过长的工具说明会在卡片内折叠，可以展开全文。服务在 `initialize` 响应里声明的 `instructions` 会显示在服务说明里。
- 读取结果按行缓存；`收起工具` 只隐藏面板，再次展开不会重新连接，面板里的 `重新读取` 会重新握手。重新读取期间保留上一次的工具列表和筛选输入，不会把面板内容清空；收起后迟到的结果不会重新打开面板。
- 修改配置、移除、隐藏或重连该行会清除对应缓存；刷新会清除所有工具缓存。`tools/list` 失败时会显示读取工具列表失败的原因，不会误报为没有工具。
- 与测试连接一样，读取工具会新开连接，不复用 DSH 当前连接；只能单实例运行的服务可能受影响。已隐藏的行不能查看工具。
- 最多返回 500 个工具详情，超过时页面会提示总数和已显示数量；过长的工具说明或参数说明会被截断。

### 隐藏与恢复

- 每一行操作区的 `隐藏` 按钮会把对应 MCP 行从页面上去掉；隐藏的行不再展示、不参与 `测试全部 MCP`。勾选 `显示已隐藏` 后行内的 `查看工具`、`测试连接`、`接入 DSH`、`编辑` 和 `移除` 仍会禁用，需要先 `恢复显示` 才能操作。
- 隐藏只作用于当前这一行：隐藏已链接的来源行不会隐藏对应的已接入 DSH 行，反之亦然；仍然显示的另一行会照常参与测试。被隐藏的条目仍然保留在源配置和 DSH profile 中，不会删除或改写任何配置。
- 工具栏出现 `显示已隐藏（N）` 复选框，勾选后会临时展示隐藏的行并标记 `已隐藏`，点击 `恢复显示` 可以恢复；隐藏的行即使被显示也仍然不参与测试。勾选后再次点击 `隐藏` 会让该行保留显示并标记 `已隐藏`。
- 隐藏或恢复成功后顶部会显示带 `撤销` 按钮的提示；隐藏失败时会显示错误原因。
- 隐藏列表保存在 `$DSH_HOME/mcp-setting/state.json`，刷新页面或重启 DSH 后仍然保留。源配置发生实质变化后 key 会变化，旧隐藏记录不再匹配新的条目。

### 重连 MCP

测试失败时，如果失败原因和连接状态有关，页面会弹出确认框询问是否重连。重连会重新加载对应的 mcp-client 条目，等待重启完成后自动再测试一次。

- 网络不可达、握手超时、HTTP 状态错误、进程提前退出和 JSON-RPC 错误会提示重连。
- 命令不存在、URL 缺失、包含未求值表达式或传输方式不支持属于配置问题，重载后仍然存在，因此不提示重连。
- 重连只重载 mcp-client，不写入 profile patch，也不修改已保存的配置。
- 测试成功时，结果行里也有 `重连` 操作；测试通过但工具调用仍提示断开时可以直接使用。
- 重连后仍然失败时，行内会显示最新结果，并在顶部显示失败原因。

Agent 可以直接调用 `mcp_link_reconnect` 工具重连：传错误信息里的 `serverName`（例如 `idea`），或传 MCP 链接里显示的 `entryId`（例如 `mcp-idea`）。工具和页面按钮使用同一段 Host 逻辑。

### 新增 MCP

点击 `已接入 DSH` 右上角的 `新增 MCP`，选择一种方式：

- **JSON 导入**：支持单个服务对象、只含一个条目的 `mcpServers` 映射，或 DSH `mcp-client` 配置。解析成功后会显示服务名、传输方式、命令或 URL、环境变量和请求头预览。
- **图形配置**：填写服务名、传输方式、命令、启动参数、工作目录、环境变量、URL、请求头和工具调用超时。

保存时会校验服务名冲突、命令、URL、超时和键值重复。写入后等待 Loader 加载新配置；启动失败会回滚新增条目。

### 编辑与移除

- `编辑` 会读取当前 profile patch 中该条目的配置。非敏感值回填到表单，敏感值不返回浏览器，留空表示保留当前值。
- 未知字段（例如 `reconnect`、`failOnStartupError`）会保留。
- `移除` 只删除当前 profile `cordis.patch.yml` 中由本插件插入的行。来自 home patch、bundle 或其他配置层的条目会显示为不可移除。

## 实现说明

### 数据流

1. Host 扫描系统配置和项目配置，解析为统一的 MCP 服务模型。
2. 浏览器通过认证的 `/api/mcp-setting/*` 接口读取扫描结果。
3. 用户接入、新增或编辑时，Host 重新读取源配置或表单数据，写入当前 profile 的 `cordis.patch.yml`。
4. DSH Loader 监听 patch 变化并加载新的 MCP 条目。
5. 页面在写入后刷新扫描结果，并显示 `已生效` 或 `重启后生效` 提示。
6. 测试连接时，Host 从 loader 或扫描结果重新解析配置，新开一次 MCP 握手并返回耗时、协议信息和工具列表，不修改任何文件。
7. 重连时，Host 调用 Cordis fiber 的 `update(config, true)` 原地重载 mcp-client，第二个参数让 Loader 跳过写回；等待重启完成后再做一次连接测试。

### HTTP 接口

所有接口注册在 DSH 的 `/api` 认证通道下：

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `GET` | `/api/mcp-setting/scan` | 读取 DSH、系统和项目 MCP 配置，以及隐藏目标列表 |
| `POST` | `/api/mcp-setting/link` | 接入一条系统或项目 MCP |
| `POST` | `/api/mcp-setting/unlink` | 移除当前 profile 中由本插件插入的条目 |
| `GET` / `POST` | `/api/mcp-setting/projects` | 读取或保存扫描的项目路径 |
| `POST` | `/api/mcp-setting/hidden` | 保存隐藏的 MCP 目标列表 |
| `GET` / `POST` | `/api/mcp-setting/entry` | 读取详情、新增或编辑 MCP；POST 带 `entryId` 时为编辑 |
| `POST` | `/api/mcp-setting/test` | 按 `entryId` 或扫描结果的 `key` 测试一次连接 |
| `POST` | `/api/mcp-setting/tools` | 按 `entryId` 或扫描结果的 `key` 读取工具列表、说明和参数 |
| `POST` | `/api/mcp-setting/reconnect` | 按 `entryId` 或 `serverName` 重新加载一条已接入的 MCP |

DSH 0.3 起 Connection Fetch 路由只支持 `GET`、`HEAD` 和 `POST`，所以保存项目和编辑 MCP 使用 `POST`；`/api/mcp-setting/entry` 是否编辑由请求体是否带 `entryId` 区分。

### 配置写入

- 写入目标为当前 profile 的 `cordis.patch.yml`，顶层是 YAML 数组。
- 接入和新增会追加一个 `@deepseek-ai/dsh-mcp-client` 条目；编辑会更新对应条目；移除会删除对应条目。
- 使用 YAML AST 修改，保留文件中的注释、缩进和未修改的 `!!js` 标量。
- 写入使用临时文件替换，文件权限为 `0600`。
- 新条目启动失败时，插件会尝试回滚这次写入。

## 安全

- 接口和页面同源，沿用 DSH 的浏览器 Cookie 认证以及 Host/Origin 校验。
- 扫描结果中的环境变量和请求头只返回键名以及是否为敏感键；原始值保留在 Host 进程内。
- URL 中的用户名、密码和敏感查询参数在返回浏览器前脱敏。
- 编辑时敏感值不回传。留空表示保留原值，输入新值才会替换。
- JSON 导入中的 env/header 值会作为普通字符串写入 profile patch。如果 JSON 包含真实令牌，请确认导入内容。
- 测试连接只接受 `entryId` 或扫描结果的 `key`；真实命令、URL、环境变量和请求头由 Host 从 loader 或扫描结果读取，浏览器不能提交任意命令。
- 重连只接受 `entryId` 或 `serverName`，并且只查找由 `@deepseek-ai/dsh-mcp-client` 提供的条目；不能重载任意插件，也不会写入配置文件。
- 测试和重连日志只记录目标、传输方式、结果、耗时和错误码，不记录 URL、命令参数、环境变量和请求头的值。
- Host 日志只记录条目 id、操作结果等诊断信息，不记录环境变量和请求头的值。

## 限制

- 只支持 DSH `@deepseek-ai/dsh-mcp-client` 支持的 `stdio` 和 `streamable-http`。SSE 配置显示为不可接入。
- 配置中包含 `${input:...}` 等未解析占位符时不可接入；项目来源的 workspace 变量会自动替换。
- 源配置中 `disabled: true` 的条目不可接入。
- 只有当前 profile patch 中由本插件插入的条目可以编辑或移除。
- 同名但连接参数不同的 DSH 条目会显示 `名称冲突`；接入时会生成带数字后缀的建议名，也可以在弹窗中手动修改。
- 写入配置后依赖 DSH HMR。HMR 未启用时，页面会提示重启后生效。
- 测试连接会新开一个 stdio 子进程或 HTTP 会话，不复用 DSH 当前连接；只能单实例运行的服务可能在测试时产生额外实例或失败。
- 查看工具同样会新开连接；工具列表最多返回 500 个详情，超过时会提示截断，过长的说明会被截断。
- 连接测试的总超时为 20 秒。依赖 `npx` 冷启动或首次下载依赖的服务可能超时，可以稍后重试。
- 测试通过只代表服务当前可以建立新的连接，不代表 DSH 持有的旧连接仍然有效。
- 重连最多等待 20 秒让 mcp-client 完成重启；超时后它仍可能在后台继续重试，可以稍后再测试连接。
- 只有已经在 DSH 中运行的 mcp-client 条目可以重连；已禁用的条目需要先在配置中启用。
- 服务本身不可达时，重连会完成重载但连接测试仍然失败；服务恢复后 mcp-client 会按自己的重连策略继续尝试。
- 不处理 MCP OAuth、凭据交互和 SSE。
- 已选工作区路径和隐藏的 MCP 目标保存在 `$DSH_HOME/mcp-setting/state.json`，只在本机使用。

## 开发

```sh
pnpm install
pnpm build       # tsc 产出 Host 与类型，esbuild 产出 lazy-CJS 的 lib/client.js
pnpm typecheck
pnpm test
pnpm verify      # build + typecheck + test
```

### 构建产物

- `lib/index.js`：Host 半。
- `lib/client.js`：浏览器半，包装为 `window.__ModuleLoader__.load({ id, factory })`。
- `lib/types/**`：类型声明。

### 调试

- 本地调试可以用 `link:` 方式把目录安装到 profile。
- 修改 Host 代码后重启 DSH。
- 修改 `lib/client.js` 后刷新页面，或依赖客户端 HMR。

### 自动发布

`.github/workflows/publish.yml` 在推送 `v*` tag 时自动发布到 npm：

1. 更新 `package.json` 的 `version` 和 `RELEASE_NOTES.md` 并提交。
2. 推送与版本一致的 tag，例如 `v0.4.0`：

```sh
git tag v0.4.0
git push origin v0.4.0
```

workflow 会检查 tag 与 `package.json` 版本一致，运行 `pnpm verify`，再通过 npm trusted publishing（OIDC）发布；如果该版本已经在 npm 上，则跳过发布。

首次使用前需要在 npmjs.com 的 `dsh-mcp-link` 包设置页 -> Trusted Publisher 添加 GitHub Actions：

- Organization or user：`zdkcomeon`
- Repository：`dsh-mcp-link`
- Workflow filename：`publish.yml`
- Environment name 留空
- 勾选 `Allow npm publish`

不需要配置 `NPM_TOKEN` secret。Trusted Publisher 配置创建后需要在 2 天内完成第一次发布，否则配置会过期。

本仓库已经完成这项配置，发布已由 tag 触发的 workflow 验证。

### 目录

```text
src/index.ts                    Host 插件入口
src/protocol.ts                 前后端共用协议
src/host/actions.ts             接入、新增、编辑、移除动作
src/host/patch.ts               YAML patch 读写与 AST 修改
src/host/routes.ts              认证 HTTP 路由
src/host/scan.ts                系统与项目 MCP 扫描
src/host/probe.ts               stdio 与 Streamable HTTP 连接探测
src/host/test.ts                测试连接的目标解析与响应
src/host/reconnect.ts           mcp-client fiber 原地重载
src/host/tool.ts                Agent 使用的 mcp_link_reconnect 工具
src/host/parsers.ts             各客户端配置解析
src/host/sources.ts             来源与路径定义
src/host/state.ts               项目路径状态
src/client/index.tsx            浏览器插件入口
src/client/Section.tsx          MCP 管理页面
src/client/EntryEditor.tsx      新增与编辑表单
src/client/JsonImportDialog.tsx JSON 导入弹窗
src/client/import-json.ts       JSON 配置归一化
src/client/WorkspaceSelect.tsx  工作区多选
src/client/ToolsPanel.tsx       工具列表展开面板
src/client/test-targets.ts      批量测试目标收集
src/client/test-diagnostics.ts  测试失败原因与重连判断
src/client/controller.ts        页面状态与接口调用
src/client/styles.ts            页面样式
tests/                          Node 单元测试
docs/screenshots/               README 截图
cordis.patch.yml                插件 bundle 的配置行
```

## English

`dsh-mcp-link` is a DeepSeek Harness (DSH) plugin that imports the MCP servers you already configured in other clients into your current DSH profile, then checks and repairs those connections.

- Scans Claude Desktop, Claude Code, Cursor, VS Code, Windsurf, Codex CLI, Gemini CLI, Cline, Roo Code, Continue, OpenCode, Zed and LM Studio, grouped by source.
- Links a server by appending an entry to the current profile's `cordis.patch.yml` through a YAML AST, so comments and untouched `!!js` scalars survive.
- Scans project-level `.mcp.json`, `.cursor/mcp.json` and `.vscode/mcp.json` across the workspaces selected in DSH, and substitutes `${workspaceFolder}` and friends.
- Tests a connection by opening a fresh stdio or Streamable HTTP handshake, then reports latency, negotiated protocol version, server info and tool count.
- Lists an MCP's tools on demand, with descriptions, server instructions and top-level input parameters; the list can be filtered, and each reload opens a fresh handshake.
- Tests every testable MCP on the page in one click through `Test all MCPs`, sharing one probe across linked rows and reporting per-row results plus a pass/fail summary; the search filter is ignored and incomplete or unsupported rows are skipped.
- Hides any MCP row from the list and from `Test all MCPs`; hiding is row-local, so a visible linked row still runs. `Show hidden` temporarily reveals hidden rows so they can be restored, and the hidden list persists locally.
- Reconnects a broken `@deepseek-ai/dsh-mcp-client` entry in place; the same operation is exposed to agents as the `mcp_link_reconnect` tool.
- Keeps environment variables and request headers on the host: the browser only receives key names and whether a key looks secret.

```sh
dsh plugin --profile desktop add dsh-mcp-link   # use --profile web for the web profile
```

Restart DSH, then open `MCP 链接` in the sidebar. Requires DSH `0.4.0-rc.2` or a later 0.4.x release and Node.js `24.22.3+` (or `26.13.1+`). Not supported: SSE transport, OAuth flows, and configs with unresolved `${input:...}` placeholders.

## License

MIT
