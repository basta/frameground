import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  createComment, deleteComment, fetchComments, replyToComment, setCommentResolved,
  type CommentTarget, type CommentThread,
} from '../lib/api'
import { useProjectEvent } from '../lib/projectEvents'

/** A thread shown in the popover, or a new comment being written. */
export type OpenComment =
  | { kind: 'thread'; id: string; pinned: boolean }
  | { kind: 'draft'; frameId: string; x: number; y: number; target?: CommentTarget }

export interface CommentsValue {
  commentMode: boolean
  setCommentMode: (on: boolean | ((on: boolean) => boolean)) => void
  /** Open threads by frame id. Resolved threads aren't shown on the canvas. */
  byFrame: Map<string, CommentThread[]>
  open: OpenComment | null
  openThread: CommentThread | null
  show: (open: OpenComment | null) => void
  /** Hover preview: opens a thread unless another one is pinned open; null schedules closing it. */
  hover: (threadId: string | null) => void
  startDraft: (frameId: string, x: number, y: number, target?: CommentTarget) => void
  submitDraft: (text: string) => Promise<void>
  reply: (threadId: string, text: string) => Promise<void>
  resolve: (threadId: string) => Promise<void>
  remove: (threadId: string) => Promise<void>
  error: string | null
}

const HOVER_CLOSE_MS = 250

/** The server's `{ error }` message from a failed request, not the raw response. */
function readableError(e: unknown): string {
  const message = e instanceof Error ? e.message : ''
  const body = message.indexOf('{')
  if (body >= 0) {
    try {
      const parsed = JSON.parse(message.slice(body)) as { error?: unknown }
      if (typeof parsed.error === 'string' && parsed.error) return parsed.error
    } catch { /* not JSON */ }
  }
  return 'Could not save the comment.'
}

export function useComments(projectId: string): CommentsValue {
  const [threads, setThreads] = useState<CommentThread[]>([])
  const [commentMode, setCommentMode] = useState(false)
  const [open, setOpen] = useState<OpenComment | null>(null)
  const [error, setError] = useState<string | null>(null)
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const reload = useCallback(() => {
    fetchComments(projectId).then(({ threads: list }) => setThreads(list)).catch(() => { /* keep last */ })
  }, [projectId])

  useEffect(() => { reload() }, [reload])
  useProjectEvent('comments-changed', reload)

  const byFrame = useMemo(() => {
    const map = new Map<string, CommentThread[]>()
    for (const t of threads) {
      if (t.resolved) continue
      const list = map.get(t.frameId)
      if (list) list.push(t)
      else map.set(t.frameId, [t])
    }
    return map
  }, [threads])

  // A thread resolved or deleted elsewhere closes: its pin is gone too.
  const openThread = open?.kind === 'thread' ? threads.find(t => t.id === open.id && !t.resolved) ?? null : null

  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current)
    closeTimer.current = null
  }

  const show = useCallback((next: OpenComment | null) => {
    cancelClose()
    setError(null)
    setOpen(next)
  }, [])

  const hover = useCallback((threadId: string | null) => {
    cancelClose()
    if (threadId !== null) {
      setOpen(cur => (cur && (cur.kind === 'draft' || cur.pinned)) ? cur : { kind: 'thread', id: threadId, pinned: false })
      return
    }
    closeTimer.current = setTimeout(() => {
      setOpen(cur => (cur?.kind === 'thread' && !cur.pinned) ? null : cur)
    }, HOVER_CLOSE_MS)
  }, [])

  const run = useCallback(async (action: () => Promise<unknown>) => {
    try {
      await action()
      setError(null)
    } catch (e) {
      setError(readableError(e))
      throw e
    } finally {
      reload()
    }
  }, [reload])

  const startDraft = useCallback((frameId: string, x: number, y: number, target?: CommentTarget) => {
    show({ kind: 'draft', frameId, x, y, target })
  }, [show])

  const submitDraft = useCallback(async (text: string) => {
    if (open?.kind !== 'draft') return
    const { frameId, x, y, target } = open
    let created: CommentThread | null = null
    await run(async () => { created = await createComment(projectId, { frameId, x, y, text, target }) })
    if (created) show({ kind: 'thread', id: (created as CommentThread).id, pinned: true })
  }, [open, projectId, run, show])

  const reply = useCallback(async (threadId: string, text: string) => {
    await run(() => replyToComment(projectId, threadId, text))
  }, [projectId, run])

  const resolve = useCallback(async (threadId: string) => {
    await run(() => setCommentResolved(projectId, threadId, true))
    show(null)
  }, [projectId, run, show])

  const remove = useCallback(async (threadId: string) => {
    await run(() => deleteComment(projectId, threadId))
    show(null)
  }, [projectId, run, show])

  return {
    commentMode, setCommentMode, byFrame,
    open, openThread, show, hover, startDraft, submitDraft, reply, resolve, remove, error,
  }
}
