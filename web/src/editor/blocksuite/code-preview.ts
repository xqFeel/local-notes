import { CodeBlockPreviewExtension } from '@blocksuite/affine-block-code/code-preview-extension'
import type { CodeBlockModel } from '@blocksuite/affine-model'
import {
  ViewExtensionProvider,
  type ViewExtensionContext,
} from '@blocksuite/affine-ext-loader'
import { css, html, LitElement, type TemplateResult } from 'lit'

export const PREVIEW_LANGUAGES = new Set(['mermaid', 'html'])

type CodePreviewRenderer = (model: CodeBlockModel) => TemplateResult<1>

/**
 * Register a native Code / Preview renderer for one code-block language.
 * The toolbar toggle itself is AFFiNE's stock `preview-button` component.
 */
export function createCodePreviewProvider(
  providerName: string,
  language: string,
  render: CodePreviewRenderer,
) {
  return class extends ViewExtensionProvider {
    override name = providerName

    override setup(context: ViewExtensionContext) {
      super.setup(context)
      context.register(CodeBlockPreviewExtension(language, render))
    }
  }
}

let mermaidRenderCount = 0

class MermaidCodePreview extends LitElement {
  static override styles = css`
    :host {
      display: block;
      text-align: left;
    }

    .preview-viewport {
      position: relative;
      min-height: 80px;
      overflow: hidden;
      border-radius: 4px;
      background: var(--affine-background-secondary-color, #f7f7f8);
      cursor: grab;
      touch-action: none;
      user-select: none;
    }

    .preview-viewport.dragging {
      cursor: grabbing;
    }

    .mermaid-controls {
      position: absolute;
      top: 8px;
      right: 8px;
      z-index: 1;
      display: flex;
      gap: 2px;
      padding: 2px;
      border: 1px solid var(--affine-border-color, #e3e3e6);
      border-radius: 6px;
      background: var(--affine-background-overlay-panel-color, #fff);
      box-shadow: 0 1px 4px rgb(0 0 0 / 8%);
    }

    .mermaid-control-button {
      width: 24px;
      height: 24px;
      padding: 0;
      border: none;
      border-radius: 4px;
      background: transparent;
      color: var(--affine-text-primary-color, #1f2328);
      font-size: 14px;
      line-height: 1;
      cursor: pointer;
    }

    .mermaid-control-button:hover {
      background: var(--affine-hover-color, rgb(0 0 0 / 6%));
    }

    .mermaid-scale {
      position: absolute;
      bottom: 8px;
      left: 8px;
      padding: 1px 6px;
      border-radius: 4px;
      background: var(--affine-background-overlay-panel-color, #fff);
      color: var(--affine-text-secondary-color, #8e8d91);
      font-size: 11px;
      line-height: 18px;
      pointer-events: none;
    }

    .preview-host {
      position: absolute;
      top: 0;
      left: 0;
      transform-origin: 0 0;
      pointer-events: none;
    }

    .preview-host svg {
      display: block;
      max-width: none;
    }

    .status {
      color: var(--affine-text-secondary-color, #8e8d91);
      font-size: var(--affine-font-xs, 12px);
    }

    .status.error {
      color: var(--affine-warning-color, #d9730d);
    }
  `

  static override properties = {
    code: { type: String },
    theme: { type: String },
  }

  declare code: string
  declare theme: 'default' | 'dark'

  private _host: HTMLDivElement | null = null
  private _viewport: HTMLDivElement | null = null
  private _observer: MutationObserver | null = null
  private _renderId = 0
  private _signature = ''
  private _scale = 1
  private _panX = 0
  private _panY = 0
  private _dragging = false
  private _lastX = 0
  private _lastY = 0
  private _svgWidth = 0
  private _svgHeight = 0
  private _frame = 0
  private _resizeObserver: ResizeObserver | null = null
  private _lastWidth = 0
  private _userAdjusted = false
  private _scaleLabel: HTMLDivElement | null = null
  private _labelValue = -1

  constructor() {
    super()
    this.code = ''
    this.theme = 'default'
  }

