import { html, type TemplateResult } from 'lit'

/** Document with an outward arrow, used for both references and the @ menu. */
export function documentLinkIcon(): TemplateResult<1> {
  return html`<svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    width="20"
    height="20"
    style="user-select:none;flex-shrink:0;vertical-align:middle;"
  >
    <path
      d="M7 3.5h7.5A3.5 3.5 0 0 1 18 7v5"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <path
      d="M7 3.5A3.5 3.5 0 0 0 3.5 7v10A3.5 3.5 0 0 0 7 20.5h5"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <path
      d="M7 8h5M7 12h7M7 16h4"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
    />
    <path
      d="M15 15l4.5 4.5M19.5 15v4.5H15"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>`
}

/** Curved arrow used by the card action to enter the document. */
export function enterDocumentIcon(): TemplateResult<1> {
  return html`<svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    width="16"
    height="16"
    style="user-select:none;flex-shrink:0;"
  >
    <path
      d="M4 17c1.5-6 6-9 12-9h3"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
    <path
      d="M14.5 3.5L20 8l-5.5 4.5"
      stroke="currentColor"
      stroke-width="1.7"
      stroke-linecap="round"
      stroke-linejoin="round"
    />
  </svg>`
}
