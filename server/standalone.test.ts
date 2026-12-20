import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import http from 'http'
import type { AddressInfo } from 'net'
import { createServer } from './standalone.ts'

let tmp: string
let appDir: string
let server: http.Server
let port: number
let prevRoot: string | undefined

/** A raw request, so the test controls the Host header and the path as sent. */
function request(urlPath: string, host = `localhost:${port}`): Promise<{ status: number; type: string; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, headers: { host } }, res => {
      const chunks: Buffer[] = []
      res.on('data', c => chunks.push(c))
      res.on('end', () => resolve({
        status: res.statusCode ?? 0,
        type: String(res.headers['content-type'] ?? ''),
        body: Buffer.concat(chunks).toString('utf-8'),
      }))
    })
    req.on('error', reject)
    req.end()
  })
}

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'frameground-standalone-'))
  appDir = path.join(tmp, 'app')
  fs.mkdirSync(path.join(appDir, 'assets'), { recursive: true })
  fs.writeFileSync(path.join(appDir, 'index.html'), '<!doctype html><title>app</title>')
  fs.writeFileSync(path.join(appDir, 'assets', 'main-abc.js'), 'console.log(1)')
  fs.writeFileSync(path.join(tmp, 'secret.txt'), 'secret')
  prevRoot = process.env.PROJECTS_ROOT
  process.env.PROJECTS_ROOT = path.join(tmp, 'projects')
  server = createServer(appDir)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  port = (server.address() as AddressInfo).port
})

afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()))
  fs.rmSync(tmp, { recursive: true, force: true })
  if (prevRoot === undefined) delete process.env.PROJECTS_ROOT
  else process.env.PROJECTS_ROOT = prevRoot
})

describe('standalone server', () => {
  test('serves the API', async () => {
    const res = await request('/api/projects')
    expect(res.status).toBe(200)
    expect(JSON.parse(res.body)).toEqual({ projects: [] })
  })

  test('serves built assets with their type', async () => {
    const res = await request('/assets/main-abc.js')
    expect(res.status).toBe(200)
    expect(res.type).toBe('application/javascript')
  })

  test('falls back to index.html for client routes', async () => {
    const res = await request('/p/demo')
    expect(res.status).toBe(200)
    expect(res.body).toContain('<title>app</title>')
  })

  test('never serves files outside the app folder', async () => {
    for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/assets/%2e%2e/%2e%2e/secret.txt']) {
      const res = await request(p)
      expect(res.body).not.toContain('secret')
    }
  })

  test('refuses requests addressed to another host name', async () => {
    const res = await request('/api/projects', `evil.example:${port}`)
    expect(res.status).toBe(403)
  })

  test('accepts 127.0.0.1 and [::1] as host names', async () => {
    expect((await request('/api/projects', `127.0.0.1:${port}`)).status).toBe(200)
    expect((await request('/api/projects', `[::1]:${port}`)).status).toBe(200)
  })
})
