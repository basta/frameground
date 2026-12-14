import { useEffect, useSyncExternalStore, type RefObject } from 'react'

export type FrameScroll = { x: number; y: number }

const ZERO: FrameScroll = { x: 0, y: 0 }
const scrolls = new Map<string, FrameScroll>()
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function setFrameScroll(frameId: string, scroll: FrameScroll) {
  const prev = scrolls.get(frameId) ?? ZERO
  if (prev.x === scroll.x && prev.y === scroll.y) return
  if (scroll.x === 0 && scroll.y === 0) scrolls.delete(frameId)
  else scrolls.set(frameId, scroll)
  for (const listener of listeners) listener()
}

/** How far a frame's page is scrolled, as last reported by its iframe. */
export function useFrameScroll(frameId: string): FrameScroll {
  return useSyncExternalStore(subscribe, () => scrolls.get(frameId) ?? ZERO)
}

/**
 * Follows the scroll position of a frame's page while `enabled`, so pins can
 * stay on the content they point at. Re-attaches after every load, because a
 * reload replaces the page's window.
 */
export function useTrackFrameScroll(frameId: string, iframeRef: RefObject<HTMLIFrameElement | null>, enabled: boolean) {
  useEffect(() => {
    const iframe = iframeRef.current
    if (!enabled || !iframe) {
      setFrameScroll(frameId, ZERO)
      return
    }
    let win: Window | null = null
    const read = () => {
      try {
        if (win) setFrameScroll(frameId, { x: win.scrollX, y: win.scrollY })
      } catch { /* page not readable */ }
    }
    const detach = () => {
      try { win?.removeEventListener('scroll', read) } catch { /* page gone */ }
      win = null
    }
    const attach = () => {
      detach()
      try {
        win = iframe.contentWindow
        win?.addEventListener('scroll', read, { passive: true })
      } catch {
        win = null
      }
      read()
    }
    iframe.addEventListener('load', attach)
    attach()
    return () => {
      iframe.removeEventListener('load', attach)
      detach()
      setFrameScroll(frameId, ZERO)
    }
  }, [frameId, iframeRef, enabled])
}
