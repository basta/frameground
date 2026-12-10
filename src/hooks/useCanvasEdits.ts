import { useCallback, useRef, useState } from 'react'
import type { CanvasEdit } from '../../shared/canvasEdits.ts'
import { saveCanvasEdit } from '../lib/api'
import { useFrameSync, type SetNodes } from './useFrameSync'

type Intent = { type: 'edit'; edit: CanvasEdit } | { type: 'undo' | 'redo' }

export function useCanvasEdits(projectId: string, setNodes: SetNodes, getRequestedTab?: () => string | null) {
  const history = useRef({ undo: [] as CanvasEdit[], redo: [] as CanvasEdit[] })
  const queue = useRef(Promise.resolve())
  const interacting = useRef(new Set<string>())
  const pendingLayouts = useRef(new Map<string, number>())
  const [availability, setAvailability] = useState({ canUndo: false, canRedo: false })
  const [error, setError] = useState<string | null>(null)

  const getChangingFrames = useCallback(
    () => new Set([...interacting.current, ...pendingLayouts.current.keys()]),
    [],
  )
  const { loading, refresh, tabs } = useFrameSync(projectId, setNodes, getChangingFrames, getRequestedTab)

  const setLayoutInteraction = useCallback((id: string, active: boolean) => {
    if (active) interacting.current.add(id)
    else interacting.current.delete(id)
  }, [])

  const enqueue = useCallback((intent: Intent) => {
    const layoutIds = intent.type === 'edit' && intent.edit.type === 'layout'
      ? intent.edit.changes.map(change => change.id)
      : []
    for (const id of layoutIds) {
      pendingLayouts.current.set(id, (pendingLayouts.current.get(id) ?? 0) + 1)
    }

    queue.current = queue.current.then(async () => {
      const { undo, redo } = history.current
      const source = intent.type === 'undo' ? undo : redo
      const edit = intent.type === 'edit' ? intent.edit : source.at(-1)
      if (!edit) return

      try {
        const { inverse } = await saveCanvasEdit(projectId, edit)
        if (intent.type === 'edit') {
          if (inverse) {
            undo.push(inverse)
            redo.length = 0
          }
        } else {
          source.pop()
          if (inverse) (intent.type === 'undo' ? redo : undo).push(inverse)
        }
        setAvailability({ canUndo: undo.length > 0, canRedo: redo.length > 0 })
        setError(null)
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Could not save the canvas edit.')
      } finally {
        for (const id of layoutIds) {
          const count = pendingLayouts.current.get(id) ?? 0
          if (count <= 1) pendingLayouts.current.delete(id)
          else pendingLayouts.current.set(id, count - 1)
        }
        refresh()
      }
    })
  }, [projectId, refresh])

  const edit = useCallback((edit: CanvasEdit) => enqueue({ type: 'edit', edit }), [enqueue])
  const undo = useCallback(() => enqueue({ type: 'undo' }), [enqueue])
  const redo = useCallback(() => enqueue({ type: 'redo' }), [enqueue])
  return { ...availability, edit, undo, redo, loading, error, setLayoutInteraction, tabs, refresh }
}
