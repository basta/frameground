import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  useKeyPress,
  Background,
  Controls,
  type NodeChange,
  type Node,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { HtmlFrameNode } from '../shapes/HtmlFrameNode'
import { useCanvasEdits } from '../hooks/useCanvasEdits'
import { useTokenSync } from '../hooks/useTokenSync'
import { useDesignDoc } from '../hooks/useDesignDoc'
import { useSuggestions } from '../hooks/useSuggestions'
import { TokensSyncContext } from '../context/TokensSyncContext'
import { FrameEditContext } from '../context/FrameEditContext'
import { ProjectEventsProvider } from '../lib/ProjectEventsProvider'
import { TokensPanel } from '../components/TokensPanel'
import { ChatDock } from '../components/ChatDock'
import { SettingsPanel } from '../components/SettingsPanel'
import { HelperLines } from '../components/HelperLines'
import { useComments } from '../comments/useComments'
import { CommentsContext } from '../comments/CommentsContext'
import { CommentPopover } from '../comments/CommentPopover'
import { FrameSearch } from '../components/FrameSearch'
import { dismissSuggestion } from '../lib/api'
import { getHelperLines } from '../lib/helperLines'
import { gateDragging } from '../lib/dragGate'
import { useSettings } from '../hooks/useSettings'
import type { LayoutChange } from '../../shared/canvasEdits.ts'

const nodeTypes = { 'html-frame': HtmlFrameNode }

function toKebab(s: string): string {
  return s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
}

function pathToCssVar(path: string[]): string {
  return '--' + path.map(toKebab).join('-')
}

function buildOverridesCss(overrides: Map<string, string>): string {
  if (overrides.size === 0) return ''
  const families: string[] = []
  const decls: string[] = []
  for (const [key, value] of overrides) {
    decls.push(`  ${pathToCssVar(key.split('.'))}: ${value};`)
    if (key.split('.').pop() === 'fontFamily' && !value.startsWith('var(')) {
      families.push(value)
    }
  }
  const imports = families
    .map(f => `@import url('https://fonts.googleapis.com/css2?family=${f.replace(/\s+/g, '+')}:wght@200;300;400;500;600;700&display=swap');`)
    .join('\n')
  const root = `:root {\n${decls.join('\n')}\n}\n`
  return imports ? `${imports}\n${root}` : root
}

