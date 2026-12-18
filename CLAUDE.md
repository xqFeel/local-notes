# CLAUDE.md

本文件记录项目结构、关键实现约束与协作约定，供后续 AI 快速进入上下文。

## 项目概览

- 产品名：知笺，本地优先的 Markdown 知识库，无鉴权、单用户、默认本机运行。
- 代码/仓库名：`local-notes`；Markdown 文件是唯一事实来源；SQLite 只保存可删除、可重建的索引。
- 前端：React 18 + Vite 6 + TypeScript + zustand + react-router-dom + BlockSuite 0.22 + `@xyflow/react`。
- 后端：NestJS 11 + Express + Node 内置 `node:sqlite`（FTS5 trigram，回退 unicode61）+ chokidar + `ws` + markdown-it + yaml，位于 `apps/server`。
- 仓库是 pnpm monorepo：`apps/*` 和 `packages/*`。

## 常用命令

```bash
# 仓库根目录
pnpm install
pnpm run dev:server   # NestJS 后端 127.0.0.1:9777
pnpm run dev          # Vite 127.0.0.1:9888，代理 /api /ws 到 9777
pnpm run typecheck    # 包含 apps/server 与所有包
pnpm run lint
pnpm run build        # 前端输出 apps/web/dist
pnpm run build:server # 后端输出 apps/server/dist
pnpm run start:server # 运行构建后的 NestJS，同时提供 SPA 静态文件
pnpm run preview
```

- `postinstall` 运行 `scripts/patch-blocksuite-dist.mjs`，修补 BlockSuite dist 并做中文 UI 转译、ES2020 降级。
- Vite 配置包含自定义 BlockSuite 解析插件，不要随意移除 `apps/web/vite.config.ts` 中的相关逻辑。

## 目录与架构

```text
apps/web/src/
  app/                 组合根、路由
  styles/              tokens.css / base.css
  modules/             Module-first 业务模块
    workspace/         应用壳、侧栏宽度拖拽
    tree/              文件树
    search/            快速搜索 / 命令面板
    document/          文档读写、保存、目录、附件
    editor/            BlockSuite React 容器
    doc-preview/       文档卡片预览
    graph/             force-graph 图谱
    activity/          独立 Flow 流程文件编辑
    flow-templates/    流程模板与模板维护页面
    glossary/          临时术语目录与术语引用
    folder-import/     打开文件夹、拷贝任务、引用组 store/API、StartEllipsis
    dashboard/         工作台
    settings/          设置、主题、自动保存配置
    feedback/          通知与确认弹层
    realtime/          WebSocket 事件
apps/server/src/       NestJS 后端
  main.ts              Express 适配器、CORS、JSON、静态 SPA fallback、监听
  app.module.ts        控制器注册
  config.ts            NOTES_* 环境变量、vault/appDir 解析、settings.json
  api/                 system/vault-files/flows/index-docs/linked-groups/imports 控制器
  vault/               paths/resolver 风格安全路径、parser、tree、writer、flows、assets
  index/               node:sqlite schema、repository、IndexService
  services/            flow-templates、linked-groups、imports（pick/inspect/copy task）
  watcher.ts           chokidar 监听、防抖、风暴检测、reconcile
  realtime.ts          原生 WebSocket `/ws` 广播
packages/
  shared/              API client、路径/名字/最近文档工具、DND 常量
  ui/                  Atomic Design 设计系统
  editor/              BlockSuite 会话、Markdown 往返、编辑命令、图片资源 URL 注入
scripts/               dev.ps1 / dev.sh / patch-blocksuite-dist.mjs
vault/                 Markdown Vault（不入库）
docs/                  本地实现文档（gitignore，不提交）
```

架构约定：

- **Module-first**：业务模块内按 `containers/`（路由、store、API、副作用）与 `components/`（纯展示）拆分，状态使用 zustand store。
- **Atomic Design**：`packages/ui` 必须保持 `atoms → molecules → organisms → templates` 分层。
- **Monorepo**：跨包通过 workspace 依赖引用。
- **Public API Barrier**：
  - 跨模块只允许从 `@/modules/<module>` 导入，禁止 `@/modules/<module>/...` 深层路径。
  - 跨包只允许从 `@local-notes/<package>` 导入，禁止进入包内 `src/`。
  - ESLint `no-restricted-imports` 已配置约束。
- 新增跨模块通用组件放 `packages/ui`，业务逻辑留在对应模块。

## 文档与编辑器约束

