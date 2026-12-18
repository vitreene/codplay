import { UNIT_ID_PATTERN, unitIdOf } from './unit-key'
import type { ChangeBatch, UnitKey } from './unit-types'

/** One unit of a patch: its new value, or the removal of the unit. */
export interface UnitPatchEntry {
  readonly key: UnitKey
  /** The value the unit has after the patch; absent when the unit is removed. */
  readonly value?: unknown
  /** True when the patch removes the unit. */
  readonly removed?: true
}

/** The units a gesture changed, each in its final state: what the browser sends to save them. */
export interface UnitPatch {
  readonly units: readonly UnitPatchEntry[]
}

/** Thrown when a patch is malformed or one of its units or rules refuses it. */
export class InvalidUnitPatchError extends Error {}

/** Builds the patch of a set of batches: each changed unit once, in its last state. */
export function patchOfBatches(batches: readonly ChangeBatch[]): UnitPatch {
  const last = new Map<UnitKey, unknown>()
  for (const batch of batches) for (const change of batch.changes) last.set(change.key, change.after)
  return { units: [...last].map(([key, value]) => value === undefined ? { key, removed: true as const } : { key, value }) }
}

/** Checks, once at the server boundary, that an unknown request body is a well-formed patch. */
export function readUnitPatch(body: unknown): UnitPatch {
  const units = typeof body === 'object' && body !== null ? (body as { units?: unknown }).units : undefined
  if (!Array.isArray(units) || units.length === 0) throw new InvalidUnitPatchError('Le patch doit contenir une liste non vide d’unités.')
  const seen = new Set<string>()
  const entries = units.map((entry: unknown): UnitPatchEntry => {
    const { key, value, removed } = (typeof entry === 'object' && entry !== null ? entry : {}) as { key?: unknown; value?: unknown; removed?: unknown }
    if (typeof key !== 'string' || key.length === 0) throw new InvalidUnitPatchError('Chaque unité du patch porte une clé.')
    if (seen.has(key)) throw new InvalidUnitPatchError(`Unité en double dans le patch : ${key}`)
    seen.add(key)
    const id = unitIdOf(key)
    if (id !== undefined && !UNIT_ID_PATTERN.test(id)) throw new InvalidUnitPatchError(`Clé d’unité invalide : ${key}`)
    if (removed === true) {
      if (value !== undefined) throw new InvalidUnitPatchError(`Unité ${key} : une suppression ne porte pas de valeur.`)
      return { key, removed: true }
    }
    if (removed !== undefined) throw new InvalidUnitPatchError(`Unité ${key} : « removed » vaut true ou est absent.`)
    if (value === undefined || value === null) throw new InvalidUnitPatchError(`Unité ${key} : une valeur ou « removed » est attendu.`)
    return { key, value }
  })
  return { units: entries }
}