function CanvasInner({ projectId }: { projectId: string }) {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>([])
  const { loading, edit, undo, redo, canUndo, canRedo, error, setLayoutInteraction } = useCanvasEdits(projectId, setNodes)
  const { tokensCss } = useTokenSync(projectId)
  const { design } = useDesignDoc(projectId)
  const { suggestions } = useSuggestions(projectId)
  const { getNodes, getViewport, fitView } = useReactFlow()

  // Click a frame to select it, then drag it. Pressing on an unselected frame
  // pans the canvas; holding Space pans even over the selection.
  const panKeyHeld = useKeyPress('Space')
  useEffect(() => {
    setNodes(nds => gateDragging(nds, panKeyHeld))
  }, [nodes, panKeyHeld, setNodes])

  const [panelOpen, setPanelOpen] = useState(false)
  const [chatOpen, setChatOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const comments = useComments(projectId)
  const { setCommentMode, show: showComment, open: openComment } = comments
  const [searchOpen, setSearchOpen] = useState(false)
  const [overrides, setOverrides] = useState<Map<string, string>>(new Map())
  const [helperLines, setHelperLines] = useState<{ horizontal?: number; vertical?: number }>({})

  const settings = useSettings(projectId)
  const { snap: snapEnabled, snapPx, fitDurationMs } = settings.global.canvas

  const overridesCss = useMemo(() => buildOverridesCss(overrides), [overrides])
  const tokensSyncValue = useMemo(() => ({ tokensCss, overridesCss }), [tokensCss, overridesCss])

  const setOverride = useCallback((path: string[], value: string | null) => {
    setOverrides(prev => {
      const next = new Map(prev)
      const key = path.join('.')
      if (value === null) next.delete(key)
      else next.set(key, value)
      return next
    })
  }, [])

  const applyVariant = useCallback((tokens: Record<string, unknown>) => {
    setOverrides(prev => {
      const next = new Map(prev)
      const visit = (val: unknown, path: string[]) => {
        if (val && typeof val === 'object' && !Array.isArray(val)) {
          for (const k of Object.keys(val as Record<string, unknown>)) {
            visit((val as Record<string, unknown>)[k], [...path, k])
          }
        } else if (typeof val === 'string' || typeof val === 'number') {
          next.set(path.join('.'), String(val))
        }
      }
      visit(tokens, [])
      return next
    })
  }, [])

  const handleDismissSuggestion = useCallback((id: string) => {
    dismissSuggestion(projectId, id).catch(() => {})
  }, [projectId])

  const resetOverrides = useCallback(() => setOverrides(new Map()), [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target
      if (target instanceof HTMLElement && (target.matches('input, textarea, select') || target.isContentEditable)) return
      if (e.defaultPrevented || e.isComposing || e.altKey) return
      if (e.metaKey || e.ctrlKey) {
        if (e.key.toLowerCase() === 'z' || e.code === 'KeyZ') {
          e.preventDefault()
          if (e.shiftKey) redo()
          else undo()
        } else if (e.key.toLowerCase() === 'k' || e.code === 'KeyK') {
          e.preventDefault()
          setSearchOpen(o => !o)
        }
        return
      }
      if (e.key === 'Escape') {
        // Like Figma: Esc closes the open comment first, then leaves comment mode.
        // A hover preview doesn't count as open.
        if (openComment && (openComment.kind === 'draft' || openComment.pinned)) showComment(null)
        else setCommentMode(false)
      } else if (e.key === 'p' || e.key === 'P') {
        e.preventDefault()
        setCommentMode(on => !on)
      } else if (e.key === 't' || e.key === 'T') {
        e.preventDefault()
        setPanelOpen(o => !o)
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault()
        setChatOpen(o => !o)
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault()
        setSettingsOpen(o => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo, setCommentMode, showComment, openComment])

  const jumpToFrame = useCallback((frameId: string) => {
    fitView({ nodes: [{ id: frameId }], duration: fitDurationMs, maxZoom: 1.2 })
  }, [fitView, fitDurationMs])

  const frameIds = useMemo(() => nodes.map(n => n.id), [nodes])
  // Threads of deleted frames have no pin, so they don't count.
  const openCommentCount = useMemo(
    () => frameIds.reduce((count, id) => count + (comments.byFrame.get(id)?.length ?? 0), 0),
    [frameIds, comments.byFrame],
  )

  const searchableFrames = useMemo(() => nodes.map(n => {
    const data = n.data as { name?: string; file?: string }
    return { id: n.id, name: data.name ?? n.id, file: data.file ?? '' }
  }), [nodes])

  // Jump to a frame from search: zoom to it and select it.
  const pickFrame = useCallback((frameId: string) => {
    setSearchOpen(false)
    setNodes(nds => nds.map(n => (n.selected ?? false) === (n.id === frameId) ? n : { ...n, selected: n.id === frameId }))
    fitView({ nodes: [{ id: frameId }], duration: fitDurationMs, maxZoom: 1.2 })
  }, [setNodes, fitView, fitDurationMs])

  const wrappedOnNodesChange = useCallback((changes: NodeChange[]) => {
    let nextLines: { horizontal?: number; vertical?: number } | null = null
    const layout: LayoutChange[] = []
    for (const change of changes) {
      if (change.type === 'dimensions' && change.resizing !== undefined) {
        setLayoutInteraction(change.id, change.resizing)
      }
      if (change.type !== 'position' || !change.position) continue
      if (change.dragging) {
        setLayoutInteraction(change.id, true)
        if (snapEnabled) {
          const zoom = getViewport().zoom
          const lines = getHelperLines(change, getNodes(), snapPx / zoom)
          if (lines.snapPosition.x !== undefined) change.position.x = lines.snapPosition.x
          if (lines.snapPosition.y !== undefined) change.position.y = lines.snapPosition.y
          nextLines = { horizontal: lines.horizontal, vertical: lines.vertical }
        } else {
          nextLines = {}
        }
      } else if (change.dragging === false) {
        setLayoutInteraction(change.id, false)
        layout.push({ id: change.id, patch: { x: change.position.x, y: change.position.y } })
        nextLines = {}
      }
    }
    if (nextLines !== null) setHelperLines(nextLines)
    onNodesChange(changes)
    if (layout.length > 0) edit({ type: 'layout', changes: layout })
  }, [onNodesChange, edit, setLayoutInteraction, getNodes, getViewport, snapEnabled, snapPx])

  const handleBeforeDelete = useCallback(async ({ nodes: deleted }: { nodes: Node[] }) => {
    const confirmed = deleted.filter(node =>
      confirm(`Delete frame "${(node.data as { name?: string }).name ?? node.id}"?`)
    )
    for (const node of confirmed) {
      edit({ type: 'delete', id: node.id })
    }
    return false
  }, [edit])

  return (
    <FrameEditContext.Provider value={edit}>
    <CommentsContext.Provider value={comments}>
    <TokensSyncContext.Provider value={tokensSyncValue}>
    <div style={{ position: 'fixed', inset: 0, display: 'flex' }}>
      <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
        <div
          style={{
            position: 'absolute',
            top: 12,
            left: 12,
            zIndex: 10,
            background: 'rgba(255,255,255,0.9)',
            padding: '6px 12px',
            borderRadius: 6,
            boxShadow: '0 1px 4px rgba(0,0,0,0.1)',
            fontSize: 13,
            fontFamily: '-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif',
          }}
        >
          <Link to="/" style={{ color: '#666', textDecoration: 'none' }}>← Projects</Link>
          <span style={{ margin: '0 8px', color: '#ccc' }}>/</span>
          <span style={{ fontWeight: 600 }}>{projectId}</span>
        </div>
        <div
          style={{
            position: 'absolute',
            top: 12,
            right: 12,
            zIndex: 10,
            display: 'flex',
            gap: 8,
            alignItems: 'center',
          }}
        >
          {loading && <span style={{ fontSize: 13, color: '#666' }}>Loading…</span>}
          {error && <span role="alert" style={historyErrorStyle}>{error}</span>}
          <div role="group" aria-label="Edit history" style={{ display: 'flex', gap: 4 }}>
            <button
              type="button"
              aria-label="Undo"
              aria-keyshortcuts="Control+Z Meta+Z"
              title="Undo (⌘Z / Ctrl+Z)"
              onClick={undo}
              disabled={!canUndo}
              style={{ ...historyButtonStyle, opacity: canUndo ? 1 : 0.45 }}
            >
              ↶
            </button>
            <button
              type="button"
              aria-label="Redo"
              aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z"
              title="Redo (⌘⇧Z / Ctrl+Shift+Z)"
              onClick={redo}
              disabled={!canRedo}
              style={{ ...historyButtonStyle, opacity: canRedo ? 1 : 0.45 }}
            >
              ↷
            </button>
          </div>
          <button
            onClick={() => setSearchOpen(true)}
            title="Find a frame (⌘K / Ctrl+K)"
            style={toolbarBtnStyle}
          >
            Search
          </button>
          <button
            onClick={() => setCommentMode(on => !on)}
            title="Comment mode: click a frame to leave a comment for the agent (P)"
            aria-keyshortcuts="P"
            aria-pressed={comments.commentMode}
            style={comments.commentMode ? { ...toolbarBtnStyle, background: '#2563eb', color: '#fff', borderColor: '#2563eb' } : toolbarBtnStyle}
          >
            Comment{openCommentCount > 0 ? ` · ${openCommentCount}` : ''}
          </button>
          {!chatOpen && (
            <button
              onClick={() => setChatOpen(true)}
              title="Chat (C)"
              style={toolbarBtnStyle}
            >
              Chat
            </button>
          )}
          {!panelOpen && (
            <button
              onClick={() => setPanelOpen(true)}
              title="Tokens (T)"
              style={toolbarBtnStyle}
            >
              Tokens
            </button>
          )}
          {!settingsOpen && (
            <button
              onClick={() => setSettingsOpen(true)}
              title="Settings (S)"
              style={toolbarBtnStyle}
            >
              Settings
            </button>
          )}
        </div>
        <ReactFlow
          nodes={nodes}
          edges={[]}
          onNodesChange={wrappedOnNodesChange}
          onBeforeDelete={handleBeforeDelete}
          nodeTypes={nodeTypes}
          nodesConnectable={false}
          nodesDraggable={false}
          fitView
          minZoom={0.02}
          maxZoom={4}
          onNodeDoubleClick={(_, node) => {
            setNodes(nds => nds.map(n =>
              n.id === node.id ? { ...n, data: { ...n.data, editMode: true } } : n
            ))
          }}
          onPaneClick={() => {
            showComment(null)
            setNodes(nds => nds.map(n =>
              n.data.editMode ? { ...n, data: { ...n.data, editMode: false } } : n
            ))
          }}
        >
          <Background />
          <Controls />
          <HelperLines horizontal={helperLines.horizontal} vertical={helperLines.vertical} />
          <CommentPopover />
        </ReactFlow>
        {searchOpen && (
          <FrameSearch frames={searchableFrames} onPick={pickFrame} onClose={() => setSearchOpen(false)} />
        )}
      </div>
      {panelOpen && (
        <TokensPanel
          projectId={projectId}
          design={design}
          overrides={overrides}
          suggestions={suggestions}
          onSetOverride={setOverride}
          onApplyVariant={applyVariant}
          onDismissSuggestion={handleDismissSuggestion}
          onReset={resetOverrides}
          onClose={() => setPanelOpen(false)}
        />
      )}
      {chatOpen && (
        <ChatDock
          projectId={projectId}
          frameIds={frameIds}
          onClose={() => setChatOpen(false)}
          onJumpToFrame={jumpToFrame}
        />
      )}
      {settingsOpen && (
        <SettingsPanel
          projectId={projectId}
          settings={settings}
          design={design}
          frameCount={nodes.length}
          onClose={() => setSettingsOpen(false)}
        />
      )}
    </div>
    </TokensSyncContext.Provider>
    </CommentsContext.Provider>
    </FrameEditContext.Provider>
  )
}

const toolbarBtnStyle: React.CSSProperties = {
  background: 'rgba(255,255,255,0.9)',
  border: '1px solid #d8d8d8',
  borderRadius: 6,
  padding: '6px 10px',
  fontSize: 12,
  cursor: 'pointer',
  fontFamily: '-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif',
  boxShadow: '0 1px 4px rgba(0,0,0,0.1)',
}

const historyButtonStyle: React.CSSProperties = {
  ...toolbarBtnStyle,
  lineHeight: '14px',
  fontSize: 16,
}

const historyErrorStyle: React.CSSProperties = {
  ...toolbarBtnStyle,
  color: '#a22',
  cursor: 'default',
  maxWidth: 260,
}

export function Canvas() {
  const { projectId } = useParams<{ projectId: string }>()
  if (!projectId) return <div>Missing project id</div>
  return (
    <ProjectEventsProvider projectId={projectId}>
      <ReactFlowProvider key={projectId}>
        <CanvasInner projectId={projectId} />
      </ReactFlowProvider>
    </ProjectEventsProvider>
  )
}
