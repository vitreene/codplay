import type { CodPlayOptions, RuntimeComponentDefinition } from 'codplay'
import { createPluginDefinition, type SightyPluginCapabilityGroup, type SightyPluginDefinition } from './plugin-definition'
import { createPluginComponents } from './plugin-components'
import type { PluginPortRegistry } from './plugin-port-registry'

/** Pairs the engine configuration with the effective plugin definitions. */
export type PreparedSightyPlugins = Readonly<{
  codplay: CodPlayOptions | undefined
  definitions: readonly SightyPluginDefinition[]
}>

/** Composes plugin component definitions into CodPlay's existing capability group. */
export function prepareSightyPlugins(
  codplay: CodPlayOptions | undefined,
  plugins: SightyPluginCapabilityGroup | undefined,
  registry?: PluginPortRegistry,
): PreparedSightyPlugins {
  const resolved = resolvePluginDefinitions(plugins)
  const definitions = resolved.definitions
  if (definitions.length === 0) return { codplay, definitions }

  const components = createPluginComponents(definitions, registry)
  const existing = codplay?.engine?.components
  const existingRegistrationTypes = new Set((existing?.register ?? []).map(({ type }) => type))
  const existingOverrideTypes = new Set((existing?.override ?? []).map(({ type }) => type))
  const register: RuntimeComponentDefinition[] = [...(existing?.register ?? [])]
  const override: RuntimeComponentDefinition[] = [...(existing?.override ?? [])]

  components.forEach((component) => {
    if (existingOverrideTypes.has(component.type)) {
      throw new Error(`Sighty plugin ${component.type} conflicts with an existing CodPlay component override.`)
    }
    if (resolved.overrideTypes.has(component.type) || existingRegistrationTypes.has(component.type)) {
      override.push(component)
      return
    }
    register.push(component)
  })

  return {
    codplay: {
      ...codplay,
      engine: {
        ...codplay?.engine,
        components: { ...existing, register, override },
      },
    },
    definitions,
  }
}

/** Applies explicit plugin overrides while rejecting accidental duplicate declarations. */
function resolvePluginDefinitions(
  group: SightyPluginCapabilityGroup | undefined,
): Readonly<{
  definitions: readonly SightyPluginDefinition[]
  overrideTypes: ReadonlySet<string>
}> {
  const definitions = new Map<string, SightyPluginDefinition>()
  for (const candidate of group?.register ?? []) {
    const plugin = createPluginDefinition(candidate)
    if (definitions.has(plugin.type)) {
      throw new Error(`Sighty plugin type is declared more than once: ${plugin.type}.`)
    }
    definitions.set(plugin.type, plugin)
  }
  const overrideTypes = new Set<string>()
  for (const candidate of group?.override ?? []) {
    const plugin = createPluginDefinition(candidate)
    if (overrideTypes.has(plugin.type)) {
      throw new Error(`Sighty plugin type is overridden more than once: ${plugin.type}.`)
    }
    overrideTypes.add(plugin.type)
    definitions.set(plugin.type, plugin)
  }
  return { definitions: [...definitions.values()], overrideTypes }
}
