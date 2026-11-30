import type { AuthoringMode } from './types'

/**
 * Reports whether the author edits items: with no mode, or in Block mode; Zone mode edits zones.
 * The tools an item receives then follow its capsule's definition, never the mode: an item its
 * capsule places is repositioned in the grid and offset by Décalage.
 */
export function editsItems(mode: AuthoringMode | null): boolean {
  return mode !== 'zone'
}
