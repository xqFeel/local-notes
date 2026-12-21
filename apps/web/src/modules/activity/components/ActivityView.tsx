import { Tooltip } from '@local-notes/ui'
import clsx from 'clsx'
import type { ReactNode } from 'react'

export interface ActivityViewProps {
  sourceOpen: boolean
  onToggleSource: () => void
  canvas: ReactNode
  glossary: ReactNode
}

/** Presentational implementation-flow page: canvas plus a collapsible term drawer. */
export function ActivityView({
  sourceOpen,
  onToggleSource,
  canvas,
  glossary,
}: ActivityViewProps) {
  return (
    <section className="activity-view">
      {canvas}

      <aside id="activity-term-panel" className={clsx('term-drawer', sourceOpen && 'open')}>
        {glossary}
      </aside>

      <Tooltip content={sourceOpen ? '收起术语目录' : '展开术语目录'}>
        <button
          type="button"
          className={clsx('drawer-toggle', sourceOpen && 'open')}
          aria-expanded={sourceOpen}
          aria-controls="activity-term-panel"
          aria-label={sourceOpen ? '收起术语目录' : '展开术语目录'}
          onClick={onToggleSource}
        >
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
            <path
              d="M10 3.5 5.5 8l4.5 4.5"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </Tooltip>
    </section>
  )
}
