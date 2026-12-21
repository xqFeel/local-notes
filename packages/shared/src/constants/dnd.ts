export const DND_MIME = {
  doc: 'application/x-local-notes-doc',
  term: 'application/x-local-notes-term',
  shape: 'application/x-local-notes-activity-shape',
  tree: 'application/x-local-notes-tree',
} as const

export const APP_EVENT = {
  createDoc: 'local-notes:create-doc',
  createFolder: 'local-notes:create-folder',
  createFlow: 'local-notes:create-flow',
  themeApplied: 'local-notes:theme-applied',
  treeRefresh: 'local-notes:tree-refresh',
  openOnboarding: 'local-notes:open-onboarding',
} as const
