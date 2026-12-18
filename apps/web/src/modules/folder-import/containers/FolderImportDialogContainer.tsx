import { APP_EVENT } from '@local-notes/shared'
import { useEffect, useMemo, useRef, useState } from 'react'
import { confirmAction, notice } from '@/modules/feedback'
import { folderImportApi } from '../api'
import { CopyProgressDialog } from '../components/CopyProgressDialog'
import {
  FolderImportDialog,
  type ImportMode,
  type InspectState,
} from '../components/FolderImportDialog'
import { basenameOfPath } from '../model/format'
import type {
  CopyTaskStatus,
  InspectResult,
  LinkedPermission,
} from '../model/types'
import { useLinkedGroupsStore } from '../store/linkedGroupsStore'
import '../folder-import.css'

export interface FolderImportDialogContainerProps {
  path: string
  onClose: () => void
}

const TERMINAL_STATES = new Set(['done', 'failed', 'cancelled'])

export function FolderImportDialogContainer({
  path,
  onClose,
}: FolderImportDialogContainerProps) {
  const initialName = useMemo(() => basenameOfPath(path), [path])
  const [mode, setMode] = useState<ImportMode>('reference')
  const [permission, setPermission] = useState<LinkedPermission>('readonly')
  const [inspectState, setInspectState] = useState<InspectState>('idle')
  const [inspectResult, setInspectResult] = useState<InspectResult | null>(null)
  const [inspectError, setInspectError] = useState('')
  const [targetName, setTargetName] = useState(initialName)
  const [formError, setFormError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [task, setTask] = useState<CopyTaskStatus | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [pollError, setPollError] = useState('')
  const handledTasksRef = useRef<Set<string>>(new Set())
  const pollTimerRef = useRef<number | undefined>(undefined)

  function finalizeTask(next: CopyTaskStatus) {
    if (!TERMINAL_STATES.has(next.state)) return
    if (handledTasksRef.current.has(next.taskId)) return
    handledTasksRef.current.add(next.taskId)
    if (next.state === 'done') {
      notice.success(
        `已拷贝 ${next.copiedFiles} 个文件到 vault/${next.targetName ?? targetName}`,
      )
      window.dispatchEvent(new CustomEvent(APP_EVENT.treeRefresh))
    } else if (next.state === 'failed') {
      notice.error(`拷贝失败：${next.error ?? '未知错误'}`)
    } else {
      notice.info('拷贝已取消')
    }
  }

  useEffect(
    () => () => {
      window.clearTimeout(pollTimerRef.current)
    },
    [],
  )

  useEffect(() => {
    if (!task) return
    if (TERMINAL_STATES.has(task.state)) return
    let stopped = false
    const taskId = task.taskId
    let failures = 0

    const schedule = (delay: number) => {
      window.clearTimeout(pollTimerRef.current)
      if (!stopped) pollTimerRef.current = window.setTimeout(() => void poll(), delay)
    }

    const poll = async () => {
      if (stopped) return
      try {
        const next = await folderImportApi.copyStatus(taskId)
        if (stopped) return
        failures = 0
        setPollError('')
        setTask((previous) =>
          previous && previous.taskId === next.taskId ? next : previous,
        )
        if (TERMINAL_STATES.has(next.state)) {
          finalizeTask(next)
          return
        }
        schedule(300)
      } catch (error) {
        if (stopped) return
        const message = error instanceof Error ? error.message : '查询复制进度失败'
        failures += 1
        if (/not found|不存在/i.test(message) || failures >= 5) {
          setPollError('')
          setTask((previous) =>
            previous && previous.taskId === taskId
              ? {
                  ...previous,
                  state: 'failed',
                  error: /not found|不存在/i.test(message)
                    ? '复制任务已不存在（服务可能已重启），请关闭后重试。'
                    : '无法获取复制任务状态，请关闭后重试。',
                }
              : previous,
          )
          return
        }
        setPollError(message)
        schedule(700)
      }
    }

    schedule(150)
    return () => {
      stopped = true
      window.clearTimeout(pollTimerRef.current)
    }
    // Polling follows the active task; targetName is only used for notices.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [task?.taskId, task?.state])

  async function runInspect() {
    if (inspectState === 'loading') return
    setInspectState('loading')
    setInspectError('')
    setFormError('')
    try {
      const result = await folderImportApi.inspect(path)
      setInspectResult(result)
      setInspectState('done')
      if (result.name) setTargetName((previous) => previous || result.name)
    } catch (error) {
      setInspectState('error')
      setInspectError(error instanceof Error ? error.message : '检查文件夹失败')
    }
  }

  async function confirmReference() {
    setSubmitting(true)
    setFormError('')
    try {
      const group = await useLinkedGroupsStore
        .getState()
        .createGroup(path, permission)
      if (group.existing) {
        notice.info('该文件夹已在引用组中')
      } else {
        notice.success('已添加引用组')
      }
      onClose()
    } catch (error) {
      setFormError(error instanceof Error ? error.message : '添加引用组失败')
    } finally {
      setSubmitting(false)
    }
  }

  async function confirmCopy() {
    if (inspectState !== 'done' || !inspectResult) {
      setFormError('请先点击“检查文件夹”完成检查，再确认拷贝')
      return
    }
    if (inspectResult.copyBlocked) {
      setFormError(inspectResult.copyBlocked.message)
      return
    }
    const name = targetName.trim()
    if (!name) {
      setFormError('请输入目标文件夹名称')
      return
    }
    const analysis = inspectResult.referenceAnalysis
    const outsideCount = analysis.outsideCount ?? analysis.outsideReferences.length
    const missingCount = analysis.missingCount ?? analysis.missingReferences.length
    if (outsideCount > 0 || missingCount > 0) {
      const parts: string[] = []
      if (outsideCount > 0) parts.push(`${outsideCount} 个附件引用位于所选文件夹之外`)
      if (missingCount > 0) parts.push(`${missingCount} 个附件引用在所选文件夹内缺失`)
      const confirmed = await confirmAction({
        title: '确认拷贝',
        message: `检测到 ${parts.join('，')}。首版不会自动复制外部附件或改写 Markdown 链接，复制后这些引用可能无法访问。仍要继续拷贝吗？`,
        confirmText: '仍然拷贝',
        danger: true,
      })
      if (!confirmed) return
    }

    setSubmitting(true)
    setFormError('')
    setPollError('')
    try {
      const { taskId } = await folderImportApi.startCopy(path, name)
      setTask({
        taskId,
        state: 'pending',
        totalFiles: inspectResult.totalFiles,
        copiedFiles: 0,
        totalBytes: inspectResult.totalBytes,
        copiedBytes: 0,
        currentPath: '',
        error: null,
        targetName: name,
      })
    } catch (error) {
      setFormError(error instanceof Error ? error.message : '开始拷贝失败')
    } finally {
      setSubmitting(false)
    }
  }

  function handleConfirm() {
    if (submitting) return
    if (mode === 'reference') void confirmReference()
    else void confirmCopy()
  }

  async function handleCancelTask() {
    if (!task || cancelling) return
    setCancelling(true)
    try {
      const next = await folderImportApi.cancelCopy(task.taskId)
      setTask((previous) =>
        previous && previous.taskId === next.taskId ? next : previous,
      )
      finalizeTask(next)
    } catch (error) {
      notice.error(error instanceof Error ? error.message : '取消拷贝失败')
    } finally {
      setCancelling(false)
    }
  }

  if (task) {
    return (
      <CopyProgressDialog
        status={task}
        cancelling={cancelling}
        pollError={pollError}
        onCancel={() => void handleCancelTask()}
        onClose={onClose}
      />
    )
  }

  return (
    <FolderImportDialog
      path={path}
      mode={mode}
      permission={permission}
      inspectState={inspectState}
      inspectResult={inspectResult}
      inspectError={inspectError}
      targetName={targetName}
      formError={formError}
      submitting={submitting}
      onModeChange={(next) => {
        setMode(next)
        setFormError('')
      }}
      onPermissionChange={setPermission}
      onInspect={() => void runInspect()}
      onTargetNameChange={(value) => {
        setTargetName(value)
        if (formError) setFormError('')
      }}
      onConfirm={handleConfirm}
      onCancel={() => {
        if (!submitting) onClose()
      }}
    />
  )
}
