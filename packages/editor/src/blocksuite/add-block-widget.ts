import type { RootBlockModel } from '@blocksuite/affine-model'
import {
  type ViewExtensionContext,
  ViewExtensionProvider,
} from '@blocksuite/affine-ext-loader'
import {
  BlockSelection,
  TextSelection,
  WidgetComponent,
  WidgetViewExtension,
} from '@blocksuite/std'
import type { BlockModel } from '@blocksuite/store'
import { css, html } from 'lit'
import { literal, unsafeStatic } from 'lit/static-html.js'

import {
  appendEmptyParagraph,
  insertEmptyParagraphAfter,
  insertEmptyParagraphBefore,
} from './editing'

const ADD_BLOCK_WIDGET = 'local-add-block-widget'
const HEADING_TYPE = /^h[1-6]$/
const BUTTON_HALF = 9
const VERTICAL_EDGE_INSET = 5
const MAX_VERTICAL_SPREAD = 11
const VISUAL_BLOCK_INSET = 24
const DRAG_HANDLE_WIDTH = 16
const DRAG_HANDLE_OFFSET = 2
const DRAG_HANDLE_TOGGLE_OFFSET = 18
const BUTTON_GAP = 4
const BUTTON_WIDTH = 18

const plusIcon = html`
  <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
    <path
      d="M8 2.75v10.5M2.75 8h10.5"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
    />
  </svg>
`

type InsertDirection = 'before' | 'after'

function isCompactTextBlock(model: BlockModel): boolean {
  return model.flavour === 'affine:paragraph' || model.flavour === 'affine:list'
}

const BLOCK_KIND_LABELS: Record<string, string> = {
  'affine:list': '列表',
  'affine:table': '表格',
  'affine:code': '代码块',
  'affine:image': '图片',
  'affine:attachment': '附件',
  'affine:bookmark': '书签',
  'affine:divider': '分割线',
  'affine:latex': '公式',
  'affine:callout': '提示框',
  'affine:embed-linked-doc': '关联文档',
  'affine:embed-synced-doc': '同步文档',
}

const NON_ADDABLE_FLAVOURS = new Set([
  'affine:page',
  'affine:note',
  'affine:surface',
  'affine:frame',
  'affine:group',
  'affine:brush',
  'affine:connector',
  'affine:shape',
  'affine:text',
  'affine:mindmap',
  'affine:pointer',
])

function addKind(model: BlockModel | null): string | null {
  if (!model || NON_ADDABLE_FLAVOURS.has(model.flavour)) return null
  if (model.flavour === 'affine:paragraph') {
    const type = (model.props as { type?: string }).type
    if (typeof type === 'string' && HEADING_TYPE.test(type)) return '标题'
    if (type === 'quote') return '引用'
    return '段落'
  }
  return BLOCK_KIND_LABELS[model.flavour] ?? '块'
}

function isEmptyTextParagraph(model: BlockModel): boolean {
  if (model.flavour !== 'affine:paragraph') return false
  const props = model.props as { type?: string; text?: { length?: number } }
  const type = props.type
  if (type !== undefined && type !== 'text') return false
  return (props.text?.length ?? 0) === 0
}

/**
 * Block components such as `affine-list` and `affine-paragraph` wrap their
 * nested children in the same element. Measure only the block's own text row
 * so nested items get their own fixed "+" position and direction.
 */
function blockRowElement(blockElement: HTMLElement): HTMLElement | null {
  const tag = blockElement.tagName
  if (tag === 'AFFINE-LIST') {
    return (
      blockElement.querySelector<HTMLElement>(
        ':scope > .affine-block-component > .affine-list-block-container > .affine-list-rich-text-wrapper',
      ) ?? blockElement.querySelector<HTMLElement>('.affine-list-rich-text-wrapper')
    )
  }
  if (tag === 'AFFINE-PARAGRAPH') {
    return (
      blockElement.querySelector<HTMLElement>(
        ':scope > .affine-block-component > .affine-paragraph-block-container > .affine-paragraph-rich-text-wrapper',
      ) ??
      blockElement.querySelector<HTMLElement>('.affine-paragraph-rich-text-wrapper')
    )
  }
  return null
}

function blockRowRect(blockElement: HTMLElement): DOMRect {
  const row = blockRowElement(blockElement)
  return row ? row.getBoundingClientRect() : blockElement.getBoundingClientRect()
}

/**
 * Keep the "+" at a consistent gap from BlockSuite's drag handle. Blocks with
 * a toggle button (nested lists and collapsible headings) reserve more left
 * gutter, so the drag handle and "+" both shift left together.
 */
