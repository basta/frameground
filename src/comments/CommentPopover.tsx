import { useContext, useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { ViewportPortal, useInternalNode, useStore, type ReactFlowState } from '@xyflow/react'
import { CommentsContext } from './CommentsContext'
import { FRAME_TITLE_HEIGHT } from '../shapes/HtmlFrameShape'
import type { CommentMessage } from '../lib/api'
import { useFrameScroll } from './frameScroll'

/** Matches TEXT_MAX in server/comments.ts. */
const COMMENT_TEXT_MAX = 4000
const FONT = '-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif'
const zoomSelector = (s: ReactFlowState) => s.transform[2]
const stop = (e: { stopPropagation: () => void }) => e.stopPropagation()

/**
 * The open comment thread, or the box for a new comment, drawn next to its
 * pin. It lives in the viewport portal, above every frame, so neighbouring
 * frames never cover it; it is counter-scaled to keep a constant size.
 */
export function CommentPopover() {
  const comments = useContext(CommentsContext)
  const open = comments?.open ?? null
  const thread = comments?.openThread ?? null
  const frameId = open?.kind === 'draft' ? open.frameId : thread?.frameId ?? ''
  const node = useInternalNode(frameId)
  const zoom = useStore(zoomSelector)
  const scroll = useFrameScroll(frameId)
  if (!comments || !open || !node || (open.kind === 'thread' && !thread)) return null

  const at = open.kind === 'draft' ? open : thread!
  const { x: nx, y: ny } = node.internals.positionAbsolute
  const frameName = (node.data as { name?: string }).name ?? frameId

  return (
    <ViewportPortal>
      <div
        className="nodrag nopan nowheel"
        role="dialog"
        aria-label={open.kind === 'draft' ? 'New comment' : 'Comment thread'}
        onMouseEnter={() => open.kind === 'thread' && comments.hover(thread!.id)}
        onMouseLeave={() => open.kind === 'thread' && !open.pinned && comments.hover(null)}
        onPointerDown={stop}
        onMouseDown={stop}
        onClick={stop}
        onDoubleClick={stop}
        onWheel={stop}
        style={{
          position: 'absolute',
          left: nx + at.x - scroll.x,
          top: ny + FRAME_TITLE_HEIGHT + at.y - scroll.y,
          transform: `scale(${1 / zoom}) translate(36px, -28px)`,
          transformOrigin: '0 0',
          zIndex: 10000,
          width: 300,
          background: '#fff',
          borderRadius: 10,
          boxShadow: '0 8px 30px rgba(0,0,0,0.25)',
          fontFamily: FONT,
          fontSize: 13,
          color: '#111',
          pointerEvents: 'all',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '8px 8px 8px 12px', borderBottom: '1px solid #eee' }}>
          <span style={{ flex: 1, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{frameName}</span>
          {open.kind === 'thread' && (
            <>
              <button type="button" title="Resolve" aria-label="Resolve" onClick={() => comments.resolve(thread!.id).catch(() => {})} style={iconButton}>✓</button>
              <button type="button" title="Delete thread" aria-label="Delete thread" onClick={() => { if (confirm('Delete this comment thread?')) comments.remove(thread!.id).catch(() => {}) }} style={iconButton}>🗑</button>
            </>
          )}
          <button type="button" title="Close" aria-label="Close" onClick={() => comments.show(null)} style={iconButton}>×</button>
        </div>
        {open.kind === 'thread' && (
          <div style={{ maxHeight: 260, overflowY: 'auto', padding: '4px 12px' }}>
            {thread!.target?.text && (
              <div style={{ margin: '6px 0', color: '#888', fontSize: 11 }} title={thread!.target.selector}>
                On <code>{thread!.target.tag}</code> “{thread!.target.text}”
              </div>
            )}
            {thread!.messages.map(m => <Message key={m.id || m.createdAt} message={m} />)}
          </div>
        )}
        <Composer
          key={open.kind === 'draft' ? `draft-${open.x}-${open.y}` : thread!.id}
          placeholder={open.kind === 'draft' ? 'Add a comment for the agent…' : 'Reply…'}
          submitLabel={open.kind === 'draft' ? 'Comment' : 'Reply'}
          autoFocus={open.kind === 'draft' || open.pinned}
          onFocus={() => open.kind === 'thread' && !open.pinned && comments.show({ ...open, pinned: true })}
          onCancel={() => comments.show(null)}
          onSubmit={text => open.kind === 'draft' ? comments.submitDraft(text) : comments.reply(thread!.id, text)}
        />
        {comments.error && <div role="alert" style={{ padding: '0 12px 10px', color: '#b91c1c', fontSize: 12 }}>{comments.error}</div>}
      </div>
    </ViewportPortal>
  )
}

function Message({ message }: { message: CommentMessage }) {
  const when = message.createdAt ? new Date(message.createdAt) : null
  return (
    <div style={{ padding: '8px 0', borderBottom: '1px solid #f3f3f3' }}>
      <div style={{ display: 'flex', gap: 6, alignItems: 'baseline', marginBottom: 2 }}>
        <span style={{ fontWeight: 600, color: message.author === 'user' ? '#111' : '#7c3aed' }}>{message.author}</span>
        {when && !Number.isNaN(when.getTime()) && (
          <span style={{ color: '#999', fontSize: 11 }}>{when.toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}</span>
        )}
      </div>
      <div style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{message.text}</div>
    </div>
  )
}

function Composer({ placeholder, submitLabel, autoFocus, onFocus, onCancel, onSubmit }: {
  placeholder: string; submitLabel: string; autoFocus: boolean
  onFocus: () => void; onCancel: () => void; onSubmit: (text: string) => Promise<void>
}) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (autoFocus) ref.current?.focus() }, [autoFocus])

  const submit = async () => {
    if (!text.trim() || busy) return
    setBusy(true)
    try {
      await onSubmit(text)
      setText('')
    } catch { /* the error is shown below */ } finally {
      setBusy(false)
    }
  }

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    e.stopPropagation()
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void submit()
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onCancel()
    }
  }

  return (
    <div style={{ display: 'flex', gap: 6, padding: 10, alignItems: 'flex-end' }}>
      <textarea
        ref={ref}
        rows={2}
        value={text}
        maxLength={COMMENT_TEXT_MAX}
        placeholder={placeholder}
        aria-label={placeholder}
        onFocus={onFocus}
        onChange={e => setText(e.target.value)}
        onKeyDown={onKeyDown}
        style={{ flex: 1, resize: 'none', border: '1px solid #ddd', borderRadius: 6, padding: '6px 8px', fontFamily: FONT, fontSize: 13, outline: 'none' }}
      />
      <button
        type="button"
        disabled={!text.trim() || busy}
        onClick={() => void submit()}
        style={{ border: 'none', borderRadius: 6, padding: '7px 10px', background: text.trim() ? '#2563eb' : '#cbd5e1', color: '#fff', fontSize: 12, fontWeight: 600, cursor: text.trim() ? 'pointer' : 'default' }}
      >
        {submitLabel}
      </button>
    </div>
  )
}

const iconButton: React.CSSProperties = {
  border: 'none',
  background: 'transparent',
  borderRadius: 6,
  minWidth: 26,
  height: 26,
  fontSize: 14,
  color: '#555',
  cursor: 'pointer',
}