  override connectedCallback() {
    super.connectedCallback()
    this._syncTheme()
    this._observer = new MutationObserver(() => this._syncTheme())
    this._observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })
  }

  override disconnectedCallback() {
    this._renderId += 1
    if (this._frame) {
      window.cancelAnimationFrame(this._frame)
      this._frame = 0
    }
    this._observer?.disconnect()
    this._observer = null
    this._resizeObserver?.disconnect()
    this._resizeObserver = null
    super.disconnectedCallback()
  }

  override render() {
    return html`
      <div
        class="preview-viewport"
        @wheel=${this._onWheel}
        @pointerdown=${this._onPointerDown}
        @pointermove=${this._onPointerMove}
        @pointerup=${this._onPointerUp}
        @pointercancel=${this._onPointerUp}
      >
        <div class="preview-host"></div>
        <div class="mermaid-controls" @pointerdown=${this._stopPointer}>
          <button
            type="button"
            class="mermaid-control-button"
            title="放大"
            aria-label="放大"
            @click=${this._zoomIn}
          >
            +
          </button>
          <button
            type="button"
            class="mermaid-control-button"
            title="缩小"
            aria-label="缩小"
            @click=${this._zoomOut}
          >
            −
          </button>
          <button
            type="button"
            class="mermaid-control-button"
            title="重置视图"
            aria-label="重置视图"
            @click=${this._resetViewButton}
          >
            ⟳
          </button>
        </div>
        <div class="mermaid-scale"></div>
      </div>
    `
  }

  private _stopPointer = (event: PointerEvent) => {
    event.stopPropagation()
  }

  private _onWheel = (event: WheelEvent) => {
    if (!this._viewport || !this._svgWidth) return
    // The host ignores pointer events, so only the viewport itself zooms;
    // wheels over the controls keep their default behavior.
    if (event.target !== this._viewport) return
    event.preventDefault()
    event.stopPropagation()
    this._zoomTo(
      this._scale * Math.exp(-event.deltaY * 0.0015),
      event.offsetX,
      event.offsetY,
    )
  }

  private _zoomIn = () => {
    this._zoomBy(1.2)
  }

  private _zoomOut = () => {
    this._zoomBy(1 / 1.2)
  }

  private _zoomBy(factor: number) {
    const viewport = this._viewport
    if (!viewport) return
    this._zoomTo(
      this._scale * factor,
      viewport.clientWidth / 2,
      viewport.clientHeight / 2,
    )
  }

  private _zoomTo(nextScale: number, x: number, y: number) {
    if (!this._viewport || !this._svgWidth) return
    const next = Math.min(5, Math.max(0.25, nextScale))
    // Keep the point under the cursor/center fixed while scaling.
    this._panX = x - (x - this._panX) * (next / this._scale)
    this._panY = y - (y - this._panY) * (next / this._scale)
    this._scale = next
    this._userAdjusted = true
    this._applyTransform()
  }

  private _resetViewButton = () => {
    this._fit()
  }

  private _onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return
    event.preventDefault()
    event.stopPropagation()
    this._dragging = true
    this._userAdjusted = true
    this._lastX = event.clientX
    this._lastY = event.clientY
    this._viewport?.classList.add('dragging')
    try {
      this._viewport?.setPointerCapture(event.pointerId)
    } catch {
      // Synthetic pointer events may not have an active pointer to capture.
    }
  }

  private _onPointerMove = (event: PointerEvent) => {
    if (!this._dragging) return
    this._panX += event.clientX - this._lastX
    this._panY += event.clientY - this._lastY
    this._lastX = event.clientX
    this._lastY = event.clientY
    this._applyTransform()
  }

  private _onPointerUp = (event: PointerEvent) => {
    if (!this._dragging) return
    this._dragging = false
    this._viewport?.classList.remove('dragging')
    if (this._viewport?.hasPointerCapture(event.pointerId)) {
      this._viewport.releasePointerCapture(event.pointerId)
    }
  }

  private _writeTransform() {
    if (!this._host) return
    this._host.style.transform = `translate(${this._panX}px, ${this._panY}px) scale(${this._scale})`
    this._updateScaleLabel()
  }

  private _updateScaleLabel() {
    if (!this._scaleLabel) return
    const value = Math.round(this._scale * 100)
    if (value === this._labelValue) return
    this._labelValue = value
    this._scaleLabel.textContent = `${value}%`
  }

  private _applyTransform() {
    if (this._frame) return
    this._frame = window.requestAnimationFrame(() => {
      this._frame = 0
      this._writeTransform()
    })
  }

  private _fit() {
    const viewport = this._viewport
    const svg = this._host?.querySelector('svg')
    if (!viewport || !(svg instanceof SVGSVGElement)) return

    const box = svg.viewBox.baseVal
    const naturalWidth = box?.width || svg.getBoundingClientRect().width || 600
    const naturalHeight = box?.height || svg.getBoundingClientRect().height || 300
    const width = viewport.clientWidth || 600

    // Render at the fitted width first; 100% is the fitted view, so 500% means
    // five times the fitted diagram (same as AFFiNE's preview).
    const fitWidth = Math.min(naturalWidth, width)
    const fitHeight = naturalHeight * (fitWidth / naturalWidth)
    svg.style.width = `${fitWidth}px`
    svg.style.height = `${fitHeight}px`
    svg.style.maxWidth = 'none'
    this._svgWidth = fitWidth
    this._svgHeight = fitHeight
    this._scale = 1

    const height = fitHeight + 24
    viewport.style.height = `${Math.max(80, Math.round(height))}px`
    this._panX = (width - fitWidth) / 2
    this._panY = (height - fitHeight) / 2
    this._lastWidth = viewport.clientWidth
    this._userAdjusted = false
    this._writeTransform()
  }

  private _resetView() {
    this._scale = 1
    this._panX = 0
    this._panY = 0
    this._svgWidth = 0
    this._svgHeight = 0
    this._userAdjusted = false
    this._labelValue = -1
    if (this._scaleLabel) this._scaleLabel.textContent = ''
    if (this._host) this._host.style.transform = ''
    if (this._viewport) this._viewport.style.height = ''
  }

  override firstUpdated() {
    this._host = this.renderRoot.querySelector<HTMLDivElement>('.preview-host')
    this._viewport = this.renderRoot.querySelector<HTMLDivElement>('.preview-viewport')
    this._scaleLabel = this.renderRoot.querySelector<HTMLDivElement>('.mermaid-scale')
    if (this._viewport && typeof ResizeObserver !== 'undefined') {
      this._lastWidth = this._viewport.clientWidth
      this._resizeObserver = new ResizeObserver(() => {
        const width = this._viewport?.clientWidth ?? 0
        if (!width || width === this._lastWidth) return
        this._lastWidth = width
        if (!this._svgWidth || this._userAdjusted) return
        this._fit()
      })
      this._resizeObserver.observe(this._viewport)
    }
  }

  override updated() {
    const host = this._host
    if (!host) return

    const signature = `${this.theme}\0${this.code}`
    if (signature === this._signature) return
    this._signature = signature

    const renderId = ++this._renderId
    const code = this.code.trim()
    this._resetView()
    if (!code) {
      host.innerHTML = '<div class="status">没有可预览内容</div>'
      return
    }

    host.innerHTML = '<div class="status">Mermaid 渲染中…</div>'
    void this._renderMermaid(host, code, signature, renderId)
  }

  private _syncTheme() {
    const next =
      document.documentElement.dataset.theme === 'dark' ? 'dark' : 'default'
    if (next !== this.theme) this.theme = next
  }

  private async _renderMermaid(
    host: HTMLDivElement,
    code: string,
    signature: string,
    renderId: number,
  ) {
    try {
      const mermaid = (await import('mermaid')).default
      mermaid.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: this.theme,
        // SVG <text> labels stay sharp when the preview is zoomed; HTML labels
        // live in <foreignObject> and get rasterized at their layout size.
        htmlLabels: false,
      })
      mermaidRenderCount += 1
      const { svg } = await mermaid.render(
        `bs-mermaid-preview-${mermaidRenderCount}`,
        code,
      )
      if (renderId !== this._renderId || signature !== this._signature) return
      host.innerHTML = svg
      // Wait for the editor layout to settle before measuring the viewport.
      requestAnimationFrame(() => {
        if (renderId !== this._renderId || signature !== this._signature) return
        this._fit()
      })
    } catch {
      if (renderId !== this._renderId || signature !== this._signature) return
      host.innerHTML =
        '<div class="status error">Mermaid 语法无法渲染，源码已保留</div>'
    }
  }
}