function rowFloatOffset(row: HTMLElement | null): number {
  const hasToggle = Boolean(row?.querySelector('blocksuite-toggle-button'))
  const handleOffset = hasToggle ? DRAG_HANDLE_TOGGLE_OFFSET : DRAG_HANDLE_OFFSET
  return DRAG_HANDLE_WIDTH + handleOffset + BUTTON_GAP + BUTTON_WIDTH
}

interface HoveredBlock {
  blockId: string
  element: HTMLElement
  kind: string
  direction: InsertDirection
}

interface ResolvedBlock {
  element: HTMLElement
  model: BlockModel
  kind: string
}

const GUTTER_REACH = 76

function blockDepth(element: HTMLElement, host: HTMLElement): number {
  let depth = 0
  let current = element.parentElement
  while (current && current !== host) {
    if (current.hasAttribute('data-block-id')) depth += 1
    current = current.parentElement
  }
  return depth
}

class LocalAddBlockWidget extends WidgetComponent<RootBlockModel> {
  static override styles = css`
    :host {
      position: absolute;
      top: 0;
      left: 0;
      width: 0;
      height: 0;
      pointer-events: none;
      z-index: 20;
    }

    .add-block-layer {
      position: absolute;
      top: 0;
      left: 0;
      width: 0;
      height: 0;
      pointer-events: none;
    }

    .add-block-layer[hidden] {
      display: none !important;
    }

    .add-block-button {
      position: absolute;
      display: none;
      align-items: center;
      justify-content: center;
      width: 18px;
      height: 18px;
      padding: 0;
      border: 0;
      border-radius: 4px;
      background: transparent;
      color: var(--affine-icon-color, #8b8b92);
      box-shadow: none;
      line-height: 1;
      cursor: pointer;
      pointer-events: auto;
      user-select: none;
      opacity: 0.6;
      z-index: 2;
      transition:
        color 140ms ease,
        opacity 140ms ease;
    }

    .add-block-button:hover,
    .add-block-button:focus-visible {
      color: var(--affine-primary-color, #1e96eb);
      opacity: 1;
      outline: none;
    }

    .add-block-button.end-add {
      opacity: 0.44;
    }

    .add-block-button.end-add:hover,
    .add-block-button.end-add:focus-visible {
      opacity: 1;
    }

    @media (prefers-reduced-motion: reduce) {
      .add-block-button {
        transition: none;
      }
    }
  `

  private _insertButton: HTMLButtonElement | null = null
  private _endButton: HTMLButtonElement | null = null
  private _hovered: HoveredBlock | null = null
  private _endRaf = 0
  private _pointerRaf = 0
  private _pendingPointer: { x: number; y: number } | null = null

  private get _isActiveViewport(): boolean {
    const viewport = this.closest('.affine-page-viewport')
    return !viewport || viewport.getAttribute('aria-hidden') !== 'true'
  }

  private _cancelPointerWork() {
    this._pendingPointer = null
    if (this._pointerRaf) {
      cancelAnimationFrame(this._pointerRaf)
      this._pointerRaf = 0
    }
  }

  private readonly _hideHover = () => {
    this._cancelPointerWork()
    if (!this._hovered) return
    this._hovered = null
    if (this._insertButton) this._insertButton.style.display = 'none'
    this._scheduleEndUpdate()
  }

  private readonly _scheduleEndUpdate = () => {
    if (this._endRaf) return
    this._endRaf = requestAnimationFrame(() => {
      this._endRaf = 0
      this._updateEndButton()
    })
  }

  private _updateEndButton() {
    const button = this._endButton
    if (!button) return
    if (this._hovered || this.store.readonly || !this._isActiveViewport) {
      button.style.display = 'none'
      return
    }
    const note = this.store.getBlocksByFlavour('affine:note').at(-1)?.model
    const last = note?.children.at(-1)
    if (!last || isEmptyTextParagraph(last)) {
      button.style.display = 'none'
      return
    }
    const element = this.std.view.getBlock(last.id) as unknown as HTMLElement | null
    if (!element || !element.isConnected) {
      button.style.display = 'none'
      return
    }
    const rect = element.getBoundingClientRect()
    if (rect.height <= 0) {
      button.style.display = 'none'
      return
    }
    const row = blockRowElement(element)
    const rowRect = row ? row.getBoundingClientRect() : rect
    const hostRect = this.getBoundingClientRect()
    button.style.left = `${Math.max(8, rowRect.left - hostRect.left - rowFloatOffset(row))}px`
    button.style.top = `${rect.bottom - hostRect.top + 4}px`
    button.style.display = 'flex'
  }

