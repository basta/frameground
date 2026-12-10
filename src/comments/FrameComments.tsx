import { useContext, type MouseEvent, type RefObject } from 'react'
import { useStore, type ReactFlowState } from '@xyflow/react'
import { CommentsContext } from './CommentsContext'
import { FRAME_TITLE_HEIGHT } from '../shapes/HtmlFrameShape'
import { describeTarget } from '../lib/cssPath'

const zoomSelector = (s: ReactFlowState) => s.transform[2]
const stop = (e: { stopPropagation: () => void }) => e.stopPropagation()

/**
 * Comment pins on one frame, and in comment mode a layer that places a new
 * pin where you click. Pins are positioned inside the frame, so they move
 * and stay put with it; they are counter-scaled to keep a constant size on
 * screen at any zoom.
 */
export function FrameComments({ frameId, iframeRef }: { frameId: string; iframeRef: RefObject<HTMLIFrameElement | null> }) {
  const comments = useContext(CommentsContext)
  const threads = comments?.byFrame.get(frameId)
  const commentMode = comments?.commentMode ?? false
  const zoom = useStore(zoomSelector)
  if (!comments || (!threads && !commentMode)) return null

  const place = (e: MouseEvent<HTMLDivElement>) => {
    e.stopPropagation()
    const layer = e.currentTarget
    const rect = layer.getBoundingClientRect()
    const scale = rect.width / layer.offsetWidth || 1
    const x = (e.clientX - rect.left) / scale
    const y = (e.clientY - rect.top) / scale
    let target
    try {
      // Frames are served from this origin, so their document is readable.
      target = describeTarget(iframeRef.current?.contentDocument?.elementFromPoint(x, y) ?? null)
    } catch { /* not readable: the pin keeps its coordinates only */ }
    comments.startDraft(frameId, x, y, target)
  }

  const draft = comments.open?.kind === 'draft' && comments.open.frameId === frameId ? comments.open : null

  return (
    <div style={{ position: 'absolute', left: 0, right: 0, top: FRAME_TITLE_HEIGHT, bottom: 0, pointerEvents: 'none' }}>
      {commentMode && (
        <div
          className="nodrag nopan"
          data-testid="comment-layer"
          title="Click to comment"
          onClick={place}
          onDoubleClick={stop}
          onPointerDown={stop}
          style={{ position: 'absolute', inset: 0, cursor: 'crosshair', pointerEvents: 'auto' }}
        />
      )}
      {threads?.map((thread, i) => (
        <Pin
          key={thread.id}
          x={thread.x}
          y={thread.y}
          zoom={zoom}
          label={String(i + 1)}
          count={thread.messages.length}
          active={comments.open?.kind === 'thread' && comments.open.id === thread.id}
          onEnter={() => comments.hover(thread.id)}
          onLeave={() => comments.hover(null)}
          onClick={() => comments.show({ kind: 'thread', id: thread.id, pinned: true })}
        />
      ))}
      {draft && <Pin x={draft.x} y={draft.y} zoom={zoom} label="+" count={0} active />}
    </div>
  )
}

function Pin({ x, y, zoom, label, count, active, onEnter, onLeave, onClick }: {
  x: number; y: number; zoom: number; label: string; count: number; active: boolean
  onEnter?: () => void; onLeave?: () => void; onClick?: () => void
}) {
  return (
    <div style={{ position: 'absolute', left: x, top: y, width: 0, height: 0 }}>
      <button
        type="button"
        className="nodrag nopan"
        data-testid="comment-pin"
        aria-label={count > 0 ? `Comment ${label}, ${count} message${count === 1 ? '' : 's'}` : 'New comment'}
        onMouseEnter={onEnter}
        onMouseLeave={onLeave}
        onClick={e => { e.stopPropagation(); onClick?.() }}
        onPointerDown={stop}
        onDoubleClick={stop}
        style={{
          position: 'absolute',
          left: 0,
          bottom: 0,
          transform: `scale(${1 / zoom})`,
          transformOrigin: '0 100%',
          minWidth: 28,
          height: 28,
          padding: '0 8px',
          borderRadius: '14px 14px 14px 2px',
          border: '2px solid #fff',
          background: active ? '#1d4ed8' : '#2563eb',
          color: '#fff',
          fontSize: 12,
          fontWeight: 700,
          fontFamily: '-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif',
          boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
          cursor: 'pointer',
          pointerEvents: 'auto',
        }}
      >
        {label}
      </button>
    </div>
  )
}
