# 打开文件夹、引用组与拷贝任务

## 1. 入口与流程

左侧快速搜索行“功能模块”popover 提供“打开文件夹…”：

1. 调用 `POST /api/system/pick-folder` 打开系统原生目录选择器；不可用时仅提示“当前环境无法打开系统文件夹选择器”，不提供手动粘贴路径兜底。
2. 选中路径后立即打开确认弹窗，**不自动检查**；点击“检查文件夹”才调用 `POST /api/import/inspect`。
3. 处理方式：
   - **直接引用**：不复制文件，在左侧新增引用组；权限默认只读，可选只读 / 可编辑 / 全部权限。
   - **拷贝到库中**：固定目标 `vault/<原文件夹名>/...`（弹窗中可修改目标名）；必须先完成检查。
4. 选择文件夹后，Windows 命令行后端使用隐藏 PowerShell `FolderBrowserDialog`；Electron 桌面版使用 `dialog.showOpenDialog` 原生对话框。

## 2. 检查（inspect）

`POST /api/import/inspect` 返回：

- `path/name/exists`
- `totalFiles`、`markdownCount`、`flowCount`、`attachmentCount`、`attachmentBytes`、`totalBytes`
- `skipped`：忽略目录（`.git`、`node_modules`、`.notes` 及配置忽略目录）
- `referenceAnalysis`：`insideAttachments`、`outsideReferences`、`missingReferences`（含 `outsideCount`/`missingCount` 总数）
- `warnings`：外部引用、缺失引用、文件数 >2000 或总大小 >10MB 的耗时提示
- `copyBlocked`：总大小 >50MB 时为 `{ reason: "size_limit", message: "..." }`

引用分析规则：

- 解析 Markdown 行内链接/图片、引用式链接定义、HTML `src`/`href`/`poster` 中的本地非 Markdown 引用。
- 远程 URL（`http/https/data/mailto/tel` 等）忽略。
- 目标在所选文件夹内且存在 → `insideAttachments`；不存在 → `missingReferences`；符号链接文件不会在拷贝时复制，也归入缺失警告。
- 目标在所选文件夹外 → `outsideReferences`（不自动复制、不自动改写链接）。

## 3. 拷贝到库中

- **上限**：文件夹总大小大于 50MB 不支持拷贝到库中；前端禁用确认并展示原因，后端 `POST /api/import/copy/start` 同样返回 400 `SIZE_LIMIT_EXCEEDED`。直接引用不受此限制。
- **目标冲突**：`vault/<targetName>` 已存在时返回 409 `TARGET_EXISTS`，绝不覆盖；弹窗可修改目标名称后重试。
- **来源限制**：来源不能位于 Vault 内，也不能包含 Vault；符号链接目录/文件跳过。
- **拷贝流程**：
  1. 写入 `vault/.notes/import-tmp/<taskId>/`。
  2. 逐文件复制并更新进度（512KB 分块、可取消）。
  3. 处理重复 `note_id`：检测与 Vault 现有文档以及副本之间的冲突，使用 YAML 往返写入新的 UUID `note_id`（兼容带引号 key、flow mapping、BOM、带空格分隔符等格式）。
  4. 原子 rename 到 `vault/<targetName>`。
  5. 索引新增 Markdown 并广播变化，前端刷新文件树。
  6. 取消/失败清理临时目录，不污染 Vault。
- 外部/缺失附件引用：弹窗强警告 + 额外确认后方可继续；首版不自动复制外部附件、不改写链接。
- 任务接口：
  - `POST /api/import/copy/start` `{path, target_name}` → `{taskId}`
  - `GET /api/import/copy/status/:taskId` → `state/totalFiles/copiedFiles/totalBytes/copiedBytes/currentPath/error/percent/...`
  - `POST /api/import/copy/:taskId/cancel`
  - 状态：`pending | copying | finalizing | indexing | done | failed | cancelled`；进入 `finalizing/indexing` 后取消返回 409 `CANCEL_TOO_LATE`。

## 4. 引用组

### 存储

`vault/.notes/linked-groups.json`：

