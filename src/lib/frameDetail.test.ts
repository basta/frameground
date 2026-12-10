import { describe, test, expect } from 'vitest'
import { LIVE_ENTER_PX, LIVE_EXIT_PX, shouldRenderLive } from './frameDetail.ts'

describe('shouldRenderLive', () => {
  test('goes live once the frame is wide enough on screen', () => {
    expect(shouldRenderLive(LIVE_ENTER_PX - 1, false, false)).toBe(false)
    expect(shouldRenderLive(LIVE_ENTER_PX, false, false)).toBe(true)
  })

  test('stays live until the frame is clearly smaller (hysteresis)', () => {
    const between = (LIVE_ENTER_PX + LIVE_EXIT_PX) / 2
    expect(shouldRenderLive(between, true, false)).toBe(true)
    expect(shouldRenderLive(between, false, false)).toBe(false)
    expect(shouldRenderLive(LIVE_EXIT_PX - 1, true, false)).toBe(false)
  })

  test('a selected or edited frame is always live', () => {
    expect(shouldRenderLive(0, false, true)).toBe(true)
  })
})