if (!customElements.get('mermaid-code-preview')) {
  customElements.define('mermaid-code-preview', MermaidCodePreview)
}

/**
 * Register a preview renderer through AFFiNE's native
 * `CodeBlockPreviewExtension`. The stock code toolbar then shows its own
 * Code/Preview button for mermaid blocks and controls the native preview area.
 */
export const MermaidPreviewProvider = createCodePreviewProvider(
  'affine-mermaid-code-preview',
  'mermaid',
  model => html`
    <mermaid-code-preview
      .code=${model.props.text.toString()}
    ></mermaid-code-preview>
  `,
)

let htmlPreviewSequence = 0

class HtmlCodePreview extends LitElement {
  static override styles = css`
    :host {
      display: block;
    }

    iframe {
      display: block;
      width: 100%;
      height: 120px;
      border: none;
      border-radius: 0;
      background: #eaf4ff;
    }

    .status,
    .lazy {
      color: var(--affine-text-secondary-color, #8e8d91);
      font-size: var(--affine-font-xs, 12px);
    }

    .lazy {
      display: flex;
      min-height: 120px;
      align-items: center;
      justify-content: center;
      border: 1px dashed var(--affine-border-color, #e3e3e6);
      border-radius: 0;
      background: #eaf4ff;
    }
  `

