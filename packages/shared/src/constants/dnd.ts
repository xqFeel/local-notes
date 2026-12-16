export const DND_MIME = {
  doc: 'application/x-custom-notes-doc',
  term: 'application/x-custom-notes-term',
  shape: 'application/x-custom-notes-activity-shape',
  frame: 'application/x-custom-notes-activity-frame',
} as const

export const APP_EVENT = {
  createDoc: 'custom-notes:create-doc',
  themeApplied: 'custom-notes:theme-applied',
} as const
