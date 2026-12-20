import type { IncomingMessage, ServerResponse } from 'http'
import fs from 'fs'
import path from 'path'
import { createProject, listProjects, projectDir, projectExists, projectsRoot, resolveFrameFile, validProjectId } from './projects.ts'
import { appendFrame, patchFrame, readManifest, removeFrame } from './manifest.ts'
import { patchLayoutEntry, readLayout, removeLayoutEntry } from './layout.ts'
import { readProjectDesign, tokensToCss, writeDesignTokens } from './design.ts'
import { isValidSuggestionId, listSuggestions, removeSuggestion } from './suggestions.ts'
import { CommentError, addMessage, createThread, listComments, removeThread, setResolved } from './comments.ts'
import { subscribe } from './watcher.ts'
import { promptChat, cancelChat, resetChat, respondPermission, restartAllSessions, subscribeChat, testAgent, getModels, setModel } from './acp.ts'
import { getAdapter } from './agents.ts'
import { applyCanvasEdit, CanvasEditConflict, isCanvasEdit } from './canvasEdits.ts'
import {
  readGlobalSettings,
  writeGlobalSettings,
  readProjectSettings,
  writeProjectSettings,
} from './settings.ts'
import type { FrameEntry, LayoutEntry } from './types.ts'

type Handler = (req: IncomingMessage, res: ServerResponse, match: RegExpMatchArray) => Promise<void> | void

function json(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(body))
}

function error(res: ServerResponse, status: number, message: string): void {
  json(res, status, { error: message })
}

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/**
 * Reads a JSON request body. A body must be sent as `application/json`:
 * a browser can't send that type to another origin without a CORS
 * preflight, which this server never answers, so other websites can't
 * write through the API with a plain form or `fetch` post.
 */
async function readBody(req: IncomingMessage): Promise<unknown> {
  const type = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
  const length = Number(req.headers['content-length'] ?? 0)
  const hasBody = length > 0 || req.headers['transfer-encoding'] !== undefined
  if (hasBody && type !== 'application/json') {
    req.resume()
    throw new HttpError(415, 'Send the request body as application/json')
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', c => chunks.push(c))
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf-8')
      if (!raw) return resolve({})
      try {
        resolve(JSON.parse(raw))
      } catch (e) {
        reject(e)
      }
    })
    req.on('error', reject)
  })
}

async function commentRoute(res: ServerResponse, status: number, run: () => unknown): Promise<void> {
  try {
    json(res, status, run())
  } catch (e) {
    if (!(e instanceof CommentError)) throw e
    error(res, e.status, e.message)
  }
}

function asString(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}

