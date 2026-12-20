import { describe, test, expect, beforeAll, afterAll, beforeEach, afterEach } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import http from 'http'
import type { AddressInfo } from 'net'
import type { CanvasEdit, CanvasEditResult } from '../shared/canvasEdits.ts'
import { handleApi, handleFrames } from './api.ts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function getJson(res: Response): Promise<any> {
  return await res.json()
}

let server: http.Server
let baseUrl: string

beforeAll(async () => {
  server = http.createServer(async (req, res) => {
    const url = req.url ?? ''
    if (url.startsWith('/api/')) {
      await handleApi(req, res)
      return
    }
    if (url.startsWith('/frames/')) {
      if (handleFrames(req, res)) return
    }
    res.statusCode = 404
    res.end()
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address() as AddressInfo
  baseUrl = `http://127.0.0.1:${addr.port}`
})

afterAll(async () => {
  await new Promise<void>((resolve, reject) =>
    server.close(err => (err ? reject(err) : resolve())),
  )
})

let tmp: string
let tmpHome: string
let prevRoot: string | undefined
let prevHome: string | undefined

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'opendesign-api-'))
  tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'opendesign-api-home-'))
  prevRoot = process.env.PROJECTS_ROOT
  prevHome = process.env.HOME
  process.env.PROJECTS_ROOT = tmp
  process.env.HOME = tmpHome
})

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true })
  fs.rmSync(tmpHome, { recursive: true, force: true })
  if (prevRoot === undefined) delete process.env.PROJECTS_ROOT
  else process.env.PROJECTS_ROOT = prevRoot
  if (prevHome === undefined) delete process.env.HOME
  else process.env.HOME = prevHome
})

