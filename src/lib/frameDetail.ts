/**
 * Level of detail for frames. A frame runs as a live iframe only when it is
 * big enough on screen to be read; smaller frames show a lightweight
 * placeholder. Live iframes keep their own scripts, animations and layout
 * running, so a zoomed-out canvas with many of them freezes.
 *
 * The thresholds are in on-screen pixels of frame width, not zoom, so the
 * result doesn't depend on how large a frame is on the canvas. A frame
 * switches back to a placeholder at a smaller width than it went live at,
 * so zooming near the threshold doesn't reload it over and over.
 */
export const LIVE_ENTER_PX = 160
export const LIVE_EXIT_PX = 120

export function shouldRenderLive(screenWidth: number, wasLive: boolean, pinned: boolean): boolean {
  if (pinned) return true
  return screenWidth >= (wasLive ? LIVE_EXIT_PX : LIVE_ENTER_PX)
}
