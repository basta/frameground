import { describe, test, expect } from 'vitest'
import { gateDragging } from './dragGate.ts'

type TestNode = { id: string; selected?: boolean; draggable?: boolean }

describe('gateDragging', () => {
  test('makes only selected frames draggable', () => {
    const nodes: TestNode[] = [{ id: 'a', selected: true }, { id: 'b', selected: false }, { id: 'c' }]
    expect(gateDragging(nodes, false).map(n => n.draggable)).toEqual([true, false, false])
  })

  test('makes no frame draggable while the pan key is held', () => {
    const nodes: TestNode[] = [{ id: 'a', selected: true, draggable: true }, { id: 'b', draggable: false }]
    expect(gateDragging(nodes, true).map(n => n.draggable)).toEqual([false, false])
  })

  test('returns the same array and nodes when nothing changes', () => {
    const nodes: TestNode[] = [{ id: 'a', selected: true, draggable: true }, { id: 'b', selected: false, draggable: false }]
    const result = gateDragging(nodes, false)
    expect(result).toBe(nodes)
  })

  test('keeps unchanged nodes by identity', () => {
    const kept: TestNode = { id: 'b', selected: false, draggable: false }
    const result = gateDragging<TestNode>([{ id: 'a', selected: true, draggable: false }, kept], false)
    expect(result[1]).toBe(kept)
    expect(result[0].draggable).toBe(true)
  })
})
