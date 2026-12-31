export interface ShortcutEntry {
  label: string
  keys: string[]
}

export interface ShortcutGroup {
  title: string
  entries: ShortcutEntry[]
}

export const DOCUMENT_SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: '通用',
    entries: [
      { label: '快速搜索', keys: ['Ctrl/Cmd', 'K'] },
      { label: '保存当前文档', keys: ['Ctrl/Cmd', 'S'] },
      { label: '关闭弹窗 / 菜单', keys: ['Esc'] },
    ],
  },
  {
    title: '文档编辑',
    entries: [
      { label: '打开插入菜单', keys: ['/'] },
      { label: '插入关联文档', keys: ['@'] },
      { label: '新建段落 / 空块', keys: ['Enter'] },
      { label: '列表缩进', keys: ['Tab'] },
      { label: '取消列表缩进', keys: ['Shift', 'Tab'] },
      { label: '加粗', keys: ['Ctrl/Cmd', 'B'] },
      { label: '斜体', keys: ['Ctrl/Cmd', 'I'] },
      { label: '下划线', keys: ['Ctrl/Cmd', 'U'] },
      { label: '删除线', keys: ['Ctrl/Cmd', 'Shift', 'S'] },
      { label: '行内代码', keys: ['Ctrl/Cmd', 'E'] },
      { label: '撤销', keys: ['Ctrl/Cmd', 'Z'] },
      { label: '重做', keys: ['Ctrl/Cmd', 'Shift', 'Z'] },
      { label: '删除选中块', keys: ['Delete'] },
    ],
  },
  {
    title: '快速搜索',
    entries: [
      { label: '选择上一条 / 下一条', keys: ['↑ / ↓'] },
      { label: '打开选中项', keys: ['Enter'] },
      { label: '关闭快速搜索', keys: ['Esc'] },
    ],
  },
  {
    title: '文件树',
    entries: [
      { label: '打开当前项 / 展开或折叠目录', keys: ['Enter / Space'] },
      { label: '折叠 / 展开目录', keys: ['← / →'] },
      { label: '退出批量删除', keys: ['Esc'] },
    ],
  },
]

export const FLOW_SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: '通用',
    entries: [
      { label: '快速搜索', keys: ['Ctrl/Cmd', 'K'] },
      { label: '保存当前流程', keys: ['Ctrl/Cmd', 'S'] },
    ],
  },
  {
    title: '流程画布',
    entries: [
      { label: '撤销', keys: ['Ctrl/Cmd', 'Z'] },
      { label: '重做', keys: ['Ctrl/Cmd', 'Shift', 'Z'] },
      { label: '全选节点与连线', keys: ['Ctrl/Cmd', 'A'] },
      { label: '复制选中', keys: ['Ctrl/Cmd', 'C'] },
      { label: '剪切选中', keys: ['Ctrl/Cmd', 'X'] },
      { label: '粘贴', keys: ['Ctrl/Cmd', 'V'] },
      { label: '复制选中节点', keys: ['Ctrl/Cmd', 'D'] },
      { label: '删除选中节点或连线', keys: ['Backspace / Delete'] },
      { label: '取消当前操作 / 清除选中', keys: ['Esc'] },
      { label: '移动选中 1px', keys: ['方向键'] },
      { label: '移动选中 10px', keys: ['Shift', '方向键'] },
    ],
  },
  {
    title: '视图',
    entries: [
      { label: '放大', keys: ['Ctrl/Cmd', '+'] },
      { label: '缩小', keys: ['Ctrl/Cmd', '-'] },
      { label: '实际大小 100%', keys: ['Alt', '0'] },
      { label: '适配全部节点', keys: ['Alt', '1'] },
      { label: '适配选中节点', keys: ['Alt', '2'] },
    ],
  },
  {
    title: '快速搜索',
    entries: [
      { label: '选择上一条 / 下一条', keys: ['↑ / ↓'] },
      { label: '打开选中项', keys: ['Enter'] },
      { label: '关闭快速搜索', keys: ['Esc'] },
    ],
  },
]
