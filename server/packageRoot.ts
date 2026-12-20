import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

/**
 * The folder holding Frameground's package.json. Found by walking up, since
 * this file runs from server/ in a clone and from dist-server/server/ once
 * built.
 */
export function packageRoot(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url))
  for (;;) {
    const pkg = path.join(dir, 'package.json')
    if (fs.existsSync(pkg) && JSON.parse(fs.readFileSync(pkg, 'utf-8')).name === 'frameground') return dir
    const parent = path.dirname(dir)
    if (parent === dir) throw new Error('Cannot find the frameground package folder')
    dir = parent
  }
}

export interface PackageJson {
  version: string
  devDependencies?: Record<string, string>
}

export function packageJson(): PackageJson {
  return JSON.parse(fs.readFileSync(path.join(packageRoot(), 'package.json'), 'utf-8')) as PackageJson
}
