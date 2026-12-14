export interface SearchableFrame {
  id: string
  name: string
  file: string
}

/**
 * Frames matching a query, best first. Every word of the query must appear in
 * the frame's name, id or file name (case- and accent-insensitive). Names that
 * start with the query rank first, then names containing it, then matches only
 * in the id or file. An empty query lists every frame in canvas order.
 */
export function searchFrames<F extends SearchableFrame>(frames: readonly F[], query: string): F[] {
  const words = normalize(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...frames]
  const whole = words.join(' ')
  const scored: { frame: F; score: number; index: number }[] = []
  frames.forEach((frame, index) => {
    const name = normalize(frame.name)
    const haystack = `${name} ${normalize(frame.id)} ${normalize(frame.file)}`
    if (!words.every(word => haystack.includes(word))) return
    const score = name.startsWith(whole) ? 0 : name.includes(whole) ? 1 : words.every(w => name.includes(w)) ? 2 : 3
    scored.push({ frame, score, index })
  })
  return scored.sort((a, b) => a.score - b.score || a.index - b.index).map(s => s.frame)
}

function normalize(s: string): string {
  return s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
}
