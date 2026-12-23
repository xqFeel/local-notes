import { createContext, useContext } from 'react'
import type { FrameRect } from '../store/activityStore'

export interface FlowInteractionContextValue {
  /** Mark the start of a drag/pan/zoom/resize gesture for lightweight rendering. */
  beginGesture: () => void
  /** Mark the end of a gesture. Nested calls are counted. */
  endGesture: () => void
  /** Preview neighbor frame movement while the selected frame is being resized. */
  previewFrameResize: (frameId: string, rect: FrameRect) => void
  /** Show alignment guide lines (flow coordinates) during resize. */
  setResizeGuides: (linesX: number[], linesY: number[]) => void
}

export const FlowInteractionContext =
  createContext<FlowInteractionContextValue | null>(null)

export function useFlowInteraction(): FlowInteractionContextValue | null {
  return useContext(FlowInteractionContext)
}