- 文档页视图：源码 / 文档 / 图谱。Flow（结构化流程）已与 Markdown 文档完全解耦，文档顶栏不再提供“结构化”入口。
- BlockSuite 编辑器按需懒加载，运行时通过动态 `import('@local-notes/editor')` 加载。
- Markdown 往返：
  - 保留原始 frontmatter 文本和前导空行，不重新序列化 YAML。
  - 移除 BlockSuite 合成 `# title`。
  - 本地引用节点导出为相对路径 `.md` 链接。
  - 自动保存使用 `AutosaveController`（debounce 默认 1500ms、maxWait 8000ms、指数退避重试）。
  - 静默保存后 WebSocket 会收到自己的 `file.changed`，必须用 `ignoreSelfSaveUntilRef`（2 秒窗口）忽略，否则会误触发 `loadDoc` 重载页面。
  - `exportCurrent()` 导出时必须同步更新 `lastExportedRef`，避免父级 `content` 回流导致编辑器重建打断输入。
- 编辑器快捷键：
  - `Ctrl/Cmd+Z` 直接调用 `store.undo()`。不要依赖 `store.canUndo` 信号判断，当前 BlockSuite 的该信号存在未及时更新的情况。
  - `Ctrl/Cmd+C`、`Ctrl/Cmd+V` 聚焦编辑器时交给原生/BlockSuite 剪贴板事件处理。
  - `Delete` 在有块选区时删除选中块，文本光标/文本选区保留原生删除行为。
  - 外部输入框、弹窗、搜索面板、输入法组合期间不拦截。

## 右侧文档目录（Outline）

组件：`apps/web/src/modules/document/components/DocumentOutline.tsx`

- 固定最多显示 18 个刻度，节距 26px，可视高度 `18 * 26 = 468px`。
- 目录容器宽度 66px，`right: clamp(12px, 1.5vw, 18px)`。
- H1/H2/H3 刻度宽度比例为 `1 / 2/3 / 1/3`；普通 `3.5rem`、hover `3.7rem`、高亮 `3.9rem`（按比例缩放）。
- 高亮刻度居中：滚动位置限制在有效范围，首尾区域保持 18 个刻度可见，高亮尽可能居中。
- 上下遮罩为三层渐变（外→内约 `0.30 → 0.52 → 0.76 → 1`），中间互不重叠；高亮处于顶部/底部遮挡区域时取消对应一侧遮罩。
- 滚轮交互：
  - 轻微滚动走一格，力度大时一次跨越更多刻度（依据能量与 delta 计算 steps）。
  - 滚轮提示音使用 Web Audio 合成轻量刻度声。
  - 不要恢复“定时器逐章节触发 `onSelect`”的旧逻辑；这会和正文滚动争抢位置。
- 正文滚动同步：
  - 滚动监听采用约 40ms 节流 + 尾部更新，保证高亮跟随。
  - 程序化章节定位使用浏览器原生 `scrollIntoView({ behavior: 'smooth' })`，并在 `window` 捕获阶段监听用户输入立即取消；不要恢复自研 rAF 逐帧写 `scrollTop` 的动画循环，否则会和用户滚轮滚动互相拉扯造成页面上下跳动。
  - 正文滚动时若存在大纲锁定则解除锁定；点击大纲项期间保持锁定避免被回显覆盖。

## 独立 Flow 流程与模板（Activity / Flow Templates）

核心文件：
- `apps/web/src/modules/activity/containers/FlowPageContainer.tsx`
- `apps/web/src/modules/activity/containers/ActivityCanvasContainer.tsx`
- `apps/web/src/modules/activity/store/activityStore.ts`
- `apps/web/src/modules/activity/api/flows.ts`
- `apps/web/src/modules/flow-templates/*`
- `apps/web/src/modules/glossary/*`
- 后端：`apps/server/src/vault/flows.ts`、`apps/server/src/services/flow-templates.ts`、`apps/server/src/api/flows.controller.ts`

实体与存储约定：

- Flow 是 Vault 内独立文件，后缀 `.flow.json`，可以创建到任意目录，与 Markdown 文档没有任何归属关系。路由 `/flow/<路径>`，文件树按 `fileKind` 区分 Markdown / Flow / 其他，Flow 节点隐藏 `.flow.json` 后缀并使用独立图标。
- Flow JSON 字段：`kind: "local-notes.flow"`、`schemaVersion: 1`、`updatedAt`、`sequence`、`frames`、`nodes`、`edges`；不保存视口，打开时 `fitAll` 自适应全部节点。保存使用 1s debounce，切换/卸载前按原文件所属作用域 flush，携带 `baseHash` 冲突检测。旧版创建的文件仍可读取，后端 `validateFlow` 会把旧 kind 规范化后返回。
- Flow 导出为派生文件：`<Flow 所在目录>/导出/<流程名>.md`，标题为流程名称。
- 模板是独立模块与独立页面（侧栏“流程模板”，路由 `/flow-templates`），存储在 `vault/.notes/flow-templates/*.flow-template.json`；首次初始化写入“公共流程”模板（4 Frame / 10 节点 / 11 边），只写一次。模板编辑复用 Activity 画布，保存模板内容不影响已有 Flow。
- 新建 Flow 弹窗为卡片选择模板：永远存在“空模板”且默认选中，其余卡片来自模板接口；创建后深拷贝模板内容，不保留模板依赖。

