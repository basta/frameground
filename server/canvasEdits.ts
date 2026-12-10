import fs from 'fs'
import { DEFAULT_LAYOUT, LAYOUT_FIELDS, type CanvasEdit, type LayoutChange, type LayoutPatch } from '../shared/canvasEdits.ts'
import { readLayout, writeLayout } from './layout.ts'
import { readManifest, writeManifest } from './manifest.ts'
import { resolveFrameFile, validProjectId } from './projects.ts'
import type { FrameEntry, Layout, LayoutEntry, Manifest } from './types.ts'
import { isTabId } from '../shared/tabs.ts'

export class CanvasEditConflict extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isFrameId(value: unknown): value is string {
  return typeof value === 'string' && validProjectId(value)
}

function isFrame(value: unknown): value is FrameEntry {
  return isRecord(value) && isFrameId(value.id)
    && typeof value.name === 'string' && typeof value.file === 'string'
    && (value.tab === undefined || isTabId(value.tab))
}

function isTabOrNull(value: unknown): value is string | null {
  return value === null || isTabId(value)
}

function isLayoutPatch(value: unknown): value is LayoutPatch {
  return isRecord(value) && Object.entries(value).every(([field, number]) =>
    LAYOUT_FIELDS.some(key => key === field) && typeof number === 'number' && Number.isFinite(number),
  )
}

function isStoredLayout(value: unknown): value is LayoutEntry | null {
  return value === null || (isLayoutPatch(value) && LAYOUT_FIELDS.every(field => value[field] !== undefined))
}

function isLayoutChange(value: unknown): value is LayoutChange {
  return isRecord(value) && isFrameId(value.id) && isLayoutPatch(value.patch)
    && (value.expected === undefined || isLayoutPatch(value.expected))
}

export function isCanvasEdit(value: unknown): value is CanvasEdit {
  if (!isRecord(value)) return false
  switch (value.type) {
    case 'layout':
      return Array.isArray(value.changes) && value.changes.every(isLayoutChange)
        && new Set(value.changes.map(change => change.id)).size === value.changes.length
    case 'rename':
      return isFrameId(value.id) && typeof value.name === 'string'
        && (value.expectedName === undefined || typeof value.expectedName === 'string')
    case 'move':
      return isFrameId(value.id) && isTabOrNull(value.tab)
        && (value.expectedTab === undefined || isTabOrNull(value.expectedTab))
    case 'delete':
      return isFrameId(value.id) && (value.expected === undefined || (
        isRecord(value.expected) && isFrame(value.expected.frame) && isStoredLayout(value.expected.layout)
      ))
    case 'restore':
      return isFrame(value.frame) && isStoredLayout(value.layout)
        && typeof value.index === 'number' && Number.isSafeInteger(value.index) && value.index >= 0
    default:
      return false
  }
}

function storedLayout(layout: Layout, id: string): LayoutEntry | null {
  return Object.hasOwn(layout, id) ? { ...DEFAULT_LAYOUT, ...layout[id] } : null
}

function matchesLayout(layout: LayoutEntry, expected: LayoutPatch): boolean {
  return LAYOUT_FIELDS.every(key => expected[key] === undefined || expected[key] === layout[key])
}

function changeLayout(projectId: string, changes: LayoutChange[]): CanvasEdit | null {
  const { frames } = readManifest(projectId)
  const ids = new Set(frames.map(frame => frame.id))
  const layout = readLayout(projectId)
  const inverse: LayoutChange[] = []

  for (const { id, patch, expected } of changes) {
    if (!ids.has(id)) throw new CanvasEditConflict('The frame is no longer on the canvas.')
    const before = storedLayout(layout, id) ?? DEFAULT_LAYOUT
    if (expected && !matchesLayout(before, expected)) {
      throw new CanvasEditConflict('The frame layout has changed since this edit.')
    }

    const previous: LayoutPatch = {}
    const changed: LayoutPatch = {}
    for (const key of LAYOUT_FIELDS) {
      if (patch[key] === undefined || patch[key] === before[key]) continue
      previous[key] = before[key]
      changed[key] = patch[key]
    }
    if (Object.keys(changed).length === 0) continue
    layout[id] = { ...before, ...changed }
    inverse.push({ id, patch: previous, expected: changed })
  }

  if (inverse.length === 0) return null
  writeLayout(projectId, layout)
  return { type: 'layout', changes: inverse }
}

