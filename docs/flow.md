# 独立 Flow、流程模板与术语引用

## 1. 核心文件

- `apps/web/src/modules/activity/containers/FlowPageContainer.tsx`
- `apps/web/src/modules/activity/containers/ActivityCanvasContainer.tsx`
- `apps/web/src/modules/activity/store/activityStore.ts`
- `apps/web/src/modules/activity/api/flows.ts`
- `apps/web/src/modules/flow-templates/*`
- `apps/web/src/modules/glossary/*`
- 后端：`apps/server/src/vault/flows.ts`、`apps/server/src/services/flow-templates.ts`、`apps/server/src/api/flows.controller.ts`

## 2. 实体与存储

- Flow 是 Vault 内独立文件，后缀 `.flow.json`，可以创建到任意目录，与 Markdown 文档没有归属关系。
- 路由 `/flow/<路径>`；文件树仅展示 Markdown 与 `.flow.json`，Flow 节点隐藏 `.flow.json` 后缀并使用独立图标；Flow 顶栏与文档顶栏一致，提供“修改文件名”和“更多”操作。
- Flow JSON 字段：

```json
{
  "kind": "local-notes.flow",
  "schemaVersion": 1,
  "updatedAt": "ISO 时间",
  "sequence": 1,
  "frames": [],
  "nodes": [],
  "edges": []
}
```

- 视口不写入 `.flow.json`；浏览器以 `localStorage` 按 `local:<path>` / `linked:<groupId>:<path>` 记录缩放与平移（7 天内有效）。打开时若记录视口仍与当前内容相交则恢复上次视口，否则 `fitAll` 自适应全部节点（`padding: 0.14`、`maxZoom: 1.6`）；模板编辑不保存视口。
- 保存使用 1 秒 debounce，切换/卸载前按原文件所属作用域 flush，携带 `base_hash` 冲突检测。
- 兼容旧版 kind：后端 `validateFlow` 仍接受旧格式 `kind` 并在读取时规范化为 `local-notes.flow`；重新保存后写入新格式。

## 3. 流程模板

- 独立模块与独立页面：侧栏“流程模板管理”，路由 `/flow-templates`、`/flow-templates/:id`。
- 存储：`vault/.notes/flow-templates/*.flow-template.json`。
- 首次初始化写入“公共流程”模板（4 Frame / 10 节点 / 11 边），通过 `.initialized` 标记只写一次；旧 kind 模板读取时规范化。
- 模板编辑复用 Activity 画布，保存模板内容不影响已有 Flow。
- 新建 Flow 弹窗使用卡片选择模板：始终存在“空模板”且默认选中，其余卡片来自模板接口；创建后深拷贝模板内容，不保留模板依赖。
- 模板文件校验：`id` 需匹配 `[A-Za-z0-9_-]{1,64}`，`frames/nodes/edges` 必须为数组；名称不能为空且不超过 120 字符。

## 4. 术语引用

- 术语抽屉是临时会话列表，不自动按目录加载、不写入 Flow；将 Markdown 拖入抽屉可临时解析术语。
- 拖术语到画布创建节点时，节点保存：

```ts
termRef: { sourcePath: string; term: string; type?: string }
```

- 术语源 Markdown 的 `**说明**` / `示例：` 或 `**示例**` 由 `parseGlossaryMarkdown` 解析为 `description` / `example`。
- 引用节点显示“术”角标按钮，点击通过 `TermRefPopoverContainer` portal 到 body 的 fixed popover 展示说明与示例；不要放在 React Flow 节点内，否则会被画布缩放缩小。
- popover 按 `sourcePath + term + type` 实时读取解析，不复制说明内容到 Flow；不提供打开源文档入口。

## 5. 画布交互

