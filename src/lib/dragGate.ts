/**
 * Only a selected frame can be dragged. Pressing on any other frame pans the
 * canvas instead, so panning across a canvas full of frames no longer grabs
 * one by accident. While the pan key (Space) is held, no frame is draggable,
 * so the canvas pans even over the selection.
 *
 * Returns the same array when nothing changes, so it is safe to apply from an
 * effect that depends on the nodes.
 */
export function gateDragging<N extends { selected?: boolean; draggable?: boolean }>(
  nodes: N[],
  panKeyHeld: boolean,
): N[] {
  let changed = false
  const next = nodes.map(node => {
    const draggable = !panKeyHeld && node.selected === true
    if (node.draggable === draggable) return node
    changed = true
    return { ...node, draggable }
  })
  return changed ? next : nodes
}
