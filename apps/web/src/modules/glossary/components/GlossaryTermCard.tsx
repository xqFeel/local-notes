import { DND_MIME } from '@custom-notes/shared'
import type { DragEvent } from 'react'
import type { GlossaryFileTerm } from '../store/glossaryStore'

export interface GlossaryTermCardProps {
  term: GlossaryFileTerm
}

/** Presentational draggable glossary term chip. */
export function GlossaryTermCard({ term }: GlossaryTermCardProps) {
  function onDragStart(event: DragEvent<HTMLLIElement>) {
    if (!event.dataTransfer) return
    event.dataTransfer.effectAllowed = 'copy'
    event.dataTransfer.setData(
      DND_MIME.term,
      JSON.stringify({
        sourcePath: term.sourcePath,
        term: term.term,
        type: term.type,
      }),
    )
    event.dataTransfer.setData('text/plain', term.term)
  }

  return (
    <li className="term-card" draggable onDragStart={onDragStart}>
      {term.term}
    </li>
  )
}