```json
{
  "version": 1,
  "groups": [
    {
      "id": "grp-xxxxxxxx",
      "path": "D:\\Projects\\我的资料",
      "permission": "readonly",
      "addedAt": "2026-12-18T00:00:00.000Z"
    }
  ]
}
```

- 同一路径重复添加返回已有组，不创建重复记录。
- 外部目录不进入 Vault 索引、搜索和图谱；不自动监听，组标题刷新 icon 手动重新读取。
- 路径不存在/不可读时保留组并提示，仍可复制路径、刷新、修改权限、移除组。

### 权限三态

| 操作 | readonly（默认） | edit | full |
|---|---|---|---|
| 展开目录、查看 Markdown/源码/文档/Flow | 允许 | 允许 | 允许 |
| 修改已有 Markdown 源码/文档视图/Flow 内容并保存 | 禁止 | 允许 | 允许 |
| 新建 Markdown / Flow / 目录 | 禁止 | 禁止 | 允许 |
| 上传新图片附件 | 禁止 | 禁止 | 允许 |
| 重命名 / 移动 / 删除文件或目录 | 禁止 | 禁止 | 允许 |
| 刷新组、移除引用组 | 允许 | 允许 | 允许 |

- 后端 `assertPermission(group, 'read' | 'edit-content' | 'full')` 强制校验，前端隐藏/禁用只是体验层。
- 修改权限需通过确认弹窗说明范围；移除组只删引用记录，不删除外部文件。

### 左侧组展示

- Vault 根内容保持平铺、不显示组标题；引用组显示组标题。
- 组标题从左到右：展开箭头、目录图标、`StartEllipsis` 路径（开头省略，自适应宽度）、权限标签、复制完整路径 icon、刷新 icon、更多菜单。
- `StartEllipsis`：Canvas 文本测量 + ResizeObserver + 请求动画帧合并 + 二分计算可容纳的末尾字符数，不使用 CSS 末尾省略或 `direction: rtl`。
- 复制 icon 使用 Clipboard API，成功短暂显示对勾并提示“已复制路径”，失败提示错误，不触发展开/收起。
- 刷新期间显示 loading，失败保留上次内容并提示。
- 组菜单：修改权限…、移除组；`full` 权限额外提供新建目录/新建流程/新建文档（空组也可创建）。
- 组内节点拖拽移动仅允许同一组内；根目录投放支持拖到组标题；跨组/Vault 拖拽被拒绝。
- 组内文件路由：`/linked/:groupId/doc/*`、`/linked/:groupId/flow/*`。

### 组内编辑与只读

- 只读 Markdown：`SourceEditor` 只读；BlockSuite 设置 `store.readonly = true` 并拦截输入事件，禁止写盘。
- 只读 Flow：画布 `readOnly`，隐藏 dock、禁用拖拽/连线/删除/编辑/resize。
- 编辑模式：允许修改已有 Markdown/Flow 内容并自动保存；禁止目录结构变更与上传附件。
- 全部授权：开放组内新建/重命名/移动/删除/上传附件与导出派生 Markdown。
- 组内图片通过 `/api/linked-groups/:id/asset?path=...` 读取；`edit` 模式禁止上传新附件。
- 切换文档/Flow 时按原文档所属 group/readonly 上下文 flush，避免写错目标。
- 路径安全：所有组级接口通过 `groupId + 相对路径` 解析并校验位于组根目录内，拒绝 `..` 与符号链接逃逸；`assets` 目录若通过符号链接指向组外，上传与清理均被拒绝。

## 5. 前端模块

- `apps/web/src/modules/folder-import/`：API、`linkedGroupsStore`、`FolderImportDialog`、`CopyProgressDialog`、`StartEllipsis`、`folder-import.css`。
- `apps/web/src/modules/tree/`：`LinkedGroupSectionContainer`、`LinkedGroupView`、`PermissionDialog`、`TreeNodeContainer`（按权限禁用写操作与拖拽）。
- 打开文件夹弹窗状态：`mode`（reference/copy）、`permission`、`inspectState`（idle/loading/done/error）、`inspectResult`、`targetName`、`task` 进度轮询与取消。
- 拷贝完成后派发 `APP_EVENT.treeRefresh` 并提示结果；轮询遇到任务不存在或连续失败会转为失败态，避免弹窗卡死。
