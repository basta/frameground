import { createContext } from 'react'
import type { CommentsValue } from './useComments'

export const CommentsContext = createContext<CommentsValue | null>(null)
