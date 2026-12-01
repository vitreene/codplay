import { isPreparedPath, prepareSvgPath, type Path } from 'ace'
import { isPlainRecord } from '../../shared'
import { parseMove } from './move-signature'

/**
 * Compiles the `move` of one action, initial state or event data (sequence steps included) into
 * its tagged form (`parseMove`), after the author migration checks and the preparation of an SVG
 * path string. An invalid move throws an error carrying its author path.
 */
export function compileMovePath(value: unknown, scope: string): unknown {
  if (Array.isArray(value)) {
    return value.map((item, index) => compileMovePath(item, `${scope}[${index}]`))
  }
  if (!isPlainRecord(value)) return value
  const compiledValue = value.action === undefined
    ? value
    : { ...value, action: compileMovePath(value.action, `${scope}.action`) }
  if (compiledValue.move === undefined) return compiledValue
  const parsed = parseMove(prepareMovePath(compiledValue.move, scope))
  if (!parsed.ok) throw new Error(`${scope}.${parsed.message}`)
  return { ...compiledValue, move: parsed.move }
}

/** Compiles the `data.move` of one authored eventime and of its nested events. */
export function compileEventimeMoves(eventime: unknown, scope: string): unknown {
  if (!isPlainRecord(eventime)) return eventime
  return {
    ...eventime,
    ...(eventime.data === undefined ? {} : { data: compileMovePath(eventime.data, `${scope}.data`) }),
    ...(Array.isArray(eventime.events)
      ? { events: eventime.events.map((child, index) => compileEventimeMoves(child, `${scope}.events[${index}]`)) }
      : {}),
  }
}

/** Applies the author migration checks and prepares an SVG path string of `move.transition`. */
function prepareMovePath(move: unknown, scope: string): unknown {
  if (!isPlainRecord(move)) return move
  if (Object.prototype.hasOwnProperty.call(move, 'flipMode')) {
    throw new Error(`${scope}.move.flipMode was replaced by the boolean reparent property.`)
  }
  const transition = move.transition
  if (!isPlainRecord(transition)) return move
  for (const internal of ['traversal', 'pathAnchor']) {
    if (Object.prototype.hasOwnProperty.call(transition, internal)) {
      throw new Error(`${scope}.move.transition.${internal} is an internal integration option and must be omitted.`)
    }
  }
  if (transition.path === undefined || isPreparedPath(transition.path)) return move
  return { ...move, transition: { ...transition, path: prepareAuthorPath(transition.path, `${scope}.move.transition.path`) } }
}

/** Prepares one author SVG path `d` string, shared by `move.transition` and x/y animations. */
function prepareAuthorPath(value: unknown, scope: string): Path {
  if (typeof value !== 'string') {
    throw new Error(`${scope} must be an SVG path d string.`)
  }
  try {
    return prepareSvgPath(value, { precision: 2 })
  } catch (error) {
    throw new Error(`${scope}: ${error instanceof Error ? error.message : 'SVG path is invalid.'}`)
  }
}

const PATH_AXES = ['x', 'y'] as const

/**
 * Compiles the trajectory of an action's `x`/`y` animations. Each axis declaration accepts the
 * `move.transition` path fields with the same checks: `path` (prepared here), `orientToPath`
 * (requires `path`) and `rotateOffset`. An action cannot carry both a `move` and such a path:
 * a trajectory that goes with a placement change belongs to `move.transition`.
 */
export function compileStylePaths(value: unknown, scope: string): unknown {
  if (Array.isArray(value)) {
    return value.map((item, index) => compileStylePaths(item, `${scope}[${index}]`))
  }
  if (!isPlainRecord(value)) return value
  const compiledValue = value.action === undefined
    ? value
    : { ...value, action: compileStylePaths(value.action, `${scope}.action`) }
  const style = compiledValue.style
  if (!isPlainRecord(style)) return compiledValue
  const axes = PATH_AXES.filter((axis) => {
    const declaration = style[axis]
    return isPlainRecord(declaration)
      && ['path', 'orientToPath', 'rotateOffset'].some((field) => declaration[field] !== undefined)
  })
  if (axes.length === 0) return compiledValue
  if (compiledValue.move !== undefined) {
    throw new Error(`${scope}: an action cannot carry both move and a path on style.${axes[0]}; the path of a placement change belongs to move.transition.`)
  }
  return {
    ...compiledValue,
    style: {
      ...style,
      ...Object.fromEntries(axes.map((axis) => [axis, compileAxisPath(style[axis] as Record<string, unknown>, `${scope}.style.${axis}`)])),
    },
  }
}

/** Validates and prepares the path fields of one x/y animation, as `move` validates its transition. */
function compileAxisPath(declaration: Record<string, unknown>, scope: string): Record<string, unknown> {
  const { orientToPath, rotateOffset } = declaration
  if (orientToPath !== undefined && typeof orientToPath !== 'boolean') {
    throw new Error(`${scope}.orientToPath must be a boolean.`)
  }
  if (orientToPath === true && declaration.path === undefined) {
    throw new Error(`${scope}.orientToPath requires a path.`)
  }
  if (rotateOffset !== undefined && !(isPlainRecord(rotateOffset)
    && typeof rotateOffset.from === 'number' && Number.isFinite(rotateOffset.from)
    && typeof rotateOffset.to === 'number' && Number.isFinite(rotateOffset.to))) {
    throw new Error(`${scope}.rotateOffset must be { from: number, to: number }.`)
  }
  return declaration.path === undefined
    ? declaration
    : { ...declaration, path: prepareAuthorPath(declaration.path, `${scope}.path`) }
}