async function createDemo() {
  const res = await fetch(`${baseUrl}/api/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'demo' }),
  })
  expect(res.status).toBe(201)
}

describe('GET /api/workspace', () => {
  test('returns root path and project list', async () => {
    await createDemo()
    const res = await fetch(`${baseUrl}/api/workspace`)
    expect(res.status).toBe(200)
    const body = await getJson(res)
    expect(body.root).toBe(path.resolve(tmp))
    expect(body.projects).toEqual([{ id: 'demo', path: path.join(path.resolve(tmp), 'demo') }])
  })

  test('returns empty projects when none exist', async () => {
    const res = await fetch(`${baseUrl}/api/workspace`)
    const body = await getJson(res)
    expect(body.projects).toEqual([])
  })
})

describe('GET /api/projects', () => {
  test('returns empty list initially', async () => {
    const res = await fetch(`${baseUrl}/api/projects`)
    expect(res.status).toBe(200)
    expect(await getJson(res)).toEqual({ projects: [] })
  })

  test('returns created projects', async () => {
    await createDemo()
    const res = await fetch(`${baseUrl}/api/projects`)
    expect((await getJson(res)).projects).toEqual(['demo'])
  })
})

describe('POST /api/projects', () => {
  test('creates project and returns id', async () => {
    const res = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'new-proj' }),
    })
    expect(res.status).toBe(201)
    expect(await getJson(res)).toEqual({ id: 'new-proj' })
    expect(fs.existsSync(path.join(tmp, 'new-proj', 'frames.json'))).toBe(true)
  })

  test('rejects invalid name', async () => {
    const res = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: '../evil' }),
    })
    expect(res.status).toBe(400)
  })

  test('rejects duplicate', async () => {
    await createDemo()
    const res = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'demo' }),
    })
    expect(res.status).toBe(409)
  })
})

describe('manifest + layout GET', () => {
  beforeEach(createDemo)

  test('GET manifest returns the seeded design-reference frame', async () => {
    const res = await fetch(`${baseUrl}/api/projects/demo/manifest`)
    expect(res.status).toBe(200)
    expect(await getJson(res)).toEqual({
      frames: [{ id: 'design-reference', name: 'Design reference', file: 'design-reference.html' }],
    })
  })

  test('GET layout returns seeded design-reference entry', async () => {
    const res = await fetch(`${baseUrl}/api/projects/demo/layout`)
    expect(res.status).toBe(200)
    expect(await getJson(res)).toEqual({
      'design-reference': { x: 200, y: 200, w: 1200, h: 900 },
    })
  })

  test('GET manifest 404s on missing project', async () => {
    const res = await fetch(`${baseUrl}/api/projects/nonexistent/manifest`)
    expect(res.status).toBe(404)
  })

  test('GET layout 404s on missing project', async () => {
    const res = await fetch(`${baseUrl}/api/projects/nonexistent/layout`)
    expect(res.status).toBe(404)
  })
})

describe('GET /api/projects/:id/design/lint', () => {
  beforeEach(createDemo)

  test('returns the linter findings and summary for DESIGN.md', async () => {
    fs.writeFileSync(path.join(tmp, 'demo', 'DESIGN.md'), `---
name: Demo
colors:
  primary: "#112233"
components:
  button:
    backgroundColor: "{colors.missing}"
---

# Demo
`)
    const res = await fetch(`${baseUrl}/api/projects/demo/design/lint`)
    expect(res.status).toBe(200)
    const body = await getJson(res)
    expect(Object.keys(body).sort()).toEqual(['findings', 'summary'])
    expect(body.summary.errors).toBeGreaterThan(0)
    expect(JSON.stringify(body.findings)).toContain('colors.missing')
  })

  test('404 for an unknown project', async () => {
    const res = await fetch(`${baseUrl}/api/projects/nope/design/lint`)
    expect(res.status).toBe(404)
  })
})

describe('POST /api/projects/:id/frames', () => {
  beforeEach(createDemo)

  test('creates full frame: manifest + layout + html', async () => {
    const res = await fetch(`${baseUrl}/api/projects/demo/frames`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'hello', name: 'Hello', file: 'hello.html',
        html: '<h1>hi</h1>', x: 100, y: 200, w: 400, h: 300,
      }),
    })
    expect(res.status).toBe(201)
    const body = await getJson(res)
    expect(body.frame).toEqual({ id: 'hello', name: 'Hello', file: 'hello.html' })
    expect(body.layout).toEqual({ x: 100, y: 200, w: 400, h: 300 })

    const manifestRes = await fetch(`${baseUrl}/api/projects/demo/manifest`)
    const manifestBody = await getJson(manifestRes)
    expect(manifestBody.frames).toContainEqual({ id: 'hello', name: 'Hello', file: 'hello.html' })

    const layoutRes = await fetch(`${baseUrl}/api/projects/demo/layout`)
    expect((await getJson(layoutRes)).hello).toEqual({ x: 100, y: 200, w: 400, h: 300 })

    expect(fs.readFileSync(path.join(tmp, 'demo', 'hello.html'), 'utf-8')).toBe('<h1>hi</h1>')
  })

  test('rejects invalid frame id', async () => {
    const res = await fetch(`${baseUrl}/api/projects/demo/frames`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: '../evil', name: 'X', file: 'x.html' }),
    })
    expect(res.status).toBe(400)
  })

  test('rejects path traversal in file', async () => {
    const res = await fetch(`${baseUrl}/api/projects/demo/frames`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'x', name: 'X', file: '../escape.html', html: 'x' }),
    })
    expect(res.status).toBe(400)
  })

  test('rejects duplicate frame id', async () => {
    await fetch(`${baseUrl}/api/projects/demo/frames`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'a', name: 'A', file: 'a.html', html: 'x' }),
    })
    const res = await fetch(`${baseUrl}/api/projects/demo/frames`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'a', name: 'A2', file: 'a2.html', html: 'y' }),
    })
    expect(res.status).toBe(409)
  })

  test('requires name and file', async () => {
    const res = await fetch(`${baseUrl}/api/projects/demo/frames`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'x' }),
    })
    expect(res.status).toBe(400)
  })
})

describe('PATCH /api/projects/:id/frames/:frameId', () => {
  beforeEach(async () => {
    await createDemo()
    await fetch(`${baseUrl}/api/projects/demo/frames`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'a', name: 'A', file: 'a.html', html: 'x' }),
    })
  })

  test('renames frame', async () => {
    const res = await fetch(`${baseUrl}/api/projects/demo/frames/a`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Renamed' }),
    })
    expect(res.status).toBe(200)
    expect(await getJson(res)).toEqual({ id: 'a', name: 'Renamed', file: 'a.html' })
  })

  test('404s on missing frame', async () => {
    const res = await fetch(`${baseUrl}/api/projects/demo/frames/missing`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'X' }),
    })
    expect(res.status).toBe(404)
  })

  test('rejects file path traversal', async () => {
    const res = await fetch(`${baseUrl}/api/projects/demo/frames/a`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ file: '../evil.html' }),
    })
    expect(res.status).toBe(400)
  })
})

describe('DELETE /api/projects/:id/frames/:frameId', () => {
  beforeEach(async () => {
    await createDemo()
    await fetch(`${baseUrl}/api/projects/demo/frames`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 'a', name: 'A', file: 'a.html', html: 'x',
        x: 1, y: 2, w: 3, h: 4,
      }),
    })
  })

  test('removes from manifest and layout, keeps file by default', async () => {
    const res = await fetch(`${baseUrl}/api/projects/demo/frames/a`, { method: 'DELETE' })
    expect(res.status).toBe(200)
    const manifest = await getJson(await fetch(`${baseUrl}/api/projects/demo/manifest`))
    const layout = await getJson(await fetch(`${baseUrl}/api/projects/demo/layout`))
    expect(manifest.frames.map((f: { id: string }) => f.id)).not.toContain('a')
    expect(layout).not.toHaveProperty('a')
    expect(fs.existsSync(path.join(tmp, 'demo', 'a.html'))).toBe(true)
  })

  test('deletes file with ?deleteFile=true', async () => {
    const res = await fetch(`${baseUrl}/api/projects/demo/frames/a?deleteFile=true`, { method: 'DELETE' })
    expect(res.status).toBe(200)
    expect(fs.existsSync(path.join(tmp, 'demo', 'a.html'))).toBe(false)
  })

  test('404s on missing frame', async () => {
    const res = await fetch(`${baseUrl}/api/projects/demo/frames/missing`, { method: 'DELETE' })
    expect(res.status).toBe(404)
  })
})

describe('PATCH /api/projects/:id/layout/:frameId', () => {
  beforeEach(createDemo)

  test('creates layout entry if missing, merging defaults', async () => {
    const res = await fetch(`${baseUrl}/api/projects/demo/layout/new`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ x: 500 }),
    })
    expect(res.status).toBe(200)
    const body = await getJson(res)
    expect(body.x).toBe(500)
    expect(body).toHaveProperty('y')
  })

  test('patches existing entry partially', async () => {
    await fetch(`${baseUrl}/api/projects/demo/layout/a`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ x: 1, y: 2, w: 3, h: 4 }),
    })
    const res = await fetch(`${baseUrl}/api/projects/demo/layout/a`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ x: 500 }),
    })
    expect(await getJson(res)).toEqual({ x: 500, y: 2, w: 3, h: 4 })
  })

  test('ignores non-numeric values', async () => {
    const res = await fetch(`${baseUrl}/api/projects/demo/layout/a`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ x: 'not a number' }),
    })
    expect(res.status).toBe(200)
  })
})

describe('POST /api/projects/:id/canvas-edits', () => {
  beforeEach(async () => {
    await createDemo()
    for (const id of ['a', 'b']) {
      const res = await fetch(`${baseUrl}/api/projects/demo/frames`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, name: id, file: `${id}.html`, html: '<p>Original</p>', x: 10, y: 20, w: 300, h: 200 }),
      })
      expect(res.status).toBe(201)
    }
  })

  function postEdit(edit: CanvasEdit) {
    return fetch(`${baseUrl}/api/projects/demo/canvas-edits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(edit),
    })
  }

  async function editCanvas(edit: CanvasEdit): Promise<CanvasEdit> {
    const res = await postEdit(edit)
    expect(res.status).toBe(200)
    const { inverse } = await res.json() as CanvasEditResult
    if (!inverse) throw new Error('Expected an inverse edit')
    return inverse
  }

  async function layout() {
    return getJson(await fetch(`${baseUrl}/api/projects/demo/layout`))
  }

  test('undoes and redoes a grouped layout edit without reverting unrelated fields', async () => {
    const undo = await editCanvas({ type: 'layout', changes: [
      { id: 'a', patch: { x: 80, w: 240 } },
      { id: 'b', patch: { y: 90 } },
    ] })
    await fetch(`${baseUrl}/api/projects/demo/layout/a`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ h: 250 }),
    })

    const redo = await editCanvas(undo)
    expect(await layout()).toMatchObject({ a: { x: 10, w: 300, h: 250 }, b: { y: 20 } })
    await editCanvas(redo)
    expect(await layout()).toMatchObject({ a: { x: 80, w: 240, h: 250 }, b: { y: 90 } })
  })

  test('rejects the entire undo when one frame has a conflicting edit', async () => {
    const undo = await editCanvas({ type: 'layout', changes: [
      { id: 'a', patch: { x: 80 } },
      { id: 'b', patch: { x: 80 } },
    ] })
    await editCanvas({ type: 'layout', changes: [{ id: 'b', patch: { x: 90 } }] })

    expect((await postEdit(undo)).status).toBe(409)
    expect(await layout()).toMatchObject({ a: { x: 80 }, b: { x: 90 } })
  })

  test('restores a deleted frame in order, with its layout and current HTML', async () => {
    const undoRename = await editCanvas({ type: 'rename', id: 'a', name: 'Renamed' })
    const undoDelete = await editCanvas({ type: 'delete', id: 'a' })
    expect(await layout()).not.toHaveProperty('a')
    const htmlPath = path.join(tmp, 'demo', 'a.html')
    expect(fs.readFileSync(htmlPath, 'utf-8')).toBe('<p>Original</p>')
    fs.writeFileSync(htmlPath, '<p>Edited on disk</p>')

    const redoDelete = await editCanvas(undoDelete)
    const manifest = await getJson(await fetch(`${baseUrl}/api/projects/demo/manifest`))
    expect(manifest.frames.map((frame: { id: string }) => frame.id)).toEqual(['design-reference', 'a', 'b'])
    expect(manifest.frames[1]).toEqual({ id: 'a', name: 'Renamed', file: 'a.html' })
    expect((await layout()).a).toEqual({ x: 10, y: 20, w: 300, h: 200 })

    const redoRename = await editCanvas(undoRename)
    await editCanvas(redoRename)
    await editCanvas(redoDelete)
    expect(await layout()).not.toHaveProperty('a')
    expect(fs.readFileSync(htmlPath, 'utf-8')).toBe('<p>Edited on disk</p>')
  })
})

