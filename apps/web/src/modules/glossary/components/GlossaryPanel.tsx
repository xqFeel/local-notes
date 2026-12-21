import { DND_MIME } from '@local-notes/shared'
import { Tooltip } from '@local-notes/ui'
import clsx from 'clsx'
import { useMemo, useRef, useState } from 'react'
import type { DragEvent } from 'react'
import { GlossaryFileCard } from './GlossaryFileCard'
import type { GlossaryFileView } from '../store/glossaryStore'

export interface GlossaryPanelProps {
  files: GlossaryFileView[]
  hint: string
  onRemove: (path: string) => void
  onDocDrop: (path: string) => void
}

/** Presentational term directory panel with folder/file collapse and doc drop. */
export function GlossaryPanel({ files, hint, onRemove, onDocDrop }: GlossaryPanelProps) {
  const [dragging, setDragging] = useState(false)
  const [collapsedDirs, setCollapsedDirs] = useState<Set<string>>(() => new Set())
  const dragDepthRef = useRef(0)

  const directories = useMemo(() => {
    const groups = new Map<string, GlossaryFileView[]>()
    for (const file of files) {
      const slash = file.path.lastIndexOf('/')
      const dir = slash >= 0 ? file.path.slice(0, slash) : ''
      const list = groups.get(dir) ?? []
      list.push(file)
      groups.set(dir, list)
    }
    return [...groups.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([path, dirFiles]) => ({
        path,
        name: path ? (path.split('/').pop() ?? path) : '根目录',
        files: dirFiles.slice().sort((left, right) => left.name.localeCompare(right.name)),
      }))
  }, [files])

  function isDirOpen(path: string) {
    return !collapsedDirs.has(path)
  }

  function toggleDir(path: string) {
    setCollapsedDirs((current) => {
      const next = new Set(current)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })
  }

  function hasDocDrag(event: DragEvent<HTMLElement>): boolean {
    return (event.dataTransfer?.types ?? []).includes(DND_MIME.doc)
  }

  function onDragEnter(event: DragEvent<HTMLElement>) {
    if (!hasDocDrag(event)) return
    dragDepthRef.current += 1
    setDragging(true)
  }

  function onDragOver(event: DragEvent<HTMLElement>) {
    if (!hasDocDrag(event)) return
    event.preventDefault()
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  }

  function onDragLeave(event: DragEvent<HTMLElement>) {
    if (!hasDocDrag(event)) return
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
    if (dragDepthRef.current === 0) setDragging(false)
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    if (!hasDocDrag(event)) return
    event.preventDefault()
    dragDepthRef.current = 0
    setDragging(false)
    const raw = event.dataTransfer?.getData(DND_MIME.doc)
    if (!raw) return
    try {
      const data = JSON.parse(raw) as { path?: unknown }
      if (typeof data.path === 'string' && data.path) onDocDrop(data.path)
    } catch {
      // Ignore payloads that are not ours.
    }
  }

  return (
    <aside
      className={clsx('source-panel', dragging && 'dragging')}
      onDragEnter={onDragEnter}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <header className="panel-head">
        <h2>术语库</h2>
        <span>{hint}</span>
      </header>

      {!files.length ? (
        <div className="panel-empty">
          把左侧目录中的术语 Markdown 拖到这里，按 `##` 拆成术语卡片。
        </div>
      ) : (
        <div className="file-list">
          {directories.map((dir) => (
            <div key={dir.path} className="dir-group">
              <Tooltip content={`${dir.path || '根目录'} · ${dir.files.length} 个文件`}>
                <button
                  type="button"
                  className="dir-head"
                  aria-expanded={isDirOpen(dir.path)}
                  onClick={() => toggleDir(dir.path)}
                >
                <svg
                  className={clsx('chevron', isDirOpen(dir.path) && 'open')}
                  viewBox="0 0 16 16"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="m5 6 3 3 3-3"
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                  <span className="dir-name">{dir.name}</span>
                  <span className="dir-count">{dir.files.length}</span>
                </button>
              </Tooltip>
              {isDirOpen(dir.path) ? (
                <div className="dir-files">
                  {dir.files.map((file) => (
                    <GlossaryFileCard
                      key={file.path}
                      file={file}
                      onRemove={() => onRemove(file.path)}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </aside>
  )
}