- 默认模板 4 个 frame：页面进入、用户操作、请求结果、结果处理；10 个公共节点、11 条公共边。
- **Frame 标题**：固定在 frame 左上角外侧；双击内联编辑，Enter/失焦保存，Esc 取消；标题带 `nodrag`，不通过标题拖拽 frame。
- **Frame 边框**：`2px dotted`，颜色加深；边框有 10px 隐形点击热区，可点击边框选中 frame；未选中 frame 内部保持鼠标穿透，方便节点/边点击。
- **Frame 选中**：选中后边框 accent 高亮，整个 frame 非缩放区域可拖拽移动；四边和四角控制点保留缩放；边缩放线可视化缩短为居中 30px。
- **Frame 缩放**：`NodeResizer` 支持上下左右及四角；缩放控制点为小圆点，低缩放时保持固定屏幕大小，不再出现随缩放异常放大的巨型手柄；缩放时其他 frame 按尺寸/位置偏移并保持原间距。
- **Frame 最小间距**：`FRAME_GAP = 24`；拖动 frame 只约束当前 frame 到最近合法位置，不推动其它 frame；支持上下左右任意排列。
- **节点归属吸附**：拖动过程中实时磁吸：框内节点被拖到框边缘或框外 24px 内会夹回框内，超过 24px 才脱离；框外节点只有完全进入 Frame 才归属并夹到内容边距，压线或部分重叠时被推离到至少 8px 外，不会停在 Frame 线上。
- **Frame 对齐吸附**：拖动 frame 时与其它 frame 的左/中/右、上/中/下对齐线吸附并显示紫色参考线；拖拽结束按吸附位置落位。
- **缩放对齐吸附**：缩放节点或 Frame 时，移动边吸附到其他节点/Frame 的边或中线（阈值 6 屏幕像素），显示对齐参考线并在松手时落位；圆形/菱形节点保持比例，不参与吸附。
- **Frame 删除**：选中 frame 后 `Delete`/`Backspace` 删除；只删 frame，不删内部节点；子节点转成绝对坐标并清除 `parentId`；即使同时框选内部节点也保留内容。
- **Frame 创建工具**：底部 Frame 按钮不是拖拽源；点击后按钮高亮、画布十字、可框选任意区域创建 frame；创建后自动恢复小手并取消高亮；新 frame 最小 380×220，并受最小间距约束。
- **框选工具**：点击“框选”高亮并进入十字框选模式；完成框选后自动退出恢复小手；再次点击高亮按钮可取消。工具模式激活时 nodes/edges 禁用指针事件，确保任意区域可作为框选起点。
- **工具栏**：形状（矩形/圆形/菱形/圆角矩形）+ 一条 divider + Frame + 框选；形状拖入画布创建 action 节点。
- **术语抽屉**：默认隐藏，需要时点击左侧边缘按钮展开。
- **缩放条与小地图**：右下角缩放条提供适应、缩放到选中、缩小、百分比重置、放大和小地图开关；小地图默认关闭，开关状态保存在 `localStorage`，打开时显示节点与画框缩略图，支持拖动平移和滚轮缩放视口。
- **连线走向**：支持圆角折线、直角折线、贝塞尔曲线、直线和避障折线；避障折线使用 A* 在节点障碍间自动正交绕行并保持圆角，Mermaid 导出忽略走向字段。
- **连线标签**：标签可沿连线路径拖动定位，位置保存为可选的 `labelT`（0..1），长标签自动换行；Mermaid 导出忽略 `labelT`，双击连线仍打开弹层编辑标签文字。
- 节点支持四向连接点、Loose 连接、起点/终点平滑连线、对齐参考线、双击内联编辑、菱形 SVG 描边。
- **节点形状**：点击节点可在弹层中切换矩形/圆形/菱形/圆角矩形；圆形自动保持等宽高，术语引用节点不可切换。

## 6. 只读与引用组

- 引用组内 Flow 路由为 `/linked/:groupId/flow/*`。
- `readonly` 时画布进入只读模式：隐藏底部工具 dock，禁止拖拽、连线、删除、双击编辑、resize，隐藏连接点，不自动保存；Frame 标题/节点标签不可编辑。只读状态同时同步到 Activity Store，所有 Store 写操作在只读下直接拒绝，覆盖快捷键与内部命令调用。
- `edit` 允许修改已有 Flow 内容并保存到组级接口；`full` 额外允许新建/重命名/删除。
- Flow 切换/退出时保存必须使用已加载 Flow 自身的 group/readonly 上下文，避免写入错误组或因目标只读跳过保存。
