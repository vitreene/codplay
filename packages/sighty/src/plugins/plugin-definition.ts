import type { CodPlayCapabilityGroup, ValidationFunction } from 'codplay'
import {
  assertPluginMessagePattern,
  type SightyPluginInterface,
  type SightyPluginPort,
} from './plugin-port'

/** Defines a plugin type and the factory that owns its mounted host. */
export type SightyPluginDefinition = Readonly<{
  type: string
  interface: SightyPluginInterface
  createPort: (
    host: HTMLElement,
    initial: Readonly<Record<string, unknown>>,
    persoId: string,
  ) => SightyPluginPort
  validateInitial?: ValidationFunction
}>

/** Registers new plugin component types and explicit plugin overrides. */
export type SightyPluginCapabilityGroup = CodPlayCapabilityGroup<SightyPluginDefinition>

/** Creates and validates one plugin definition for Sighty runtime registration. */
export function createPluginDefinition(input: SightyPluginDefinition): SightyPluginDefinition {
  if (typeof input.type !== 'string' || input.type.trim().length === 0) {
    throw new Error('Sighty plugin type must be a non-empty string.')
  }
  if (typeof input.createPort !== 'function') throw new Error(`Sighty plugin ${input.type} must provide createPort().`)
  if (typeof input.interface !== 'object' || input.interface === null) {
    throw new Error(`Sighty plugin ${input.type} must declare its message interface.`)
  }
  validatePluginPatterns(input.type, 'receives', input.interface.receives)
  validatePluginPatterns(input.type, 'emits', input.interface.emits)
  return Object.freeze({
    ...input,
    interface: Object.freeze({
      receives: Object.freeze([...input.interface.receives]),
      emits: Object.freeze([...input.interface.emits]),
    }),
  })
}

/** Validates the exact names and prefixes declared for one message direction. */
function validatePluginPatterns(
  pluginType: string,
  direction: keyof SightyPluginInterface,
  patterns: readonly unknown[],
): void {
  if (!Array.isArray(patterns)) throw new Error(`Sighty plugin ${pluginType} interface.${direction} must be an array.`)
  const declarations = new Set<string>()
  patterns.forEach((pattern, index) => {
    assertPluginMessagePattern(pattern, `interface.${direction}[${index}]`)
    const key = 'name' in pattern ? `name:${pattern.name}` : `prefix:${pattern.prefix}`
    if (declarations.has(key)) {
      throw new Error(`Sighty plugin ${pluginType} repeats interface.${direction} declaration ${key}.`)
    }
    declarations.add(key)
  })
}
