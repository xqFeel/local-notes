# local-notes

笺术：纯本地、文件优先的 Markdown 知识库。`.md` 文件和同级 `assets/` 是唯一数据源；SQLite 只是可删除、可重建的索引。

前端为 React 18 + Vite 的 pnpm monorepo，后端为 NestJS + Express + Node 内置 SQLite（FTS5）+ chokidar + 原生 WebSocket；桌面端使用 Electron 打包 Windows 应用。

![笺术文档编辑界面](docs/md-assets/document-editor.png)

## 功能概览

### 文档与知识库

- 文件树管理目录、Markdown 文档与独立流程文件，支持拖拽移动（含拖入根目录）、批量删除与右键操作
- Markdown 文档支持源码 / BlockSuite 文档 / 局部图谱视图，自动保存、延迟可调与冲突提示
- 文件与文件夹独立锁定：父级目录锁定后会保护子项，可对子项单独解锁并重新上锁
- 复制路径与导出：单 Markdown、带附件 ZIP、文件夹 ZIP
- 独立 Flow 流程文件（`.flow.json`）与流程画布，支持撤销重做、框选、缩放适配、流程大纲与术语引用
- 快速搜索（`Ctrl/Cmd + K`）：按文档名称、文档标题、文档内容三组匹配，各组最多 5 条，并保留最近 5 篇文档
- 全文搜索（FTS5）与全局 / 局部关系图谱
- 同级 `assets` 附件、图片粘贴与附件弹窗
- 打开文件夹：直接引用为左侧组，或拷贝到库中（检查、附件警告、50MB 上限、进度/取消）
- 引用组三档权限：只读 / 可编辑 / 全部权限

### 个性化与设置

- 设置弹窗（侧边栏「设置」打开）：基础配置、主题配置、工具配置、缓存、快捷键、关于
- 基础配置：项目路径切换（保留原目录内容，切换前确认）、自动保存开关与滑块式保存时间、新手引导
- 主题配置：8 套内置主题（默认浅蓝）、任意颜色自定义主题、自定义 CSS 主题；视图正文字号与系统界面字号滑块
- 文档内容缓存配置：过期时间 5–300 秒、最多保留 8–120 篇，提供省内存 / 均衡 / 高性能预设，并可查看性能占用比例
- 顶栏快捷键帮助面板与「快捷键」设置页，按文档视图 / 流程视图展示真实按键绑定
- 设置修改实时预览，点击「保存」后写入本地设置；未保存关闭会自动恢复原配置

### 桌面端

- Windows Electron 安装包（NSIS），内置后端服务，使用随机回环端口
- 安装前检测已安装版本与运行中的进程，可自动结束旧进程后继续安装，安装完成默认勾选启动
- 文件监听 + WebSocket 实时事件；本机自定义主题目录与 `settings.json` 持久化

## 界面预览

### 快速搜索

![快速搜索](docs/md-assets/quick-search.png)

### 独立 Flow 画布

![Flow 画布](docs/md-assets/flow-canvas.png)

### 设置弹窗

![基础配置](docs/md-assets/settings-general.png)

![主题配置](docs/md-assets/settings-theme.png)

## 快速开始

要求：Node.js 22+ 与 pnpm。

```bash
pnpm install

# 终端 1：NestJS 后端（127.0.0.1:9777）
pnpm run dev:server

# 终端 2：Vite 前端（127.0.0.1:9888，代理 /api /ws 到 9777）
pnpm run dev
```

打开 <http://127.0.0.1:9888>。健康检查：<http://127.0.0.1:9777/api/health>。

```bash
# 检查
pnpm run typecheck
pnpm run lint

# 生产构建并运行（9777 同时提供 SPA 静态服务）
pnpm run build:server
pnpm run build
pnpm run start:server

# Windows 桌面安装包（输出到 apps/desktop/release/）
pnpm run dist:desktop:win
```

一键启动开发服务：`./scripts/dev.ps1`（PowerShell）或 `./scripts/dev.sh`（Git Bash / POSIX）。

## 文档

当前已实现功能的详细说明在 [`docs/`](docs/README.md)：

- [架构总览](docs/architecture.md)
- [后端说明](docs/backend.md)
- [前端说明](docs/frontend.md)
- [Flow 与术语引用](docs/flow.md)
- [打开文件夹与引用组](docs/folder-import.md)
- [Electron Windows 桌面版](docs/desktop.md)
- [开发指南（命令、环境变量、协作约定）](docs/development.md)

历史规划与旧版参考文档归档在本地 `word/` 目录（不提交）。

## 目录

```text
apps/server/      NestJS 后端
apps/desktop/     Electron Windows 桌面壳
apps/web/         React 18 + Vite 前端
packages/         shared / ui / editor 共享包
docs/             当前实现文档与 README 截图（docs/md-assets/）
word/             历史归档文档（不入库）
scripts/          启动脚本与 BlockSuite 构建补丁
.notes/           本机配置、主题、可重建索引（不入库）
vault/            Markdown Vault（不入库）
```

## 安全

应用无鉴权，面向单用户本机使用，只监听 `127.0.0.1`，不要暴露到公网。

## 许可证

本项目基于 [MIT License](LICENSE) 开源。仅供个人学习使用，谨慎商用。
