import { resolveTransformProperty } from 'ace'
import { isPlainRecord } from '../../shared'

/** Transform channels a layer composes: translations, rotation and scales. */
const LAYER_CHANNELS: ReadonlySet<string> = new Set(['translateX', 'translateY', 'rotate', 'scale', 'scaleX', 'scaleY'])

/**
 * Checks the composition fields of one action (sequence steps included).
 *
 * - `composition: 'add'` makes the action's transform channels a layer composed over the item's pose,
 *   instead of values written into its state. No other value is accepted; absence keeps the current
 *   replacement behaviour.
 * - `orientToPath` (boolean, only with `composition: 'add'`) turns the layer axes to the heading of the
 *   item's current trajectory.
 *
 * A scene without these fields compiles to the same artifact. An invalid field throws an error
 * carrying its author path.
 */
export function compileActionComposition(value: unknown, scope: string): unknown {
  if (Array.isArray(value)) {
    value.forEach((item, index) => compileActionComposition(item, `${scope}[${index}]`))
    return value
  }
  if (!isPlainRecord(value)) return value
  if (value.action !== undefined) compileActionComposition(value.action, `${scope}.action`)
  const { composition, orientToPath } = value
  if (composition !== undefined && composition !== 'add') {
    throw new Error(`${scope}.composition must be 'add'.`)
  }
  if (orientToPath !== undefined) {
    if (typeof orientToPath !== 'boolean') throw new Error(`${scope}.orientToPath must be a boolean.`)
    if (composition !== 'add') throw new Error(`${scope}.orientToPath requires composition: 'add'.`)
  }
  if (composition === 'add' && isPlainRecord(value.style)) {
    for (const property of Object.keys(value.style)) {
      const channel = property === 'transform' || property === 'translate' ? property : resolveTransformProperty(property)
      if (channel !== undefined && !LAYER_CHANNELS.has(channel)) {
        throw new Error(`${scope}.style.${property} cannot be composed by a layer: use x, y, rotate, scale, scaleX or scaleY.`)
      }
    }
  }
  return value
}

/** Reports whether one compiled action declares a transform layer. */
export function isLayerAction(action: Readonly<Record<string, unknown>>): boolean {
  return action.composition === 'add'
}
