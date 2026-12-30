import { docPathToUrl, readRecentDocs, rememberRecentDoc } from '@local-notes/shared'
import { CommandPaletteDialog, type PaletteCommand } from '@local-notes/ui'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTreeStore, type TreeNode } from '@/modules/tree'

interface QuickSearchItem {
  doc_id: number
  title: string
  path: string
  snippet?: string
}

interface QuickSearchResponse {
  name: QuickSearchItem[]
  title: QuickSearchItem[]
  content: QuickSearchItem[]
  total: number
}

const RECENT_LIMIT = 5
const SEARCH_GROUP_LIMIT = 5
const GROUP_NAME = '按文档名称匹配'
const GROUP_TITLE = '按文档标题匹配'
const GROUP_CONTENT = '按文档内容匹配'

export interface CommandPaletteContainerProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

function flatten(nodes: TreeNode[]): TreeNode[] {
  const result: TreeNode[] = []
  for (const node of nodes) {
    result.push(node)
    if (node.children?.length) result.push(...flatten(node.children))
  }
  return result
}

function fallbackTitle(path: string): string {
  return (path.split('/').pop() ?? path).replace(/\.(md|markdown)$/i, '')
}

/** Container for the quick-search palette: recent docs, grouped search, hotkey. */
export function CommandPaletteContainer({ open, onOpenChange }: CommandPaletteContainerProps) {
  const navigate = useNavigate()
  const treeNodes = useTreeStore((state) => state.nodes)
  const loadTree = useTreeStore((state) => state.load)

  const [query, setQuery] = useState('')
  const [results, setResults] = useState<PaletteCommand[]>([])
  const [searching, setSearching] = useState(false)

  function openDocument(path: string) {
    rememberRecentDoc(path)
    onOpenChange(false)
    navigate(docPathToUrl(path))
  }

  function documentCommand(path: string, title: string, group: string): PaletteCommand {
    return {
      id: `${group}:${path}`,
      label: title,
      hint: path,
      group,
      keywords: [path],
      perform: () => openDocument(path),
    }
  }

  useEffect(() => {
    if (!open) return
    setQuery('')
    setResults([])
    setSearching(false)
    if (!useTreeStore.getState().loaded) void loadTree()
  }, [open, loadTree])

  useEffect(() => {
    const handleKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [open, onOpenChange])

  useEffect(() => {
    if (!open) return
    const value = query.trim()
    if (!value) {
      setResults([])
      setSearching(false)
      return
    }
    setSearching(true)
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      fetch(
        `/api/search/quick?q=${encodeURIComponent(value)}&limit=${SEARCH_GROUP_LIMIT}`,
        {
          signal: controller.signal,
        },
      )
        .then(async (response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          return (await response.json()) as QuickSearchResponse
        })
        .then((data) => {
          if (controller.signal.aborted) return
          const next: PaletteCommand[] = []
          for (const item of (data.name ?? []).slice(0, SEARCH_GROUP_LIMIT)) {
            next.push(documentCommand(item.path, item.title, GROUP_NAME))
          }
          for (const item of (data.title ?? []).slice(0, SEARCH_GROUP_LIMIT)) {
            next.push(documentCommand(item.path, item.title, GROUP_TITLE))
          }
          for (const item of (data.content ?? []).slice(0, SEARCH_GROUP_LIMIT)) {
            next.push(documentCommand(item.path, item.title, GROUP_CONTENT))
          }
          setResults(next)
          setSearching(false)
        })
        .catch(() => {
          if (controller.signal.aborted) return
          setResults([])
          setSearching(false)
        })
    }, 200)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
    // documents commands depend only on navigation callbacks and the current query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, open, onOpenChange])

  const commands = useMemo<PaletteCommand[]>(() => {
    if (query.trim()) return []
    const files = flatten(treeNodes).filter(
      (node) => node.type === 'file' && node.is_markdown !== false,
    )
    const byPath = new Map(files.map((node) => [node.path, node]))
    // Ignore remembered paths whose files are gone, e.g. after a delete.
    const stored = readRecentDocs().filter((path) => byPath.has(path))
    const paths = stored.length
      ? stored.slice(0, RECENT_LIMIT)
      : [...files]
          .sort((a, b) => (b.mtime_ns ?? 0) - (a.mtime_ns ?? 0))
          .slice(0, RECENT_LIMIT)
          .map((node) => node.path)

    return paths.map((path) => {
      const node = byPath.get(path)
      const title = node?.name?.replace(/\.(md|markdown)$/i, '') || fallbackTitle(path)
      return documentCommand(path, title, '最近文档')
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, treeNodes])

  return (
    <CommandPaletteDialog
      open={open}
      query={query}
      onQueryChange={setQuery}
      onClose={() => onOpenChange(false)}
      commands={commands}
      results={results}
      searching={searching}
      maxResults={SEARCH_GROUP_LIMIT * 3}
      groupOrder={['最近文档', GROUP_NAME, GROUP_TITLE, GROUP_CONTENT]}
    />
  )
}
