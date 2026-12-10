import { createRouter, createWebHistory } from 'vue-router'

const DocumentView = () => import('@/views/DocumentView.vue')
const GraphView = () => import('@/views/GraphView.vue')
const SettingsView = () => import('@/views/SettingsView.vue')

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: '/doc' },
    { path: '/doc/:pathMatch(.*)*', name: 'document', component: DocumentView },
    { path: '/graph', name: 'graph', component: GraphView },
    { path: '/settings', name: 'settings', component: SettingsView },
  ],
})

export default router
