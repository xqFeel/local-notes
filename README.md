# local-notes

知笺：纯本地、文件优先的 Markdown 知识库。`.md` 文件和同级 `assets/` 是唯一数据源；SQLite 只是可删除、可重建的索引。

前端为 React 18 + Vite 的 pnpm monorepo（`apps/web` + `packages/*`），遵循 Module-first、Atomic Design、Container/Presentational 与 Public API Barrier；后端为 NestJS + Express + SQLite（Node 内置 `node:sqlite` + FTS5）+ chokidar + 原生 WebSocket，位于 `apps/server`。

## 功能

- 左右两栏工作台：左侧可调宽/可收起的目录与快速搜索，右侧文档、源码、图谱、流程
- 独立 Flow 流程文件（`.flow.json`）、流程模板维护页面与 Mermaid 导出
- 打开文件夹：系统文件夹选择后可直接引用（左侧组）或拷贝到库中
- 直接引用组：开头省略路径、复制完整路径、手动刷新、三档权限（只读 / 可编辑 / 全部权限）
- 拷贝到库中：手动检查、附件引用警告、50MB 上限、异步进度、取消、原子落盘、重复 `note_id` 处理
- 文件/文件夹树、树内菜单、创建/重命名/移动/删除、UTF-8 读写
- `Ctrl/Cmd+K` 命令面板；最近文档与全文搜索
- 文档目录刻度轨道、HoverCard 摘要、滚动追踪
- BlockSuite 0.22 块编辑器，Markdown 往返，自动保存与冲突处理
- `@` 引用导出为可读的 `./xx/xx.md` 相对路径；原生表格、图片粘贴/拖入、代码块语言选择
- Mermaid、HTML 代码块预览，SQLite 增量索引与 FTS5 全文搜索，标签与图谱
- 同级 assets 附件、相关附件弹窗与文件位置定位
- 文件监听 + WebSocket 推送；外部修改提示与保存冲突处理
- 8 套内置主题（默认浅蓝）与 `.notes/themes/*.css` 自定义主题
- 中文界面：构建时补丁翻译 BlockSuite UI

## 快速开始

要求：Node.js 22+（推荐）与 pnpm。

```bash
pnpm install

# 终端 1：后端 NestJS（127.0.0.1:9777）
pnpm run dev:server

# 终端 2：前端 Vite（127.0.0.1:9888，代理 /api /ws 到 9777）
pnpm run dev
```

打开 <http://127.0.0.1:9888>。健康检查：<http://127.0.0.1:9777/api/health>。

生产模式：

```bash
pnpm run build:server
pnpm run build
pnpm run start:server   # 在 9777 提供 API 与 apps/web/dist 的 SPA 静态服务
```

检查：

```bash
pnpm run typecheck
pnpm run lint
```

### 一键启动

```bash
# Windows PowerShell
./scripts/dev.ps1

# Git Bash / POSIX
./scripts/dev.sh
```

脚本同时启动 NestJS 后端与 Vite dev 服务。

### Windows 桌面版（Electron）

桌面版把 `apps/web/dist` 与打包后的 NestJS 服务一起装入 Electron，安装后无需单独启动 Node 服务。

```bash
pnpm install
pnpm run dist:desktop:win
```

产物位于 `apps/desktop/release/`：

- `local-notes-0.1.0-x64.exe`：NSIS 安装包（可选安装目录、桌面/开始菜单快捷方式）
- `win-unpacked/local-notes.exe`：免安装目录版

其他命令：

```bash
pnpm run build:desktop   # 打包 Electron 主进程、preload 与 NestJS server.cjs
pnpm run start:desktop   # 用本机 Electron 直接运行（需先 build 前端与 desktop）
pnpm run pack:desktop:win # 只生成 win-unpacked 目录
```

首次打包需要下载 Electron 与 electron-builder 工具；若当前网络无法访问 GitHub，可先设置镜像再执行：

```powershell
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"
pnpm run dist:desktop:win
```

桌面版数据位置：

- 应用数据（settings、索引、主题）：`%APPDATA%/local-notes/data`
- 默认 Vault：`文档/local-notes-vault`（可在设置中切换 Vault 后重启，或通过 `NOTES_VAULT` 环境变量指定）
- 打开文件夹与打开附件位置使用 Electron 原生对话框/资源管理器，不依赖 PowerShell

实现说明：

