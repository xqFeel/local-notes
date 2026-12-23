import {
  LatexEditorUnitSpecExtension,
  LatexInlineSpecExtension,
} from '@blocksuite/affine-inline-latex'
import {
  ViewExtensionProvider,
  type ViewExtensionContext,
} from '@blocksuite/affine-ext-loader'

/**
 * Registers the inline-latex specs required by AffineInlineManager without
 * pulling Shiki/Katex view code into documents that contain no LaTeX.
 */
export class LatexInlinePlaceholderViewExtension extends ViewExtensionProvider {
  override name = 'affine-latex-inline'

  override setup(context: ViewExtensionContext) {
    super.setup(context)
    context.register([LatexInlineSpecExtension, LatexEditorUnitSpecExtension])
  }
}
