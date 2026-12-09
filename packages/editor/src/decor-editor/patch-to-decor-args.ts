import type { Decor, OffsetData } from '../app/commands/types'
import type { DecorPatch } from './types'

/** Écarts routés vers `setDecor` (`style`/`classes`/`offset`/`custom`/`zoneId`) — présents seulement si modifiés. */
export function patchToDecorArgs(patch: DecorPatch): Partial<Omit<Decor, 'id'>> | null {
  const args: Partial<Omit<Decor, 'id'>> = {}
  let touched = false
  // A group present with `undefined` is a group the author returned to inheritance: its last property
  // went (the patch prunes the emptied group), and the Decor must lose the whole group.
  const wrote = (key: keyof DecorPatch): boolean => Object.hasOwn(patch, key)
  if (wrote('style')) { args.style = patch.style; touched = true }
  if (wrote('classes')) { args.classes = patch.classes as unknown as Decor['classes']; touched = true }
  if (wrote('offset')) { args.offset = patch.offset as unknown as OffsetData; touched = true }
  if (wrote('custom')) { args.custom = patch.custom; touched = true }
  if (wrote('path')) { args.path = patch.path; touched = true }
  if (wrote('zoneId')) { args.zoneId = patch.zoneId; touched = true }
  if (wrote('cell')) { args.cell = patch.cell; touched = true }
  // `text`, `textAutoSize` and `mediaFit` belong to the content (`patchToContentArgs`), never to a decor.
  const knownProperties = new Set(['style', 'classes', 'offset', 'custom', 'path', 'orientToPath', 'zoneId', 'cell', 'text', 'textAutoSize', 'mediaFit'])
  const argsRecord = args as Record<string, unknown>
  for (const [property, value] of Object.entries(patch)) {
    if (knownProperties.has(property)) continue
    argsRecord[property] = value
    touched = true
  }
  return touched ? args : null
}
