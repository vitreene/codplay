import type { CodPlayPublicEvent } from 'codplay'

/** One message exchanged directly between Sighty and a plugin. */
export type SightyPluginMessage = Readonly<{
  name: string
  data?: CodPlayPublicEvent['data']
}>

/** Declares one exact message name or one message-name prefix. */
export type SightyPluginMessagePattern = Readonly<{ name: string } | { prefix: string }>

/** Lists the messages one plugin receives from or emits to Sighty. */
export type SightyPluginInterface = Readonly<{
  receives: readonly SightyPluginMessagePattern[]
  emits: readonly SightyPluginMessagePattern[]
}>

/** Carries messages without passing them through a CodPlay timeline. */
export type SightyPluginPort = Readonly<{
  receive: (message: SightyPluginMessage) => void
  onEmit: (listener: (message: SightyPluginMessage) => void) => () => void
  destroy: () => void
}>

/** Checks whether one message name matches an exact-name or prefix declaration. */
export function matchesPluginMessagePattern(
  name: string,
  pattern: SightyPluginMessagePattern,
): boolean {
  return 'name' in pattern ? name === pattern.name : name.startsWith(pattern.prefix)
}

/** Checks whether one plugin interface admits a message in the requested direction. */
export function pluginInterfaceAllows(
  patterns: readonly SightyPluginMessagePattern[],
  name: string,
): boolean {
  return patterns.some((pattern) => matchesPluginMessagePattern(name, pattern))
}

/** Checks a message pattern at the public plugin-definition boundary. */
export function assertPluginMessagePattern(value: unknown, path: string): asserts value is SightyPluginMessagePattern {
  if (typeof value !== 'object' || value === null || Array.isArray(value)
    || !isPlainRecord(value)) {
    throw new Error(`Sighty plugin ${path} must be an exact-name or prefix declaration.`)
  }
  const keys = Object.keys(value)
  const record = value as Readonly<Record<string, unknown>>
  if (keys.length !== 1 || (keys[0] !== 'name' && keys[0] !== 'prefix')) {
    throw new Error(`Sighty plugin ${path} must contain exactly one of name or prefix.`)
  }
  const name = record[keys[0]]
  if (typeof name !== 'string' || name.trim().length === 0) {
    throw new Error(`Sighty plugin ${path} must use a non-empty string.`)
  }
}

/** Checks that plugin message data contains only serializable plain values. */
export function isPluginSerializableValue(value: unknown): boolean {
  return isSerializableValue(value, new Set())
}

/** Recursively validates JSON-compatible values while rejecting cycles and host objects. */
function isSerializableValue(value: unknown, ancestors: Set<object>): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (typeof value !== 'object') return false
  if (ancestors.has(value)) return false
  if (!Array.isArray(value) && !isPlainRecord(value)) return false

  ancestors.add(value)
  const values = Array.isArray(value) ? value : Object.values(value)
  const serializable = values.every((entry) => isSerializableValue(entry, ancestors))
  ancestors.delete(value)
  return serializable
}

/** Recognizes plain data records without invoking host object getters. */
function isPlainRecord(value: object): boolean {
  const prototype = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}
