# 前端说明

## 1. 技术栈与入口

- React 18 + Vite 6 + TypeScript + zustand + react-router-dom 6 + BlockSuite 0.22 + `@xyflow/react` 12。
- 入口：`apps/web/src/main.tsx`，路由组合根：`apps/web/src/app/App.tsx`。
- 样式变量：`apps/web/src/styles/tokens.css`（主题 token）与 `base.css`。
- 跨包依赖：`@local-notes/shared`、`@local-notes/ui`、`@local-notes/editor`。

## 2. 路由

| 路径 | 页面 |
|---|---|
| `/`、`/doc` | 工作台 / 无文档 |
| `/doc/*` | Vault 内 Markdown 文档 |
| `/flow/*` | Vault 内独立 Flow 文件 |
| `/linked/:groupId/doc/*` | 引用组内 Markdown |
| `/linked/:groupId/flow/*` | 引用组内 Flow |
| `/flow-templates`、`/flow-templates/:id` | 流程模板管理/编辑 |
| `/graph` | 全部图谱（全屏，无文档顶栏） |
| `/settings` | 设置 |

## 3. 模块与 UI 结构

- `workspace`：应用壳、侧栏宽度拖拽/折叠、侧栏快捷菜单（流程模板管理、打开文件夹、新建目录/流程/文档、批量删除、全部图谱）、首次空 Vault 新手引导（遮罩高亮 + 非目标区域拦截 + 下一步/上一步，完成状态存于 `local-notes:onboarding:v1`）。未确认工作区的初始空状态下侧栏只保留“功能模块”（流程模板管理、打开文件夹）与设置，搜索禁用、不显示“更多”菜单；确认工作区后解锁全部功能。
- `tree`：Vault 文件树 + 引用组树、拖拽移动、内联重命名、删除、键盘 ARIA 树、组权限菜单；仅展示 Markdown（`.md`/`.markdown`）与 `.flow.json` 文件并隐藏后缀；空状态提供“新建文档”与“指定工作区”（系统资源管理器选择目录并立即切换默认工作区）；侧栏顶部“更多”popover 菜单包含批量删除（多选 + 侧栏快捷区垃圾桶图标，父子级勾选联动/半选状态，选中目录时递归删除整个目录）与全部图谱。新建目录弹窗会根据目标目录已有子项自动预填下一个可用名称（如 `新文件夹 (2)`），后端也会对同名目录自动递增兜底。外部文件变化按变更路径请求父目录做增量合并（新增目录等情况回退全量刷新）；批量模式半选状态在 store 中预计算，每行只订阅单个状态值；大树行使用 `content-visibility: auto`。
- `search`：`Ctrl/Cmd+K` 命令面板与最近文档。
- `document`：文档加载/自动保存/冲突处理、源码/文档/图谱视图；标题即文件名（无独立标题字段），顶栏“修改文件名”与“重命名”都修改文件名；重命名/删除、附件弹窗、右侧大纲；顶栏不提供下载。
- `editor`：BlockSuite 容器（懒加载 `@local-notes/editor`）、只读模式、图片上传、引用卡片。
- `doc-preview`：文档卡片 Hover/点击预览。
- `graph`：force-graph 局部/全局图谱；`GlobalGraphPageContainer` 对应 `/graph` 全屏全局图谱。支持力导向/分组/径向布局（径向环容量按周长动态计算）、标签视口裁剪/宽度缓存/网格避让、rAF 节流 hover 卡片（独立 `memo` 组件，避免指针移动重渲染画布工具栏）、详情面板邻接列表默认只渲染前 60 条；本地图谱不请求 `/tags` 与 `/tree`。
- `activity`：Flow 画布与 Flow 页面（详见 [flow.md](flow.md)）；Flow 顶栏与文档顶栏一致，提供“修改文件名”和“更多”菜单，不提供导出。
- `flow-templates`：模板列表与编辑器、新建 Flow 模板选择弹窗。
- `glossary`：术语抽屉与术语引用 popover。
- `folder-import`：打开文件夹弹窗、拷贝进度、引用组 store/API、`StartEllipsis`（详见 [folder-import.md](folder-import.md)）。
- `dashboard`：未绑定工作区时显示绑定页（指定工作区 / 使用默认工作区 → 展示路径并调用 `/api/workspace/inspect` 检查目录内容：空目录/已有文档给出可用提示，其他文件给出保留但不展示、不索引、不编辑的警告 → 确认按钮，弹窗标题“绑定工作区”、按钮“确认绑定”并在弹窗中重复其他文件提示）；绑定后不再显示选择工作区，工作区为空时 `/doc` 显示“切换工作区 / 新建目录 / 新建文档 / 新建流程”，非空时显示统计工作台；绑定后本地记录 `local-notes:workspace-ready:v1`；只要工作区文档目录为空，`/doc` 显示工作区空状态（可切换工作区、新建目录/文档/流程），创建内容后切换为统计、最近文档、标签工作台。侧栏在文档目录为空时仍只保留“功能模块”与设置，有目录/文档后解锁。
- `settings`：主题切换（8 套内置主题 + 自定义 CSS 主题）、自动保存设置、打开新手引导预览按钮（触发后不改变首次引导完成标记）。
- `feedback`：全局通知与确认弹层。
- `realtime`：原生 WebSocket 连接、25 秒 ping、断线指数退避重连。