  private _showHover(
    blockElement: HTMLElement,
    model: BlockModel,
    kind: string,
    direction: InsertDirection,
  ) {
    const button = this._insertButton
    if (!button) return
    const hostRect = this.getBoundingClientRect()
    const row = blockRowElement(blockElement)
    const blockRect = row ? row.getBoundingClientRect() : blockElement.getBoundingClientRect()
    const left = Math.max(8, blockRect.left - hostRect.left - rowFloatOffset(row))
    let centerY: number
    if (isCompactTextBlock(model)) {
      const middle = blockRect.top + blockRect.height / 2
      const spread = Math.min(
        MAX_VERTICAL_SPREAD,
        Math.max(0, blockRect.height / 2 - VERTICAL_EDGE_INSET),
      )
      centerY = direction === 'before' ? middle - spread : middle + spread
    } else {
      // Visual/large blocks align with their own content: table rows use the
      // first/last row center; other blocks inset inward from the block edges.
      let tableRowCenter: number | null = null
      if (model.flavour === 'affine:table') {
        const rows = blockElement.querySelectorAll<HTMLElement>('tr')
        const anchorRow = direction === 'before' ? rows[0] : rows[rows.length - 1]
        const rowRect = anchorRow?.getBoundingClientRect()
        if (rowRect && rowRect.height > 0) {
          tableRowCenter = rowRect.top + rowRect.height / 2
        }
      }
      if (tableRowCenter !== null) {
        centerY = tableRowCenter
      } else {
        const inset = Math.min(VISUAL_BLOCK_INSET, blockRect.height / 4)
        centerY = direction === 'before' ? blockRect.top + inset : blockRect.bottom - inset
      }
    }
    const top = centerY - hostRect.top - BUTTON_HALF
    const where = direction === 'before' ? '上方' : '下方'
    const label = `在${kind}${where}插入空行`
    button.style.left = `${left}px`
    button.style.top = `${top}px`
    button.style.display = 'flex'
    button.setAttribute('title', label)
    button.setAttribute('aria-label', label)
    if (this._endButton) this._endButton.style.display = 'none'
    this._hovered = { blockId: model.id, element: blockElement, kind, direction }
  }

  private _rowMatches(blockElement: HTMLElement, x: number, y: number): boolean {
    const rect = blockRowRect(blockElement)
    if (rect.height <= 0) return false
    return (
      y >= rect.top &&
      y <= rect.bottom &&
      x >= rect.left - GUTTER_REACH &&
      x <= rect.right + 8
    )
  }

  private _findRowInSubtree(
    root: HTMLElement,
    x: number,
    y: number,
  ): ResolvedBlock | null {
    let best: ResolvedBlock | null = null
    let bestDepth = -1
    const blocks = [root, ...root.querySelectorAll<HTMLElement>('[data-block-id]')]
    for (const element of blocks) {
      if (!this._rowMatches(element, x, y)) continue
      const model = this.store.getModelById(element.getAttribute('data-block-id') ?? '')
      const kind = addKind(model)
      if (!kind || !model) continue
      const depth = blockDepth(element, this.host)
      if (depth > bestDepth) {
        best = { element, model, kind }
        bestDepth = depth
      }
    }
    return best
  }

  private _resolveBlockAtPoint(x: number, y: number): ResolvedBlock | null {
    const viewport = this.closest('.affine-page-viewport')
    const hinted = viewport?.querySelector<HTMLElement>('[data-block-id].with-drag-handle')
    if (hinted && this.host.contains(hinted) && this._rowMatches(hinted, x, y)) {
      const model = this.store.getModelById(hinted.getAttribute('data-block-id') ?? '')
      const kind = addKind(model)
      if (kind && model) return { element: hinted, model, kind }
    }

    const seen = new Set<HTMLElement>()
    const candidates: HTMLElement[] = []
    for (const element of document.elementsFromPoint(x, y)) {
      const block = element.closest<HTMLElement>('[data-block-id]')
      if (!block || !this.host.contains(block) || seen.has(block)) continue
      seen.add(block)
      const model = this.store.getModelById(block.getAttribute('data-block-id') ?? '')
      const kind = addKind(model)
      if (!kind || !model) continue
      if (this._rowMatches(block, x, y)) {
        return { element: block, model, kind }
      }
      candidates.push(block)
    }

    candidates.sort((left, right) => blockDepth(right, this.host) - blockDepth(left, this.host))
    for (const candidate of candidates) {
      const found = this._findRowInSubtree(candidate, x, y)
      if (found) return found
    }
    return null
  }

