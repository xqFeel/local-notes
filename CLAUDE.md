# CLAUDE.md

本文件是 AI 的简明入口；详细实现见 `docs/`，本地协作记忆见 `.claude/PROJECT_MEMORY.md`。

## 项目概览

- 产品名：知笺，仓库名 `local-notes`；单用户、本地优先 Markdown 知识库，无鉴权。
- Markdown 是唯一事实来源；SQLite 只保存可删除、可重建的索引。
- 前端：React 18 + Vite 6 + TypeScript + zustand + BlockSuite 0.22 + `@xyflow/react`。
- 后端：NestJS 11 + Express + `node:sqlite`（FTS5）+ chokidar + `ws`，位于 `apps/server`。
- 桌面端：Electron 45 + electron-builder 26，位于 `apps/desktop`。
- pnpm monorepo：`apps/*` 与 `packages/*`。

## 常用命令

```bash
pnpm install
pnpm run dev:server       # NestJS 127.0.0.1:9777
pnpm run dev              # Vite 127.0.0.1:9888
pnpm run typecheck
pnpm run lint
pnpm run build            # apps/web/dist
pnpm run build:server     # apps/server/dist
pnpm run start:server
pnpm run dist:desktop:win # Windows 桌面安装包
```

## 目录

```text
apps/web/src/modules/  workspace tree search document editor doc-preview graph activity
                       flow-templates glossary folder-import dashboard settings feedback realtime
apps/server/src/       NestJS 后端（main/config/api/vault/index/services/watcher/realtime）
apps/desktop/          Electron Windows 桌面壳
packages/              shared / ui / editor
docs/                  当前已实现功能文档（提交）
word/                  历史归档文档（gitignore）
.claude/               本机 Claude 技能与协作记忆（默认不提交）
```

## 关键约定

- **Module-first / Atomic Design / Public API Barrier**：跨模块只从 `@/modules/<module>` 导入，跨包只从 `@local-notes/<package>` 导入；`packages/ui` 保持 atoms → molecules → organisms → templates。
- **文档/编辑器**：Flow 与 Markdown 完全独立；Markdown 往返保留 frontmatter 与空行；BlockSuite 懒加载；自写保存需忽略 WebSocket 回声；只读引用组必须设置 `store.readonly = true` 并阻断所有写入。
- **切换 flush**：文档/Flow 切页或切换引用组时，必须按已加载文档自身的 group/readonly 上下文保存，不能使用目标页面的上下文。
- **引用组权限**：`readonly` / `edit` / `full` 由后端强制校验；`edit` 只允许修改已有内容，`full` 才允许目录操作与上传附件；路径校验禁止越界与符号链接逃逸。
- **桌面端**：NestJS 打包为 `server.cjs` 在 Electron 主进程内启动，使用随机回环端口；原生文件夹选择/打开位置通过 `nativeBridge` 注入。
- **文档规则**：`docs/` 只放最新已实现功能说明并提交；历史/规划文档放 `word/`（不提交）；`CLAUDE.md` 与 `README.md` 保持精简，细节写进 `docs/`；需要长期记住的本地协作约定写 `.claude/PROJECT_MEMORY.md`。
- **协作**：commit message 使用中文；未明确要求不自动 commit、不增加额外功能；依赖统一使用 pnpm；实施后先交给用户验证；测试不要污染用户 `vault/`。
- **Git**：本地只保留 `master` 分支；`origin` 同时推送 Gitee 与 GitHub；无特殊情况不新建本地分支。

## 文档索引

- [文档索引](docs/README.md)
- [架构](docs/architecture.md) · [后端](docs/backend.md) · [前端](docs/frontend.md)
- [Flow](docs/flow.md) · [打开文件夹与引用组](docs/folder-import.md)
- [桌面版](docs/desktop.md) · [开发指南](docs/development.md)
