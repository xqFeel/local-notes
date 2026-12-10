# custom-notes

纯本地、文件优先的 Markdown 知识库。Markdown 是唯一数据源，SQLite 只做可重建索引；提供双向链接、关系图谱与全文搜索。

## 当前状态

阶段 1 / M0–M4 已完成：

- 文件树（整树加载）、BlockSuite 块编辑器、图片粘贴/拖入同级 `assets/`
- `[[wiki 链接]]`、标签、frontmatter、标题、块标记解析；SQLite 增量索引与全量重建
- 文件监听 + WebSocket 实时推送；外部修改自动同步与冲突提示
- 全局 / 局部关系图谱（force-graph，Obsidian Graph 风格）
- 全文搜索（FTS5 trigram）、标签面板
- 主题切换（只改颜色，支持 `.notes/themes/*.css`）、Mermaid 预览
- 生产模式后端托管前端；Dockerfile 草案

阶段 1 已验收；阶段 2（块级引用）已完成：

- 索引 schema v3，`[[note#^blk-001]]` / `[[note#标题]]` 锚点解析入库
- wiki 链接可点击，路由携带 `#锚点` 并定位/高亮目标块
- 工具栏「块链接」为当前块生成 `^blk-xxxx` 并复制块引用
- 侧栏「链接」页：当前块反链、失效锚点、未解析文档、文档反链
- 重复块 ID 记录警告并在文档顶部提示
- `![[note#^blk-001]]` 块嵌入只读渲染

编辑器（阶段 3）已完成：

- BlockSuite 0.22.4（AFFiNE 同源）作为唯一编辑器；Markdown 仍是唯一数据源
- 表格使用原生 `affine:table`（不是 database block），斜杠菜单可插入「表格」
- 完整往返语料全部通过（当前 22/22）：frontmatter、wiki、块 ID、图片路径/alt/title、表格、任务、代码、公式
- 自动保存默认关闭（可手动开启）、`Ctrl/Cmd+S`、`base_hash` 冲突、外部 watcher
- 图片粘贴/拖入上传、Mermaid 原生 Code/Preview、原生 `affine:table`、原生代码块语言选择、`/` 菜单、块拖拽
- 文档页「源码」只读兜底；`/bs-lab` 保留为开发诊断页
- 旧 Milkdown `/lab` 与 CodeMirror 主路径已移除
- 编辑器中文 UI：构建补丁（Vite + esbuild 词典），见 [docs/build-doc/10-blocksuite-zh.md](docs/build-doc/10-blocksuite-zh.md)
- 菜单裁剪：`/` 菜单只保留文本/列表/页面/内容媒体/数据库/操作的指定项；列表、代码、引用移到格式栏 More 左侧；见 [docs/build-doc/11-editor-menus.md](docs/build-doc/11-editor-menus.md)

> 设计与结果：
> [docs/build-doc/08-blocksuite-editor.md](docs/build-doc/08-blocksuite-editor.md)、
> [docs/build-doc/09-blocksuite-spike-results.md](docs/build-doc/09-blocksuite-spike-results.md)、
> [docs/task-doc/phase-3-blocksuite-editor.md](docs/task-doc/phase-3-blocksuite-editor.md)。
> 第三方许可证见 [THIRD_PARTY_LICENSES.md](THIRD_PARTY_LICENSES.md)。

自动化 UI 冒烟（headless Chrome + CDP）：

```bash
server/.venv/Scripts/python.exe scripts/blocksuite-mainpath-smoke.py
server/.venv/Scripts/python.exe scripts/blocksuite-m4-smoke.py
server/.venv/Scripts/python.exe scripts/blocksuite-zh-smoke.py
server/.venv/Scripts/python.exe scripts/blocksuite-roundtrip.py
```

## 文档

- 架构与契约：[docs/build-doc/README.md](docs/build-doc/README.md)
- 阶段 1 任务板：[docs/task-doc/phase-1.md](docs/task-doc/phase-1.md)

## 快速开始

### 1. 后端

```bash
cd server
python -m venv .venv
# Windows
.venv\Scripts\activate
# POSIX
source .venv/bin/activate

pip install -e ".[dev]"
uvicorn app.main:app --reload --host 127.0.0.1 --port 8787
```

健康检查：<http://127.0.0.1:8787/api/health>

### 2. 前端

```bash
cd web
npm install
npm run build
npm run preview
```

打开 <http://127.0.0.1:5173>。`preview` 会把 `/api`、`/ws` 代理到 8787（本项目当前使用 8788）。

> BlockSuite 0.22 的模块化 dist 目前通过生产构建运行；`npm run dev` 的
> 无打包 ESM 路径存在循环依赖 TDZ，暂不作为启动方式。修改代码后重新
> `npm run build` 即可。

### 3. 一键启动

```bash
# Windows PowerShell
./scripts/dev.ps1

# Git Bash / POSIX
./scripts/dev.sh
```

## 配置

复制 `.env.example` 为 `.env`（或直接设置环境变量）。常用项：

| 变量 | 默认 | 说明 |
|---|---|---|
| `NOTES_VAULT` | `<repo>/vault` | Markdown Vault 根目录，首次启动自动创建 |
| `NOTES_APP_DIR` | `<repo>/.notes` | 设置、主题、索引目录 |
| `NOTES_HOST` | `127.0.0.1` | 监听地址 |
| `NOTES_PORT` | `8787` | 监听端口 |

完整列表见 [docs/build-doc/06-deploy.md](docs/build-doc/06-deploy.md)。

## 目录

```
server/   Python 后端（FastAPI）
web/      Vue3 + Vite 前端
.notes/   应用配置、主题、可重建索引
docs/     架构/契约与任务文档
```

## 生产模式

```bash
cd web && npm run build
cd ../server && uvicorn app.main:app --host 127.0.0.1 --port 8787
```

后端会托管 `web/dist` 并做 SPA fallback。

## Docker（草案）

```bash
docker build -f server/Dockerfile -t custom-notes .
docker run -d --name custom-notes \
  -p 127.0.0.1:8787:8787 \
  -v /path/to/vault:/data/vault \
  -v /path/to/appdata:/data/.notes \
  custom-notes
```

端口映射请绑定宿主回环地址；应用无鉴权，不要暴露到公网。

## 性能基线

1000 篇合成语料：首次扫描 6.7s（冷缓存）、全量重建 0.83s、单文件增量 26ms、搜索 1.2ms、局部图谱 1.3ms。
详见 [docs/build-doc/07-benchmarks.md](docs/build-doc/07-benchmarks.md)。