术语引用约定：

- 术语抽屉是临时会话列表，不自动按目录加载、不写入 Flow；通过把 Markdown 拖入抽屉临时解析术语。
- 拖术语到画布创建节点时节点保存 `termRef: { sourcePath, term, type? }`；术语源 Markdown 的 `**说明**` / `示例：` 或 `**示例**` 由 `parseGlossaryMarkdown` 解析为 `description` / `example`。
- 引用节点显示“术”角标按钮，点击通过 `TermRefPopoverContainer` portal 到 body 的 fixed popover 展示说明与示例（不要放在 React Flow 节点内，否则会被画布缩放缩小）；按 `sourcePath + term + type` 实时读取解析，不复制说明内容到 Flow。弹窗不提供打开源文档入口。

画布业务约定：

- 模板默认 4 个 frame：页面进入、用户操作、请求结果、结果处理；10 个公共节点、11 条公共边。
- **Frame 标题**：固定在 frame 左上角外侧；双击内联编辑，Enter/失焦保存，Esc 取消；标题带 `nodrag`，不再通过标题拖拽 frame。
- **Frame 边框**：`2px dotted`，颜色加深；边框有 10px 隐形点击热区，可点击边框选中 frame；未选中 frame 内部保持鼠标穿透，方便蓝图/边点击。
- **Frame 选中**：选中后边框 accent 高亮，整个 frame 非缩放区域可拖拽移动（指针为移动十字）；四边和四角控制点保留缩放；边缩放线可视化缩短为居中 30px。
- **Frame 缩放**：`NodeResizer` 支持上下左右及四角；缩放时其他 frame 按尺寸/位置偏移并保持原间距。
- **Frame 最小间距**：`FRAME_GAP = 24`；拖动 frame 时只约束当前 frame 到最近合法位置，不推动其它 frame；支持上下左右任意排列。
- **Frame 对齐吸附**：拖动 frame 时与其它 frame 的左/中/右、上/中/下对齐线吸附并显示紫色参考线；拖拽结束按吸附位置落位。
- **Frame 删除**：选中 frame 后 `Delete`/`Backspace` 删除；只删 frame，不删内部节点；子节点转成绝对坐标并清除 `parentId`；即使同时框选内部节点也保留内容。
- **Frame 创建工具**：底部 Frame 按钮不再是拖拽源；点击后按钮高亮、画布十字、可框选任意区域创建 frame；创建后自动恢复小手并取消按钮高亮；新 frame 最小 380×220，并受最小间距约束。
- **框选工具**：点击“框选”高亮并进入十字框选模式；完成框选后自动退出恢复小手；再次点击高亮按钮可取消。工具模式激活时 nodes/edges 禁用指针事件，确保任意区域可作为框选起点。
- **工具栏**：形状（矩形/圆形/菱形/圆角矩形）+ 一条 divider + Frame + 框选；不要重复添加 divider。形状拖入画布创建 action 节点。
- **导出**：右上角导出按钮带加载/完成状态反馈；导出路径为 `<Flow 所在目录>/导出/<流程名>.md`，frame 生成 Mermaid subgraph。模板编辑画布不显示导出按钮。
- **术语抽屉**：默认隐藏，需要时点击左侧边缘按钮展开。
- 节点仍支持四向连接点、Loose 连接、起点/终点平滑连线、对齐参考线、双击内联编辑、菱形 SVG 描边。

## 打开文件夹、引用组与拷贝任务（Folder Import）

核心文件：
- `apps/web/src/modules/folder-import/*`（对话框、进度弹窗、`StartEllipsis`、store、API）
- `apps/web/src/modules/tree/containers/LinkedGroupSectionContainer.tsx`、`LinkedGroupView.tsx`、`PermissionDialog.tsx`
- 后端：`apps/server/src/services/linked-groups.ts`、`apps/server/src/services/imports.ts`、`apps/server/src/api/linked-groups.controller.ts`、`apps/server/src/api/imports.controller.ts`

约定：

