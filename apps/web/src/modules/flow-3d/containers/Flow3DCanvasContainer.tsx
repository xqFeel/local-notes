import { useEffect, useRef } from 'react'
import { Flow3DDock } from '../components/Flow3DDock'
import { Flow3DDrawer } from '../components/Flow3DDrawer'
import type { Flow3DPrimitive } from '../model/types'
import { Flow3DScene } from '../scene/Flow3DScene'
import { useFlow3DStore } from '../store/flow3dStore'
import '../flow-3d.css'

export interface Flow3DCanvasContainerProps {
  readOnly: boolean
  viewportKey: string
}

/** React host for the imperative Three.js canvas plus dock/drawer overlays. */
export function Flow3DCanvasContainer({
  readOnly,
  viewportKey,
}: Flow3DCanvasContainerProps) {
  const hostRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<Flow3DScene | null>(null)
  const moveEnabled = useFlow3DStore((state) => state.moveEnabled)
  const scaleEnabled = useFlow3DStore((state) => state.scaleEnabled)
  const setMoveEnabled = useFlow3DStore((state) => state.setMoveEnabled)
  const setScaleEnabled = useFlow3DStore((state) => state.setScaleEnabled)

  useEffect(() => {
    useFlow3DStore.getState().setReadOnly(readOnly)
  }, [readOnly])

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const scene = new Flow3DScene(host, { viewportKey })
    sceneRef.current = scene
    scene.syncState(useFlow3DStore.getState())
    const unsubscribe = useFlow3DStore.subscribe((state, previous) => {
      if (state.version !== previous.version) {
        scene.syncState(state)
        return
      }
      if (
        state.selected !== previous.selected ||
        state.selectedWaypoint !== previous.selectedWaypoint ||
        state.readOnly !== previous.readOnly ||
        state.moveEnabled !== previous.moveEnabled ||
        state.scaleEnabled !== previous.scaleEnabled ||
        state.resizeEnabled !== previous.resizeEnabled
      ) {
        scene.syncInteractionState(state)
      }
    })
    return () => {
      unsubscribe()
      scene.dispose()
      sceneRef.current = null
    }
    // Scene lifecycle is bound to the displayed Flow file viewport key.
  }, [viewportKey])

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      const target = event.target
      if (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return
      }
      const mod = event.ctrlKey || event.metaKey
      if (!mod || event.altKey) return
      const key = event.key.toLowerCase()
      const store = useFlow3DStore.getState()
      if (store.readOnly) return
      if (key === 'z') {
        event.preventDefault()
        if (event.shiftKey) store.redo()
        else store.undo()
      } else if (key === 'y') {
        event.preventDefault()
        store.redo()
      }
    }
    window.addEventListener('keydown', handleShortcut)
    return () => window.removeEventListener('keydown', handleShortcut)
  }, [])

  function startPlacement(primitive: Flow3DPrimitive | 'frame') {
    if (readOnly) return
    sceneRef.current?.startPlacement(primitive)
  }

  return (
    <section className="flow3d-view">
      <div ref={hostRef} className="flow3d-canvas-host" />
      <Flow3DDock
        readOnly={readOnly}
        moveEnabled={moveEnabled}
        scaleEnabled={scaleEnabled}
        onStartPlacement={startPlacement}
        onToggleMove={() => setMoveEnabled(!moveEnabled)}
        onToggleScale={() => setScaleEnabled(!scaleEnabled)}
        onFitAll={() => sceneRef.current?.fitAll()}
        onResetView={() => sceneRef.current?.resetView()}
      />
      <Flow3DDrawer />
    </section>
  )
}
