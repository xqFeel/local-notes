import clsx from 'clsx'
import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { KeyboardEvent } from 'react'

export interface PaletteCommand {
  id: string
  label: string
  hint?: string
  group: string
  keywords?: string[]
  perform: () => void
}

export interface CommandPaletteLabels {
  placeholder: string
  empty: string
  emptyHint: string
  loading: string
  recent: string
  all: string
  open: string
  run: string
  move: string
  back: string
  toggle: string
  clear: string
  scope: string
  noSelection: string
  results: string
  resultsOne: string
  forget: string
  pinned: string
}

export interface CommandPaletteDialogProps {
  open: boolean
  query: string
  onQueryChange: (value: string) => void
  onClose: () => void
  commands?: PaletteCommand[]
  results?: PaletteCommand[]
  searching?: boolean
  maxResults?: number
  groupOrder?: string[]
  labels?: Partial<CommandPaletteLabels>
}

const DEFAULT_LABELS: CommandPaletteLabels = {
  placeholder: '搜索文档，或选择最近文档…',
  empty: '没有匹配结果',
  emptyHint: '试试其他关键词',
  loading: '搜索中…',
  recent: '最近文档',
  all: '全部',
  open: '打开',
  run: '打开',
  move: '移动',
  back: '返回',
  toggle: '打开 / 关闭',
  clear: '清除',
  scope: '范围',
  noSelection: '没有结果',
  results: '{count} 个结果',
  resultsOne: '1 个结果',
  forget: '从最近中移除',
  pinned: '已固定',
}

type Group = { name: string; items: PaletteCommand[] }

/** Presentational command palette (organism): keyboard navigation and grouping. */
export function CommandPaletteDialog({
  open,
  query,
  onQueryChange,
  onClose,
  commands = [],
  results = [],
  searching = false,
  maxResults = 10,
  groupOrder = ['最近文档', '搜索结果'],
  labels: labelsProp,
}: CommandPaletteDialogProps) {
  const labels = { ...DEFAULT_LABELS, ...labelsProp }
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const listId = useId()

  const groups = useMemo<Group[]>(() => {
    const all = [...commands, ...results].slice(0, maxResults)
    const grouped = new Map<string, PaletteCommand[]>()
    for (const item of all) {
      const bucket = grouped.get(item.group) ?? []
      bucket.push(item)
      grouped.set(item.group, bucket)
    }
    const order = [...groupOrder]
    for (const name of grouped.keys()) {
      if (!order.includes(name)) order.push(name)
    }
    return order
      .filter((name) => grouped.has(name))
      .map((name) => ({ name, items: grouped.get(name) ?? [] }))
  }, [commands, results, maxResults, groupOrder])

  const flat = useMemo(() => groups.flatMap((group) => group.items), [groups])
  const trimmed = query.trim()

  useEffect(() => {
    if (!open) return
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.select()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [open])

  useEffect(() => {
    setActiveIndex(0)
  }, [query])

  useEffect(() => {
    setActiveIndex((index) => Math.min(index, Math.max(0, flat.length - 1)))
  }, [flat.length])

  useEffect(() => {
    if (!open) return
    const active = listRef.current?.querySelector<HTMLElement>('[data-active="true"]')
    active?.scrollIntoView({ block: 'nearest' })
  }, [activeIndex, open, flat.length])

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (flat.length) setActiveIndex((index) => (index + 1) % flat.length)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (flat.length) setActiveIndex((index) => (index - 1 + flat.length) % flat.length)
      return
    }
    if (event.key === 'Enter') {
      event.preventDefault()
      const active = flat[activeIndex]
      if (active) {
        onClose()
        active.perform()
      }
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    }
  }

  if (!open) return null

  const showEmpty = !searching && flat.length === 0

  return createPortal(
    <div
      className="ui-command-overlay"
      onPointerDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="ui-command-panel" role="dialog" aria-modal="true" aria-label="命令面板">
        <div className="ui-command-search">
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => onQueryChange(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={labels.placeholder}
            role="combobox"
            aria-expanded="true"
            aria-controls={listId}
            aria-autocomplete="list"
            spellCheck={false}
          />
          <span className="ui-command-count">
            {searching
              ? labels.loading
              : flat.length === 1
                ? labels.resultsOne
                : labels.results.replace('{count}', String(flat.length))}
          </span>
        </div>

        <div ref={listRef} id={listId} className="ui-command-list" role="listbox">
          {searching && flat.length === 0 ? (
            <div className="ui-command-state">{labels.loading}</div>
          ) : null}
          {showEmpty ? (
            <div className="ui-command-state">
              <strong>{labels.empty}</strong>
              <span>{labels.emptyHint}</span>
            </div>
          ) : null}
          {groups.map((group) => (
            <div key={group.name} className="ui-command-group">
              <div className="ui-command-group-title">{group.name}</div>
              <div className="ui-command-group-items">
                {group.items.map((item) => {
                  const index = flat.indexOf(item)
                  const active = index === activeIndex
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      data-active={active}
                      className={clsx('ui-command-item', active && 'active')}
                      onPointerEnter={() => setActiveIndex(index)}
                      onClick={() => {
                        onClose()
                        item.perform()
                      }}
                    >
                      <span className="ui-command-item-label">{item.label}</span>
                      {item.hint ? (
                        <span className="ui-command-item-hint">{item.hint}</span>
                      ) : null}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="ui-command-footer">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> {labels.move}
          </span>
          <span>
            <kbd>↵</kbd> {labels.open}
          </span>
          <span>
            <kbd>esc</kbd> {labels.back}
          </span>
          {trimmed ? (
            <span>
              <kbd>⌘K</kbd> {labels.toggle}
            </span>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  )
}
