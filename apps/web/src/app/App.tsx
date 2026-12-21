import { lazy, Suspense, useEffect } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { WorkspaceLayout } from '@/modules/workspace'

const DocumentViewContainer = lazy(() =>
  import('@/modules/document').then((module) => ({
    default: module.DocumentViewContainer,
  })),
)
const SettingsContainer = lazy(() =>
  import('@/modules/settings').then((module) => ({
    default: module.SettingsContainer,
  })),
)
const FlowPageContainer = lazy(() =>
  import('@/modules/activity').then((module) => ({
    default: module.FlowPageContainer,
  })),
)
const FlowTemplatesPageContainer = lazy(() =>
  import('@/modules/flow-templates').then((module) => ({
    default: module.FlowTemplatesPageContainer,
  })),
)
const FlowTemplateEditorContainer = lazy(() =>
  import('@/modules/flow-templates').then((module) => ({
    default: module.FlowTemplateEditorContainer,
  })),
)
const GlobalGraphPageContainer = lazy(() =>
  import('@/modules/graph').then((module) => ({
    default: module.GlobalGraphPageContainer,
  })),
)

/** Composition root: route table and shell layout. */
const documentElement = (
  <Suspense fallback={null}>
    <DocumentViewContainer />
  </Suspense>
)

export function App() {
  useEffect(() => {
    const disableContextMenu = (event: MouseEvent) => event.preventDefault()
    document.addEventListener('contextmenu', disableContextMenu)
    return () => document.removeEventListener('contextmenu', disableContextMenu)
  }, [])

  return (
    <Routes>
      <Route element={<WorkspaceLayout />}>
        <Route index element={<Navigate to="/doc" replace />} />
        <Route path="/doc" element={documentElement} />
        <Route path="/doc/*" element={documentElement} />
        <Route
          path="/flow/*"
          element={
            <Suspense fallback={null}>
              <FlowPageContainer />
            </Suspense>
          }
        />
        <Route path="/linked/:groupId/doc/*" element={documentElement} />
        <Route
          path="/linked/:groupId/flow/*"
          element={
            <Suspense fallback={null}>
              <FlowPageContainer />
            </Suspense>
          }
        />
        <Route
          path="/flow-templates"
          element={
            <Suspense fallback={null}>
              <FlowTemplatesPageContainer />
            </Suspense>
          }
        />
        <Route
          path="/flow-templates/:id"
          element={
            <Suspense fallback={null}>
              <FlowTemplateEditorContainer />
            </Suspense>
          }
        />
        <Route
          path="/graph"
          element={
            <Suspense fallback={null}>
              <GlobalGraphPageContainer />
            </Suspense>
          }
        />
        <Route
          path="/settings"
          element={
            <Suspense fallback={null}>
              <SettingsContainer />
            </Suspense>
          }
        />
        <Route path="*" element={<Navigate to="/doc" replace />} />
      </Route>
    </Routes>
  )
}
