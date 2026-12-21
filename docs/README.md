# 文档索引

本目录只保存**当前最新已实现功能**的说明文档。历史规划、评估、调研、旧版本实现等参考资料统一归档在仓库根目录的 `word/` 下（`word/` 已加入 `.gitignore`，不提交）。

## 文档列表

| 文档 | 内容 |
|---|---|
| [architecture.md](architecture.md) | 项目结构、monorepo、前端模块、NestJS 后端结构、数据流与架构约束 |
| [backend.md](backend.md) | NestJS 后端：Vault、解析、索引/FTS5、搜索、图谱、附件、WebSocket、Watcher、API 与错误格式 |
| [frontend.md](frontend.md) | React 前端：路由、模块、文档编辑与自动保存、右侧大纲、主题、UI 规范与组件坑位 |
| [flow.md](flow.md) | 独立 Flow 流程文件、流程模板、术语引用、画布交互与导出 |
| [folder-import.md](folder-import.md) | 打开文件夹、引用组、权限三档模型、拷贝任务、树组标题与只读/编辑链路 |
| [desktop.md](desktop.md) | Electron Windows 桌面版：打包、运行时、数据路径、环境变量、安全与验证 |
| [development.md](development.md) | 本地开发、常用命令、环境变量、检查构建、Git 与文档协作约定 |

## 文档维护约定

- `docs/` 只写已经实现且当前有效的功能与约束；不要把未实现方案、历史评估或临时计划放进来。
- 旧文档先移入 `word/` 归档，再在 `docs/` 中按当前实现重写。
- `CLAUDE.md` 只保留简明入口与关键约束，详细说明放 `docs/`。
- 本机协作记忆、技能等放在仓库根目录 `.claude/` 下（本地使用，默认不提交）。
- 所有 Git 提交信息使用中文；`word/`、`vault/`、`.notes/`、`apps/desktop/release/` 不提交。
