export interface TabEntry {
  id: string
  name: string
}

export interface FrameEntry {
  id: string
  name: string
  file: string
  /** Id of the tab the frame shows on. Missing: the first tab. */
  tab?: string
}

export interface Manifest {
  /** Optional tabs that split the canvas into separate pages. */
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
