import type { EditorScene } from '../types'
import { rewriteItemDecors } from './rewrite-item-decors'

/**
 * Releases the zone references an item can no longer use under its current parent: a zone belongs
 * to one capsule. A decor also used outside the item stays untouched for its other users; the item
 * receives its own copy. Returns the same scene when nothing has to be released.
 */
export function releaseForeignZones(scene: EditorScene, itemId: string): EditorScene {
  const parentId = scene.items.find((candidate) => candidate.id === itemId)!.parentId
  return rewriteItemDecors(scene, itemId, (decor) => {
    if (decor.zoneId == null || scene.zones[decor.zoneId]?.capsuleId === parentId) return decor
    const { zoneId: _released, ...released } = decor
    return released
  })
}
