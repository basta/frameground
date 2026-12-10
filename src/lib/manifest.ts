export interface TabEntry {
  id: string
  name: string
}

export interface FrameEntry {
  id: string
  name: string
  file: string
  tab?: string
}

export interface Manifest {
  tabs?: TabEntry[]
  frames: FrameEntry[]
}

export interface LayoutEntry {
  x: number
  y: number
  w: number
  h: number
}

export type Layout = Record<string, LayoutEntry>

export { DEFAULT_LAYOUT } from '../../shared/canvasEdits.ts'
