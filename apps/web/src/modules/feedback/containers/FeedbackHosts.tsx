import { ConfirmDialog, NoticeStack } from '@custom-notes/ui'
import { useFeedbackStore } from '../store/feedbackStore'

/** Connects the global notice stack and confirm dialog to the feedback store. */
export function NoticeHostContainer() {
  const notices = useFeedbackStore((state) => state.notices)
  const dismissNotice = useFeedbackStore((state) => state.dismissNotice)
  return <NoticeStack items={notices} onDismiss={dismissNotice} />
}

export function ConfirmHostContainer() {
  const confirm = useFeedbackStore((state) => state.confirm)
  const settle = useFeedbackStore((state) => state.settleConfirm)
  if (!confirm) return null

  return (
    <ConfirmDialog
      open
      title={confirm.title}
      message={confirm.message}
      confirmText={confirm.confirmText}
      cancelText={confirm.cancelText}
      danger={confirm.danger}
      onConfirm={() => settle(true)}
      onCancel={() => settle(false)}
    />
  )
}
