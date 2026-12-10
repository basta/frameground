import { describe, test, expect } from 'vitest'
import { frameTabId, resolveActiveTab, tabIdFromName } from './tabs.ts'

const tabs = [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }]

describe('frameTabId', () => {
  test('is null without tabs', () => {
    expect(frameTabId(undefined, { tab: 'one' })).toBeNull()
    expect(frameTabId([], {})).toBeNull()
  })
  test('uses the frame tab, or the first tab when it is missing or unknown', () => {
    expect(frameTabId(tabs, { tab: 'two' })).toBe('two')
    expect(frameTabId(tabs, {})).toBe('one')
    expect(frameTabId(tabs, { tab: 'gone' })).toBe('one')
  })
})

describe('resolveActiveTab', () => {
  test('falls back to the first tab', () => {
    expect(resolveActiveTab(tabs, 'two')).toBe('two')
    expect(resolveActiveTab(tabs, 'gone')).toBe('one')
    expect(resolveActiveTab(tabs, null)).toBe('one')
    expect(resolveActiveTab([], 'two')).toBeNull()
  })
})

describe('tabIdFromName', () => {
  test('makes a readable, unique id', () => {
    expect(tabIdFromName('Invoices & receipts', [])).toBe('invoices-receipts')
    expect(tabIdFromName('Café', [])).toBe('cafe')
    expect(tabIdFromName('!!!', [])).toBe('tab')
    expect(tabIdFromName('One', ['one', 'one-2'])).toBe('one-3')
  })
})
