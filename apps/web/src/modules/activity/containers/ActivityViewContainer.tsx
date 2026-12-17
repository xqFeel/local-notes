import { api } from '@custom-notes/shared'
import { useEffect, useRef, useState } from 'react'
import { notice } from '@/modules/feedback'
import { GlossaryPanelContainer, useGlossaryStore } from '@/modules/glossary'
import { useTreeStore } from '@/modules/tree'
import { ActivityView } from '../components/ActivityView'
import { ActivityCanvasContainer, type ActivityCanvasHandle } from './ActivityCanvasContainer'
import { useActivityStore } from '../store/activityStore'
import '../activity.css'

interface TreeEntry {
  name: string
  path: string
  type: 'dir' | 'file'
  is_markdown?: boolean
  children?: TreeEntry[]
}

export interface ActivityViewContainerProps {
  docPath?: string
}

function pageParts(docPath: string | undefined) {
  const parts = (docPath ?? '').split('/')
  if (parts.length < 3 || parts[0] !== '宇宙安全开发术语') return null
  return {
    pageDir: parts.slice(0, -1).join('/'),
    pageName: parts[parts.length - 2] as string,
  }
}

function collectPageFiles(nodes: TreeEntry[], pageDir: string, out: string[] = []) {
  for (const node of nodes) {
    const isMarkdown =
      node.type === 'file' && (node.is_markdown ?? /\.md$/i.test(node.name))
    if (isMarkdown && node.path.startsWith(`${pageDir}/`)) {
      const rest = node.path.slice(pageDir.length + 1)
      if (!rest.includes('/')) out.push(node.path)
    }
    if (node.children) collectPageFiles(node.children, pageDir, out)
  }
  return out.sort((left, right) => left.localeCompare(right))
}

/** Container for the implementation-flow view: directory loading, flow reset and export. */
export function ActivityViewContainer({ docPath }: ActivityViewContainerProps) {
  const [sourceOpen, setSourceOpen] = useState(false)
  const canvasRef = useRef<ActivityCanvasHandle>(null)
  const directoryTokenRef = useRef(0)
  const fitTimerRef = useRef<number | undefined>(undefined)

  async function loadDirectory() {
    const token = ++directoryTokenRef.current
    const page = pageParts(docPath)
    useGlossaryStore.getState().clear()
    if (!page) return

    try {
      const data = await api.get<{ nodes: TreeEntry[] }>('/tree')
      if (token !== directoryTokenRef.current) return
      const files = collectPageFiles(data.nodes, page.pageDir)
      const contents = await Promise.all(
        files.map(async (path) => ({
          path,
          content: (
            await api.get<{ content: string }>(
              `/files/content?path=${encodeURIComponent(path)}`,
            )
          ).content,
        })),
      )
      if (token !== directoryTokenRef.current) return
      for (const item of contents) {
        useGlossaryStore.getState().importMarkdown(item.path, item.content)
      }
    } catch (error) {
      if (token === directoryTokenRef.current) {
        notice.error(error instanceof Error ? error.message : '加载术语目录失败')
      }
    }
  }

  function loadFlow() {
    const page = pageParts(docPath)
    const pageName = page?.pageName ?? '页面'
    const activity = useActivityStore.getState()
    if (activity.pageName !== pageName) {
      activity.loadCommonFlow(pageName)
    }
    window.clearTimeout(fitTimerRef.current)
    fitTimerRef.current = window.setTimeout(() => {
      canvasRef.current?.fitAll()
    }, 250)
  }

  function exportTarget() {
    const page = pageParts(docPath)
    if (page) return `${page.pageDir}/导出/${page.pageName}-公共流程.md`
    return '宇宙安全开发术语/导出/公共流程.md'
  }

  async function saveExport(markdown: string): Promise<boolean> {
    const path = exportTarget()
    try {
      let exists = false
      try {
        await api.get<{ hash: string }>(`/files/content?path=${encodeURIComponent(path)}`)
        exists = true
      } catch {
        // Missing export file: create it below.
      }

      if (!exists) {
        try {
          await api.post('/files', { path, content: markdown })
        } catch {
          // A concurrent export may have created it; PUT still applies.
        }
      }
      await api.put('/files/content', { path, content: markdown })
      await useTreeStore.getState().refresh()
      notice.success(`已导出到 ${path}`)
      return true
    } catch (error) {
      notice.error(error instanceof Error ? error.message : '导出失败')
      return false
    }
  }

  useEffect(() => {
    loadFlow()
    void loadDirectory()
    return () => {
      window.clearTimeout(fitTimerRef.current)
      directoryTokenRef.current += 1
    }
    // Reload both the page flow and its directory when the document changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docPath])

  return (
    <ActivityView
      sourceOpen={sourceOpen}
      onToggleSource={() => setSourceOpen((value) => !value)}
      canvas={<ActivityCanvasContainer ref={canvasRef} onExport={(markdown) => saveExport(markdown)} />}
      glossary={<GlossaryPanelContainer hint="拖拽术语到右侧 frame" />}
    />
  )
}
