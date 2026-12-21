# Electron Windows 桌面版

## 1. 概述

`apps/desktop` 使用 Electron 45 + electron-builder 26，把 `apps/web/dist` 与打包后的 NestJS 服务一起装入桌面应用；安装后无需单独启动 Node 服务或浏览器。

- Electron 45 内置 Node 24，`node:sqlite` 可用。
- 主进程内加载 `dist/server.cjs`（由 esbuild 打包的 NestJS 后端），无需随安装包携带 `node_modules`。
- 后端以随机回环端口启动，窗口加载 `http://127.0.0.1:<port>/`，前端通过同源 `/api` 与 `/ws` 访问。

## 2. 构建与产物

```bash
pnpm install
pnpm run dist:desktop:win
```

产物位于 `apps/desktop/release/`（`release/` 与 `dist/` 不入库）：

- `local-notes-0.1.0-x64.exe`：NSIS 安装包（可选安装目录、桌面/开始菜单快捷方式）
- `win-unpacked/local-notes.exe`：免安装目录版

其他命令：

```bash
pnpm run build:desktop    # 打包 Electron main/preload 与 NestJS server.cjs
pnpm run start:desktop    # 用本机 Electron 直接运行（需先 build 前端与 desktop）
pnpm run pack:desktop:win # 只生成 win-unpacked 目录
```

`apps/desktop/scripts/build.mjs` 负责：

1. 检查 `apps/web/dist/index.html` 存在；
2. 用 esbuild 将 `apps/server/src/main.ts` 打包为 `dist/server.cjs`（Nest 可选依赖标记为 external）；
3. 打包 `src/main.ts` → `dist/main.cjs`、`src/preload.ts` → `dist/preload.cjs`（`electron` 标记为 external）。

`electron-builder.yml` 配置：

- `appId: com.localnotes.desktop`、`productName: 知笺`、`artifactName: local-notes-${version}-${arch}.${ext}`
- `extraResources` 将 `../web/dist` 复制为 `resources/web`，并附带根目录 `LICENSE` 与 `THIRD_PARTY_LICENSES.md`
- `asar: true`、`npmRebuild: false`
- Windows 目标：`nsis` x64，`executableName: local-notes`，非 oneClick 安装器，允许选择安装目录

### 首次打包与网络镜像

首次打包需要下载 Electron 与 electron-builder 工具；若当前网络无法访问 GitHub，可先设置镜像：

```powershell
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"
pnpm run dist:desktop:win
```

## 3. 运行时与数据位置

桌面主进程在启动后端前准备环境：

| 项目 | 默认值 |
|---|---|
| `NOTES_USER_DATA`（可选覆盖） | `%APPDATA%/local-notes` |
| `NOTES_APP_DIR` | `<userData>/data`（settings、索引、主题） |
| `NOTES_WEB_DIST` | 打包后 `<resources>/web`；开发时 `apps/web/dist` |
| `NOTES_PORT` | `0`（随机回环端口） |
| `NOTES_HOST` | `127.0.0.1` |
| `NOTES_VAULT` | 已有 `settings.json.vault_path` 时沿用；否则默认 `文档/local-notes-vault` 并创建 |

- 可在启动时通过环境变量指定已有 Vault，例如：

```powershell
$env:NOTES_VAULT="E:\A-tools\custom-notes\vault"
.\apps\desktop\release\win-unpacked\local-notes.exe
```

- 也可在应用设置中切换 Vault，写入 settings 后重启生效。

## 4. 主进程实现

核心文件：`apps/desktop/src/main.ts`、`apps/desktop/src/preload.ts`。

### 后端启动

- `apps/server/src/main.ts` 导出 `startNotesServer({ port, host, nativeBridge })`，返回实际监听端口与幂等 `stop()`；只有 `require.main === module` 时才作为 CLI 启动并注册信号处理。
- Electron 主进程通过 `require(join(__dirname, 'server.cjs'))` 加载，传入端口 `0` 与原生桥。
- `stop()` 清理 `context.stop()`（Watcher、WebSocket）并关闭 Nest 应用。

### 原生能力桥

`apps/server/src/native-bridge.ts` 定义：

```ts
interface NativeBridge {
  pickFolder?: () => Promise<{ cancelled: boolean; path?: string }>
  revealPath?: (target: string) => Promise<void> | void
}
```

- 桌面版 `pickFolder` 使用 Electron `dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory', 'promptToCreate'] })`。
- `revealPath` 对文件使用 `shell.showItemInFolder`，对目录使用 `shell.openPath`。
- 后端 `ImportsService.pickFolder` 与附件 `revealAsset` 优先使用桥；CLI 后端保留 PowerShell/explorer 兜底。
- 后端新增 `NOTES_WEB_DIST` 环境变量覆盖静态资源目录。

### 窗口与安全

- `BrowserWindow`：1440×900，最小 1080×680，标题“知笺”，背景 `#eef4ff`，`autoHideMenuBar: true`。
- `webPreferences`：`contextIsolation: true`、`sandbox: true`、`nodeIntegration: false`、`webSecurity: true`、`backgroundThrottling: false`；preload 仅暴露 `window.localNotesDesktop = { isDesktop: true, platform }`。
- `setWindowOpenHandler` 拒绝新窗口，`http/https` 外链交给 `shell.openExternal`。
- `will-navigate` 仅允许 `http://127.0.0.1:<port>`，其余拦截（外链交给系统浏览器）。
- 中文菜单：文件（退出）、编辑（撤销/重做/剪切/复制/粘贴/全选）、视图（重新加载/开发者工具/缩放/全屏）。

### 生命周期

- 单实例锁：第二次启动聚焦已有窗口。
- `window-all-closed`：非 macOS 触发退出。
- `before-quit`：阻止一次默认退出，等待后端 `stop()` 完成后再次 `app.quit()`。
- 启动失败时使用 `dialog.showErrorBox` 提示并退出。
- `--smoke-test`：不创建窗口，启动服务后请求 `/api/health` 与 `/` 验证并退出（退出码 0/1），用于打包后自动验证。

## 5. 验证方式

```powershell
# 免安装版 smoke test
$env:NOTES_APP_DIR="<临时目录>\app"
$env:NOTES_VAULT="<临时目录>\vault"
$env:NOTES_USER_DATA="<临时目录>\userdata"
.\apps\desktop\release\win-unpacked\local-notes.exe --smoke-test
```

预期输出包含：

```text
[desktop-smoke] {"ok":true,"port":...,"electron":"45.8.2","node":"24.24.0",...,"rootStatus":200}
```

已验证项：

- 打包后的应用能启动内置 NestJS 服务并加载界面；
- preload `window.localNotesDesktop` 正常；
- 可新建并打开 BlockSuite 文档；
- WebSocket `/ws` ping/pong 正常；
- 关闭窗口后本地服务正常退出。

## 6. 已知限制

- 安装包未做代码签名，Windows 可能提示未知发布者。
- 默认使用 Electron 图标；正式分发前可补充图标、签名与自动更新。
- 原生文件夹选择弹窗属于系统对话框，无法通过自动化 CDP 点击验证，需要人工在桌面确认。
- 后端只监听 `127.0.0.1`，无鉴权，面向单用户本机使用。
