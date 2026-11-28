import type { Node } from '@xyflow/react'

export const HTML_FRAME_TYPE = 'html-frame' as const
export const FRAME_TITLE_HEIGHT = 32

export type HtmlFrameData = {
  name: string
  file: string
  url: string
  editMode: boolean
}

export type HtmlFrameNode = Node<HtmlFrameData, typeof HTML_FRAME_TYPE>
