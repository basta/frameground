import { useMemo, useState, type KeyboardEvent } from 'react'
import { searchFrames, type SearchableFrame } from '../lib/frameSearch'

interface FrameSearchProps {
  frames: SearchableFrame[]
  onPick: (frameId: string) => void
  onClose: () => void
}

const FONT = '-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif'
const MAX_RESULTS = 50

/** Cmd/Ctrl+K: find a frame by name, id or file and jump to it. */
export function FrameSearch({ frames, onPick, onClose }: FrameSearchProps) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const results = useMemo(() => searchFrames(frames, query).slice(0, MAX_RESULTS), [frames, query])
  const current = Math.min(active, Math.max(results.length - 1, 0))

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (results.length === 0) return
      const step = e.key === 'ArrowDown' ? 1 : -1
      setActive((current + step + results.length) % results.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (results[current]) onPick(results[current].id)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      onClose()
    }
  }

  return (
    <div style={backdropStyle} onMouseDown={onClose}>
      <div role="dialog" aria-label="Find a frame" style={panelStyle} onMouseDown={e => e.stopPropagation()}>
        <input
          autoFocus
          type="search"
          placeholder="Find a frame…"
          aria-label="Find a frame"
          aria-controls="frame-search-results"
          aria-activedescendant={results[current] ? `frame-search-${results[current].id}` : undefined}
          value={query}
          onChange={e => { setQuery(e.target.value); setActive(0) }}
          onKeyDown={onKeyDown}
          style={inputStyle}
        />
        <div id="frame-search-results" role="listbox" style={listStyle}>
          {results.length === 0 && <div style={emptyStyle}>No frames match.</div>}
          {results.map((frame, i) => (
            <div
              key={frame.id}
              id={`frame-search-${frame.id}`}
              role="option"
              aria-selected={i === current}
              onMouseEnter={() => setActive(i)}
              onClick={() => onPick(frame.id)}
              style={{ ...rowStyle, background: i === current ? '#eef2ff' : 'transparent' }}
            >
              <span style={{ fontWeight: 600, color: '#111' }}>{frame.name}</span>
              <span style={{ color: '#888', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 11 }}>
                {frame.file}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

const backdropStyle: React.CSSProperties = {
  position: 'absolute',
  inset: 0,
  zIndex: 30,
  background: 'rgba(0,0,0,0.15)',
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'flex-start',
  paddingTop: '12vh',
}

const panelStyle: React.CSSProperties = {
  width: 'min(520px, calc(100% - 32px))',
  background: '#fff',
  borderRadius: 10,
  boxShadow: '0 12px 40px rgba(0,0,0,0.25)',
  overflow: 'hidden',
  fontFamily: FONT,
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '14px 16px',
  border: 'none',
  borderBottom: '1px solid #eee',
  outline: 'none',
  fontSize: 15,
  fontFamily: FONT,
}

const listStyle: React.CSSProperties = {
  maxHeight: '50vh',
  overflowY: 'auto',
  padding: 6,
}

const rowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'baseline',
  justifyContent: 'space-between',
  gap: 12,
  padding: '8px 10px',
  borderRadius: 6,
  fontSize: 13,
  cursor: 'pointer',
}

const emptyStyle: React.CSSProperties = {
  padding: '12px 10px',
  color: '#888',
  fontSize: 13,
}
