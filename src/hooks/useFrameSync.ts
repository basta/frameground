import { useEffect, useState, useCallback, useRef } from 'react'
import type { Node } from '@xyflow/react'
import { FRAME_TITLE_HEIGHT, HTML_FRAME_TYPE } from '../shapes/HtmlFrameShape'
import { getLayout, getManifest } from '../lib/api'
import { DEFAULT_LAYOUT, type FrameEntry, type LayoutEntry, type TabEntry } from '../lib/manifest'
import { frameTabId, resolveActiveTab } from '../../shared/tabs.ts'
import { useProjectEvent } from '../lib/projectEvents'

export type SetNodes = React.Dispatch<React.SetStateAction<Node[]>>

function frameUrl(projectId: string, file: string): string {
  return `/frames/${projectId}/${file}?v=0`
}

function buildNode(projectId: string, entry: FrameEntry, layout: LayoutEntry, tab: string | null, hidden: boolean): Node {
  return {
    id: entry.id,
    type: HTML_FRAME_TYPE,
    hidden,
    position: { x: layout.x, y: layout.y },
    style: { width: layout.w, height: layout.h + FRAME_TITLE_HEIGHT },
    data: {
      name: entry.name,
      file: entry.file,
      url: frameUrl(projectId, entry.file),
      editMode: false,
      tab,
    },
  }
}

function sameTabs(a: TabEntry[], b: TabEntry[]): boolean {
  return a.length === b.length && a.every((tab, i) => tab.id === b[i].id && tab.name === b[i].name)
}

function reconcileLayout(node: Node, { x, y, w, h }: LayoutEntry): Node {
  const height = h + FRAME_TITLE_HEIGHT
  const samePosition = node.position.x === x && node.position.y === y
  const sameSize = (node.width ?? node.style?.width) === w && (node.height ?? node.style?.height) === height
  if (samePosition && sameSize) return node

  return {
    ...node,
    position: { x, y },
    // NodeResizer writes explicit dimensions, which take priority over styles in React Flow.
    width: w,
    height,
    style: { ...node.style, width: w, height },
  }
}

// Module-level so the default stays stable across renders (it is a refresh dependency).
const noRequestedTab = () => null

/**
 * `getRequestedTab` returns the tab the page asks for (from the URL). Frames on
 * other tabs are kept as hidden nodes, so React Flow doesn't mount their iframes.
 */
export function useFrameSync(
  projectId: string,
  setNodes: SetNodes,
  getChangingFrames: () => Set<string>,
  getRequestedTab: () => string | null = noRequestedTab,
) {
  const [loading, setLoading] = useState(true)
  const [tabs, setTabs] = useState<TabEntry[]>([])
  const sync = useRef({ mounted: false, version: 0 })

  const refresh = useCallback(async () => {
    const state = sync.current
    if (!state.mounted) return
    const version = ++state.version
    try {
      const [manifest, layout] = await Promise.all([getManifest(projectId), getLayout(projectId)])
      if (version !== state.version) return
      const changing = getChangingFrames()
      const nextTabs = manifest.tabs ?? []
      const activeTab = resolveActiveTab(nextTabs, getRequestedTab())
      setTabs(current => sameTabs(current, nextTabs) ? current : nextTabs)
      setNodes(current => {
        const byId = new Map(current.map(node => [node.id, node]))
        return manifest.frames.map(entry => {
          const existing = byId.get(entry.id)
          const geometry = Object.hasOwn(layout, entry.id) ? { ...DEFAULT_LAYOUT, ...layout[entry.id] } : DEFAULT_LAYOUT
          const tab = frameTabId(nextTabs, entry)
          const hidden = activeTab !== null && tab !== activeTab
          if (!existing) return buildNode(projectId, entry, geometry, tab, hidden)

          let node = changing.has(entry.id) ? existing : reconcileLayout(existing, geometry)
          if (node.data.name !== entry.name || node.data.file !== entry.file || node.data.tab !== tab) {
            node = {
              ...node,
              data: {
                ...node.data,
                name: entry.name,
                file: entry.file,
                tab,
                url: node.data.file === entry.file ? node.data.url : frameUrl(projectId, entry.file),
              },
            }
          }
          return (node.hidden ?? false) === hidden ? node : { ...node, hidden }
        })
      })
    } finally {
      if (version === state.version) setLoading(false)
    }
  }, [projectId, setNodes, getChangingFrames, getRequestedTab])

  const requestRefresh = useCallback(() => { refresh().catch(() => {}) }, [refresh])

  const bumpFileVersion = useCallback((frameId: string) => {
    setNodes(current => current.map(n => {
      if (n.id !== frameId) return n
      const data = n.data as { url?: string }
      const url = data.url ?? ''
      const base = url.split('?')[0]
      return { ...n, data: { ...n.data, url: `${base}?v=${Date.now()}` } }
    }))
  }, [setNodes])

  useEffect(() => {
    const state = sync.current
    state.mounted = true
    requestRefresh()
    return () => {
      state.mounted = false
      state.version++
    }
  }, [requestRefresh])

  useProjectEvent('manifest-changed', requestRefresh)
  useProjectEvent('layout-changed', requestRefresh)
  useProjectEvent('file-changed', (e) => {
    try {
      const data = JSON.parse(e.data) as { frameId?: string }
      if (data.frameId) bumpFileVersion(data.frameId)
    } catch { /* ignore */ }
  })

  return { loading, refresh: requestRefresh, tabs }
}
