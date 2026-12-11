import { ref } from 'vue'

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

export const confirmState = ref<ConfirmState | null>(null)

export function confirmAction(options: ConfirmOptions): Promise<boolean> {
  if (confirmState.value) {
    confirmState.value.resolve(false)
  }
  return new Promise((resolve) => {
    confirmState.value = { ...options, resolve }
  })
}

export function settleConfirm(value: boolean) {
  const current = confirmState.value
  confirmState.value = null
  current?.resolve(value)
}