describe('GET /frames/:projectId/:file', () => {
  beforeEach(async () => {
    await createDemo()
    await fetch(`${baseUrl}/api/projects/demo/frames`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'a', name: 'A', file: 'a.html', html: '<h1>served</h1>' }),
    })
  })

  test('serves the html file', async () => {
    const res = await fetch(`${baseUrl}/frames/demo/a.html`)
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toMatch(/text\/html/)
    expect(await res.text()).toBe('<h1>served</h1>')
  })

  test('404s for nonexistent project', async () => {
    const res = await fetch(`${baseUrl}/frames/nonexistent/a.html`)
    expect(res.status).toBe(404)
  })

  test('404s for nonexistent file', async () => {
    const res = await fetch(`${baseUrl}/frames/demo/missing.html`)
    expect(res.status).toBe(404)
  })

  test('blocks path traversal', async () => {
    const res = await fetch(`${baseUrl}/frames/demo/..%2F..%2Fetc%2Fpasswd`)
    expect(res.status).toBe(404)
  })
})

describe('GET /api/settings/global', () => {
  test('returns defaults when no file exists', async () => {
    const res = await fetch(`${baseUrl}/api/settings/global`)
    expect(res.status).toBe(200)
    const body = await getJson(res)
    expect(body.version).toBe(1)
    expect(body.agent.provider).toBe('claude-code')
    expect(body.canvas).toEqual({ snap: true, snapPx: 6, fitDurationMs: 400 })
  })

  test('reflects prior PATCH writes', async () => {
    await fetch(`${baseUrl}/api/settings/global`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ canvas: { snapPx: 12 } }),
    })
    const body = await getJson(await fetch(`${baseUrl}/api/settings/global`))
    expect(body.canvas.snapPx).toBe(12)
    expect(body.canvas.snap).toBe(true)
  })
})

