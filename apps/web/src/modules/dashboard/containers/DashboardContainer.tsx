import { api, APP_EVENT, docPathToUrl } from '@custom-notes/shared'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useEventsStore } from '@/modules/realtime'
import { useTreeStore, type TreeNode } from '@/modules/tree'
import { DashboardView, type DashboardStats, type DashboardTag } from '../components/DashboardView'
import '../dashboard.css'

function flatten(nodes: TreeNode[]): TreeNode[] {
  return nodes.flatMap((node) =>
    node.type === 'dir' ? flatten(node.children ?? []) : [node],
  )
}

/** Container for the landing dashboard: stats, tags and recent documents. */
export function DashboardContainer() {
  const navigate = useNavigate()
  const version = useEventsStore((state) => state.version)
  const treeLoaded = useTreeStore((state) => state.loaded)
  const loadTree = useTreeStore((state) => state.load)

  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [tags, setTags] = useState<DashboardTag[]>([])
  const [recent, setRecent] = useState<TreeNode[]>([])
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [statsData, tagsData] = await Promise.all([
        api.get<DashboardStats>('/stats'),
        api.get<{ items: DashboardTag[] }>('/tags'),
      ])
      setStats(statsData)
      setTags(tagsData.items.slice(0, 10))
    } catch {
      setStats(null)
      setTags([])
    }

    if (!treeLoaded) await loadTree()
    const nodes = useTreeStore.getState().nodes
    setRecent(
      flatten(nodes)
        .filter((node) => node.type === 'file' && node.is_markdown !== false)
        .sort((left, right) => (right.mtime_ns ?? 0) - (left.mtime_ns ?? 0))
        .slice(0, 6),
    )
    setLoading(false)
  }, [treeLoaded, loadTree])

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version])

  function openDocument(path: string) {
    navigate(docPathToUrl(path))
  }

  function createDocument() {
    window.dispatchEvent(new CustomEvent(APP_EVENT.createDoc))
  }

  return (
    <DashboardView
      loading={loading}
      stats={stats}
      tags={tags}
      recent={recent}
      onOpenDocument={openDocument}
      onCreateDocument={createDocument}
    />
  )
}
