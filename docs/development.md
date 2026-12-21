# 开发指南

## 1. 环境要求

- Node.js 22+（推荐）与 pnpm；仓库依赖统一使用 pnpm 安装，不要用 npm 改写依赖树。
- Windows 下命令可在 PowerShell 或 Git Bash 执行。

## 2. 常用命令

```bash
# 仓库根目录
pnpm install

# 开发
pnpm run dev:server       # NestJS 后端 127.0.0.1:9777
pnpm run dev              # Vite 127.0.0.1:9888，代理 /api /ws 到 9777

# 检查
pnpm run typecheck        # 包含 apps/server、apps/desktop 与所有包
pnpm run lint

# 构建与运行
pnpm run build            # 前端输出 apps/web/dist
pnpm run build:server     # 后端输出 apps/server/dist
pnpm run start:server     # 运行构建后的 NestJS，同时提供 SPA 静态文件
pnpm run preview

# 桌面端
pnpm run build:desktop
pnpm run start:desktop
pnpm run pack:desktop:win
pnpm run dist:desktop:win
```

一键启动开发服务：

```bash
# Windows PowerShell
./scripts/dev.ps1

# Git Bash / POSIX
./scripts/dev.sh
```

脚本同时启动 NestJS 后端与 Vite dev 服务。

健康检查：`http://127.0.0.1:9777/api/health`；前端开发地址：`http://127.0.0.1:9888`。

## 3. 环境变量

复制 `.env.example` 为 `.env` 或直接设置环境变量：

| 变量 | 默认 | 说明 |
|---|---|---|
| `NOTES_VAULT` | `<repo>/vault` | Markdown Vault；显式设置后优先于 settings 中的路径 |
| `NOTES_APP_DIR` | `<repo>/.notes` | 设置、主题、索引、插件目录 |
| `NOTES_INDEX_DB` | `<appDir>/index/notes.db` | 索引数据库路径（可选） |
| `NOTES_THEMES_DIR` | `<appDir>/themes` | 自定义主题目录（可选） |
| `NOTES_HOST` / `NOTES_PORT` | `127.0.0.1` / `9777` | 后端监听地址 |
| `NOTES_LOG_LEVEL` | `info` | 日志级别 |
| `NOTES_IGNORE_DIRS` | `.git,node_modules` | Vault 扫描/监听忽略目录 |
| `NOTES_INDEX_ON_STARTUP` | `true` | 启动时增量扫描 |
| `NOTES_WATCH_ENABLED` | `true` | 是否启动文件监听 |
| `NOTES_WATCH_DEBOUNCE_MS` | `400` | 文件事件去抖 |
| `NOTES_RECONCILE_SECONDS` | `600` | 全量对账周期 |
| `NOTES_MAX_ASSET_MB` | `20` | 单张图片上限 |
| `NOTES_CORS_ORIGINS` | `localhost:9888,127.0.0.1:9888` | 允许的前端来源 |
| `NOTES_BACKEND_URL` | `http://127.0.0.1:9777` | 前端 Vite 代理目标 |
| `NOTES_WEB_DIST` | `<repo>/apps/web/dist` | 后端静态资源目录（桌面端指向 resources/web） |

桌面端额外使用 `NOTES_USER_DATA` 覆盖用户数据目录，详见 [desktop.md](desktop.md)。

## 4. 构建说明

- `postinstall` 运行 `scripts/patch-blocksuite-dist.mjs`，修补 BlockSuite dist 并做中文 UI 转译、ES2020 降级。
- Vite 配置包含自定义 BlockSuite 解析插件，不要随意移除 `apps/web/vite.config.ts` 中的相关逻辑。
- 后端使用 Node 内置 `node:sqlite`，无原生 SQLite 编译依赖。
- 桌面端打包说明、镜像设置与验证命令见 [desktop.md](desktop.md)。

## 5. 代码与架构约定

- **Module-first**：业务模块内按 `containers/` 与 `components/` 拆分，状态使用 zustand store。
- **Atomic Design**：`packages/ui` 保持 `atoms → molecules → organisms → templates` 分层。
- **Public API Barrier**：跨模块只允许从 `@/modules/<module>` 导入；跨包只允许从 `@local-notes/<package>` 导入；ESLint 已配置约束。
- 未明确要求不增加额外功能；实现后先交给用户验证，用户明确确认后再做回归/归档动作。
- 测试/验证期间不要随意保存测试文档到用户 `vault/`；如必须使用临时文件并在结束后清理。

## 6. Git 与协作约定

- 本地只保留 `master` 分支，与远端保持一致；无特殊情况不在本地新建分支。
- `origin` 已配置为同时推送到 Gitee 与 GitHub 的 `master` 分支；在 `master` 上执行 `git push` 即会依次推送两端（网络不稳定时重试即可）。
- 所有 Git commit message 使用中文；未明确要求不要自动 commit。
- 项目使用 MIT License（见根目录 `LICENSE`）；第三方依赖许可证见 `THIRD_PARTY_LICENSES.md`，桌面安装包会附带这两个文件。
- `docs/` 保存当前已实现功能的最新说明并随仓库提交；`word/` 为历史归档，已加入 `.gitignore`，不提交。
- `.claude/` 保存本机 Claude 技能与协作记忆，本地使用，默认不提交。
- 不提交 `vault/`、`.notes/` 中的本机数据、`apps/desktop/release/`、`apps/desktop/dist/` 以及依赖目录。

## 7. 文档维护

- 功能变更后同步更新 `docs/` 对应文档；旧方案或历史评估移到 `word/`，不要混入 `docs/`。
- `README.md` 保持面向使用者的简洁入口；`CLAUDE.md` 保持面向 AI 的简明约束与索引；详细内容写进 `docs/`。
- 本地协作记忆与需要长期记住的约定放在 `.claude/PROJECT_MEMORY.md`（不入库）。