  static override properties = {
    code: { type: String },
  }

  declare code: string

  private readonly _previewId = `html-preview-${++htmlPreviewSequence}`

  private _visible = false

  private _observer: IntersectionObserver | null = null

  constructor() {
    super()
    this.code = ''
  }

  override connectedCallback() {
    super.connectedCallback()
    window.addEventListener('message', this._onMessage)
    // Documents can contain dozens of HTML examples. Creating every iframe
    // up front blocks the editor and costs one frame per block, so only mount
    // the preview when it is about to enter the viewport.
    if (typeof IntersectionObserver === 'undefined') {
      this._visible = true
      return
    }
    this._observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        this._visible = true
        this._observer?.disconnect()
        this._observer = null
        this.requestUpdate()
      },
      { rootMargin: '600px 0px' },
    )
    this._observer.observe(this)
  }

  override disconnectedCallback() {
    this._observer?.disconnect()
    this._observer = null
    window.removeEventListener('message', this._onMessage)
    super.disconnectedCallback()
  }

  private _onMessage = (event: MessageEvent) => {
    const frame = this.renderRoot.querySelector('iframe')
    if (!frame) return
    const data = event.data as
      | { type?: string; id?: string; height?: number }
      | null
    if (
      !data ||
      data.type !== 'custom-notes:html-preview-height' ||
      data.id !== this._previewId
    ) {
      return
    }
    const height = Math.ceil(Number(data.height))
    if (!Number.isFinite(height) || height <= 0) return
    frame.style.height = `${Math.min(Math.max(height, 80), 520)}px`
  }

  private _document(code: string): string {
    return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    width: 100%;
    margin: 0;
    padding: 0;
    overflow: hidden;
    background: #eaf4ff;
  }
  body {
    display: flex;
    min-height: 100vh;
    align-items: center;
    justify-content: center;
    font-family: system-ui, -apple-system, "Segoe UI", sans-serif;
  }
  .preview-stage {
    display: flex;
    width: 100%;
    align-items: center;
    justify-content: center;
  }
  .preview-stage > * { max-width: 100%; }
</style>
<script>
  (() => {
    const id = '${this._previewId}';
    const send = () => {
      const height = Math.max(
        1,
        document.documentElement.scrollHeight,
        document.body ? document.body.scrollHeight : 0,
        document.body ? document.body.offsetHeight : 0,
      );
      parent.postMessage(
        { type: 'custom-notes:html-preview-height', id, height },
        '*',
      );
    };
    addEventListener('load', send);
    addEventListener('DOMContentLoaded', () => {
      send();
      if (typeof ResizeObserver !== 'undefined' && document.body) {
        new ResizeObserver(send).observe(document.body);
      }
      setTimeout(send, 100);
      setTimeout(send, 400);
    });
  })();
</script>
</head>
<body><div class="preview-stage">${code}</div></body>
</html>`
  }

  override render() {
    const code = this.code.trim()
    if (!code) {
      return html`<div class="status">没有可预览内容</div>`
    }
    if (!this._visible) {
      return html`<div class="lazy">滚动到此处加载预览</div>`
    }
    return html`<iframe
      sandbox="allow-scripts"
      referrerpolicy="no-referrer"
      .srcdoc=${this._document(code)}
      title="HTML preview"
    ></iframe>`
  }
}

if (!customElements.get('html-code-preview')) {
  customElements.define('html-code-preview', HtmlCodePreview)
}

export const HtmlPreviewProvider = createCodePreviewProvider(
  'affine-html-code-preview',
  'html',
  model => html`
    <html-code-preview .code=${model.props.text.toString()}></html-code-preview>
  `,
)
