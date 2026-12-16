export interface OutlinePosition {
  level: number
  text: string
  top: number
}

export interface EditorHandle {
  exportMarkdown: () => Promise<string>
  scrollToLine: (lineNumber: number, align?: 'center' | 'start') => Promise<boolean>
  getScrollContainer: () => HTMLElement | null
  getOutlinePositions: () => OutlinePosition[]
}
