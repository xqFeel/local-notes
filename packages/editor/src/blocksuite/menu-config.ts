import { SlashMenuExtension } from '@blocksuite/affine-widget-slash-menu'

/**
 * Product menu configuration for BlockSuite 0.22.
 *
 * The slash menu is a merged config assembled from per-block extensions. The
 * extension exposes the live config object, so wrap `items` once per editor.
 */

const KEEP_NAMES = new Set([
  // Text
  '代码块',
  '引用',
  '行内公式',
  'Code Block',
  'Quote',
  'Inline equation',
  // Lists
  '无序列表',
  '有序列表',
  '待办列表',
  'Bulleted List',
  'Numbered List',
  'To-do List',
  // Page
  '新建文档',
  '关联文档',
  'New Doc',
  'Linked Doc',
  // Content & media
  '表格',
  '链接',
  '附件',
  '公式',
  'Table',
  'Link',
  'Attachment',
  'Equation',
  // Actions
  '删除',
  'Delete',
])

interface MenuItemLike {
  name?: string
  searchAlias?: string[]
  subMenu?: MenuItemLike[]
  [key: string]: unknown
}

const SEARCH_ALIASES: Record<string, string[]> = {
  // Text
  代码块: ['code', 'daima'],
  'Code Block': ['code', 'daima'],
  引用: ['quote', 'yinyong'],
  Quote: ['quote', 'yinyong'],
  行内公式: ['math', 'inline', 'latex', 'gongshi'],
  'Inline equation': ['math', 'inline', 'latex', 'gongshi'],
  // Lists
  无序列表: ['list', 'ul', 'bullet', 'unordered', 'wuxu'],
  'Bulleted List': ['list', 'ul', 'bullet', 'unordered', 'wuxu'],
  有序列表: ['list', 'ol', 'numbered', 'ordered', 'youxu'],
  'Numbered List': ['list', 'ol', 'numbered', 'ordered', 'youxu'],
  待办列表: ['todo', 'task', 'checkbox', 'list', 'daiban'],
  'To-do List': ['todo', 'task', 'checkbox', 'list', 'daiban'],
  // Page
  新建文档: ['new', 'create', 'xinjian'],
  'New Doc': ['new', 'create', 'xinjian'],
  关联文档: ['link', 'linked', 'guanlian'],
  'Linked Doc': ['link', 'linked', 'guanlian'],
  // Content & media
  表格: ['table', 'biaoge'],
  Table: ['table', 'biaoge'],
  链接: ['link', 'url', 'lianjie'],
  Link: ['link', 'url', 'lianjie'],
  附件: ['attachment', 'file', 'fujian'],
  Attachment: ['attachment', 'file', 'fujian'],
  公式: ['math', 'latex', 'formula', 'gongshi'],
  Equation: ['math', 'latex', 'formula', 'gongshi'],
  // Actions
  删除: ['delete', 'remove', 'shanchu'],
  Delete: ['delete', 'remove', 'shanchu'],
}

function withSearchAliases(item: MenuItemLike): MenuItemLike {
  const aliases = item.name ? SEARCH_ALIASES[item.name] : undefined
  if (!aliases?.length) return item
  const existing = Array.isArray(item.searchAlias) ? item.searchAlias : []
  return { ...item, searchAlias: Array.from(new Set([...existing, ...aliases])) }
}

function filterItems(items: MenuItemLike[]): MenuItemLike[] {
  const result: MenuItemLike[] = []
  for (const item of items) {
    if (item.subMenu) {
      const subMenu = filterItems(item.subMenu)
      if (subMenu.length) result.push(withSearchAliases({ ...item, subMenu }))
      continue
    }
    if (item.name && KEEP_NAMES.has(item.name)) result.push(withSearchAliases(item))
  }
  return result
}

interface StdLike {
  get: (id: unknown) => unknown
}

interface CommandChain {
  pipe: (...args: unknown[]) => CommandChain
  run: () => unknown
}

export function configureSlashMenu(std: unknown) {
  const extension = (std as StdLike).get(SlashMenuExtension) as {
    config: {
      items: MenuItemLike[] | ((ctx: unknown) => MenuItemLike[])
      [key: string]: unknown
    }
  }
  const original = extension.config.items
  extension.config.items = (ctx) => {
    const filtered = filterItems(typeof original === 'function' ? original(ctx) : original)
    return filtered
  }
}

import { updateBlockType } from '@blocksuite/affine-block-note'
import { insertTableBlockCommand } from '@blocksuite/affine-block-table'
import { textConversionConfigs } from '@blocksuite/affine-rich-text'
import { getSelectedModelsCommand } from '@blocksuite/affine-shared/commands'
import {
  ActionPlacement,
  ToolbarRegistryIdentifier,
} from '@blocksuite/affine-shared/services'

const MOVED_CONVERSIONS = new Set([
  'affine:list/bulleted',
  'affine:list/numbered',
  'affine:list/todo',
  'affine:code/',
  'affine:paragraph/quote',
])

function conversionKey(config: {
  flavour: string
  type?: string
}): string {
  return `${config.flavour}/${config.type ?? ''}`
}

export function configureToolbar(std: unknown) {
  const registry = (std as StdLike).get(ToolbarRegistryIdentifier) as {
    getModuleBy: (flavour: string) => {
      actions: Array<Record<string, unknown>>
      [key: string]: unknown
    } | null
  }
  const config = registry.getModuleBy('affine:note')
  if (!config) return

  const databaseTable = config.actions.findIndex(
    (action) => action.id === 'd.convert-to-database',
  )
  if (databaseTable >= 0) {
    const original = config.actions[databaseTable]
    config.actions.splice(databaseTable, 1, {
      ...original,
      id: 'custom:insert-table',
      tooltip: 'Create Table',
      run: ({
        std,
      }: {
        std: { command: { chain: () => CommandChain } }
      }) => {
        std.command
          .chain()
          .pipe(getSelectedModelsCommand)
          .pipe(insertTableBlockCommand, {
            place: 'after',
            removeEmptyLine: true,
          })
          .run()
      },
    })
  }

  const moved = textConversionConfigs.filter((item) =>
    MOVED_CONVERSIONS.has(conversionKey(item)),
  )
  if (!moved.length) return

  for (let index = textConversionConfigs.length - 1; index >= 0; index -= 1) {
    if (MOVED_CONVERSIONS.has(conversionKey(textConversionConfigs[index]))) {
      textConversionConfigs.splice(index, 1)
    }
  }

  const actions = moved.map((item) => ({
    id: `custom:${conversionKey(item)}`,
    placement: ActionPlacement.Normal,
    tooltip: item.name,
    icon: item.icon,
    run: ({ chain }: { chain: { pipe: (...args: unknown[]) => { run: () => void } } }) => {
      chain
        .pipe(updateBlockType, {
          flavour: item.flavour,
          ...(item.type ? { props: { type: item.type } } : {}),
        })
        .run()
    },
  }))

  const moreIndex = config.actions.findIndex(
    (action) => action.placement === ActionPlacement.More,
  )
  config.actions.splice(
    moreIndex < 0 ? config.actions.length : moreIndex,
    0,
    ...actions,
  )
}
