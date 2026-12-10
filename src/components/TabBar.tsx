import { useRef, type KeyboardEvent } from 'react'
import type { TabEntry } from '../lib/manifest'

interface TabBarProps {
  tabs: TabEntry[]
  activeTab: string | null
  counts: Map<string, number>
  onSelect: (tabId: string) => void
  onAdd: () => void
  onRename: (tab: TabEntry) => void
  onDelete: (tab: TabEntry) => void
}

const FONT = '-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif'

/**
 * Tabs split one project's canvas into pages. Each tab shows only its own
 * frames. Double-click a tab to rename it; an empty tab can be deleted.
 */
export function TabBar({ tabs, activeTab, counts, onSelect, onAdd, onRename, onDelete }: TabBarProps) {
  const listRef = useRef<HTMLDivElement>(null)

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const index = tabs.findIndex(tab => tab.id === activeTab)
    if (index === -1) return
    let next = -1
    if (e.key === 'ArrowRight') next = (index + 1) % tabs.length
    else if (e.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = tabs.length - 1
    if (next === -1) return
    e.preventDefault()
    onSelect(tabs[next].id)
    listRef.current?.querySelector<HTMLButtonElement>(`[data-tab-id="${tabs[next].id}"]`)?.focus()
  }

  return (
    <div style={barStyle}>
      {tabs.length > 0 && (
        <div ref={listRef} role="tablist" aria-label="Canvas tabs" onKeyDown={onKeyDown} style={listStyle}>
          {tabs.map(tab => {
            const selected = tab.id === activeTab
            const count = counts.get(tab.id) ?? 0
            return (
              <span key={tab.id} style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
                <button
                  type="button"
                  role="tab"
                  data-tab-id={tab.id}
                  aria-selected={selected}
                  aria-label={`${tab.name}, ${count} frame${count === 1 ? '' : 's'}`}
                  tabIndex={selected ? 0 : -1}
                  title={`${tab.name} · double-click to rename`}
                  onClick={() => onSelect(tab.id)}
                  onDoubleClick={() => onRename(tab)}
                  style={{
                    ...tabStyle,
                    background: selected ? '#fff' : 'transparent',
                    boxShadow: selected ? '0 1px 2px rgba(0,0,0,0.12)' : 'none',
                    color: selected ? '#111' : '#555',
                    fontWeight: selected ? 600 : 500,
                  }}
                >
                  {tab.name}
                  <span style={{ color: '#888', fontWeight: 400, fontVariantNumeric: 'tabular-nums' }}>{count}</span>
                </button>
                {selected && count === 0 && (
                  <button
                    type="button"
                    aria-label={`Delete tab ${tab.name}`}
                    title="Delete this empty tab"
                    onClick={() => onDelete(tab)}
                    style={iconButtonStyle}
                  >
                    ×
                  </button>
                )}
              </span>
            )
          })}
        </div>
      )}
      <button type="button" onClick={onAdd} title="Add tab" aria-label="Add tab" style={iconButtonStyle}>
        +{tabs.length === 0 && <span style={{ fontSize: 12, marginLeft: 4 }}>Add tab</span>}
      </button>
    </div>
  )
}

const barStyle: React.CSSProperties = {
  position: 'absolute',
  top: 52,
  left: 12,
  zIndex: 10,
  maxWidth: 'calc(100% - 24px)',
  display: 'flex',
  alignItems: 'center',
  gap: 4,
  padding: 3,
  background: 'rgba(240,240,240,0.92)',
  borderRadius: 8,
  boxShadow: '0 1px 4px rgba(0,0,0,0.1)',
  fontFamily: FONT,
  fontSize: 12,
}

const listStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 2,
  overflowX: 'auto',
  minWidth: 0,
  scrollbarWidth: 'thin',
}

const tabStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: 6,
  height: 26,
  padding: '0 10px',
  border: 'none',
  borderRadius: 6,
  fontSize: 12,
  fontFamily: FONT,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
}

const iconButtonStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  height: 26,
  minWidth: 26,
  justifyContent: 'center',
  padding: '0 6px',
  border: 'none',
  borderRadius: 6,
  background: 'transparent',
  color: '#555',
  fontSize: 15,
  fontFamily: FONT,
  cursor: 'pointer',
  flexShrink: 0,
}