## 4. 文档与 BlockSuite 编辑器

### 视图与加载

- 文档视图：`source`（源码 textarea）、`document`（BlockSuite）、`graph`（局部图谱）。Flow 已完全独立，不再作为文档视图。
- 文档路径切换会合并快速连续点击（250ms 内延迟 140ms 加载，`loadToken` 防止过期响应覆盖）。
- `DocumentViewContainer` 同时处理 Vault 文档与 `/linked/:groupId/doc/*`；引用组权限来自 `useLinkedGroupsStore`，默认按 `readonly` 处理，组加载后更新。

### Markdown 往返

- 保留原始 frontmatter 文本与前导空行，不重新序列化 YAML。
- 移除 BlockSuite 合成的 `# title`。
- 本地引用节点导出为相对路径 `.md` 链接。
- 保留 frontmatter `note_id`；`withNoteId` 仅在后端创建文件时补充。
- 图片路径通过 `options.assetUrl` 注入：Vault 使用 `/api/assets?path=...`，引用组使用 `/api/linked-groups/:id/asset?path=...`。
- `exportCurrent()` 后同步更新 `lastExportedRef`，避免父级 `content` 回流触发编辑器重建打断输入。

### 自动保存与冲突

- `AutosaveController`：debounce 默认 1500ms、maxWait 8000ms、指数退避重试；可在设置中配置。
- 保存请求携带 `base_hash`；后端返回 409 `CONFLICT`（消息包含 `changed on disk`）时前端暂停自动保存并显示冲突提示，用户可选择重新加载或用当前内容覆盖。
- 静默保存后 WebSocket 会收到自己的 `file.changed`，必须用 `ignoreSelfSaveUntilRef`（2 秒窗口）忽略，避免误触发 `loadDoc` 重载。
- 切换文档/引用组前 flush 旧文档时，必须使用**已加载文档自身**的 group/readonly 上下文（`loadedIsLinkedRef`、`loadedGroupIdRef`、`loadedReadOnlyRef`），避免写入错误目标或因目标只读跳过保存。旧文档保存在后台进行，不阻塞目标文档渲染；失败或冲突通过 toast 提示。
- 编辑器导出的 Markdown 按文档版本做 single-flight 复用：800ms 预览导出完成后，版本未变时自动保存直接复用结果，避免重复全量序列化。
- 正文缓存（`docContentCache`）与图片缓存按条数、总字节上限和 TTL 清理，并用代际/键版本阻止失效后的在途请求回填旧内容；会话缓存保留 3 个、TTL 5 分钟。
- 文件树悬停/聚焦预取延迟 180ms、离开取消、并发上限 2，并跳过大于 2MB 的文件。
- 只读模式下不保存；源码与 BlockSuite 均阻止写入。

### 快捷键

- `Ctrl/Cmd+S`：保存当前文档。
- `Ctrl/Cmd+Z`：直接调用 `store.undo()`；不要依赖 BlockSuite `store.canUndo` 信号（存在更新不及时问题）。
- `Ctrl/Cmd+C`、`Ctrl/Cmd+V`：聚焦编辑器时交给原生/BlockSuite 剪贴板事件处理。
- `Delete`：有块选区时删除选中块；文本光标/文本选区保留原生删除行为。
- 外部输入框、弹窗、搜索面板、输入法组合期间不拦截快捷键。
- 只读 BlockSuite：`store.readonly = true`，同时拦截 `beforeinput`、`keydown`、`paste`、`drop`、`cut`、块选区删除与撤销，并隐藏拖拽手柄/工具栏。

## 5. 右侧文档目录（Outline）

组件：`apps/web/src/modules/document/components/DocumentOutline.tsx`

