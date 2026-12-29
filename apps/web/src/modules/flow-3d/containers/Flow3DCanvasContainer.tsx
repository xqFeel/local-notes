import { useEffect, useRef } from 'react'
import { Flow3DAppearancePanel } from '../components/Flow3DAppearancePanel'
import { Flow3DContextMenu } from '../components/Flow3DContextMenu'
import { Flow3DDock } from '../components/Flow3DDock'
import { Flow3DStatusBar } from '../components/Flow3DStatusBar'
import type { Flow3DPrimitive } from '../model/types'
import { Flow3DScene } from '../scene/Flow3DScene'
import { useFlow3DStore } from '../store/flow3dStore'
import '../flow-3d.css'

export interface Flow3DCanvasContainerProps {
  readOnly: boolean
  viewportKey: string
}

/** React host for the imperative Three.js canvas plus dock/context-menu overlays. */
export function Flow3DCanvasContainer({
  readOnly,
  viewportKey,
}: Flow3DCanvasContainerProps) {

  const hostRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<Flow3DScene | null>(null)
  const isEmpty = useFlow3DStore(
    (state) => state.nodes.length === 0 && state.frames.length === 0,
  )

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
      if (state.focusTarget !== previous.focusTarget) {
        scene.focusOn(state.focusTarget)
      }
      if (state.version !== previous.version) {
        scene.syncState(state)
        return
      }
      if (
        state.selected !== previous.selected ||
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
      const key = event.key.toLowerCase()
      const store = useFlow3DStore.getState()
      if (!mod && !event.altKey && key === 'f') {
        const selected = store.selected
        if (selected && (selected.kind === 'node' || selected.kind === 'frame')) {
          event.preventDefault()
          store.toggleCameraFocus({ kind: selected.kind, id: selected.id })
        }
        return
      }
      if (!mod && !event.altKey && event.key === 'Home') {
        event.preventDefault()
        sceneRef.current?.fitAll()
        return
      }
      if (!mod || event.altKey) return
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
        onStartPlacement={startPlacement}
        onFitAll={() => sceneRef.current?.fitAll()}
        onResetView={() => sceneRef.current?.resetView()}
      />
      {!readOnly && isEmpty ? (
        <div className="flow3d-empty-hint" aria-hidden="true">
          <strong>从左侧工具栏选择模型，点击画布放置</strong>
          <span>空白左键拖动旋转 · Shift/中键拖动平移 · 滚轮缩放</span>
          <span>右键对象打开属性与变换菜单</span>
        </div>
      ) : null}
      <Flow3DStatusBar />
      <Flow3DAppearancePanel />
      <Flow3DContextMenu />
    </section>
  )
}