function saveFrameMembership(projectId: string, manifest: Manifest, layout: Layout, nextLayout: Layout) {
  if (nextLayout !== layout) writeLayout(projectId, nextLayout)
  try {
    writeManifest(projectId, manifest)
  } catch (error) {
    if (nextLayout !== layout) writeLayout(projectId, layout)
    throw error
  }
}

export function applyCanvasEdit(projectId: string, edit: CanvasEdit): CanvasEdit | null {
  if (edit.type === 'layout') return changeLayout(projectId, edit.changes)

  const manifest = readManifest(projectId)
  if (edit.type === 'restore') {
    const { id, name, file, tab } = edit.frame
    if (manifest.frames.some(frame => frame.id === id)) {
      throw new CanvasEditConflict('A frame with this ID already exists.')
    }
    const filename = resolveFrameFile(projectId, file)
    if (!filename || !fs.statSync(filename, { throwIfNoEntry: false })?.isFile()) {
      throw new CanvasEditConflict('The frame file is no longer available.')
    }

    const layout = readLayout(projectId)
    if (Object.hasOwn(layout, id)) throw new CanvasEditConflict('A layout for this frame already exists.')
    const frame: FrameEntry = tab === undefined ? { id, name, file } : { id, name, file, tab }
    manifest.frames.splice(edit.index, 0, frame)
    const nextLayout = edit.layout === null ? layout : { ...layout, [id]: edit.layout }
    saveFrameMembership(projectId, manifest, layout, nextLayout)
    return { type: 'delete', id, expected: { frame, layout: edit.layout } }
  }

  const index = manifest.frames.findIndex(frame => frame.id === edit.id)
  const frame = manifest.frames[index]
  if (!frame) throw new CanvasEditConflict('The frame is no longer on the canvas.')

  if (edit.type === 'rename') {
    if (edit.expectedName !== undefined && frame.name !== edit.expectedName) {
      throw new CanvasEditConflict('The frame name has changed since this edit.')
    }
    if (frame.name === edit.name) return null
    manifest.frames[index] = { ...frame, name: edit.name }
    writeManifest(projectId, manifest)
    return { type: 'rename', id: edit.id, name: frame.name, expectedName: edit.name }
  }

  if (edit.type === 'move') {
    const current = frame.tab ?? null
    if (edit.expectedTab !== undefined && current !== edit.expectedTab) {
      throw new CanvasEditConflict('The frame has moved to another tab since this edit.')
    }
    if (edit.tab !== null && !manifest.tabs?.some(tab => tab.id === edit.tab)) {
      throw new CanvasEditConflict('That tab no longer exists.')
    }
    if (current === edit.tab) return null
    // Moving to "no tab" drops the field: JSON.stringify leaves out undefined.
    manifest.frames[index] = { ...frame, tab: edit.tab ?? undefined }
    writeManifest(projectId, manifest)
    return { type: 'move', id: edit.id, tab: current, expectedTab: edit.tab }
  }

  const layout = readLayout(projectId)
  const previous = storedLayout(layout, edit.id)
  if (edit.expected) {
    const { frame: expectedFrame, layout: expectedLayout } = edit.expected
    const sameLayout = previous === null || expectedLayout === null
      ? previous === expectedLayout
      : matchesLayout(previous, expectedLayout)
    if (frame.name !== expectedFrame.name || frame.file !== expectedFrame.file || !sameLayout) {
      throw new CanvasEditConflict('The frame has changed since it was restored.')
    }
  }

  manifest.frames.splice(index, 1)
  const nextLayout = previous === null ? layout : { ...layout }
  if (previous !== null) delete nextLayout[edit.id]
  saveFrameMembership(projectId, manifest, layout, nextLayout)
  return { type: 'restore', frame, index, layout: previous }
}
