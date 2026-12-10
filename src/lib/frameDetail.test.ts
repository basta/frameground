import { describe, test, expect } from 'vitest'
import { LIVE_ENTER_PX, LIVE_EXIT_PX, NEAR_ENTER_PX, NEAR_EXIT_PX, shouldRenderLive } from './frameDetail.ts'

const pane = { width: 1000, height: 800 }
const at = (x: number, width: number) => ({ x, y: 100, width, height: width * 1.5 })

describe('shouldRenderLive', () => {
  test('goes live once the frame is wide enough on screen', () => {
    expect(shouldRenderLive(at(100, LIVE_ENTER_PX - 1), pane, false, false)).toBe(false)
    expect(shouldRenderLive(at(100, LIVE_ENTER_PX), pane, false, false)).toBe(true)
  })

  test('stays live until the frame is clearly smaller (hysteresis)', () => {
    const between = (LIVE_ENTER_PX + LIVE_EXIT_PX) / 2
    expect(shouldRenderLive(at(100, between), pane, true, false)).toBe(true)
    expect(shouldRenderLive(at(100, between), pane, false, false)).toBe(false)
    expect(shouldRenderLive(at(100, LIVE_EXIT_PX - 1), pane, true, false)).toBe(false)
  })

  test('a frame away from the screen is not live, with hysteresis', () => {
    const width = 400
    // Just beyond the right edge of the pane, within the enter margin.
    expect(shouldRenderLive(at(pane.width + NEAR_ENTER_PX - 1, width), pane, false, false)).toBe(true)
    expect(shouldRenderLive(at(pane.width + NEAR_ENTER_PX + 1, width), pane, false, false)).toBe(false)
    // Already live: it stays live until the larger exit margin.
    expect(shouldRenderLive(at(pane.width + NEAR_EXIT_PX - 1, width), pane, true, false)).toBe(true)
    expect(shouldRenderLive(at(pane.width + NEAR_EXIT_PX + 1, width), pane, true, false)).toBe(false)
    // Off the left edge.
    expect(shouldRenderLive(at(-width - NEAR_ENTER_PX - 1, width), pane, false, false)).toBe(false)
  })

  test('a selected or edited frame is always live, even far off screen or tiny', () => {
    expect(shouldRenderLive(at(-99999, 1), pane, false, true)).toBe(true)
  })
})
