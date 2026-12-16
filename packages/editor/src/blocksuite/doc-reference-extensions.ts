import {
  type StoreExtensionContext,
  StoreExtensionProvider,
} from '@blocksuite/affine-ext-loader'

import {
  InlineDeltaToMarkdownAdapterExtension,
  MarkdownASTToDeltaExtension,
} from '@blocksuite/affine-shared/adapters'

import {
  localReferenceExportMatcher,
  localReferenceImportMatcher,
} from './doc-references'

const localReferenceImportExtension = MarkdownASTToDeltaExtension(
  localReferenceImportMatcher,
)

const localReferenceExportExtension = InlineDeltaToMarkdownAdapterExtension(
  localReferenceExportMatcher as never,
)

export class LocalReferenceImportStoreExtension extends StoreExtensionProvider {
  override name = 'local-doc-reference-import'

  override setup(context: StoreExtensionContext) {
    super.setup(context)
    context.register(localReferenceImportExtension)
  }
}

export class LocalReferenceExportStoreExtension extends StoreExtensionProvider {
  override name = 'local-doc-reference-export'

  override setup(context: StoreExtensionContext) {
    super.setup(context)
    context.register(localReferenceExportExtension)
  }
}
