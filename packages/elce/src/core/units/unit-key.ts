import type { UnitKey } from './unit-types'

/**
 * Shape of the id carried by a unit key. It excludes the colon that separates
 * the kind from the id, and every character that has a meaning in generated
 * HTML or CSS, so an id can be interpolated there without escaping.
 */
export const UNIT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]*$/

/** Throws when an id read at a document boundary does not have the unit id shape. */
export function assertUnitId(id: unknown, owner: string): asserts id is string {
  if (typeof id !== 'string' || !UNIT_ID_PATTERN.test(id)) {
    throw new Error(`Identifiant invalide pour ${owner} : lettres, chiffres, « - » et « _ » seulement, sans commencer par « - » ou « _ ».`)
  }
}

/** Builds the key of a unit from its kind and, for a non-singleton kind, its id. */
export function unitKey(kind: string, id?: string): UnitKey {
  return id === undefined ? kind : `${kind}:${id}`
}

/** Returns the kind part of a key, which is the text before the first colon. */
export function unitKindOf(key: UnitKey): string {
  const separator = key.indexOf(':')
  return separator === -1 ? key : key.slice(0, separator)
}

/** Returns the id part of a key, or `undefined` for a singleton unit. */
export function unitIdOf(key: UnitKey): string | undefined {
  const separator = key.indexOf(':')
  return separator === -1 ? undefined : key.slice(separator + 1)
}
