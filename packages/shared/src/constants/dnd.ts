export const DND_MIME = {
  doc: 'application/x-custom-notes-doc',
  term: 'application/x-custom-notes-term',
  shape: 'application/x-custom-notes-activity-shape',
  tree: 'application/x-custom-notes-tree',
} as const

export const APP_EVENT = {
  createDoc: 'custom-notes:create-doc',
  createFolder: 'custom-notes:create-folder',
  createFlow: 'custom-notes:create-flow',
  themeApplied: 'custom-notes:theme-applied',
  treeRefresh: 'custom-notes:tree-refresh',
} as const
