import { createContext } from 'react'
import type { LastTreeRoute } from '../store/treeExpansionCache'

/** Initial ancestor chain to expand on first tree render. */
export const TreeExpansionContext = createContext<LastTreeRoute | null>(null)