describe('PATCH /api/settings/global', () => {
  test('deep-merges and persists to ~/.opendesign/settings.json', async () => {
    const res = await fetch(`${baseUrl}/api/settings/global`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent: { provider: 'gemini' }, canvas: { snapPx: 9 } }),
    })
    expect(res.status).toBe(200)
    const body = await getJson(res)
    expect(body.agent.provider).toBe('gemini')
    // Provider switched without an explicit model: server resets to the new
    // provider's first fallback to avoid a mismatched (provider, model) pair.
    expect(body.agent.model).toBe('gemini-2.5-pro')
    expect(body.canvas.snapPx).toBe(9)

    const onDisk = JSON.parse(
      fs.readFileSync(path.join(tmpHome, '.opendesign', 'settings.json'), 'utf-8'),
    )
    expect(onDisk.agent.provider).toBe('gemini')
    expect(onDisk.agent.model).toBe('gemini-2.5-pro')
    expect(onDisk.canvas.snapPx).toBe(9)
  })

  test('preserves explicit model when switching provider', async () => {
    const res = await fetch(`${baseUrl}/api/settings/global`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ agent: { provider: 'gemini', model: 'gemini-2.5-flash' } }),
    })
    expect(res.status).toBe(200)
    const body = await getJson(res)
    expect(body.agent.provider).toBe('gemini')
    expect(body.agent.model).toBe('gemini-2.5-flash')
  })

  test('rejects non-object body', async () => {
    const res = await fetch(`${baseUrl}/api/settings/global`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify([1, 2, 3]),
    })
    expect(res.status).toBe(400)
  })

  test('forces version field', async () => {
    const res = await fetch(`${baseUrl}/api/settings/global`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: 999 }),
    })
    expect((await getJson(res)).version).toBe(1)
  })
})

