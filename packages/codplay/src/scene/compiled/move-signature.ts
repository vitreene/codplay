import { isPreparedPath, type Path } from 'ace'
import { isPlainRecord } from '../../shared'
import {
  MOVE_ORDER_MODE_APPEND,
  MOVE_ORDER_MODE_AUTO,
  MOVE_ORDER_MODE_FIRST,
  MOVE_ORDER_MODE_LAST,
  MOVE_ORDER_MODE_PREPEND,
  type MoveOrderMode,
} from '../../runtime/config/move'

/**
 * Signature of `move`, analyzed once at each entry boundary (compilation, journal, live actions)
 * into a tagged form. Inside the runtime, readers only see `CompiledMove` and switch on `kind`.
 *
 * - `position`: placement in a target (`target`, `mode`, `reparent`, `reorder`, `resize`,
 *   `transition`); the string form names the target.
 * - `geometry`: the item reaches a declared geometry (`to`, optional `from`, `transition`) and keeps
 *   its parent.
 *
 * Each variant is declared by a table of its required and permitted fields. A value belongs to
 * exactly one variant; an unknown field, no variant or two variants is refused. A path must already
 * be prepared: compilation prepares the author SVG string, the runtime never parses SVG.
 */

export type MoveResize = Readonly<{
  width?: 'auto' | 'preserve' | 'container'
  height?: 'auto' | 'preserve' | 'container'
}>

export type MoveGeometry = Readonly<{ x?: number; y?: number; w?: number; h?: number }>

export type CompiledMoveTransition = Readonly<{
  duration?: number
  delay?: number
  ease?: string
  path?: Path
  orientToPath?: boolean
  rotateOffset?: Readonly<{ from: number; to: number }>
}>

export type CompiledPositionMove = Readonly<{
  kind: 'position'
  target: string
  mode?: MoveOrderMode
  reparent?: boolean
  reorder?: boolean
  resize?: MoveResize
  transition?: CompiledMoveTransition
}>

export type CompiledGeometryMove = Readonly<{
  kind: 'geometry'
  from?: MoveGeometry
  to: MoveGeometry
  transition?: CompiledMoveTransition
}>

export type CompiledMove = CompiledPositionMove | CompiledGeometryMove

export type MoveParseResult =
  | Readonly<{ ok: true; move: CompiledMove }>
  | Readonly<{ ok: false; message: string }>

/** One field check: the issue as a sub-path and a message, or undefined when valid. */
type FieldIssue = Readonly<{ path: string; message: string }>
type FieldCheck = (value: unknown) => FieldIssue | undefined

type FieldTable = Readonly<Record<string, FieldCheck>>

const ORDER_MODES: ReadonlySet<unknown> = new Set([
  MOVE_ORDER_MODE_AUTO,
  MOVE_ORDER_MODE_FIRST,
  MOVE_ORDER_MODE_LAST,
  MOVE_ORDER_MODE_APPEND,
  MOVE_ORDER_MODE_PREPEND,
])

const RESIZE_POLICIES: ReadonlySet<unknown> = new Set(['auto', 'preserve', 'container'])

/** Issue on the field itself. */
const issue = (message: string): FieldIssue => ({ path: '', message })

const isString: FieldCheck = (value) => typeof value === 'string' ? undefined : issue('must be a string.')
const isBoolean: FieldCheck = (value) => typeof value === 'boolean' ? undefined : issue('must be a boolean.')
const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)

const isOrderMode: FieldCheck = (value) => isFiniteNumber(value) || ORDER_MODES.has(value)
  ? undefined
  : issue('must be auto, first, last, append, prepend or a finite number.')

/** Checks every field of a record against a table; unknown fields are refused. */
function checkRecord(value: unknown, table: FieldTable, description: string): FieldIssue | undefined {
  if (!isPlainRecord(value)) return issue(`must be ${description}.`)
  for (const [name, fieldValue] of Object.entries(value)) {
    const check = table[name]
    if (check === undefined) return { path: `.${name}`, message: `is not a field of ${description}.` }
    if (fieldValue === undefined) continue
    const fieldIssue = check(fieldValue)
    if (fieldIssue !== undefined) return { path: `.${name}${fieldIssue.path}`, message: fieldIssue.message }
  }
  return undefined
}

const resizeAxis: FieldCheck = (value) => RESIZE_POLICIES.has(value) ? undefined : issue('must be auto, preserve or container.')
const isResize: FieldCheck = (value) => checkRecord(value, { width: resizeAxis, height: resizeAxis }, 'a resize policy { width?, height? }')

