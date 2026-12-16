import { api } from '@custom-notes/shared'
import { notice } from '@/modules/feedback'
import { GlossaryPanel } from '../components/GlossaryPanel'
import { useGlossaryStore } from '../store/glossaryStore'
import '../glossary.css'

export interface GlossaryPanelContainerProps {
  hint?: string
}

/** Container for the glossary directory: store binding and dropped Markdown import. */
export function GlossaryPanelContainer({
  hint = '拖拽术语到右侧 frame',
}: GlossaryPanelContainerProps) {
  const files = useGlossaryStore((state) => state.files)
  const removeFile = useGlossaryStore((state) => state.removeFile)

  async function onDocDrop(path: string) {
    try {
      const data = await api.get<{ content: string }>(
        `/files/content?path=${encodeURIComponent(path)}`,
      )
      const { count, updated } = useGlossaryStore.getState().importMarkdown(path, data.content)
      if (!count) {
        notice.error('没有识别到术语，请检查 Markdown 格式。')
        return
      }
      notice.success(
        updated ? `已更新术语文件：${count} 个术语` : `已导入术语文件：${count} 个术语`,
      )
    } catch (error) {
      notice.error(error instanceof Error ? error.message : '读取术语文件失败')
    }
  }

  return (
    <GlossaryPanel
      files={files}
      hint={hint}
      onRemove={removeFile}
      onDocDrop={(path) => void onDocDrop(path)}
    />
  )
}
