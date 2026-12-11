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
      overflow: auto;
      text-align: left;
    }

    .preview-host svg {
      max-width: 100%;
      height: auto;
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
  private _observer: MutationObserver | null = null
  private _renderId = 0
  private _signature = ''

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
    this._observer?.disconnect()
    this._observer = null
    super.disconnectedCallback()
  }

  override render() {
    return html`<div class="preview-host"></div>`
  }

  override firstUpdated() {
    this._host = this.renderRoot.querySelector<HTMLDivElement>('.preview-host')
  }

  override updated() {
    const host = this._host
    if (!host) return

    const signature = `${this.theme}\0${this.code}`
    if (signature === this._signature) return
    this._signature = signature

    const renderId = ++this._renderId
    const code = this.code.trim()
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
      })
      mermaidRenderCount += 1
      const { svg } = await mermaid.render(
        `bs-mermaid-preview-${mermaidRenderCount}`,
        code,
      )
      if (renderId !== this._renderId || signature !== this._signature) return
      host.innerHTML = svg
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

class HtmlCodePreview extends LitElement {
  static override styles = css`
    :host {
      display: block;
      padding: 4px;
    }

    iframe {
      display: block;
      width: 100%;
      height: 320px;
      border: 1px solid var(--affine-border-color, #e3e3e6);
      border-radius: 6px;
      background: #fff;
    }

    .status {
      color: var(--affine-text-secondary-color, #8e8d91);
      font-size: var(--affine-font-xs, 12px);
    }
  `

  static override properties = {
    code: { type: String },
  }

  declare code: string

  constructor() {
    super()
    this.code = ''
  }

  override render() {
    const code = this.code.trim()
    if (!code) {
      return html`<div class="status">没有可预览内容</div>`
    }
    return html`<iframe
      sandbox=""
      referrerpolicy="no-referrer"
      .srcdoc=${code}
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
