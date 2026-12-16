import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { App } from './app/App'
import './styles/tokens.css'
import './styles/base.css'

const container = document.getElementById('root')
if (!container) throw new Error('Root container #root was not found')

createRoot(container).render(
  <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <App />
  </BrowserRouter>,
)

// Documents are the primary view. Prefetch the heavy editor runtime once the
// shell is idle so opening the first document does not wait for the full
// BlockSuite chunk to download and evaluate from scratch.
function warmDocumentEditor() {
  void import('@/modules/editor')
  void import('@custom-notes/editor')
}

if (window.location.pathname.startsWith('/doc')) {
  const requestIdle = (
    window as Window & {
      requestIdleCallback?: (
        callback: () => void,
        options?: { timeout: number },
      ) => number
    }
  ).requestIdleCallback
  if (requestIdle) requestIdle(requestIdleCallbackSafe, { timeout: 2000 })
  else window.setTimeout(warmDocumentEditor, 500)
}

function requestIdleCallbackSafe() {
  warmDocumentEditor()
}