describe('project settings', () => {
  beforeEach(createDemo)

  test('GET returns defaults for valid project', async () => {
    const res = await fetch(`${baseUrl}/api/projects/demo/settings`)
    expect(res.status).toBe(200)
    expect(await getJson(res)).toEqual({ version: 1 })
  })

  test('GET 404s on missing project', async () => {
    const res = await fetch(`${baseUrl}/api/projects/nonexistent/settings`)
    expect(res.status).toBe(404)
  })

  test('PATCH persists to project .opendesign/settings.json', async () => {
    const res = await fetch(`${baseUrl}/api/projects/demo/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ extra: { x: 1 } }),
    })
    expect(res.status).toBe(200)
    expect(fs.existsSync(path.join(tmp, 'demo', '.opendesign', 'settings.json'))).toBe(true)
    const onDisk = JSON.parse(
      fs.readFileSync(path.join(tmp, 'demo', '.opendesign', 'settings.json'), 'utf-8'),
    )
    expect(onDisk.extra).toEqual({ x: 1 })
  })

  test('PATCH 404s on missing project', async () => {
    const res = await fetch(`${baseUrl}/api/projects/nonexistent/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    })
    expect(res.status).toBe(404)
  })

  test('PATCH rejects non-object body', async () => {
    const res = await fetch(`${baseUrl}/api/projects/demo/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify('hello'),
    })
    expect(res.status).toBe(400)
  })

  test('global and project scopes are isolated', async () => {
    await fetch(`${baseUrl}/api/settings/global`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ canvas: { snapPx: 22 } }),
    })
    const projectBody = await getJson(await fetch(`${baseUrl}/api/projects/demo/settings`))
    expect(projectBody).toEqual({ version: 1 })
    expect(fs.existsSync(path.join(tmp, 'demo', '.opendesign', 'settings.json'))).toBe(false)
  })
})

describe('comments', () => {
  beforeEach(createDemo)

  function send(method: string, url: string, body?: unknown) {
    return fetch(`${baseUrl}${url}`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  }

  async function threads() {
    return (await getJson(await fetch(`${baseUrl}/api/projects/demo/comments`))).threads
  }

  const pin = { frameId: 'design-reference', x: 120.4, y: 48, text: 'Make the title bigger' }

  test('a project starts with no comments', async () => {
    expect(await threads()).toEqual([])
  })

  test('creates a thread on a frame, one file per thread', async () => {
    const res = await send('POST', '/api/projects/demo/comments', { ...pin, target: { selector: 'h1', tag: 'h1', text: 'Design', junk: 1 } })
    expect(res.status).toBe(201)
    const thread = await getJson(res)
    expect(thread).toMatchObject({
      frameId: 'design-reference', x: 120, y: 48, resolved: false,
      target: { selector: 'h1', tag: 'h1', text: 'Design' },
      messages: [{ author: 'user', text: 'Make the title bigger' }],
    })
    expect(thread.target).not.toHaveProperty('junk')
    const file = path.join(tmp, 'demo', '.opendesign', 'comments', `${thread.id}.json`)
    expect(fs.existsSync(file)).toBe(true)
    expect(JSON.parse(fs.readFileSync(file, 'utf-8'))).not.toHaveProperty('id')
    expect(await threads()).toHaveLength(1)
  })

  test('refuses a body that is not sent as JSON, so other websites cannot post one', async () => {
    for (const type of ['text/plain', 'application/x-www-form-urlencoded']) {
      const res = await fetch(`${baseUrl}/api/projects/demo/comments`, {
        method: 'POST',
        headers: { 'Content-Type': type },
        body: JSON.stringify(pin),
      })
      expect(res.status).toBe(415)
    }
    const noType = await fetch(`${baseUrl}/api/projects/demo/comments`, {
      method: 'POST',
      body: new Blob([JSON.stringify(pin)]),
    })
    expect(noType.status).toBe(415)
    expect(await threads()).toEqual([])
    const withCharset = await fetch(`${baseUrl}/api/projects/demo/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(pin),
    })
    expect(withCharset.status).toBe(201)
  })

  test('refuses unknown frames, missing text and bad coordinates', async () => {
    expect((await send('POST', '/api/projects/demo/comments', { ...pin, frameId: 'nope' })).status).toBe(400)
    expect((await send('POST', '/api/projects/demo/comments', { ...pin, text: '  ' })).status).toBe(400)
    expect((await send('POST', '/api/projects/demo/comments', { ...pin, x: 'a' })).status).toBe(400)
    expect((await send('POST', '/api/projects/demo/comments', { ...pin, y: null })).status).toBe(400)
    for (const bad of ['', true, [5], '12']) {
      expect((await send('POST', '/api/projects/demo/comments', { ...pin, x: bad })).status).toBe(400)
    }
    expect(await threads()).toEqual([])
  })

  test('replies, resolves, reopens and deletes a thread', async () => {
    const { id } = await getJson(await send('POST', '/api/projects/demo/comments', pin))
    const reply = await send('POST', `/api/projects/demo/comments/${id}/messages`, { text: 'Done: 32px → 48px', author: 'agent' })
    expect(reply.status).toBe(201)
    expect((await getJson(reply)).messages.map((m: { author: string }) => m.author)).toEqual(['user', 'agent'])
    expect((await getJson(await send('PATCH', `/api/projects/demo/comments/${id}`, { resolved: true }))).resolved).toBe(true)
    expect((await getJson(await send('PATCH', `/api/projects/demo/comments/${id}`, { resolved: false }))).resolved).toBe(false)
    expect((await send('PATCH', `/api/projects/demo/comments/${id}`, { resolved: 'yes' })).status).toBe(400)
    expect((await send('DELETE', `/api/projects/demo/comments/${id}`)).status).toBe(200)
    expect((await send('DELETE', `/api/projects/demo/comments/${id}`)).status).toBe(404)
    // fetch normalizes `..` (also `%2e%2e`) away, so test the id check with a name it leaves alone.
    expect((await send('POST', '/api/projects/demo/comments/.hidden/messages', { text: 'x' })).status).toBe(400)
  })

  test('keeps fields an agent added by hand and skips malformed files', async () => {
    const { id } = await getJson(await send('POST', '/api/projects/demo/comments', pin))
    const dir = path.join(tmp, 'demo', '.opendesign', 'comments')
    const file = path.join(dir, `${id}.json`)
    const raw = JSON.parse(fs.readFileSync(file, 'utf-8'))
    raw.priority = 'high'
    raw.messages.push({ id: 'agent-1', author: 'agent', text: 'Fixed', createdAt: '2026-12-10T00:00:00Z', commit: 'abc123' })
    raw.messages.push({ id: 'agent-2', author: 'agent', body: 'not a text field' })
    raw.target = { selector: 'h1', xpath: '/html/body/h1' }
    fs.writeFileSync(file, JSON.stringify(raw))
    fs.writeFileSync(path.join(dir, 'broken.json'), '{ nope')
    fs.writeFileSync(path.join(dir, 'no-frame.json'), JSON.stringify({ x: 1, y: 2 }))

    await send('POST', `/api/projects/demo/comments/${id}/messages`, { text: 'Thanks' })
    const stored = JSON.parse(fs.readFileSync(file, 'utf-8'))
    expect(stored.priority).toBe('high')
    expect(stored.messages[1]).toMatchObject({ author: 'agent', commit: 'abc123' })
    expect(stored.messages.map((m: { text?: string }) => m.text)).toEqual(['Make the title bigger', 'Fixed', undefined, 'Thanks'])
    expect(stored.messages[2]).toEqual({ id: 'agent-2', author: 'agent', body: 'not a text field' })
    expect(stored.target).toEqual({ selector: 'h1', xpath: '/html/body/h1' })
    expect((await threads()).map((t: { id: string }) => t.id)).toEqual([id])
  })

  test('keeps threads of a deleted frame', async () => {
    await send('POST', '/api/projects/demo/frames', { id: 'a', name: 'A', file: 'a.html', html: '<p>a</p>' })
    await send('POST', '/api/projects/demo/comments', { ...pin, frameId: 'a' })
    await send('DELETE', '/api/projects/demo/frames/a')
    expect((await threads()).map((t: { frameId: string }) => t.frameId)).toEqual(['a'])
  })
})