- 固定最多显示 18 个刻度，节距 26px，可视高度 `18 * 26 = 468px`。
- 目录容器宽度 66px，`right: clamp(12px, 1.5vw, 18px)`。
- H1/H2/H3 刻度宽度比例为 `1 / 2/3 / 1/3`；普通 `3.5rem`、hover `3.7rem`、高亮 `3.9rem`（按比例缩放）。
- 高亮刻度居中：滚动位置限制在有效范围，首尾区域保持 18 个刻度可见，高亮尽可能居中。
- 上下遮罩为三层渐变（外→内约 `0.30 → 0.52 → 0.76 → 1`），中间互不重叠；高亮处于顶部/底部遮挡区域时取消对应一侧遮罩。
- 滚轮交互：
  - 轻微滚动走一格，力度大时一次跨越更多刻度（依据能量与 delta 计算 steps）。
  - 滚轮提示音使用 Web Audio 合成轻量刻度声。
  - 不要恢复“定时器逐章节触发 `onSelect`”的旧逻辑，会和正文滚动争抢位置。
- 正文滚动同步：
  - 滚动监听约 40ms 节流 + 尾部更新，保证高亮跟随。
  - 程序化章节定位使用浏览器原生 `scrollIntoView({ behavior: 'smooth' })`，并在 `window` 捕获阶段监听用户输入立即取消；不要恢复自研 rAF 逐帧写 `scrollTop` 的动画循环，否则会和用户滚轮滚动互相拉扯造成页面上下跳动。
  - 正文滚动时若存在大纲锁定则解除锁定；点击大纲项期间保持锁定避免被回显覆盖。

## 6. 主题与设置

- 主题通过 `<html data-theme="...">` 切换；语义变量定义在 `tokens.css`，BlockSuite 通过 `packages/editor/src/blocksuite/theme.css` 继承 `--bg` 等 app token。
- 内置 8 套主题：`light`、`dark`、`light-yellow`、`light-green`、`light-pink`、`light-purple`、`light-blue`（默认）、`light-red`。
- 自定义主题：`.notes/themes/*.css`，由后端清洗后通过 `/api/themes/:id.css` 提供；`ThemeSwitcher` 使用色块卡片网格，`aria-pressed` 表示选中。
- 设置由 `settingsStore` 从 `/settings` 加载并同步 localStorage（`local-notes:theme` 等）；`preferences` 默认主题为 `light-blue`。
- 自动保存配置项：`autosave`、`autosave_debounce_ms`（最小 100ms）。

## 7. UI 设计语言

- Frosted Glass / `backdrop-filter`（弹层、顶栏、弹窗、菜单、通知、预览卡、画布工具栏等）。
- Soft layered shadow、内高光、Depth layering。
- Continuous corner（统一 radius token，大面板 + 小控件）。
- subtle accent color、hover subtle tint；按钮 hover 使用统一颜色/阴影/位移过渡，避免突然变色与缩放闪烁；菜单选中态使用加粗而非左侧竖条。
- Spring animation（`--ease-spring`）与统一 motion token。
- Subtle focus ring；Overlay scrollbar（透明轨道、圆角滑块、padding thumb）。
- Skeleton 加载态（工作台、文档、编辑器、文件树）；文档加载骨架屏统一使用 `packages/ui/src/organisms/DocumentSkeleton.tsx`，不要换回动态 Logo 作为加载页。
- 无障碍：skip link、侧栏 resizer 键盘调整、Modal 焦点陷阱与焦点恢复、树 `role="tree"/"treeitem"` 与方向键导航、图标按钮 aria-label。
- 提示统一使用 `Tooltip`（`packages/ui/src/atoms/Tooltip.tsx`，portal + 自动避让视口），不再在按钮上直接写原生 `title`；侧栏收起/展开共用 `SidebarToggleButton`。

## 8. 关键组件坑位

- **DropdownMenu**（`packages/ui/src/molecules/DropdownMenu.tsx`）：必须通过 `createPortal` 挂到 `document.body` 并使用 `position: fixed` 计算位置；否则在文件树 `.tree-row { overflow: hidden }` 中会被裁切，导致“更多菜单消失”。
- **命令面板样式**（`packages/ui/src/styles/organisms.css`）：不要覆盖或遗漏 palette 样式，否则快速搜索会失去居中布局。
- **Tooltip**：通过 `cloneElement` 复用子元素 ref 并挂到 `document.body`，不要改为局部 `absolute` 定位，否则会被滚动容器裁切。
- **Flow 格式错误**：`.flow.json` 解析或结构校验失败时后端返回中文错误，Flow 页面同时显示页面错误与 toast 提示，不进入画布、不覆盖原文件。
- 全局禁用浏览器右键菜单：`apps/web/src/app/App.tsx` 的 `contextmenu` 监听。
- Vite 配置包含自定义 BlockSuite 解析插件，不要随意移除 `apps/web/vite.config.ts` 中的相关逻辑。
- `postinstall` 运行 `scripts/patch-blocksuite-dist.mjs`，修补 BlockSuite dist 并做中文 UI 转译、ES2020 降级。
- 浏览器测试期间不要随意保存测试文档到 `vault/`；如必须测试编辑/快捷键，使用临时文件并在结束后清理，避免污染用户 Vault。
