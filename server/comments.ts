import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { projectDir } from './projects.ts'

/**
 * Comment threads pinned to frames. Each thread is one JSON file in
 * `.opendesign/comments/<id>.json`, so a person and an agent writing
 * different threads at the same time never overwrite each other.
 *
 * Agents read and edit these files directly. Fields this module doesn't know
 * are kept on every write, and threads whose frame no longer exists are kept
 * (the canvas just doesn't show them), so undoing a frame deletion brings
 * its comments back.
 */

export interface CommentMessage {
  id: string
  author: string
  text: string
  createdAt: string
}

/** What was under the pin when it was placed: a hint for agents reading the frame's HTML. */
export interface CommentTarget {
  selector?: string
  tag?: string
  text?: string
}

export interface CommentThread {
  id: string
  frameId: string
  /** Position inside the frame's content area, in the frame's CSS pixels. */
  x: number
  y: number
  resolved: boolean
  createdAt: string
  target?: CommentTarget
  messages: CommentMessage[]
}

export class CommentError extends Error {
  readonly status: 400 | 404
  constructor(status: 400 | 404, message: string) {
    super(message)
    this.status = status
  }
}

const ID_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$/
export const TEXT_MAX = 4000
const AUTHOR_MAX = 40

export function isValidThreadId(id: string): boolean {
  return ID_RE.test(id)
}

export function commentsDir(projectId: string): string {
  return path.join(projectDir(projectId), '.opendesign', 'comments')
}

function threadPath(projectId: string, id: string): string {
  return path.join(commentsDir(projectId), `${id}.json`)
}

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`
}

function writeAtomic(filePath: string, data: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.${process.pid}.tmp`
  fs.writeFileSync(tmp, data)
  fs.renameSync(tmp, filePath)
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v)
}

function clip(v: unknown, max: number): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v.slice(0, max) : undefined
}

function cleanTarget(raw: unknown): CommentTarget | undefined {
  if (!isRecord(raw)) return undefined
  const target: CommentTarget = {}
  const selector = clip(raw.selector, 300); if (selector) target.selector = selector
  const tag = clip(raw.tag, 20); if (tag) target.tag = tag
  const text = clip(raw.text, 200); if (text) target.text = text
  return Object.keys(target).length > 0 ? target : undefined
}

function cleanMessage(raw: unknown): CommentMessage | null {
  if (!isRecord(raw) || typeof raw.text !== 'string' || raw.text.trim() === '') return null
  return {
    ...raw,
    id: typeof raw.id === 'string' ? raw.id : '',
    author: typeof raw.author === 'string' && raw.author ? raw.author : 'unknown',
    text: raw.text,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
  }
}

/** A thread as stored, or null if the file isn't a usable thread. Unknown fields are kept. */
function normalize(id: string, raw: unknown): CommentThread | null {
  if (!isRecord(raw) || typeof raw.frameId !== 'string' || !raw.frameId) return null
  const x = Number(raw.x), y = Number(raw.y)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  const messages = (Array.isArray(raw.messages) ? raw.messages : []).map(cleanMessage).filter(m => m !== null)
  const thread: CommentThread = {
    ...raw,
    id,
    frameId: raw.frameId,
    x,
    y,
    resolved: raw.resolved === true,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    messages,
  }
  const target = cleanTarget(raw.target)
  if (target) thread.target = target
  else delete thread.target
  return thread
}

function readRaw(projectId: string, id: string): Record<string, unknown> {
  if (!isValidThreadId(id)) throw new CommentError(400, 'Invalid comment id')
  const file = threadPath(projectId, id)
  if (!fs.existsSync(file)) throw new CommentError(404, 'Comment not found')
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8'))
    if (isRecord(parsed)) return parsed
  } catch { /* fall through */ }
  throw new CommentError(404, 'Comment not found')
}

function save(projectId: string, id: string, raw: Record<string, unknown>): CommentThread {
  const thread = normalize(id, raw)
  if (!thread) throw new CommentError(400, 'Invalid comment')
  // Write what was read, plus the change, not the normalized copy: messages
  // or target fields this server doesn't understand stay in the file.
  const { id: _id, ...stored } = raw
  void _id
  writeAtomic(threadPath(projectId, id), JSON.stringify(stored, null, 2) + '\n')
  return thread
}

export function cleanText(v: unknown): string {
  if (typeof v !== 'string' || v.trim() === '') throw new CommentError(400, 'text required')
  if (v.length > TEXT_MAX) throw new CommentError(400, `text must be at most ${TEXT_MAX} characters`)
  return v.trim()
}

function cleanAuthor(v: unknown): string {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, AUTHOR_MAX) : 'user'
}

export function listComments(projectId: string): CommentThread[] {
  const dir = commentsDir(projectId)
  if (!fs.existsSync(dir)) return []
  const out: CommentThread[] = []
  for (const entry of fs.readdirSync(dir)) {
    if (!entry.endsWith('.json')) continue
    const id = entry.slice(0, -5)
    if (!isValidThreadId(id)) continue
    try {
      const thread = normalize(id, JSON.parse(fs.readFileSync(path.join(dir, entry), 'utf-8')))
      if (thread) out.push(thread)
    } catch { /* skip malformed */ }
  }
  return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
}

export function createThread(projectId: string, input: {
  frameId: string; x: unknown; y: unknown; text: unknown; author?: unknown; target?: unknown
}): CommentThread {
  const { x, y } = input
  if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) {
    throw new CommentError(400, 'x and y must be numbers')
  }
  const text = cleanText(input.text)
  const now = new Date().toISOString()
  const id = newId('c')
  const raw: Record<string, unknown> = {
    frameId: input.frameId,
    x: Math.round(x),
    y: Math.round(y),
    resolved: false,
    createdAt: now,
    messages: [{ id: newId('m'), author: cleanAuthor(input.author), text, createdAt: now }],
  }
  const target = cleanTarget(input.target)
  if (target) raw.target = target
  return save(projectId, id, raw)
}

export function addMessage(projectId: string, id: string, input: { text: unknown; author?: unknown }): CommentThread {
  const raw = readRaw(projectId, id)
  const text = cleanText(input.text)
  const messages = Array.isArray(raw.messages) ? raw.messages : []
  const message = { id: newId('m'), author: cleanAuthor(input.author), text, createdAt: new Date().toISOString() }
  return save(projectId, id, { ...raw, messages: [...messages, message] })
}

export function setResolved(projectId: string, id: string, resolved: boolean): CommentThread {
  return save(projectId, id, { ...readRaw(projectId, id), resolved })
}

export function removeThread(projectId: string, id: string): void {
  readRaw(projectId, id)
  fs.unlinkSync(threadPath(projectId, id))
}
