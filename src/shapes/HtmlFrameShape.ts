import type { Node } from '@xyflow/react'

export const HTML_FRAME_TYPE = 'html-frame' as const
export const FRAME_TITLE_HEIGHT = 32

export type HtmlFrameData = {
  name: string
  file: string
  url: string
  editMode: boolean
  /** The tab the frame shows on, or null when the project has no tabs. */
  tab: string | null
}

export type HtmlFrameNode = Node<HtmlFrameData, typeof HTML_FRAME_TYPE>