  private _processPointerMove(x: number, y: number) {
    if (this.store.readonly || !this._isActiveViewport) {
      this._hideHover()
      return
    }

    const resolved = this._resolveBlockAtPoint(x, y)
    if (!resolved) {
      const hovered = this._hovered
      if (hovered) {
        if (!hovered.element.isConnected) {
          this._hideHover()
          return
        }
        const rect = blockRowRect(hovered.element)
        const inSafeZone =
          x >= rect.left - GUTTER_REACH &&
          x <= rect.right + 8 &&
          y >= rect.top - 22 &&
          y <= rect.bottom + 22
        if (inSafeZone) return
      }
      this._hideHover()
      return
    }

    const rect = blockRowRect(resolved.element)
    const direction: InsertDirection =
      y < rect.top + rect.height / 2 ? 'before' : 'after'
    this._showHover(resolved.element, resolved.model, resolved.kind, direction)
  }

  private readonly _onPointerMove = (event: PointerEvent) => {
    const path = event.composedPath()
    if (this._insertButton && path.includes(this._insertButton)) {
      this._cancelPointerWork()
      return
    }
    if (this._endButton && path.includes(this._endButton)) {
      this._hideHover()
      return
    }
    if (event.buttons !== 0) {
      this._hideHover()
      return
    }
    if (this.store.readonly || !this._isActiveViewport) {
      this._hideHover()
      return
    }
    this._pendingPointer = { x: event.clientX, y: event.clientY }
    if (this._pointerRaf) return
    this._pointerRaf = requestAnimationFrame(() => {
      this._pointerRaf = 0
      const point = this._pendingPointer
      this._pendingPointer = null
      if (point) this._processPointerMove(point.x, point.y)
    })
  }

  private readonly _onPointerLeave = () => {
    this._hideHover()
  }

  private _afterInsertionModel(model: BlockModel): BlockModel {
    const props = model.props as { collapsed?: boolean; type?: string }
    if (
      model.flavour !== 'affine:paragraph' ||
      props.collapsed !== true ||
      typeof props.type !== 'string' ||
      !HEADING_TYPE.test(props.type)
    ) {
      return model
    }
    const parent = this.store.getParent(model)
    if (!parent) return model
    const siblings = parent.children
    const index = siblings.indexOf(model)
    if (index < 0) return model
    const level = Number(props.type.slice(1))
    for (let cursor = index + 1; cursor < siblings.length; cursor += 1) {
      const sibling = siblings[cursor]
      if (!sibling || sibling.flavour !== 'affine:paragraph') continue
      const siblingType = (sibling.props as { type?: string }).type
      if (
        typeof siblingType === 'string' &&
        HEADING_TYPE.test(siblingType) &&
        Number(siblingType.slice(1)) <= level
      ) {
        return siblings[cursor - 1] ?? model
      }
    }
    return siblings[siblings.length - 1] ?? model
  }

