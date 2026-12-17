import type { UnitKey } from './unit-types'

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