const geometryValue: FieldCheck = (value) => isFiniteNumber(value) ? undefined : issue('must be a finite number.')
const isGeometry: FieldCheck = (value) => checkRecord(
  value,
  { x: geometryValue, y: geometryValue, w: geometryValue, h: geometryValue },
  'a geometry { x?, y?, w?, h? }',
)

const TRANSITION_FIELDS: FieldTable = {
  duration: (value) => isFiniteNumber(value) && value > 0 ? undefined : issue('must be a positive finite number.'),
  delay: (value) => isFiniteNumber(value) && value >= 0 ? undefined : issue('must be a non-negative finite number.'),
  ease: isString,
  path: (value) => isPreparedPath(value) ? undefined : issue('must be a prepared path.'),
  orientToPath: isBoolean,
  rotateOffset: (value) => checkRecord(value, { from: geometryValue, to: geometryValue }, 'a rotation offset { from, to }')
    ?? (isPlainRecord(value) && isFiniteNumber(value.from) && isFiniteNumber(value.to) ? undefined : issue('must declare from and to.')),
}

const isTransition: FieldCheck = (value) => checkRecord(value, TRANSITION_FIELDS, 'a move transition')
  ?? (isPlainRecord(value) && value.orientToPath === true && value.path === undefined
    ? { path: '.orientToPath', message: 'requires a path.' }
    : undefined)

/** The variants of `move`: required fields and permitted fields with their checks. */
const MOVE_VARIANTS: Readonly<Record<CompiledMove['kind'], Readonly<{ required: readonly string[]; fields: FieldTable }>>> = {
  position: {
    required: ['target'],
    fields: { target: isString, mode: isOrderMode, reparent: isBoolean, reorder: isBoolean, resize: isResize, transition: isTransition },
  },
  geometry: {
    required: ['to'],
    fields: { from: isGeometry, to: isGeometry, transition: isTransition },
  },
}

const MOVE_KINDS = Object.keys(MOVE_VARIANTS) as CompiledMove['kind'][]

/** Analyzes one move declaration, author or already tagged, into its tagged form. */
export function parseMove(value: unknown): MoveParseResult {
  if (typeof value === 'string') return { ok: true, move: { kind: 'position', target: value } }
  if (!isPlainRecord(value)) return { ok: false, message: 'move must be a target string or an object.' }
  const { kind, ...fields } = value
  const variants = MOVE_KINDS.filter((candidate) => MOVE_VARIANTS[candidate].required.every((name) => fields[name] !== undefined))
  if (variants.length === 0) return { ok: false, message: 'move must declare target or to.' }
  if (variants.length > 1) return { ok: false, message: 'move cannot declare both target and to.' }
  const variant = variants[0]!
  if (kind !== undefined && kind !== variant) {
    return { ok: false, message: `move.kind ${String(kind)} does not match its fields (${variant}).` }
  }
  const fieldIssue = checkRecord(fields, MOVE_VARIANTS[variant].fields, `a ${variant} move`)
  if (fieldIssue !== undefined) return { ok: false, message: `move${fieldIssue.path} ${fieldIssue.message}` }
  return { ok: true, move: { kind: variant, ...fields } as CompiledMove }
}

/**
 * Reads the move already analyzed at an entry boundary. Compiled scenes, journal events and live
 * actions only carry tagged moves, so the value is trusted here.
 */
export function readCompiledMove(value: unknown): CompiledMove | undefined {
  return value as CompiledMove | undefined
}

/**
 * Analyzes the `move` of one event or live-action payload at a runtime entry boundary (journal,
 * live actions): the payload is returned with its move in tagged form.
 */
export function parseDataMove<T extends Readonly<Record<string, unknown>>>(
  data: T | undefined,
): Readonly<{ ok: true; data: T | undefined }> | Readonly<{ ok: false; message: string }> {
  if (data === undefined || data.move === undefined) return { ok: true, data }
  const parsed = parseMove(data.move)
  if (!parsed.ok) return { ok: false, message: `data.${parsed.message}` }
  return { ok: true, data: { ...data, move: parsed.move } }
}

/**
 * Analyzes one move transition alone, with the same table: a capture state may carry only the
 * transition fragment of a move whose target is added when the item is dropped.
 */
export function parseMoveTransition(value: unknown): CompiledMoveTransition | undefined {
  return isTransition(value) === undefined ? value as CompiledMoveTransition : undefined
}
