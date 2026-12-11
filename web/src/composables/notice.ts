import { ref } from 'vue'

export type NoticeKind = 'info' | 'success' | 'error'

export interface NoticeItem {
  id: number
  kind: NoticeKind
  message: string
}

export const noticeItems = ref<NoticeItem[]>([])
let sequence = 0

export function dismissNotice(id: number) {
  noticeItems.value = noticeItems.value.filter((item) => item.id !== id)
}

function push(kind: NoticeKind, message: string, timeout = 3200) {
  const id = ++sequence
  noticeItems.value = [...noticeItems.value, { id, kind, message }]
  window.setTimeout(() => dismissNotice(id), timeout)
}

export const notice = {
  info: (message: string, timeout?: number) => push('info', message, timeout),
  success: (message: string, timeout?: number) => push('success', message, timeout),
  error: (message: string, timeout?: number) => push('error', message, timeout),
}
