# NestJS 后端说明

## 1. 运行方式

- 入口：`apps/server/src/main.ts`
- 导出 `startNotesServer({ port, host, nativeBridge })`，返回 `{ port, host, server, stop }`；只有 `require.main === module` 时才作为 CLI 启动并注册 SIGINT/SIGTERM 清理。
- 默认监听 `127.0.0.1:9777`；桌面版传入端口 `0` 使用随机回环端口。
- 静态资源：`config.webDist` 存在时提供 `apps/web/dist`（或 `NOTES_WEB_DIST`）的静态文件与 SPA fallback；`/api`、`/ws` 不走 fallback。
- 错误响应统一为：

```json
{ "error": { "code": "NOT_FOUND", "message": "..." } }
```

## 2. 配置与路径

配置来自 `NOTES_*` 环境变量、仓库根 `.env` 和 `.notes/settings.json`：

- `NOTES_VAULT` 显式设置时优先；否则读取 `settings.json.vault_path`；再否则默认 `<repo>/vault`。
- `NOTES_APP_DIR` 默认 `<repo>/.notes`，用于 settings、索引、主题、插件目录。
- 启动时确保 Vault、appDir、索引目录、主题目录存在；Vault 路径经 `realpath` 规范化。
- 完整环境变量表见 [development.md](development.md#环境变量)。

### 路径安全

`vault/paths.ts` 负责：

- 路径规范化为 POSIX 风格，拒绝 NUL、绝对路径、盘符与 `..`。
- `resolveInRoot` 解析符号链接并校验最终真实路径仍在根目录内，防止越界。
- 判断目录归属使用 `isInside`，正确处理名称以 `..` 开头的合法目录（如 `..drafts`）。
- 所有 Vault 与引用组文件操作都经过统一边界检查。

## 3. Markdown 与 Vault

### Markdown 解析（`vault/parser.ts`）

- `PARSE_VERSION = 3`。
- 切分 frontmatter：首行 `---` 到闭合 `---`/`...`；未闭合时整篇按正文处理；YAML 使用 `yaml` 解析。
- 提取 `note_id`（`[A-Za-z0-9_-]{8,64}`，非法时产生 `invalid_note_id` 警告）、标题（frontmatter `title` → 第一个 H1 → 文件名 stem）、tags（frontmatter `tags` + 正文 `#tag`）、本地 Markdown 链接、正文纯文本。
- 使用 `markdown-it` commonmark，`html: false`。
- 文件创建时 `withNoteId` 自动补充 UUID 格式的 `note_id`（已有合法 `note_id` 时不改）。

### 文件写入

- `vault/writer.ts`：临时文件 + fsync + 原子 rename；SHA-256 哈希；严格 UTF-8 读取（非法 UTF-8 返回 415）。
- 自写抑制：写入后记录相对路径与内容哈希（TTL 15 秒），Watcher 处理到事件时若哈希仍匹配则不向前端广播 `file.changed`。
- 删除 Markdown 时清理该文档引用且未被其他文档使用的同级 `assets/` 附件；清理前校验真实路径在根目录及 assets 目录内。

### 文件树（`vault/tree.ts`）

- 返回 `{ root, nodes }` 或指定子目录 `{ path, nodes }`；节点包含 `name/path/type/mtime_ns`，文件包含 `size/is_markdown/fileKind`（`markdown | flow | other`）。Vault 与引用组文件树仅返回 Markdown（`.md`/`.markdown`）与 `.flow.json` 文件，其他文件（含普通 `.json`）不展示。
- 直接传入 `path` 时只返回该目录的直接子项（不递归），供前端按变更路径做增量刷新。
- 全量与子树结果有 2 秒短缓存；任何写入、目录/文件改名删除、索引变更与导入完成都会立即失效缓存。
- 忽略 `.git`、`node_modules`（可由 `NOTES_IGNORE_DIRS` 配置）、`.notes`、`assets`；跳过符号链接；目录优先、名称不区分大小写排序。

## 4. SQLite 索引与搜索

- 使用 Node 内置 `node:sqlite` 的同步 API（`DatabaseSync`），无需原生模块；读取大整数（`mtime_ns`）时开启 `setReadBigInts` 避免溢出。
- 索引库默认 `.notes/index/notes.db`，可删除重建；`SCHEMA_VERSION = 5`，旧版本自动重建。
- 表：`meta`、`documents`、`links`、`tags`、`doc_tags`、`docs_fts`（FTS5 trigram；不可用时回退 unicode61）。`docs_fts` 以 `documents.id` 作为 rowid，更新/删除按 rowid 定位；`documents.path` 另建 `COLLATE NOCASE` 索引，`links` 建有 `(resolved, source_doc_id)` / `(resolved, target_doc_id)` 复合索引。
- 索引完成后执行 `ANALYZE`（首次/重建强制，后续 `PRAGMA optimize`）以更新查询计划统计；增量扫描、重建与批量 `indexPaths` 分批处理并在批次间让出事件循环。
- `IndexService`：
  - 启动增量扫描（`NOTES_INDEX_ON_STARTUP`）；变更文件按 mtime/size/hash 判断，避免重复解析。
  - 移动文档时先处理旧路径删除/失效行，再索引新路径；索引遇到 `note_id` 冲突时若旧路径文件已不存在会清理失效行，避免拖拽移动后误报 `重复 note_id`。`PARSE_VERSION` 当前为 4。
  - `indexPaths` 即时索引指定文件并返回 `created/modified/deleted` 变化。
  - `rebuildAsync` 写入临时库后替换正式库，返回 409 `INDEX_BUSY` 表示已有任务运行。
  - 状态字段：`state/total/processed/errors/error_samples/started_at/finished_at/last_full_rebuild_at`。
- 文档链接解析：按路径（相对当前目录或 Vault 根，扩展名 `.md`/`.markdown` 可省略）或 stem 匹配；重名时优先同目录，其次同顶层目录，否则标为未解析并记录候选。
- 搜索：
  - 查询长度 ≥3 优先 FTS5（`snippet` + `bm25`），失败或短查询回退 `LIKE`；支持 `limit/offset/tag/folder` 过滤。
  - 搜索结果字段：`doc_id/title/path/note_id/snippet/score`。
- 标签：`GET /tags` 返回 `{name,count}`；`GET /tags/:name/docs` 返回标签下文档。
- 图谱（`graph.ts`）：支持 `global` 与 `local` 两种 scope；节点包含 `degree/tags/kind`，边按链接聚合权重；支持 `tag/folder/q/include_unresolved`。全局图谱度数一次聚合计算；未解析节点按目标归一化去重并限制 500 个、总连线限制 20000 条（超出时 `truncated = true`）。

## 5. 文件监听与 WebSocket

### Watcher（`watcher.ts`）

- 使用 chokidar 监听 Vault；忽略 `.notes`、`assets`、配置忽略目录以及非 Markdown 文件；仅处理 `.md`/`.markdown`。
- 事件去抖默认 400ms（`NOTES_WATCH_DEBOUNCE_MS`）；5 秒内事件数达到 500 判定为事件风暴，清空待处理队列并安排全量 reconcile；`NOTES_RECONCILE_SECONDS` 默认 600 秒。
- 回调流程：`IndexService.indexPaths` → 过滤自写事件 → 广播文件变化事件；单个变化发送 `file.changed`，批量变化（导入、批量同步）合并为一条 `files.changed`，随后再广播 `graph.invalidated`。
- 文档删除接口会立即调用 `indexPaths` 并广播，避免等待 watcher 去抖。
- 引用组外部目录**不**自动监听，由前端刷新按钮手动重新读取。

### WebSocket（`realtime.ts`）

- 路径 `/ws`，使用 `ws` 原生 WebSocket（不引入 socket.io）。
- 客户端发送 `{"type":"ping"}`，服务端回复 `{"type":"pong"}`。
- 服务端事件：
  - `{"type":"file.changed","path":"...","change":"created|modified|deleted"}`
  - `{"type":"files.changed","changes":[{"path":"...","change":"created|modified|deleted"}]}`（同一批多个文件变化）
  - `{"type":"graph.invalidated"}`
- 连接关闭/错误时清理；广播失败自动移除连接。

## 6. HTTP API

除特殊说明外，JSON 请求/响应；创建类 POST 返回 201，删除成功返回 204。

### 系统与设置

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/health` | 健康检查 `{status,version,index_state}` |
| GET/PUT | `/api/settings` | 读取/更新用户设置（theme、last_doc_path、ui、editor） |
| GET/PUT | `/api/vault` | 当前 Vault 路径/默认路径/文档数；切换 Vault 会写入 settings、切换 Watcher/Vault 并重建索引，立即生效；切换时会把旧工作区根目录的共享 `assets/css`、`assets/js` 复制到新工作区缺失的位置 |
| GET | `/api/themes` | 内置主题 + `.notes/themes/*.css` 自定义主题 |
| GET | `/api/themes/:id.css` | 清洗后的自定义主题 CSS；内置主题返回 404 |
| POST | `/api/workspace/inspect` | 检查候选工作区目录：统计 Markdown、Flow、其他文件与子目录，用于绑定/切换前提示 |
| POST | `/api/system/pick-folder` | 原生文件夹选择（桌面走 Electron，CLI Windows 走 PowerShell） |

### 文件树、文件与附件

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/tree?path=` | 文件树（不带 path 返回整棵树） |
| POST | `/api/folders` | 新建目录 `{path}`；同名目录已存在时自动创建 `名称 (2)`、`名称 (3)` 等并返回实际路径 |
| POST | `/api/folders/rename` | 移动/重命名目录 `{from,to}` |
| DELETE | `/api/folders?path=` | 删除目录；默认仅允许空目录（仅含 `assets` 时一并清理），传 `recursive=1` 递归删除整个目录 |
| GET | `/api/files/content?path=` | 读取 Markdown（含 hash、mtime、size） |
| PUT | `/api/files/content` | 保存 Markdown（支持 `base_hash` 冲突检测） |
| POST | `/api/files` | 新建 Markdown（自动补 `note_id`） |
| POST | `/api/files/rename` | 重命名/移动 Markdown `{from,to}` |
| DELETE | `/api/files?path=` | 删除 Markdown 并清理无用附件 |
| POST | `/api/assets` | 上传图片（multipart：`note_path` + `file`，默认上限 20MB） |
| GET | `/api/assets?path=` | 读取图片或 `.css`/`.js` 资源 |
| POST | `/api/assets/reveal` | 打开附件所在位置 |

### Flow 与模板

| 方法 | 路径 | 说明 |
|---|---|---|
| GET/POST/PUT | `/api/flows` | 读取/新建/保存 `.flow.json`（PUT 支持 `base_hash`） |
| POST | `/api/flows/rename` | 重命名/移动 Flow `{from,to}` |
| DELETE | `/api/flows?path=` | 删除 Flow |
| GET/POST | `/api/flow-templates` | 模板列表 / 新建模板 |
| GET/PUT/DELETE | `/api/flow-templates/:id` | 模板读取/更新/删除 |

Flow 详细字段与校验见 [flow.md](flow.md)。

### 索引、文档、搜索、标签、图谱

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/index/status` | 索引状态 |
| POST | `/api/index/rebuild` | 异步全量重建（202；忙碌时 409） |
| GET | `/api/search?q=&limit=&offset=&tag=&folder=` | 全文搜索 |
| GET | `/api/tags` | 标签列表 |
| GET | `/api/tags/:name/docs` | 标签下文档 |
| GET | `/api/docs/by-path?path=` | 按路径读取文档元信息 |
| GET | `/api/docs/attachments?path=` | 文档同级 assets 附件及引用状态 |
| GET | `/api/docs/by-ref?ref=` | 按 `note_id` 查文档 |
| GET | `/api/docs/refs` | 所有带 `note_id` 的文档引用 |
| GET | `/api/docs/resolve-link?source=&target=` | 解析 Markdown 链接目标 |
| GET | `/api/docs/:id` | 文档元信息 |
| GET | `/api/docs/:id/links` | 文档出入链与未解析链接 |
| GET | `/api/graph?scope=&doc=&path=&depth=&limit=&tag=&folder=&q=&include_unresolved=` | 全局/局部图谱 |
| GET | `/api/stats` | 文档、标签、链接统计 |

### 引用组与导入

| 方法 | 路径 | 说明 |
|---|---|---|
| GET/POST | `/api/linked-groups` | 引用组列表 / 创建 `{path,permission}` |
| PATCH/DELETE | `/api/linked-groups/:id` | 修改权限 / 移除引用组 |
| GET | `/api/linked-groups/:id/tree` | 引用组目录树 |
| GET | `/api/linked-groups/:id/file?path=` | 读取组内 Markdown 或 Flow |
| PUT | `/api/linked-groups/:id/file/content` | 保存已有 Markdown/Flow 内容 |
| POST | `/api/linked-groups/:id/files` | 新建 Markdown/Flow（full） |
| POST | `/api/linked-groups/:id/files/rename` | 重命名文件（full） |
| DELETE | `/api/linked-groups/:id/files?path=` | 删除文件（full） |
| POST | `/api/linked-groups/:id/folders` | 新建目录（full）；同名目录自动递增 `名称 (2)` 等 |
| POST | `/api/linked-groups/:id/folders/rename` | 重命名目录（full） |
| DELETE | `/api/linked-groups/:id/folders?path=` | 删除目录（full）；默认仅允许空目录，传 `recursive=1` 递归删除整个目录 |
| POST | `/api/linked-groups/:id/assets` | 上传图片（full） |
| GET | `/api/linked-groups/:id/asset?path=` | 读取组内图片资源 |
| POST | `/api/import/inspect` | 检查文件夹并返回摘要/引用分析 |
| POST | `/api/import/copy/start` | 启动异步拷贝任务 |
| GET | `/api/import/copy/status/:taskId` | 查询拷贝任务进度 |
| POST | `/api/import/copy/:taskId/cancel` | 取消拷贝任务 |

引用组权限与拷贝规则见 [folder-import.md](folder-import.md)。

## 7. 主题

- 内置 8 套主题：`light`、`dark`、`light-yellow`、`light-green`、`light-pink`、`light-purple`、`light-blue`（默认）、`light-red`。
- 自定义主题存放在 `.notes/themes/*.css`；读取时只允许 `[data-theme="<id>"]` 块内的 `--*` 颜色 token 和合法 `color-scheme`，包含 `@import` 或 `url(` 直接拒绝；无效返回 422 `INVALID_THEME`。

## 8. 桌面端集成点

- `native-bridge.ts` 定义 `NativeBridge`（`pickFolder`、`revealPath`）；`ImportsService.pickFolder` 与附件 `revealAsset` 优先调用注入的桥，未注入时使用原 CLI 平台逻辑。
- `NOTES_WEB_DIST` 可覆盖静态资源目录，供 Electron 指向 `resources/web`。
- 详见 [desktop.md](desktop.md)。