- 左侧“功能模块”中的“打开文件夹…”调用系统原生目录选择器；不可用时仅提示错误，不提供手输路径兜底。Windows 使用隐藏 PowerShell 进程 + `FolderBrowserDialog`（UTF-8 输出，取消返回 `__CANCELLED__`）。
- 选择后弹窗打开时**不自动检查**；点击“检查文件夹”才调用 `/api/import/inspect`。拷贝模式必须先检查；`totalBytes > 50MB` 时 `copyBlocked.reason = "size_limit"`，前端禁用确认、后端硬拒绝。
- 拷贝：目标固定 `vault/<原文件夹名>`（弹窗中可修改目标名），同名冲突返回 409 `TARGET_EXISTS`，绝不覆盖；忽略 `.git/node_modules/.notes`（及配置忽略目录）、跳过符号链接；写入 `vault/.notes/import-tmp/<taskId>` 后原子 rename；任务状态 `pending/copying/finalizing/indexing/done/failed/cancelled`；取消/失败清理临时目录；复制后检测与 Vault 及副本间重复的 `note_id`，用 YAML 往返写入新 `note_id`；索引完成后广播刷新。
- 引用组记录保存在 `vault/.notes/linked-groups.json`（`{version:1, groups:[{id,path,permission,addedAt}]}`）；同一路径重复添加返回已有组。外部目录不进入 Vault 索引、搜索和图谱，也不自动监听；组标题刷新 icon 手动重新读取。
- 权限三态：`readonly`（默认）/ `edit` / `full`，后端 `assertPermission` 强制校验。`edit` 只允许修改已有 Markdown/Flow 内容；`full` 才允许新建、重命名、移动、删除、上传附件。组标题显示权限标签，组菜单可修改权限（确认弹窗）与移除组（只删引用）。
- 组标题使用 `StartEllipsis` 开头省略（Canvas 测量 + ResizeObserver + 二分），后接复制路径、刷新、组菜单；路径不存在/不可读时保留组并提示。Vault 根内容保持平铺无组标题。`full` 权限的组菜单额外提供新建目录/流程/文档（空组也可创建）。
- 引用组文档路由：`/linked/:groupId/doc/*`、`/linked/:groupId/flow/*`。只读时 `BlockSuiteEditorContainer` 设置 `store.readonly = true` 并拦截 beforeinput/keydown/paste/drop/cut，不写盘；`SourceEditor` 只读；Flow 画布 `readOnly` 隐藏 dock、禁用拖拽/连线/删除/双击编辑/resize。`edit` 时源码/文档/Flow 通过组级 PUT 保存，切页时 flush 必须使用**已加载文档自身**的 group/readonly 上下文。
- 组内图片通过 `GET /api/linked-groups/:id/asset?path=...` 读取，BlockSuite 的 `createDocumentSession` 接受 `options.assetUrl` 注入；`full` 上传附件走 `/api/linked-groups/:id/assets`。`edit` 模式禁止上传附件。

## UI 设计语言与交互关键词

近期已按以下方向统一：

- Frosted Glass / `backdrop-filter`（弹层、顶栏、弹窗、菜单、通知、预览卡、画布工具栏等）
- Soft layered shadow、内高光、Depth layering
- Continuous corner（统一 radius token，大面板 + 小控件）
- subtle accent color、hover subtle tint、hover scale & lift
- Spring animation（`--ease-spring`）与统一 motion token
- Subtle focus ring
- Overlay scrollbar（透明轨道、圆角滑块、padding thumb）
- Skeleton 加载态（工作台、文档、编辑器、文件树），不要换回动态 Logo 作为加载页；`BrandLogoAnimated` 仍保留在 UI atoms 中但是否使用需按需求确认。
- 文档加载骨架屏统一使用 `packages/ui/src/organisms/DocumentSkeleton.tsx`。

## 关键组件坑位

- **DropdownMenu**（`packages/ui/src/molecules/DropdownMenu.tsx`）：必须通过 `createPortal` 挂到 `document.body` 并使用 `position: fixed` 计算位置；否则在文件树 `.tree-row { overflow: hidden }` 中会被裁切，导致“更多菜单消失”。
- **命令面板样式**（`packages/ui/src/styles/organisms.css`）：不要覆盖或遗漏该文件的 palette 样式，否则快速搜索会失去居中布局。
- 全局禁用浏览器右键菜单：`apps/web/src/app/App.tsx` 的 `contextmenu` 监听。
- 浏览器测试期间不要随意保存测试文档到 `vault/`；如必须测试编辑/快捷键，使用临时文件并在结束后清理，避免污染用户 Vault。

## 协作与安全约束

- `docs/` 是本地文档目录，已加入 `.gitignore`，不要把 docs 加入 commit，所有 git commit message 使用中文；未明确要求不要自动 commit。
- 未明确要求不要增加额外功能；实施后先交给用户验证，用户明确确认后再做回归/归档动作。
- 前端依赖安装统一使用 pnpm，不要用 npm 改写依赖树。
- 当前测试脚本和测试配置已清理；不要恢复旧测试框架，除非用户明确要求。
