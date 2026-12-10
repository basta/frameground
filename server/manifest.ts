import fs from 'fs'
import path from 'path'
import { projectDir } from './projects.ts'
import type { FrameEntry, Manifest, TabEntry } from './types.ts'
import { TAB_NAME_MAX, frameTabId, isTabId, tabIdFromName } from '../shared/tabs.ts'

function manifestPath(projectId: string): string {
  return path.join(projectDir(projectId), 'frames.json')
}

function writeAtomic(filePath: string, data: string): void {
  const tmp = filePath + '.tmp'
  fs.writeFileSync(tmp, data)
  fs.renameSync(tmp, filePath)
}

export function readManifest(projectId: string): Manifest {
  const p = manifestPath(projectId)
  if (!fs.existsSync(p)) return { frames: [] }
  try {
    const parsed = JSON.parse(fs.readFileSync(p, 'utf-8'))
    if (!Array.isArray(parsed?.frames)) return { frames: [] }
    const { tabs, ...rest } = parsed as Manifest
    const valid = cleanTabs(tabs)
    return valid.length > 0 ? { ...rest, tabs: valid } : rest
  } catch {
    return { frames: [] }
  }
}

function cleanTabs(value: unknown): TabEntry[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const tabs: TabEntry[] = []
  for (const tab of value) {
    if (!tab || typeof tab !== 'object' || !isTabId(tab.id) || typeof tab.name !== 'string' || seen.has(tab.id)) continue
    seen.add(tab.id)
    tabs.push({ id: tab.id, name: tab.name })
  }
  return tabs
}

export function writeManifest(projectId: string, manifest: Manifest): void {
  // Tabs go first so they read as the table of contents; an empty list is dropped.
  const { tabs, ...rest } = manifest
  const out = tabs && tabs.length > 0 ? { tabs, ...rest } : rest
  writeAtomic(manifestPath(projectId), JSON.stringify(out, null, 2))
}

export class TabError extends Error {
  readonly status: 400 | 404 | 409
  constructor(status: 400 | 404 | 409, message: string) {
    super(message)
    this.status = status
  }
}

function cleanTabName(name: string): string {
  const trimmed = name.trim()
  if (!trimmed || trimmed.length > TAB_NAME_MAX) throw new TabError(400, `Tab name must be 1-${TAB_NAME_MAX} characters`)
  return trimmed
}

/** Adds a tab at the end. Frames without a tab keep showing on the first tab. */
export function addTab(projectId: string, name: string, id?: string): TabEntry {
  const m = readManifest(projectId)
  const tabs = m.tabs ?? []
  const tabName = cleanTabName(name)
  if (id !== undefined && !isTabId(id)) throw new TabError(400, 'Invalid tab id')
  const tabId = id ?? tabIdFromName(tabName, tabs.map(tab => tab.id))
  if (tabs.some(tab => tab.id === tabId)) throw new TabError(409, `Tab id already exists: ${tabId}`)
  const tab = { id: tabId, name: tabName }
  writeManifest(projectId, { ...m, tabs: [...tabs, tab] })
  return tab
}

export function renameTab(projectId: string, tabId: string, name: string): TabEntry {
  const m = readManifest(projectId)
  const tab = m.tabs?.find(t => t.id === tabId)
  if (!tab) throw new TabError(404, 'Tab not found')
  tab.name = cleanTabName(name)
  writeManifest(projectId, m)
  return tab
}

/** Removes an empty tab. A tab that still shows frames is refused, so no frame is lost or moved by surprise. */
export function removeTab(projectId: string, tabId: string): void {
  const m = readManifest(projectId)
  const tabs = m.tabs ?? []
  if (!tabs.some(tab => tab.id === tabId)) throw new TabError(404, 'Tab not found')
  const count = m.frames.filter(frame => frameTabId(tabs, frame) === tabId).length
  if (count > 0) throw new TabError(409, `Tab still has ${count} frame${count === 1 ? '' : 's'}. Move or delete them first.`)
  writeManifest(projectId, { ...m, tabs: tabs.filter(tab => tab.id !== tabId) })
}

export function hasTab(manifest: Manifest, tabId: string): boolean {
  return manifest.tabs?.some(tab => tab.id === tabId) ?? false
}

export function appendFrame(projectId: string, entry: FrameEntry): void {
  const m = readManifest(projectId)
  if (m.frames.some(f => f.id === entry.id)) {
    throw new Error(`Frame id already exists: ${entry.id}`)
  }
  m.frames.push(entry)
  writeManifest(projectId, m)
}

export function patchFrame(projectId: string, frameId: string, patch: Partial<Omit<FrameEntry, 'id'>>): FrameEntry | null {
  const m = readManifest(projectId)
  const idx = m.frames.findIndex(f => f.id === frameId)
  if (idx === -1) return null
  m.frames[idx] = { ...m.frames[idx], ...patch }
  writeManifest(projectId, m)
  return m.frames[idx]
}

export function removeFrame(projectId: string, frameId: string): FrameEntry | null {
  const m = readManifest(projectId)
  const idx = m.frames.findIndex(f => f.id === frameId)
  if (idx === -1) return null
  const [removed] = m.frames.splice(idx, 1)
  writeManifest(projectId, m)
  return removed
}
