import { createContext } from 'react'
import type { CanvasEdit } from '../../shared/canvasEdits.ts'

export const FrameEditContext = createContext<((edit: CanvasEdit) => void) | null>(null)
