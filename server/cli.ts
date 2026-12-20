#!/usr/bin/env node
import fs from 'fs'
import path from 'path'
import { spawn } from 'child_process'
import { fileURLToPath } from 'url'
import { DEFAULT_PORT } from './port.ts'

const HELP = `Usage:
  frameground [folder] [options]   Open the canvas for the projects in a folder
  frameground init [folder]        Add Frameground's agent commands to a folder

The folder defaults to $PROJECTS_ROOT, or else the current folder.
Each project is a subfolder of it.

Options:
  -p, --port <n>   Port to listen on (default ${DEFAULT_PORT})
  -o, --open       Open the canvas in your browser
  -v, --version    Print the version
  -h, --help       Print this help
`

/** The folder holding package.json, from both server/ and the built dist-server/server/. */
function packageRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url))
  for (;;) {
    const pkg = path.join(dir, 'package.json')
    if (fs.existsSync(pkg) && JSON.parse(fs.readFileSync(pkg, 'utf-8')).name === 'frameground') return dir
    const parent = path.dirname(dir)
    if (parent === dir) throw new Error('Cannot find the frameground package folder')
    dir = parent
  }
}

function fail(message: string): never {
  console.error(`frameground: ${message}`)
  process.exit(1)
}

interface Args {
  command: 'start' | 'init' | 'help' | 'version'
  folder: string | undefined
  port: number
  open: boolean
}

function parseArgs(argv: string[]): Args {
  const args: Args = { command: 'start', folder: undefined, port: DEFAULT_PORT, open: false }
  const positional: string[] = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '-h' || a === '--help') args.command = 'help'
    else if (a === '-v' || a === '--version') args.command = 'version'
    else if (a === '-o' || a === '--open') args.open = true
    else if (a === '-p' || a === '--port' || a.startsWith('--port=')) {
      const value = a.startsWith('--port=') ? a.slice('--port='.length) : argv[++i]
      const port = Number(value)
      if (!Number.isInteger(port) || port < 1 || port > 65535) fail(`invalid port: ${value ?? '(missing)'}`)
      args.port = port
    } else if (a.startsWith('-')) fail(`unknown option: ${a}\n\n${HELP}`)
    else positional.push(a)
  }
  if (positional[0] === 'init') {
    if (args.command === 'start') args.command = 'init'
    positional.shift()
  }
  if (positional.length > 1) fail(`too many arguments: ${positional.join(' ')}\n\n${HELP}`)
  if (positional[0]) args.folder = positional[0]
  return args
}

/**
 * Copies the agent commands into `target`: Claude Code skills, the same files
 * as opencode commands, and the Gemini CLI commands. Overwrites earlier
 * copies, so running it again after an upgrade brings them up to date.
 */
function init(pkgRoot: string, target: string): void {
  const written: string[] = []
  const skillsDir = path.join(pkgRoot, '.claude', 'skills')
  for (const name of fs.readdirSync(skillsDir).sort()) {
    const from = path.join(skillsDir, name)
    if (!fs.statSync(from).isDirectory()) continue
    const claudeTo = path.join(target, '.claude', 'skills', name)
    fs.cpSync(from, claudeTo, { recursive: true, dereference: true })
    written.push(path.join('.claude', 'skills', name) + path.sep)
    const skillFile = path.join(from, 'SKILL.md')
    if (fs.existsSync(skillFile)) {
      const opencodeTo = path.join(target, '.opencode', 'commands', `${name}.md`)
      fs.mkdirSync(path.dirname(opencodeTo), { recursive: true })
      fs.copyFileSync(skillFile, opencodeTo)
      written.push(path.join('.opencode', 'commands', `${name}.md`))
    }
  }
  const geminiDir = path.join(pkgRoot, '.gemini', 'commands')
  if (fs.existsSync(geminiDir)) {
    for (const file of fs.readdirSync(geminiDir).sort()) {
      if (!file.endsWith('.toml')) continue
      const to = path.join(target, '.gemini', 'commands', file)
      fs.mkdirSync(path.dirname(to), { recursive: true })
      fs.copyFileSync(path.join(geminiDir, file), to)
      written.push(path.join('.gemini', 'commands', file))
    }
  }
  console.log(`Added Frameground's agent commands to ${target}:`)
  for (const file of written) console.log(`  ${file}`)
  console.log(`\nStart the canvas with \`npx frameground\` in this folder, then ask your agent for a /frame.`)
}

function openBrowser(url: string): void {
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]]
    : process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]]
    : ['xdg-open', [url]]
  const child = spawn(cmd, args, { stdio: 'ignore', detached: true })
  child.on('error', () => console.log(`Could not open a browser. Open ${url} yourself.`))
  child.unref()
}

async function start(pkgRoot: string, root: string, port: number, open: boolean): Promise<void> {
  const appDir = path.join(pkgRoot, 'dist')
  if (!fs.existsSync(path.join(appDir, 'index.html'))) {
    fail(`the canvas app is not built (${appDir} is missing). In a clone of the repository, run \`npm run build\` first, or use \`npm run dev\`.`)
  }
  // Read by the server modules each time they look up the projects folder.
  process.env.PROJECTS_ROOT = root
  const { createServer } = await import('./standalone.ts')
  const server = createServer(appDir)
  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      fail(`port ${port} is in use. Is Frameground already running? Stop it, or choose another port with --port.`)
    }
    fail(err.message)
  })
  server.listen(port, '127.0.0.1', () => {
    const url = `http://localhost:${port}`
    console.log(`Frameground is running at ${url}`)
    console.log(`Projects folder: ${root}`)
    if (port !== DEFAULT_PORT) {
      console.log(`\nNote: the agent commands call the API at http://localhost:${DEFAULT_PORT}. Tell your agent to use port ${port} instead.`)
    }
    if (!fs.existsSync(path.join(root, '.claude', 'skills', 'frame'))) {
      console.log(`\nTip: run \`npx frameground init\` in this folder to add the /frame, /port and other commands for your agent.`)
    }
    if (open) openBrowser(url)
  })
  // Open event streams would keep close() waiting, so drop them first.
  const stop = () => {
    server.closeAllConnections()
    server.close(() => process.exit(0))
  }
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2))
  const pkgRoot = packageRoot()
  const target = path.resolve(args.folder ?? process.env.PROJECTS_ROOT ?? '.')
  switch (args.command) {
    case 'help':
      process.stdout.write(HELP)
      return
    case 'version':
      console.log(JSON.parse(fs.readFileSync(path.join(pkgRoot, 'package.json'), 'utf-8')).version)
      return
    case 'init':
      init(pkgRoot, target)
      return
    case 'start':
      await start(pkgRoot, target, args.port, args.open)
  }
}

main().catch(e => fail((e as Error).message))
