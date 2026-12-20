import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import fs from 'fs'
import os from 'os'
import path from 'path'
import {
  validProjectId,
  projectsRoot,
  ensureRoot,
  projectDir,
  projectExists,
  listProjects,
  createProject,
  resolveFrameFile,
} from './projects.ts'

let tmp: string
let prevRoot: string | undefined

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'opendesign-projects-'))
  prevRoot = process.env.PROJECTS_ROOT
  process.env.PROJECTS_ROOT = tmp
})

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true })
  if (prevRoot === undefined) delete process.env.PROJECTS_ROOT
  else process.env.PROJECTS_ROOT = prevRoot
})

describe('validProjectId', () => {
  test.each([
    ['demo', true],
    ['my-app', true],
    ['my_app', true],
    ['App123', true],
    ['a', true],
    ['A'.repeat(64), true],
    ['A'.repeat(65), false],
    ['', false],
    ['-leading-dash', false],
    ['_leading-underscore', false],
    ['with space', false],
    ['with.dot', false],
    ['with/slash', false],
    ['../escape', false],
    ['a/b', false],
  ])('%s -> %s', (id, expected) => {
    expect(validProjectId(id)).toBe(expected)
  })
})

describe('projectsRoot / ensureRoot', () => {
  test('returns resolved absolute path from env', () => {
    expect(projectsRoot()).toBe(path.resolve(tmp))
  })

  test('ensureRoot creates the directory', () => {
    fs.rmSync(tmp, { recursive: true, force: true })
    expect(fs.existsSync(tmp)).toBe(false)
    ensureRoot()
    expect(fs.existsSync(tmp)).toBe(true)
  })
})

describe('createProject', () => {
  test('creates dir, frames.json, layout.json, PROJECT.md, DESIGN.md, FEEL.md, design-reference.html', () => {
    createProject('demo')
    const dir = path.join(tmp, 'demo')
    expect(fs.existsSync(dir)).toBe(true)

    const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'frames.json'), 'utf-8'))
    expect(manifest.frames).toHaveLength(1)
    expect(manifest.frames[0]).toEqual({
      id: 'design-reference',
      name: 'Design reference',
      file: 'design-reference.html',
    })

    const layout = JSON.parse(fs.readFileSync(path.join(dir, '.opendesign', 'layout.json'), 'utf-8'))
    expect(layout['design-reference']).toEqual({ x: 200, y: 200, w: 1200, h: 900 })

    const designHtml = fs.readFileSync(path.join(dir, 'design-reference.html'), 'utf-8')
    expect(designHtml).toContain('<!DOCTYPE html>')
    expect(designHtml).toContain('DESIGN.md')

    const projectMd = fs.readFileSync(path.join(dir, 'PROJECT.md'), 'utf-8')
    expect(projectMd).toContain('# Project')
    expect(projectMd).toContain('Design reference')
    expect(projectMd).toContain('TODO')

    const designMd = fs.readFileSync(path.join(dir, 'DESIGN.md'), 'utf-8')
    expect(designMd).toMatch(/^---\r?\n/)
    expect(designMd).toContain('version: alpha')
    expect(designMd).toContain('colors: {}')
    expect(designMd).toContain('typography: {}')
    expect(designMd).toContain('# Design Language')
    expect(designMd).toContain('## Overview')
    expect(designMd).toContain('## Colors')
    expect(designMd).toContain('## Typography')
    expect(designMd).toContain('## Layout')
    expect(designMd).toContain("## Do's and Don'ts")
    expect(designMd).not.toContain('## Motion')
    expect(designMd).not.toContain('## Spatial Composition')
    expect(designMd).not.toContain('## Backgrounds')
    expect(designMd).toContain('TODO:')

    const feelMd = fs.readFileSync(path.join(dir, 'FEEL.md'), 'utf-8')
    expect(feelMd).toContain('# Feel')
    expect(feelMd).toContain('## Motion')
    expect(feelMd).toContain('## Spatial Composition')
    expect(feelMd).toContain('## Backgrounds & Textures')
    expect(feelMd).toContain('TODO:')
  })

  test('throws on invalid id', () => {
    expect(() => createProject('../evil')).toThrow(/Invalid/)
    expect(() => createProject('')).toThrow(/Invalid/)
  })

  test('throws on duplicate', () => {
    createProject('demo')
    expect(() => createProject('demo')).toThrow(/already exists/)
  })
})

describe('projectExists / listProjects', () => {
  test('projectExists reflects filesystem', () => {
    expect(projectExists('demo')).toBe(false)
    createProject('demo')
    expect(projectExists('demo')).toBe(true)
  })

  test('projectExists rejects invalid ids without throwing', () => {
    expect(projectExists('../escape')).toBe(false)
  })

  test('listProjects returns sorted ids, ignoring files and invalid names', () => {
    createProject('zebra')
    createProject('apple')
    createProject('mango')
    fs.writeFileSync(path.join(tmp, 'stray-file.txt'), 'x')
    fs.mkdirSync(path.join(tmp, '.hidden'))
    expect(listProjects()).toEqual(['apple', 'mango', 'zebra'])
  })

  test('listProjects skips folders without a frames.json', () => {
    createProject('demo')
    fs.mkdirSync(path.join(tmp, 'src'))
    fs.mkdirSync(path.join(tmp, 'node_modules'))
    expect(listProjects()).toEqual(['demo'])
  })
})

describe('projectDir', () => {
  test('returns path under root', () => {
    expect(projectDir('demo')).toBe(path.join(path.resolve(tmp), 'demo'))
  })

  test('throws on invalid id', () => {
    expect(() => projectDir('../escape')).toThrow(/Invalid/)
  })
})

describe('resolveFrameFile', () => {
  beforeEach(() => createProject('demo'))

  test('resolves normal file path', () => {
    const r = resolveFrameFile('demo', 'login.html')
    expect(r).toBe(path.join(path.resolve(tmp), 'demo', 'login.html'))
  })

  test('blocks path traversal with ..', () => {
    expect(resolveFrameFile('demo', '../outside.html')).toBeNull()
    expect(resolveFrameFile('demo', '../../etc/passwd')).toBeNull()
  })

  test('blocks absolute paths outside project dir', () => {
    expect(resolveFrameFile('demo', '/etc/passwd')).toBeNull()
  })

  test('allows subdirectories', () => {
    const r = resolveFrameFile('demo', 'assets/img.png')
    expect(r).toBe(path.join(path.resolve(tmp), 'demo', 'assets', 'img.png'))
  })
})
