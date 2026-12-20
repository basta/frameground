import http from 'http'
import fs from 'fs'
import path from 'path'
import { handleApi, handleFrames } from './api.ts'
import { ensureRoot } from './projects.ts'

const STATIC_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
}

const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]'])

/**
 * The API writes files and starts agents, so only answer requests addressed
 * to this machine by name. A page on another site that points its own
 * hostname at 127.0.0.1 (DNS rebinding) sends its own Host header and is
 * refused. Vite's dev server makes the same check.
 */
function isLocalHost(hostHeader: string | undefined): boolean {
  if (!hostHeader) return false
  const hostname = hostHeader.replace(/:\d+$/, '').toLowerCase()
  return LOCAL_HOSTNAMES.has(hostname)
}

function serveStatic(appDir: string, urlPath: string, res: http.ServerResponse): void {
  let rel: string
  try {
    rel = decodeURIComponent(urlPath)
  } catch {
    res.statusCode = 400
    res.end('Bad request')
    return
  }
  const resolved = path.resolve(appDir, '.' + rel)
  const inside = resolved === appDir || resolved.startsWith(appDir + path.sep)
  const isFile = inside && fs.existsSync(resolved) && fs.statSync(resolved).isFile()
  // Unknown paths fall back to index.html so client routes like /p/:id load.
  const file = isFile ? resolved : path.join(appDir, 'index.html')
  const ext = path.extname(file).toLowerCase()
  res.statusCode = 200
  res.setHeader('Content-Type', STATIC_TYPES[ext] ?? 'application/octet-stream')
  // Vite puts a content hash in every asset name; index.html must stay fresh.
  res.setHeader('Cache-Control', rel.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
  fs.createReadStream(file).pipe(res)
}

/** An HTTP server for the built canvas app (in `appDir`) plus the API. */
export function createServer(appDir: string): http.Server {
  ensureRoot()
  const root = path.resolve(appDir)
  return http.createServer(async (req, res) => {
    if (!isLocalHost(req.headers.host)) {
      res.statusCode = 403
      res.end('Frameground only answers requests to localhost')
      return
    }
    const urlPath = (req.url ?? '/').split('?')[0]
    if (urlPath.startsWith('/api/')) {
      await handleApi(req, res)
      return
    }
    if (urlPath.startsWith('/frames/')) {
      if (handleFrames(req, res)) return
      res.statusCode = 404
      res.end('Not found')
      return
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.statusCode = 405
      res.end('Method not allowed')
      return
    }
    serveStatic(root, urlPath, res)
  })
}
