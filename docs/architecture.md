# 系统架构

## 1. 总览

知笺（代码仓库 `local-notes`）是单用户、纯本地的 Markdown 知识库：

- **Markdown 文件是唯一事实来源**；SQLite 只保存可删除、可重建的索引。
- 前端：React 18 + Vite 6 + TypeScript + zustand + react-router-dom + BlockSuite 0.22 + `@xyflow/react`。
- 后端：NestJS 11 + Express + Node 内置 `node:sqlite`（FTS5 trigram，不可用时回退 unicode61）+ chokidar + 原生 `ws` + `markdown-it` + `yaml`。
- 桌面端：Electron 45 + electron-builder 26，位于 `apps/desktop`。
- 仓库是 pnpm monorepo，包管理器统一使用 pnpm。

```text
Browser / Electron Renderer
  React + Vite + BlockSuite + React Flow
        │  /api  (HTTP JSON / multipart)
        │  /ws   (原生 WebSocket)
        ▼
NestJS Server (127.0.0.1:9777，桌面版为随机回环端口)
  ├─ Controllers：settings / tree / files / flows / docs / search / graph / linked-groups / imports
  ├─ Services：IndexService / LinkedGroupsService / ImportsService / flow-templates
  ├─ Vault：paths / parser / writer / tree / assets
  ├─ Watcher：chokidar 监听 + 防抖 + 风暴检测 + 定期 reconcile
  └─ SQLite：.notes/index/notes.db（可重建索引）
        │
        ▼
  Vault 文件系统（Markdown / .flow.json / assets / .notes）
```

## 2. 仓库目录

```text
apps/web/        React 前端应用
apps/server/     NestJS 后端
apps/desktop/    Electron Windows 桌面壳与打包配置
packages/
  shared/        共享 API client、路径/名称/最近文档工具、DND 与事件常量
  ui/            Atomic Design 设计系统（atoms → molecules → organisms → templates）
  editor/        BlockSuite 会话、Markdown 往返、编辑命令、图片资源 URL 注入
scripts/         dev.ps1 / dev.sh / patch-blocksuite-dist.mjs
docs/            当前已实现功能的说明文档（提交）
word/            历史文档归档（gitignore，不提交）
.claude/         本机 Claude 技能与协作记忆（本地使用，默认不提交）
vault/           Markdown Vault（不入库）
.notes/          本机配置、主题、索引、日志（settings/index 不入库）
```

## 3. 前端架构

前端采用 Module-first，业务模块位于 `apps/web/src/modules/`：

| 模块 | 职责 |
|---|---|
| `workspace` | 应用壳、侧栏宽度拖拽、侧栏快捷菜单 |
| `tree` | 文件树、拖拽移动、重命名/删除、引用组树、权限弹窗 |
| `search` | 快速搜索 / 命令面板 |
| `document` | 文档读写、自动保存、源码/文档/图谱视图、大纲、附件 |
| `editor` | BlockSuite React 容器、只读/编辑模式、图片上传 |
| `doc-preview` | 文档卡片预览 |
| `graph` | force-graph 知识图谱 |
| `activity` | 独立 Flow 流程文件编辑（React Flow） |
| `flow-templates` | 流程模板管理页面与新建 Flow 弹窗 |
| `glossary` | 临时术语目录、术语引用解析与 popover |
| `folder-import` | 打开文件夹、拷贝任务、引用组 store/API、`StartEllipsis` |
| `dashboard` | 工作台统计、最近文档、标签 |
| `settings` | 设置、主题切换、自动保存配置 |
| `feedback` | 通知与确认弹层 |
| `realtime` | WebSocket 事件连接与重连 |

前端路由：

- `/doc/*`、`/flow/*`：Vault 内 Markdown / Flow
- `/linked/:groupId/doc/*`、`/linked/:groupId/flow/*`：直接引用组内文件
- `/flow-templates`、`/flow-templates/:id`：流程模板列表与编辑
- `/settings`：设置

架构约定：

- **Module-first**：模块内分为 `containers/`（路由、store、API、副作用）与 `components/`（纯展示），状态使用 zustand store。
- **Atomic Design**：`packages/ui` 保持 `atoms → molecules → organisms → templates` 分层。
- **Public API Barrier**：跨模块只从 `@/modules/<module>` 导入；跨包只从 `@local-notes/<package>` 导入，禁止深层路径；ESLint `no-restricted-imports` 强制约束。
- 新增跨模块通用组件放 `packages/ui`，业务逻辑留在对应模块。

## 4. 后端架构

`apps/server/src/`：

```text
main.ts               Express 适配器、CORS、JSON、静态 SPA fallback、监听
app.module.ts         控制器注册
config.ts             NOTES_* 环境变量、vault/appDir 解析、settings.json
errors.ts             ApiError 与统一异常过滤器（{ error: { code, message } }）
context.ts            应用上下文单例（配置、索引、Watcher、WebSocket、服务）
native-bridge.ts      Electron 原生能力注入接口（文件夹选择、打开位置）
api/                  system / vault-files / flows / index-docs / linked-groups / imports 控制器
vault/                路径安全、解析器、文件树、原子写入、Flow 校验、附件清理
index/                node:sqlite schema、repository、IndexService
services/             flow-templates、linked-groups、imports（pick/inspect/copy task）
watcher.ts            chokidar 文件监听
realtime.ts           原生 WebSocket `/ws` 连接与广播
```

后端详细说明见 [backend.md](backend.md)。

## 5. 数据流

- **文档读取**：前端 `/files/content` → 后端读取 Markdown；文档视图由 BlockSuite 从 Markdown 构建内存文档；源码视图直接编辑 Markdown。
- **自动保存**：前端 debounce 后 `PUT /files/content`（携带 `base_hash`）→ 原子写入 → 记录自写哈希；Watcher 检测到变化后更新索引，但通过自写抑制不向前端广播自己的保存。
- **外部变化**：Watcher 去抖后调用 `IndexService.indexPaths`，再经 WebSocket 广播 `file.changed`（批量时为 `files.changed`）与 `graph.invalidated`；前端据此按变更路径刷新树/文档或显示外部修改提示。
- **Flow**：独立 `.flow.json` 文件，通过 `/flows` 读写；不进入文档索引；模板单独存于 `vault/.notes/flow-templates/`。
- **引用组**：外部目录独立于 Vault，不进入索引/搜索/图谱；权限与路径校验在 NestJS 端强制实施。
- **桌面端**：Electron 主进程内加载打包后的 NestJS 服务，以随机回环端口启动，渲染进程通过同源 HTTP/WS 访问。

## 6. 安全边界

- 应用无鉴权，面向单用户本机运行，只监听 `127.0.0.1`。
- Vault 与引用组路径统一规范化，拒绝绝对路径、盘符、`..`、NUL、符号链接逃逸；引用组写操作按 `readonly` / `edit` / `full` 在后端强制校验。
- 桌面端启用 `contextIsolation`、`sandbox`、关闭 `nodeIntegration`，页面导航限制在本地服务地址。
