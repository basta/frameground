import { describe, test, expect } from 'vitest'
import { searchFrames } from './frameSearch.ts'

const frames = [
  { id: 'home', name: 'Home', file: 'home.html' },
  { id: 'checkout-pay', name: 'Payment', file: 'checkout-pay.html' },
  { id: 'settings', name: 'Account settings', file: 'settings.html' },
  { id: 'pay-later', name: 'Pay later', file: 'pay-later.html' },
  { id: 'cafe', name: 'Café menu', file: 'cafe.html' },
]
const ids = (q: string) => searchFrames(frames, q).map(f => f.id)

describe('searchFrames', () => {
  test('an empty query lists every frame in order', () => {
    expect(ids('')).toEqual(frames.map(f => f.id))
    expect(ids('   ')).toEqual(frames.map(f => f.id))
  })

  test('ranks name prefix, then name substring, then id or file matches', () => {
    const ranked = [
      { id: 'back', name: 'Back to start', file: 'home-back.html' },
      { id: 'my-home', name: 'My home', file: 'my-home.html' },
      { id: 'home', name: 'Home', file: 'home.html' },
    ]
    expect(searchFrames(ranked, 'home').map(f => f.id)).toEqual(['home', 'my-home', 'back'])
    // Equal matches keep canvas order.
    expect(ids('pay')).toEqual(['checkout-pay', 'pay-later'])
    expect(ids('checkout')).toEqual(['checkout-pay'])
  })

  test('every word must match, in any field', () => {
    expect(ids('account set')).toEqual(['settings'])
    expect(ids('home pay')).toEqual([])
  })

  test('ignores case and accents', () => {
    expect(ids('CAFE')).toEqual(['cafe'])
    expect(ids('café')).toEqual(['cafe'])
  })
})
