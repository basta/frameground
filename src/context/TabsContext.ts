import { createContext } from 'react'
import type { TabEntry } from '../lib/manifest'

export interface TabsContextValue {
  tabs: TabEntry[]
  moveFrame: (frameId: string, tabId: string) => void
}

export const TabsContext = createContext<TabsContextValue>({ tabs: [], moveFrame: () => {} })
