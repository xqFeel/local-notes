import { create } from 'zustand'
import type { NoticeItem, NoticeKind } from '@custom-notes/ui'

export interface ConfirmOptions {
  title: string
  message: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
}

interface ConfirmState extends ConfirmOptions {
  resolve: (value: boolean) => void
}

interface FeedbackState {
  notices: NoticeItem[]
  confirm: ConfirmState | null
  dismissNotice: (id: number) => void
  pushNotice: (kind: NoticeKind, message: string, timeout?: number) => void
  confirmAction: (options: ConfirmOptions) => Promise<boolean>
  settleConfirm: (value: boolean) => void
}

let noticeSequence = 0

export const useFeedbackStore = create<FeedbackState>((set, get) => ({
  notices: [],
  confirm: null,

  dismissNotice: (id) => {
    set((state) => ({ notices: state.notices.filter((item) => item.id !== id) }))
  },

  pushNotice: (kind, message, timeout = 3200) => {
    const id = ++noticeSequence
    set((state) => ({ notices: [...state.notices, { id, kind, message }] }))
    window.setTimeout(() => get().dismissNotice(id), timeout)
  },

  confirmAction: (options) => {
    const current = get().confirm
    if (current) current.resolve(false)
    return new Promise((resolve) => {
      set({ confirm: { ...options, resolve } })
    })
  },

  settleConfirm: (value) => {
    const current = get().confirm
    set({ confirm: null })
    current?.resolve(value)
  },
}))

export const notice = {
  info: (message: string, timeout?: number) =>
    useFeedbackStore.getState().pushNotice('info', message, timeout),
  success: (message: string, timeout?: number) =>
    useFeedbackStore.getState().pushNotice('success', message, timeout),
  error: (message: string, timeout?: number) =>
    useFeedbackStore.getState().pushNotice('error', message, timeout),
}

export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  return useFeedbackStore.getState().confirmAction(options)
}