  private readonly _onInsertClick = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
    if (this.store.readonly) return
    const hovered = this._hovered
    this._hideHover()
    if (!hovered) return
    const model = this.store.getModelById(hovered.blockId)
    if (!model) return
    if (hovered.direction === 'before') {
      insertEmptyParagraphBefore(this.std, model)
    } else {
      insertEmptyParagraphAfter(this.std, this._afterInsertionModel(model))
    }
    this._scheduleEndUpdate()
  }

  private readonly _onAppendEnd = (event: Event) => {
    event.preventDefault()
    event.stopPropagation()
    if (this.store.readonly) return
    this._hideHover()
    appendEmptyParagraph(this.std)
    this._scheduleEndUpdate()
  }

  private readonly _onKeyDown = (event: KeyboardEvent) => {
    this._hideHover()
    if (event.defaultPrevented || event.isComposing) return
    if (this.store.readonly || !this._isActiveViewport) return

    if (
      event.key === 'Backspace' &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      const textSelection = this.std.selection.find(TextSelection)
      if (
        !textSelection ||
        !textSelection.isCollapsed() ||
        textSelection.from.index !== 0
      ) {
        return
      }
      const model = this.store.getModelById(textSelection.from.blockId)
      if (!model || !isEmptyTextParagraph(model)) return
      const previous = this.store.getPrev(model)
      if (!previous || previous.flavour !== 'affine:table') return
      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()
      this.store.captureSync()
      this.store.deleteBlock(model)
      this.std.selection.setGroup('note', [
        this.std.selection.create(BlockSelection, { blockId: previous.id }),
      ])
      this._hideHover()
      this._scheduleEndUpdate()
      return
    }

    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
    if (event.key !== 'Enter') return
    const target = event.target instanceof Element ? event.target : null
    const blockElement = target?.closest<HTMLElement>('[data-block-id]') ?? null
    if (!blockElement || !this.host.contains(blockElement)) return
    const blockId = blockElement.getAttribute('data-block-id') ?? ''
    const model = blockId ? this.store.getModelById(blockId) : null
    if (!model || model.flavour !== 'affine:table') return
    event.preventDefault()
    event.stopPropagation()
    event.stopImmediatePropagation()
    insertEmptyParagraphAfter(this.std, model)
    this._scheduleEndUpdate()
  }

  override firstUpdated() {
    this._insertButton = this.renderRoot.querySelector<HTMLButtonElement>('.insert-add')
    this._endButton = this.renderRoot.querySelector<HTMLButtonElement>('.end-add')
    const suppressPointer = (event: Event) => {
      event.preventDefault()
      event.stopPropagation()
    }
    for (const [button, handler] of [
      [this._insertButton, this._onInsertClick],
      [this._endButton, this._onAppendEnd],
    ] as const) {
      if (!button) continue
      this._disposables.addFromEvent(button, 'pointerdown', suppressPointer)
      this._disposables.addFromEvent(button, 'click', handler)
    }
    this._disposables.addFromEvent(this.host, 'pointermove', this._onPointerMove)
    this._disposables.addFromEvent(this.host, 'pointerleave', this._onPointerLeave)
    this._disposables.addFromEvent(this.host, 'pointerdown', this._hideHover)
    this._disposables.addFromEvent(this.host, 'beforeinput', this._hideHover, true)
    this._disposables.addFromEvent(this.host, 'keydown', this._onKeyDown, true)
    this._disposables.addFromEvent(window, 'scroll', this._hideHover, true)
    this._disposables.addFromEvent(window, 'resize', this._scheduleEndUpdate)
    const subscription = this.store.slots.blockUpdated.subscribe((event) => {
      if (event.type === 'delete') {
        if (
          this._hovered &&
          (this._hovered.blockId === event.id ||
            !this.store.getModelById(this._hovered.blockId))
        ) {
          this._hideHover()
        }
        this._scheduleEndUpdate()
        return
      }
      if (event.type === 'add') {
        this._scheduleEndUpdate()
        return
      }
      const note = this.store.getBlocksByFlavour('affine:note').at(-1)?.model
      if (event.id === note?.children.at(-1)?.id) this._scheduleEndUpdate()
    })
    this._disposables.add({ dispose: () => subscription.unsubscribe() })
    if (typeof ResizeObserver !== 'undefined') {
      const container = this.parentElement
      if (container) {
        const observer = new ResizeObserver(() => this._scheduleEndUpdate())
        observer.observe(container)
        this._disposables.add(() => observer.disconnect())
      }
    }
    this._scheduleEndUpdate()
  }

  override updated() {
    this._scheduleEndUpdate()
  }

  override disconnectedCallback() {
    if (this._endRaf) {
      cancelAnimationFrame(this._endRaf)
      this._endRaf = 0
    }
    this._cancelPointerWork()
    super.disconnectedCallback()
  }

  override render() {
    const readonly = this.store?.readonly$?.value === true
    return html`
      <div class="add-block-layer" ?hidden=${readonly}>
        <button
          class="add-block-button insert-add"
          type="button"
          title="插入空行"
          aria-label="插入空行"
        >
          ${plusIcon}
        </button>
        <button
          class="add-block-button end-add"
          type="button"
          title="在文档末尾添加空段落"
          aria-label="在文档末尾添加空段落"
        >
          ${plusIcon}
        </button>
      </div>
    `
  }
}

export class AddBlockViewExtension extends ViewExtensionProvider {
  override name = ADD_BLOCK_WIDGET

  override effect() {
    super.effect()
    if (!customElements.get(ADD_BLOCK_WIDGET)) {
      customElements.define(ADD_BLOCK_WIDGET, LocalAddBlockWidget)
    }
  }

  override setup(context: ViewExtensionContext) {
    super.setup(context)
    context.register(
      WidgetViewExtension(
        'affine:page',
        ADD_BLOCK_WIDGET,
        literal`${unsafeStatic(ADD_BLOCK_WIDGET)}`,
      ),
    )
  }
}
