import { focusTextModel } from '@blocksuite/affine-rich-text'
import {
  copySelectedModelsCommand,
  deleteSelectedModelsCommand,
  draftSelectedModelsCommand,
  getSelectedModelsCommand,
} from '@blocksuite/affine-shared/commands'
import { BlockSelection, type BlockStdScope } from '@blocksuite/std'
import type { BlockModel } from '@blocksuite/store'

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

function isEmptyTextParagraph(model: BlockModel): boolean {
  if (model.flavour !== 'affine:paragraph') return false
  const props = model.props as { type?: string; text?: { length?: number } }
  const type = props.type
  if (type !== undefined && type !== 'text') return false
  return (props.text?.length ?? 0) === 0
}

/** Insert an empty text paragraph next to the given block and focus it. */
function insertEmptyParagraphNear(
  std: BlockStdScope,
  model: BlockModel,
  placement: 'before' | 'after',
): string | null {
  if (std.store.readonly) return null
  std.store.captureSync()
  const [id] = std.store.addSiblingBlocks(
    model,
    [{ flavour: 'affine:paragraph' } as never],
    placement,
  )
  if (!id) return null
  focusTextModel(std, id)
  return id
}

export function insertEmptyParagraphBefore(
  std: BlockStdScope,
  model: BlockModel,
): string | null {
  return insertEmptyParagraphNear(std, model, 'before')
}

export function insertEmptyParagraphAfter(
  std: BlockStdScope,
  model: BlockModel,
): string | null {
  return insertEmptyParagraphNear(std, model, 'after')
}

/** Append an empty paragraph at the end of the note and focus it. */
export function appendEmptyParagraph(std: BlockStdScope): string | null {
  const { store } = std
  if (store.readonly) return null
  const note = store.getBlocksByFlavour('affine:note').at(-1)?.model
  if (!note) return null
  const last = note.children.at(-1)
  if (last && isEmptyTextParagraph(last)) {
    focusTextModel(std, last.id)
    return last.id
  }
  store.captureSync()
  const id = store.addBlock('affine:paragraph', {}, note)
  focusTextModel(std, id)
  return id
}
