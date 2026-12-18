import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, ReactNode } from 'react'

export interface FrameNodeViewProps {
  title: string
  resizer?: ReactNode
  readOnly?: boolean
  onRename: (title: string) => void
}

/** Presentational frame body with an editable title outside the top-left corner. */
export function FrameNodeView({ title, resizer, readOnly = false, onRename }: FrameNodeViewProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(title)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!editing) return
    inputRef.current?.focus()
    inputRef.current?.select()
  }, [editing])

  function startEditing() {
    if (editing || readOnly) return
    setDraft(title)
    setEditing(true)
  }

  function commitEditing() {
    if (!editing) return
    const next = draft.trim()
    if (next && next !== title) onRename(next)
    setEditing(false)
  }

  function cancelEditing() {
    setEditing(false)
    setDraft(title)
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
    <div className="frame-node">
      <span className="frame-border-hit nodrag top" aria-hidden="true" />
      <span className="frame-border-hit nodrag right" aria-hidden="true" />
      <span className="frame-border-hit nodrag bottom" aria-hidden="true" />
      <span className="frame-border-hit nodrag left" aria-hidden="true" />
      {resizer}
      <div className="frame-handle nodrag" onDoubleClick={startEditing}>
        {editing ? (
          <input
            ref={inputRef}
            className="frame-title-input nodrag"
            value={draft}
            spellCheck={false}
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            onBlur={commitEditing}
          />
        ) : (
          <span className="frame-title" title={readOnly ? title : '双击编辑名称'}>
            {title}
          </span>
        )}
      </div>
    </div>
  )
}
