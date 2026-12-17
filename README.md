# custom-notes

纯本地、文件优先的 Markdown 知识库。`.md` 文件和同级 `assets/` 是唯一数据源；SQLite 只是可删除、可重建的索引。

前端为 React 18 + Vite 的 pnpm monorepo（`apps/web` + `packages/*`），遵循 Module-first、Atomic Design、Container/Presentational 与 Public API Barrier。

## 功能

- 左右两栏工作台：左侧可调宽/可收起的目录与快速搜索，右侧文档、源码、图谱、实现图
- 实现图：页面公共流程 frame + 术语目录拖拽 + 连线编辑 + Mermaid 导出
- 无文档时显示工作台引导；有文档时显示统计、最近文档和标签
- 文件/文件夹树、树内菜单、创建/重命名/删除、UTF-8 读写
- `Ctrl/Cmd+K` 命令面板；最近文档与全文搜索
- 文档目录刻度轨道、HoverCard 摘要、滚动追踪
- BlockSuite 0.22.4（AFFiNE 同源）块编辑器，Markdown 往返
- `@` 引用导出为可读的 `./xx/xx.md` 相对路径
- 原生 `affine:table`、图片粘贴/拖入、原生代码块语言选择
- Mermaid、HTML 代码块通过 AFFiNE 原生 Code/Preview 切换预览
- `@` 搜索并引用本地文档，frontmatter `note_id` 标识
- SQLite 增量索引、FTS5 全文搜索、标签面板
- 当前文档关联图谱（force-graph，Obsidian 风格）
- 点击引用或图谱节点显示文档卡片：标题、图标、200 字摘要
- 同级 assets 附件、相关附件弹窗与文件位置定位
- 文件监听 + WebSocket 推送；外部修改提示与保存冲突处理
- 静默自动保存（默认开启，可配置）与手动保存 `Ctrl/Cmd+S`
- 主题只覆盖颜色 token，支持 `.notes/themes/*.css`
- 中文界面：构建时补丁翻译 BlockSuite UI

## 快速开始

要求：Python 3.11+、Node.js 20+（推荐 22）。

### 后端

```bash
cd server
python -m venv .venv
# Windows
.venv\Scripts\activate
# POSIX
source .venv/bin/activate

pip install -e ".[dev]"
uvicorn app.main:app --reload --host 127.0.0.1 --port 9777
```

健康检查：<http://127.0.0.1:9777/api/health>

### 前端

在仓库根目录执行：

```bash
pnpm install
pnpm run dev
```

打开 <http://127.0.0.1:9888>。`dev` 支持热更新，并把 `/api`、`/ws` 代理到 `NOTES_BACKEND_URL`（默认 `http://127.0.0.1:9777`）。

生产模式：

```bash
pnpm run build
pnpm run preview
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

脚本启动后端和前端 Vite dev 服务（通过根目录 `pnpm run dev`）。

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
server/         FastAPI 后端、索引、文件监听
apps/web/       React 18 + Vite 前端应用
packages/ui/    Atomic Design 公共 UI（atoms/molecules/organisms/templates）
packages/shared/ 共享 API client、路径/名称工具与常量
packages/editor/ BlockSuite 0.22 文档会话与 Markdown 往返
.notes/         本机配置、主题、可重建索引（settings/index 不入库）
vault/          Markdown Vault（默认创建，不入库）
docs/           当前实现文档
scripts/        启动脚本与 BlockSuite 构建补丁
```

## 安全

应用没有鉴权，设计为单用户本机使用。只监听 `127.0.0.1`，不要把端口暴露到公网；Docker 映射时也绑定宿主回环地址。
