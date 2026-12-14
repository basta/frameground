/**
 * A short CSS selector for an element inside a frame, for agents to find what
 * a comment points at: the nearest id, then tag names with :nth-of-type where
 * a tag repeats among siblings.
 */
export function cssPath(el: Element): string {
  const parts: string[] = []
  let node: Element | null = el
  while (node && parts.length < 8) {
    const tag = node.tagName.toLowerCase()
    if (tag === 'html') break
    if (node.id) {
      parts.unshift(`#${CSS.escape(node.id)}`)
      break
    }
    const parent: Element | null = node.parentElement
    const same = parent ? Array.from(parent.children).filter(c => c.tagName === node!.tagName) : []
    parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag)
    if (tag === 'body') break
    node = parent
  }
  return parts.join(' > ')
}

/** The element hint stored with a new comment, or undefined over an empty spot. */
export function describeTarget(el: Element | null): { selector: string; tag: string; text?: string } | undefined {
  if (!el) return undefined
  const tag = el.tagName.toLowerCase()
  if (tag === 'html' || tag === 'body') return undefined
  const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)
  return text ? { selector: cssPath(el), tag, text } : { selector: cssPath(el), tag }
}
