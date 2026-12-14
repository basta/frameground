import { memo, useCallback, useContext, useEffect, useRef } from 'react'
import { NodeResizer, useStore, type NodeProps, type OnResizeEnd, type ReactFlowState } from '@xyflow/react'
import { FRAME_TITLE_HEIGHT, type HtmlFrameData } from './HtmlFrameShape'
import { FrameEditContext } from '../context/FrameEditContext'
import { TokensSyncContext } from '../context/TokensSyncContext'
import { FrameComments } from '../comments/FrameComments'
import { shouldRenderLive } from '../lib/frameDetail'

function hoistImports(css: string): string {
  const seen = new Set<string>()
  const imports: string[] = []
  const rest: string[] = []
  for (const line of css.split('\n')) {
    if (line.trimStart().startsWith('@import')) {
      if (!seen.has(line)) { seen.add(line); imports.push(line) }
    } else {
      rest.push(line)
    }
  }
  return imports.length === 0 ? css : [...imports, ...rest].join('\n')
}

function HtmlFrameNodeComponent({ id, data, selected }: NodeProps) {
  const edit = useContext(FrameEditContext)
  const iframeRef = useRef<HTMLIFrameElement>(null)
  const { tokensCss, overridesCss } = useContext(TokensSyncContext)

  const frameData = data as unknown as HtmlFrameData

  // Run the iframe only while the frame is on or near the screen and readable
  // there, or is selected or being edited. The selector returns a boolean, so
  // panning and zooming re-render a frame only when it switches between live
  // and placeholder.
  const wasLive = useRef(false)
  const pinned = !!selected || frameData.editMode
  const live = useStore(useCallback((s: ReactFlowState) => {
    const node = s.nodeLookup.get(id)
    if (!node) return pinned
    const [tx, ty, zoom] = s.transform
    const { x, y } = node.internals.positionAbsolute
    const rect = {
      x: x * zoom + tx,
      y: y * zoom + ty,
      width: (node.measured.width ?? 0) * zoom,
      height: (node.measured.height ?? 0) * zoom,
    }
    return shouldRenderLive(rect, { width: s.width, height: s.height }, wasLive.current, pinned)
  }, [id, pinned]))
  useEffect(() => { wasLive.current = live }, [live])

  const postTokens = useCallback(() => {
    const raw = overridesCss ? `${tokensCss}\n${overridesCss}` : tokensCss
    const css = hoistImports(raw)
    iframeRef.current?.contentWindow?.postMessage({ type: 'od-tokens', css }, '*')
  }, [tokensCss, overridesCss])

  useEffect(() => { postTokens() }, [postTokens])

  const handleRefresh = useCallback(() => {
    iframeRef.current?.contentWindow?.location.reload()
  }, [])

  const handleEditName = useCallback(() => {
    const newName = prompt('Frame name:', frameData.name)
    if (newName === null || newName === frameData.name) return
    edit?.({ type: 'rename', id, name: newName })
  }, [edit, id, frameData.name])

  const handleDelete = useCallback(() => {
    if (!confirm(`Delete frame "${frameData.name}"?`)) return
    edit?.({ type: 'delete', id })
  }, [edit, id, frameData.name])

  const handleResizeEnd = useCallback<OnResizeEnd>((_, { x, y, width, height }) => {
    edit?.({
      type: 'layout',
      changes: [{ id, patch: { x, y, w: width, h: Math.max(0, height - FRAME_TITLE_HEIGHT) } }],
    })
  }, [edit, id])

  return (
    <>
      <NodeResizer isVisible={!!selected} minWidth={200} minHeight={150} onResizeEnd={handleResizeEnd} />
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          borderRadius: 8,
          overflow: 'hidden',
          boxShadow: '0 2px 12px rgba(0,0,0,0.15)',
          border: '1px solid #e0e0e0',
          background: '#fff',
        }}
      >
        <div
          style={{
            height: FRAME_TITLE_HEIGHT,
            background: '#f5f5f5',
            borderBottom: '1px solid #e0e0e0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '0 8px',
            flexShrink: 0,
          }}
        >
          <span
            onDoubleClick={handleEditName}
            style={{
              display: 'flex',
              alignItems: 'baseline',
              gap: 8,
              flex: 1,
              minWidth: 0,
              cursor: 'default',
              overflow: 'hidden',
            }}
          >
            <span
              style={{
                fontSize: 13,
                fontWeight: 600,
                color: '#333',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              {frameData.name}
            </span>
            <span
              title={frameData.file}
              style={{
                fontSize: 11,
                fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                color: '#999',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                minWidth: 0,
              }}
            >
              {frameData.file}
            </span>
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={handleRefresh}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                fontSize: 14,
                color: '#666',
                padding: '2px 6px',
                borderRadius: 4,
              }}
              title="Refresh"
            >
              ↻
            </button>
            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={handleDelete}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                fontSize: 16,
                lineHeight: 1,
                color: '#666',
                padding: '2px 6px',
                borderRadius: 4,
              }}
              title="Delete"
            >
              ×
            </button>
          </div>
        </div>
        {live ? (
          <iframe
            ref={iframeRef}
            src={frameData.url}
            sandbox="allow-scripts allow-same-origin"
            onLoad={postTokens}
            style={{
              width: '100%',
              flex: 1,
              border: 'none',
              pointerEvents: frameData.editMode ? 'auto' : 'none',
              background: '#fff',
            }}
          />
        ) : (
          <div data-testid="frame-placeholder" style={{ flex: 1, display: 'flex', containerType: 'inline-size' }}>
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '8%',
                background: '#f3f4f6',
                color: '#6b7280',
                fontSize: 'clamp(16px, 12cqw, 96px)',
                fontWeight: 700,
                lineHeight: 1.1,
                textAlign: 'center',
                overflowWrap: 'anywhere',
              }}
            >
              {frameData.name}
            </div>
          </div>
        )}
      </div>
      <FrameComments frameId={id} iframeRef={iframeRef} live={live} />
    </>
  )
}

export const HtmlFrameNode = memo(HtmlFrameNodeComponent)