function asNumber(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

const routes: { method: string; pattern: RegExp; handler: Handler }[] = [
  {
    method: 'GET',
    pattern: /^\/api\/workspace$/,
    handler: (_req, res) => {
      const root = projectsRoot()
      json(res, 200, {
        root,
        projects: listProjects().map(id => ({ id, path: projectDir(id) })),
      })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/projects$/,
    handler: (_req, res) => json(res, 200, { projects: listProjects() }),
  },
  {
    method: 'POST',
    pattern: /^\/api\/projects$/,
    handler: async (req, res) => {
      const body = (await readBody(req)) as { name?: unknown }
      const name = asString(body.name)
      if (!name || !validProjectId(name)) return error(res, 400, 'Invalid project name')
      if (projectExists(name)) return error(res, 409, 'Project already exists')
      createProject(name)
      json(res, 201, { id: name })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/projects\/([^/]+)\/manifest$/,
    handler: (_req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      json(res, 200, readManifest(id))
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/projects\/([^/]+)\/layout$/,
    handler: (_req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      json(res, 200, readLayout(id))
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/projects\/([^/]+)\/canvas-edits$/,
    handler: async (req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      const edit = await readBody(req)
      if (!isCanvasEdit(edit)) return error(res, 400, 'Invalid canvas edit')
      try {
        json(res, 200, { inverse: applyCanvasEdit(id, edit) })
      } catch (e) {
        if (!(e instanceof CanvasEditConflict)) throw e
        error(res, 409, e.message)
      }
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/projects\/([^/]+)\/design$/,
    handler: (_req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      json(res, 200, readProjectDesign(id))
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/projects\/([^/]+)\/design\/lint$/,
    handler: async (_req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      const file = path.join(projectDir(id), 'DESIGN.md')
      if (!fs.existsSync(file)) return error(res, 404, 'DESIGN.md not found')
      // Runs the @google/design.md linter in the server, so agents need no
      // copy of it where they work. Loaded on first use: it is only advisory.
      const { lint } = await import('@google/design.md/linter')
      const report = lint(fs.readFileSync(file, 'utf-8'))
      json(res, 200, { findings: report.findings, summary: report.summary })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/projects\/([^/]+)\/tokens\.css$/,
    handler: (_req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      const { design, parseError } = readProjectDesign(id)
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/css; charset=utf-8')
      res.setHeader('Cache-Control', 'no-cache')
      res.end(tokensToCss(design.tokens, parseError))
    },
  },
  {
    method: 'PATCH',
    pattern: /^\/api\/projects\/([^/]+)\/design\/tokens$/,
    handler: async (req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      const body = (await readBody(req)) as { tokens?: unknown }
      const patch = body.tokens
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        return error(res, 400, 'tokens object required')
      }
      writeDesignTokens(id, patch as Record<string, unknown>)
      json(res, 200, { ok: true })
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/projects\/([^/]+)\/frames$/,
    handler: async (req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      const body = (await readBody(req)) as {
        id?: unknown; name?: unknown; file?: unknown; html?: unknown
        x?: unknown; y?: unknown; w?: unknown; h?: unknown
      }
      const frameId = asString(body.id)
      const name = asString(body.name)
      const file = asString(body.file)
      if (!frameId || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(frameId)) return error(res, 400, 'Invalid frame id')
      if (!name || !file) return error(res, 400, 'name and file required')
      const resolved = resolveFrameFile(id, file)
      if (!resolved) return error(res, 400, 'Invalid file path')

      const html = asString(body.html)
      if (html !== null) fs.writeFileSync(resolved, html)

      const entry: FrameEntry = { id: frameId, name, file }
      try {
        appendFrame(id, entry)
      } catch (e) {
        return error(res, 409, (e as Error).message)
      }

      const layoutPatch: Partial<LayoutEntry> = {}
      const x = asNumber(body.x); if (x !== null) layoutPatch.x = x
      const y = asNumber(body.y); if (y !== null) layoutPatch.y = y
      const w = asNumber(body.w); if (w !== null) layoutPatch.w = w
      const h = asNumber(body.h); if (h !== null) layoutPatch.h = h
      const layout = patchLayoutEntry(id, frameId, layoutPatch)

      json(res, 201, { frame: entry, layout })
    },
  },
  {
    method: 'PATCH',
    pattern: /^\/api\/projects\/([^/]+)\/frames\/([^/]+)$/,
    handler: async (req, res, m) => {
      const [, id, frameId] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      const body = (await readBody(req)) as { name?: unknown; file?: unknown }
      const patch: Partial<Omit<FrameEntry, 'id'>> = {}
      const name = asString(body.name); if (name !== null) patch.name = name
      const file = asString(body.file); if (file !== null) {
        if (!resolveFrameFile(id, file)) return error(res, 400, 'Invalid file path')
        patch.file = file
      }
      const updated = patchFrame(id, frameId, patch)
      if (!updated) return error(res, 404, 'Frame not found')
      json(res, 200, updated)
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/projects\/([^/]+)\/frames\/([^/]+)$/,
    handler: async (req, res, m) => {
      const [, id, frameId] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      const url = new URL(req.url ?? '', 'http://localhost')
      const deleteFile = url.searchParams.get('deleteFile') === 'true'
      const removed = removeFrame(id, frameId)
      if (!removed) return error(res, 404, 'Frame not found')
      removeLayoutEntry(id, frameId)
      if (deleteFile) {
        const resolved = resolveFrameFile(id, removed.file)
        if (resolved && fs.existsSync(resolved)) fs.unlinkSync(resolved)
      }
      json(res, 200, { ok: true })
    },
  },
  {
    method: 'PATCH',
    pattern: /^\/api\/projects\/([^/]+)\/layout\/([^/]+)$/,
    handler: async (req, res, m) => {
      const [, id, frameId] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      const body = (await readBody(req)) as { x?: unknown; y?: unknown; w?: unknown; h?: unknown }
      const patch: Partial<LayoutEntry> = {}
      const x = asNumber(body.x); if (x !== null) patch.x = x
      const y = asNumber(body.y); if (y !== null) patch.y = y
      const w = asNumber(body.w); if (w !== null) patch.w = w
      const h = asNumber(body.h); if (h !== null) patch.h = h
      const updated = patchLayoutEntry(id, frameId, patch)
      json(res, 200, updated)
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/projects\/([^/]+)\/suggestions$/,
    handler: (_req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      json(res, 200, { suggestions: listSuggestions(id) })
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/projects\/([^/]+)\/suggestions\/([^/]+)$/,
    handler: (_req, res, m) => {
      const [, id, sid] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      if (!isValidSuggestionId(sid)) return error(res, 400, 'Invalid suggestion id')
      const ok = removeSuggestion(id, sid)
      if (!ok) return error(res, 404, 'Suggestion not found')
      json(res, 200, { ok: true })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/projects\/([^/]+)\/comments$/,
    handler: (_req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      json(res, 200, { threads: listComments(id) })
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/projects\/([^/]+)\/comments$/,
    handler: async (req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      const body = (await readBody(req)) as Record<string, unknown>
      const frameId = asString(body.frameId)
      if (!frameId || !readManifest(id).frames.some(f => f.id === frameId)) return error(res, 400, 'Unknown frame')
      await commentRoute(res, 201, () => createThread(id, { ...body, frameId, x: body.x, y: body.y, text: body.text }))
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/projects\/([^/]+)\/comments\/([^/]+)\/messages$/,
    handler: async (req, res, m) => {
      const [, id, threadId] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      const body = (await readBody(req)) as Record<string, unknown>
      await commentRoute(res, 201, () => addMessage(id, threadId, { text: body.text, author: body.author }))
    },
  },
  {
    method: 'PATCH',
    pattern: /^\/api\/projects\/([^/]+)\/comments\/([^/]+)$/,
    handler: async (req, res, m) => {
      const [, id, threadId] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      const body = (await readBody(req)) as Record<string, unknown>
      if (typeof body.resolved !== 'boolean') return error(res, 400, 'resolved must be true or false')
      const resolved = body.resolved
      await commentRoute(res, 200, () => setResolved(id, threadId, resolved))
    },
  },
  {
    method: 'DELETE',
    pattern: /^\/api\/projects\/([^/]+)\/comments\/([^/]+)$/,
    handler: async (_req, res, m) => {
      const [, id, threadId] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      await commentRoute(res, 200, () => { removeThread(id, threadId); return { ok: true } })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/settings\/global$/,
    handler: (_req, res) => json(res, 200, readGlobalSettings()),
  },
  {
    method: 'PATCH',
    pattern: /^\/api\/settings\/global$/,
    handler: async (req, res) => {
      const body = (await readBody(req)) as Record<string, unknown>
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return error(res, 400, 'object body required')
      }
      const prev = readGlobalSettings().agent
      // If provider changed and the caller didn't also patch the model, reset
      // model to the new provider's first fallback so we don't end up with a
      // mismatched (provider, model) pair.
      const agentPatch = (body.agent && typeof body.agent === 'object') ? body.agent as Record<string, unknown> : null
      const providerInPatch = agentPatch?.provider
      const modelInPatch = agentPatch?.model
      let effectivePatch: unknown = body
      if (typeof providerInPatch === 'string' && providerInPatch !== prev.provider && modelInPatch === undefined) {
        const nextAdapter = getAdapter(providerInPatch as Parameters<typeof getAdapter>[0])
        const defaultModel = nextAdapter?.fallbackModels[0]?.modelId
        if (defaultModel) {
          effectivePatch = { ...body, agent: { ...agentPatch, model: defaultModel } }
        }
      }
      const merged = writeGlobalSettings(effectivePatch)
      if (merged.agent.provider !== prev.provider) {
        restartAllSessions(`provider switched ${prev.provider}→${merged.agent.provider}`)
      }
      // Model changes are routed through POST /agent/model so the caller can
      // see whether the switch happened in-session or via restart. We don't
      // restart sessions here for model-only edits — that would silently kill
      // the chat from the user's perspective.
      json(res, 200, merged)
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/settings\/agent\/test$/,
    handler: async (_req, res) => {
      const result = await testAgent()
      json(res, 200, result)
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/projects\/([^/]+)\/settings$/,
    handler: (_req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      json(res, 200, readProjectSettings(id))
    },
  },
  {
    method: 'PATCH',
    pattern: /^\/api\/projects\/([^/]+)\/settings$/,
    handler: async (req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      const body = await readBody(req)
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return error(res, 400, 'object body required')
      }
      json(res, 200, writeProjectSettings(id, body))
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/projects\/([^/]+)\/events$/,
    handler: (_req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) { error(res, 404, 'Project not found'); return }
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/event-stream')
      res.setHeader('Cache-Control', 'no-cache')
      res.setHeader('Connection', 'keep-alive')
      res.write(': connected\n\n')
      const ok = subscribe(id, res)
      if (!ok) { res.end(); return }
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/projects\/([^/]+)\/chat\/prompt$/,
    handler: async (req, res, m) => {
      const [, id] = m
      console.log(`[api] POST /chat/prompt project=${id}`)
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      const body = (await readBody(req)) as { text?: unknown }
      const text = asString(body.text)
      if (!text || !text.trim()) return error(res, 400, 'text required')
      promptChat(id, text).catch(() => {})
      json(res, 200, { ok: true })
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/projects\/([^/]+)\/chat\/cancel$/,
    handler: async (_req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      await cancelChat(id)
      json(res, 200, { ok: true })
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/projects\/([^/]+)\/chat\/reset$/,
    handler: (_req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      resetChat(id)
      json(res, 200, { ok: true })
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/projects\/([^/]+)\/chat\/permission$/,
    handler: async (req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      const body = (await readBody(req)) as { requestId?: unknown; optionId?: unknown; cancelled?: unknown }
      const requestId = asString(body.requestId)
      if (!requestId) return error(res, 400, 'requestId required')
      const outcome = body.cancelled === true
        ? { outcome: 'cancelled' as const }
        : (() => {
            const optionId = asString(body.optionId)
            if (!optionId) return null
            return { outcome: 'selected' as const, optionId }
          })()
      if (!outcome) return error(res, 400, 'optionId or cancelled required')
      const ok = respondPermission(id, requestId, outcome)
      if (!ok) return error(res, 404, 'Pending permission not found')
      json(res, 200, { ok: true })
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/projects\/([^/]+)\/agent\/models$/,
    handler: (_req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      json(res, 200, getModels(id))
    },
  },
  {
    method: 'POST',
    pattern: /^\/api\/projects\/([^/]+)\/agent\/model$/,
    handler: async (req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) return error(res, 404, 'Project not found')
      const body = (await readBody(req)) as { modelId?: unknown }
      const modelId = asString(body.modelId)
      if (!modelId) return error(res, 400, 'modelId required')
      // Persist globally first so a kill+respawn fallback comes back with the
      // new model, then attempt the in-session switch.
      writeGlobalSettings({ agent: { model: modelId } })
      const result = await setModel(id, modelId)
      if (!result.ok) return error(res, 500, result.error)
      json(res, 200, result)
    },
  },
  {
    method: 'GET',
    pattern: /^\/api\/projects\/([^/]+)\/chat\/events$/,
    handler: (_req, res, m) => {
      const [, id] = m
      if (!projectExists(id)) { error(res, 404, 'Project not found'); return }
      res.statusCode = 200
      res.setHeader('Content-Type', 'text/event-stream')
      res.setHeader('Cache-Control', 'no-cache')
      res.setHeader('Connection', 'keep-alive')
      res.write(': connected\n\n')
      const ok = subscribeChat(id, res)
      if (!ok) { res.end(); return }
    },
  },
]

export async function handleApi(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const urlPath = (req.url ?? '').split('?')[0]
  if (!urlPath.startsWith('/api/')) return false
  for (const route of routes) {
    if (route.method !== req.method) continue
    const match = urlPath.match(route.pattern)
    if (!match) continue
    try {
      await route.handler(req, res, match)
    } catch (e) {
      error(res, e instanceof HttpError ? e.status : 500, (e as Error).message)
    }
    return true
  }
  error(res, 404, 'Not found')
  return true
}

export function handleFrames(req: IncomingMessage, res: ServerResponse): boolean {
  const urlPath = (req.url ?? '').split('?')[0]
  const match = urlPath.match(/^\/frames\/([^/]+)\/(.+)$/)
  if (!match) return false
  const [, projectId, file] = match
  if (!projectExists(projectId)) return false
  const resolved = resolveFrameFile(projectId, file)
  if (!resolved) return false
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return false
  const ext = path.extname(resolved).toLowerCase()
  const type = ext === '.html' ? 'text/html'
    : ext === '.css' ? 'text/css'
    : ext === '.js' ? 'application/javascript'
    : ext === '.json' ? 'application/json'
    : ext === '.svg' ? 'image/svg+xml'
    : ext === '.md' ? 'text/markdown; charset=utf-8'
    : 'application/octet-stream'
  res.setHeader('Content-Type', type)
  res.setHeader('Cache-Control', 'no-cache')
  fs.createReadStream(resolved).pipe(res)
  return true
}

export { projectDir }
