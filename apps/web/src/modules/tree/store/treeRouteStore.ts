import { create } from 'zustand'

interface TreeRouteState {
  currentPath: string
  routeGroupId: string | undefined
  pathname: string
  isLinkedRoute: boolean
  linkedKind: 'doc' | 'flow' | undefined
  isFlowRoute: boolean
  setRoute: (route: {
    currentPath: string
    routeGroupId?: string
    pathname: string
  }) => void
}

/** Route snapshot shared by tree rows so selection changes only re-render the affected rows. */
export const useTreeRouteStore = create<TreeRouteState>((set) => ({
  currentPath: '',
  routeGroupId: undefined,
  pathname: '',
  isLinkedRoute: false,
  linkedKind: undefined,
  isFlowRoute: false,

  setRoute: ({ currentPath, routeGroupId, pathname }) =>
    set({
      currentPath,
      routeGroupId,
      pathname,
      isLinkedRoute: pathname.startsWith('/linked/'),
      linkedKind: /^\/linked\/[^/]+\/(flow|doc)(?:\/|$)/.exec(pathname)?.[1] as
        | 'doc'
        | 'flow'
        | undefined,
      isFlowRoute: pathname.startsWith('/flow'),
    }),
}))
