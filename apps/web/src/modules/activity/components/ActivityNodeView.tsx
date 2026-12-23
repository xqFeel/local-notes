import { Handle, Position } from '@xyflow/react'
import { Tooltip } from '@local-notes/ui'
import clsx from 'clsx'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react'
import { nodeThemeById } from '../lib/nodeTheme'
import {
  activityNodeSize,
  defaultActivityShape,
  type ActivityNode,
  type ActivityShape,
} from '../store/activityStore'
import {
  ActivityNodeDescriptionPanel,
  type DescriptionAnchor,
} from './ActivityNodeDescriptionPanel'

export interface ActivityNodeViewProps {
  data: ActivityNode
  selected?: boolean
  readOnly?: boolean
  onRename: (label: string) => void
  onChangeTabContent?: (tabId: string, content: string) => void
  onRemoveTab?: (tabId: string) => void
  resizer?: ReactNode
  termOpen?: boolean
  onToggleTerm?: (anchor: HTMLElement) => void
  termPopover?: ReactNode
}

/** Presentational activity node with handles, auxiliary description tabs and resize controls. */
export function ActivityNodeView({
  data,
  selected = false,
  readOnly = false,
  onRename,
  onChangeTabContent,
  onRemoveTab,
  resizer,
  termOpen = false,
  onToggleTerm,
  termPopover,
}: ActivityNodeViewProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const [openTabId, setOpenTabId] = useState<string | null>(null)
  const [descAnchor, setDescAnchor] = useState<DescriptionAnchor | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  const isDecision = data.kind === 'decision'
  const isTermNode = Boolean(data.termRef)
  const shape: ActivityShape = data.shape ?? defaultActivityShape(data.kind)
  const baseSize = activityNodeSize({ kind: data.kind, shape })
  const editable = !readOnly && !isTermNode
  const theme = nodeThemeById(data.theme)
  const tabs = useMemo(() => data.tabs ?? [], [data.tabs])
  const openTab = openTabId ? tabs.find((tab) => tab.id === openTabId) : undefined
  const nodeStyle = {
    ...(theme ? { '--node-tone': theme.color } : {}),
  } as CSSProperties
  const horizontalHandleStyle: CSSProperties = {
    left: `min(50%, ${baseSize.width / 2}px)`,
  }
  const verticalHandleStyle: CSSProperties = {
    top: `min(50%, ${baseSize.height / 2}px)`,
  }

  useEffect(() => {
    if (!editing) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [editing])

  useEffect(() => {
    if (openTabId && !tabs.some((tab) => tab.id === openTabId)) {
      setOpenTabId(null)
      setDescAnchor(null)
    }
  }, [openTabId, tabs])

  useEffect(() => {
    if (!openTabId) return
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (target instanceof Element) {
        if (target.closest('.node-desc-popover')) return
        if (
          target.closest(
            `.node-desc-tab[data-node-id="${data.id}"][data-tab-id="${openTabId}"]`,
          )
        ) {
          return
        }
      }
      setOpenTabId(null)
    }
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setOpenTabId(null)
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [openTabId, data.id])

  function startEditing() {
    if (editing || !editable) return
    setDraft(data.label)
    setEditing(true)
  }

  function commitEditing() {
    if (!editing) return
    const value = draft.trim()
    if (value && value !== data.label) onRename(value)
    setEditing(false)
  }

  function cancelEditing() {
    setEditing(false)
    setDraft(data.label)
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    event.stopPropagation()
    if (event.key === 'Enter') {
      event.preventDefault()
      commitEditing()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      cancelEditing()
    }
  }

  function toggleTab(tabId: string, button: HTMLElement) {
    if (openTabId === tabId) {
      setOpenTabId(null)
      return
    }
    const rect = button.getBoundingClientRect()
    setDescAnchor({ left: rect.left, top: rect.top, bottom: rect.bottom })
    setOpenTabId(tabId)
  }

  function stopPointer(event: { stopPropagation: () => void }) {
    event.stopPropagation()
  }

  return (
    <div
      ref={rootRef}
      className={clsx('activity-node', `shape-${shape}`, selected && 'selected')}
      data-theme={theme?.id}
      style={nodeStyle}
      onDoubleClick={(event) => {
        event.stopPropagation()
        startEditing()
      }}
    >
      {resizer}
      <Handle
        id="connect-top"
        type="source"
        position={Position.Top}
        className="connect-handle"
        style={horizontalHandleStyle}
      />
      <Handle
        id="connect-right"
        type="source"
        position={Position.Right}
        className="connect-handle"
        style={verticalHandleStyle}
      />
      <Handle
        id="connect-bottom"
        type="source"
        position={Position.Bottom}
        className="connect-handle"
        style={horizontalHandleStyle}
      />
      <Handle
        id="connect-left"
        type="source"
        position={Position.Left}
        className="connect-handle"
        style={verticalHandleStyle}
      />

      <div className={clsx('node-card', data.kind, `shape-${shape}`)}>
        <div className="node-body">
          {editing ? (
            <input
              ref={inputRef}
              className="node-edit-input nodrag"
              value={draft}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onKeyDown}
              onBlur={commitEditing}
            />
          ) : (
            <div
              className="node-label"
              title={isTermNode ? '来自术语库，不可编辑' : readOnly ? data.label : '双击编辑名称'}
            >
              {data.label}
            </div>
          )}
        </div>
      </div>

      {tabs.length ? (
        <div
          className="node-desc-tabs nodrag"
          onPointerDown={stopPointer}
          onClick={stopPointer}
          onDoubleClick={stopPointer}
        >
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={clsx('node-desc-tab', openTabId === tab.id && 'active')}
              data-node-id={data.id}
              data-tab-id={tab.id}
              title={tab.title}
              onClick={(event) => {
                event.stopPropagation()
                toggleTab(tab.id, event.currentTarget)
              }}
            >
              {tab.title}
            </button>
          ))}
        </div>
      ) : null}

      {isTermNode && !isDecision && onToggleTerm ? (
        <Tooltip content="查看术语说明与分支">
          <button
            type="button"
            className="term-ref-toggle nodrag"
            data-term-node={data.id}
            aria-expanded={termOpen}
            aria-label="查看术语说明"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation()
              onToggleTerm(event.currentTarget)
            }}
          >
            术语
          </button>
        </Tooltip>
      ) : null}

      {termPopover}

      {openTab && descAnchor ? (
        <ActivityNodeDescriptionPanel
          anchor={descAnchor}
          title={openTab.title}
          value={openTab.content}
          readOnly={!editable}
          onChange={(content) => onChangeTabContent?.(openTab.id, content)}
          onRemove={
            editable && onRemoveTab
              ? () => {
                  onRemoveTab(openTab.id)
                  setOpenTabId(null)
                }
              : undefined
          }
          onClose={() => setOpenTabId(null)}
        />
      ) : null}

      {shape === 'diamond' && selected ? (
        <svg
          className="diamond-outline"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <polygon points="50,0 100,50 50,100 0,50" />
        </svg>
      ) : null}
    </div>
  )
}
