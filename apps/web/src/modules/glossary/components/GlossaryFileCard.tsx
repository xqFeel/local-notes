import { CloseIcon, Tooltip } from '@local-notes/ui'
import clsx from 'clsx'
import { useState } from 'react'
import { GlossaryTermCard } from './GlossaryTermCard'
import type { GlossaryFileView } from '../store/glossaryStore'

export interface GlossaryFileCardProps {
  file: GlossaryFileView
  onRemove: () => void
}

/** Presentational collapsible glossary file card. */
export function GlossaryFileCard({ file, onRemove }: GlossaryFileCardProps) {
  const [open, setOpen] = useState(true)
  const count = file.groups.reduce((total, group) => total + group.terms.length, 0)

  return (
    <article className="file-card">
      <header className="file-head">
        <Tooltip content={file.path}>
          <button
            type="button"
            className="file-toggle"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            <svg
              className={clsx('file-chevron', open && 'open')}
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
            <span className="file-name">{file.name}</span>
            <span className="file-count">
              {count}
            </span>
          </button>
        </Tooltip>
        <Tooltip content="移除文件">
          <button
            type="button"
            className="file-remove"
            aria-label="移除文件"
            onClick={(event) => {
              event.stopPropagation()
              onRemove()
            }}
          >
            <CloseIcon />
          </button>
        </Tooltip>
      </header>

      {open ? (
        <div className="file-body">
          {file.groups.map((group) => (
            <div key={group.type} className="type-group">
              <div className="type-name">{group.type}</div>
              <ul className="term-list">
                {group.terms.map((term) => (
                  <GlossaryTermCard key={term.key} term={term} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      ) : null}
    </article>
  )
}
