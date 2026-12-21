import { Handle, Position } from '@xyflow/react'
import { Tooltip } from '@local-notes/ui'
import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'
import {
  activityNodeSize,
  defaultActivityShape,
  type ActivityDetails,
  type ActivityNode,
  type ActivityShape,
} from '../store/activityStore'

export interface ActivityNodeViewProps {
  data: ActivityNode
  selected?: boolean
  readOnly?: boolean
  onRename: (label: string) => void
  termOpen?: boolean
  onToggleTerm?: (anchor: HTMLElement) => void
  termPopover?: ReactNode
}

const DETAIL_ROWS: Array<{
  key: keyof ActivityDetails
  label: string
  format: (value: ActivityDetails) => string
}> = [
  { key: 'layout', label: '布局', format: (d) => (d.layout ?? []).join('、') },
  {
    key: 'colorTokens',
    label: '颜色',
    format: (d) =>
      Object.entries(d.colorTokens ?? {})
        .map(([key, value]) => `${key}: ${value}`)
        .join('；'),
  },
  { key: 'breakpoints', label: '断点', format: (d) => (d.breakpoints ?? []).join('；') },
  { key: 'states', label: '状态', format: (d) => (d.states ?? []).join('、') },
  { key: 'contrast', label: '对比度', format: (d) => d.contrast ?? '' },
  { key: 'inputs', label: '输入', format: (d) => d.inputs ?? '' },
  { key: 'outputs', label: '输出', format: (d) => d.outputs ?? '' },
  { key: 'errors', label: '错误', format: (d) => (d.errors ?? []).join('、') },
  { key: 'data', label: '数据', format: (d) => (d.data ?? []).join('；') },
  { key: 'dependsOn', label: '依赖', format: (d) => (d.dependsOn ?? []).join('、') },
  { key: 'acceptance', label: '验收', format: (d) => (d.acceptance ?? []).join('；') },
  { key: 'terms', label: '术语', format: (d) => (d.terms ?? []).join('、') },
]

/** Presentational activity node with handles, inline label editing and details. */
export function ActivityNodeView({
  data,
  selected = false,
  readOnly = false,
  onRename,
  termOpen = false,
  onToggleTerm,
  termPopover,
}: ActivityNodeViewProps) {
  const [expanded, setExpanded] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  const isDecision = data.kind === 'decision'
  const shape: ActivityShape = data.shape ?? defaultActivityShape(data.kind)
  const size = activityNodeSize({ kind: data.kind, shape })
  const hasDetails = Boolean(data.details && Object.keys(data.details).length)

  useEffect(() => {
    if (!editing) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [editing])

  function startEditing() {
    if (editing || readOnly) return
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

  return (
    <div
      className={clsx(
        'activity-node',
        `shape-${shape}`,
        expanded && 'expanded',
        selected && 'selected',
      )}
      style={{ width: `${size.width}px`, height: `${size.height}px` }}
      onWheel={(event) => {
        if (expanded) event.stopPropagation()
      }}
      onDoubleClick={(event) => {
        event.stopPropagation()
        if (!readOnly) startEditing()
      }}
    >
      <Handle id="connect-top" type="source" position={Position.Top} className="connect-handle" />
      <Handle id="connect-right" type="source" position={Position.Right} className="connect-handle" />
      <Handle
        id="connect-bottom"
        type="source"
        position={Position.Bottom}
        className="connect-handle"
      />
      <Handle id="connect-left" type="source" position={Position.Left} className="connect-handle" />

      <div className={clsx('node-card', data.kind, `shape-${shape}`)}>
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
          <div className="node-label" title={data.label}>
            {data.label}
          </div>
        )}
        {hasDetails && !isDecision ? (
          <Tooltip content={expanded ? '收起详情' : '展开详情'}>
            <button
              type="button"
              className={clsx('detail-toggle', 'nodrag', expanded && 'open')}
              aria-label={expanded ? '收起详情' : '展开详情'}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation()
                setExpanded((value) => !value)
              }}
            >
              {expanded ? '−' : '+'}
            </button>
          </Tooltip>
        ) : null}
      </div>

      {data.termRef && onToggleTerm ? (
        <Tooltip content="查看术语说明和示例">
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
            术
          </button>
        </Tooltip>
      ) : null}

      {termPopover}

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

      {expanded && data.details ? (
        <div className="node-details nowheel">
          {DETAIL_ROWS.map(({ key, label, format }) => {
            const value = format(data.details as ActivityDetails)
            if (!value) return null
            return (
              <div key={key} className="detail-row">
                <span className="detail-key">{label}</span>
                <span>{value}</span>
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}