- **运行时结构**：`apps/desktop` 使用 Electron 45 + electron-builder 26。`pnpm run dist:desktop:win` 先构建 `apps/web/dist`，再用 esbuild 将 NestJS 后端打包为单个 `dist/server.cjs`（以及 `dist/main.cjs`、`dist/preload.cjs`），由 Electron 主进程在同一 Node 运行时内加载，无需随包携带 `node_modules`。Electron 45 内置 Node 24，`node:sqlite` 可用。
- **后端启动**：`apps/server/src/main.ts` 导出 `startNotesServer({ port, host, nativeBridge })`，返回实际监听端口与幂等 `stop()`；只有 `require.main === module` 时才作为 CLI 启动并注册信号处理。桌面主进程通过 `require(join(__dirname, 'server.cjs'))` 加载，并以随机回环端口启动。
- **环境变量**：桌面主进程启动前设置 `NOTES_APP_DIR=<userData>/data`、`NOTES_WEB_DIST=<resources>/web`（打包后）或 `apps/web/dist`（开发）、`NOTES_PORT=0`；没有已保存 Vault 时设置 `NOTES_VAULT` 为 `文档/local-notes-vault`，已有 `settings.json.vault_path` 时沿用。后端新增 `NOTES_WEB_DIST` 用于覆盖静态资源目录。
- **原生能力桥**：`nativeBridge` 将文件夹选择接到 Electron `dialog.showOpenDialog`，打开附件位置接到 `shell.showItemInFolder` / `shell.openPath`；`ImportsService.pickFolder` 与 `revealAsset` 优先使用桥，命令行后端仍保留 PowerShell/explorer 兜底。
- **窗口与安全**：`contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`、`webSecurity: true`；拒绝新窗口并将外链交给系统浏览器，`will-navigate` 仅允许本地服务地址。preload 仅暴露 `window.localNotesDesktop = { isDesktop, platform }`。
- **生命周期与验证**：单实例锁；退出时等待后端 `stop()` 清理 watcher、WebSocket 与 Nest 后再退出。打包后可运行 `local-notes.exe --smoke-test`，仅启动服务并检查 `/api/health` 与 `/` 后退出，不创建窗口。
- **打包产物**：`release/` 与 `dist/` 不入库；NSIS 安装包支持选择安装目录并创建桌面/开始菜单快捷方式。当前产物未签名、使用默认 Electron 图标，正式分发前可补充图标、代码签名与自动更新。

## 配置

复制 `.env.example` 为 `.env` 或直接设置环境变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `NOTES_VAULT` | `<repo>/vault` | Markdown Vault；显式设置后优先于界面选择 |
| `NOTES_APP_DIR` | `<repo>/.notes` | 设置、主题、索引目录 |
| `NOTES_HOST` / `NOTES_PORT` | `127.0.0.1` / `9777` | 后端监听地址 |
| `NOTES_INDEX_ON_STARTUP` | `true` | 启动时增量扫描 |
| `NOTES_WATCH_ENABLED` | `true` | 是否启动文件监听 |
| `NOTES_WATCH_DEBOUNCE_MS` | `400` | 文件事件去抖 |
| `NOTES_RECONCILE_SECONDS` | `600` | 全量对账周期 |
| `NOTES_MAX_ASSET_MB` | `20` | 单张图片上限 |
| `NOTES_CORS_ORIGINS` | `localhost:9888,127.0.0.1:9888` | 允许的前端来源 |
| `NOTES_BACKEND_URL` | `http://127.0.0.1:9777` | 前端代理目标 |

完整说明见 [实现概览](docs/implementation.md)。

## 文档

- [文档索引](docs/README.md)
- [实现概览](docs/implementation.md)：架构、数据契约、API、编辑器、界面和构建
- [实现图规范](docs/plan-08-activity-flow.md)
- [图谱绑定](docs/graph-binding.md)

第三方许可证见 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。

## 目录

```text
apps/server/    NestJS 后端（API、SQLite 索引、Watcher、WebSocket、引用组与导入）
apps/desktop/   Electron Windows 桌面壳与打包配置（产物 release/ 不入库）
apps/web/       React 18 + Vite 前端应用
packages/ui/    Atomic Design 公共 UI（atoms/molecules/organisms/templates）
packages/shared/ 共享 API client、路径/名称工具与常量
packages/editor/ BlockSuite 0.22 文档会话与 Markdown 往返
.notes/         本机配置、主题、可重建索引（settings/index 不入库）
vault/          Markdown Vault（默认创建，不入库）
docs/           当前实现文档（本地，不入库）
scripts/        启动脚本与 BlockSuite 构建补丁
```

## 安全

应用没有鉴权，设计为单用户本机使用。只监听 `127.0.0.1`，不要把端口暴露到公网；Docker 映射时也绑定宿主回环地址。引用组写操作按只读 / 可编辑 / 全部权限在后端强制校验，路径解析禁止越界与符号链接逃逸。
