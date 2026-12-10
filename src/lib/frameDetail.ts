/**
 * Level of detail for frames. A frame runs as a live iframe only while it is
 * on or near the screen and big enough there to be read; otherwise it shows
 * a lightweight placeholder. Live iframes keep their own scripts, animations
 * and layout running, so a zoomed-out canvas with many of them freezes.
 *
 * A selected frame, or one being edited, is always live, so panning or
 * zooming never reloads it and loses its in-frame state.
 *
 * The size threshold is in on-screen pixels of frame width, not zoom, so it
 * doesn't depend on how large a frame is on the canvas. Both checks switch
 * back later than they switch on (hysteresis), so moving near a threshold
 * doesn't reload a frame over and over.
 */
export const LIVE_ENTER_PX = 160
export const LIVE_EXIT_PX = 120
export const NEAR_ENTER_PX = 0
export const NEAR_EXIT_PX = 300

export interface ScreenRect {
  x: number
  y: number
  width: number
  height: number
}

/** Whether a frame's on-screen rectangle is within `margin` pixels of the visible pane. */
export function isNearScreen(rect: ScreenRect, paneWidth: number, paneHeight: number, margin: number): boolean {
  return rect.x + rect.width >= -margin && rect.y + rect.height >= -margin
    && rect.x <= paneWidth + margin && rect.y <= paneHeight + margin
}

export function shouldRenderLive(
  rect: ScreenRect,
  pane: { width: number; height: number },
  wasLive: boolean,
  pinned: boolean,
): boolean {
  if (pinned) return true
  const margin = wasLive ? NEAR_EXIT_PX : NEAR_ENTER_PX
  if (!isNearScreen(rect, pane.width, pane.height, margin)) return false
  return rect.width >= (wasLive ? LIVE_EXIT_PX : LIVE_ENTER_PX)
}
