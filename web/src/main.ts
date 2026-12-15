import { createPinia } from 'pinia'
import { createApp } from 'vue'

import App from './App.vue'
import router from './router'
import './styles/tokens.css'
import './styles/base.css'
import 'floating-vue/dist/style.css'

createApp(App).use(createPinia()).use(router).mount('#app')

// Documents are the primary view. Prefetch the heavy editor runtime once the
// shell is idle so opening the first document does not wait for the full
// BlockSuite chunk to download and evaluate from scratch.
function warmDocumentEditor() {
  void import('./components/BlockSuiteEditor.vue')
  void import('./editor/blocksuite/document')
}

if (router.currentRoute.value.path.startsWith('/doc')) {
  const requestIdle = (
    window as Window & {
      requestIdleCallback?: (
        callback: () => void,
        options?: { timeout: number },
      ) => number
    }
  ).requestIdleCallback
  if (requestIdle) requestIdle(warmDocumentEditor, { timeout: 2000 })
  else window.setTimeout(warmDocumentEditor, 500)
}
