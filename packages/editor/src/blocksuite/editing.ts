import {
  copySelectedModelsCommand,
  deleteSelectedModelsCommand,
  draftSelectedModelsCommand,
  getSelectedModelsCommand,
} from '@blocksuite/affine-shared/commands'
import { BlockSelection } from '@blocksuite/std'

import type { DocumentSession } from './document'

export function undoDocumentSession(session: DocumentSession): void {
  session.store.undo()
}

export function hasBlockSelection(session: DocumentSession): boolean {
  return session.std.selection.value.some((selection) => selection.is(BlockSelection))
}

export function copyDocumentSelection(session: DocumentSession): boolean {
  const [ok] = session.std.command.chain()
    .with({ onCopy: () => undefined })
    .pipe(getSelectedModelsCommand, { types: ['block', 'text', 'image'] })
    .pipe(draftSelectedModelsCommand)
    .pipe(copySelectedModelsCommand)
    .run()
  return ok
}

export function deleteDocumentSelection(session: DocumentSession): boolean {
  const [ok] = session.std.command.chain()
    .pipe(getSelectedModelsCommand, { types: ['block', 'text', 'image'] })
    .pipe(deleteSelectedModelsCommand)
    .run()
  return ok
}
