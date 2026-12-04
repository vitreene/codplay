import { invertMatrix } from 'ace'
import type { CodPlayPresentationItem } from 'codplay'

export const ITEM_PREVIEW_INVERSE_PROPERTY = '--editor-item-preview-inverse'

/**
 * Expresses a snapshot preview in the unchanged native motion frame, using its published pose.
 *
 * The inverse exists only while motion presents that pose (`local` or `reparent`). With `source`, the
 * frame shows its own declared geometry: the preview candidate reaches it through the private rule,
 * and undoing the published pose there would apply it a second time.
 */
export function itemPreviewInverse(item: CodPlayPresentationItem): string | undefined {
  if (item.representation === 'source') return undefined
  const { pose } = item
  const inverse = invertMatrix({ ...pose.matrix, e: pose.origin.x, f: pose.origin.y })
  return inverse === null ? undefined
    : `matrix(${inverse.a}, ${inverse.b}, ${inverse.c}, ${inverse.d}, ${inverse.e}, ${inverse.f})`
}
