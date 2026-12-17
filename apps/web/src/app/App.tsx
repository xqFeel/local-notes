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
        <Route path="/graph" element={<Navigate to="/doc" replace />} />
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
