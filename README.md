# local-notes

知笺：纯本地、文件优先的 Markdown 知识库。`.md` 文件和同级 `assets/` 是唯一数据源；SQLite 只是可删除、可重建的索引。

前端为 React 18 + Vite 的 pnpm monorepo，后端为 NestJS + Express + Node 内置 SQLite（FTS5）+ chokidar + 原生 WebSocket；桌面端使用 Electron 打包 Windows 应用。

## 功能概览

- 文件树与 Markdown 文档：源码 / BlockSuite 文档 / 局部图谱视图、自动保存与冲突处理
- 独立 Flow 流程文件（`.flow.json`）、流程模板管理与 Mermaid 导出
- 打开文件夹：直接引用为左侧组，或拷贝到库中（检查、附件警告、50MB 上限、进度/取消）
- 引用组三档权限：只读 / 可编辑 / 全部权限；组标题开头省略、复制路径、手动刷新
- 全文搜索（FTS5）、标签、全局/局部图谱、命令面板与最近文档
- 同级 `assets` 附件、附件弹窗与打开所在位置
- 文件监听 + WebSocket 实时事件；8 套内置主题（默认浅蓝）与自定义 CSS 主题
- Windows 桌面版：Electron 安装包/免安装版，内置后端服务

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

# Windows 桌面版（安装包输出到 apps/desktop/release/）
pnpm run dist:desktop:win
```

一键启动开发服务：`./scripts/dev.ps1`（PowerShell）或 `./scripts/dev.sh`（Git Bash / POSIX）。

## 文档

当前已实现功能的详细说明在 [`docs/`](docs/README.md)：

- [架构总览](docs/architecture.md)
- [后端说明](docs/backend.md)
- [前端说明](docs/frontend.md)
- [Flow、模板与术语引用](docs/flow.md)
- [打开文件夹与引用组](docs/folder-import.md)
- [Electron Windows 桌面版](docs/desktop.md)
- [开发指南（命令、环境变量、协作约定）](docs/development.md)

历史规划与旧版参考文档归档在本地 `word/` 目录（不提交）。

## 目录

```text
apps/server/    NestJS 后端
apps/desktop/   Electron Windows 桌面壳
apps/web/       React 18 + Vite 前端
packages/       shared / ui / editor 共享包
docs/           当前实现文档
word/           历史归档文档（不入库）
scripts/        启动脚本与 BlockSuite 构建补丁
.notes/         本机配置、主题、可重建索引（不入库）
vault/          Markdown Vault（不入库）
```

## 安全

应用无鉴权，面向单用户本机使用，只监听 `127.0.0.1`，不要暴露到公网。

## 许可证

本项目基于 [MIT License](LICENSE) 开源。

第三方依赖及其许可证见 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。
