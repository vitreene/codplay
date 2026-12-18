import {
  BaseHTMLComponent,
  type ComponentInput,
  type ComponentUpdateInput,
  type RuntimeComponentDefinition,
} from 'codplay'
import { createPluginDefinition, type SightyPluginDefinition } from './plugin-definition'
import type { PluginPortRegistry } from './plugin-port-registry'
import type { SightyPluginPort } from './plugin-port'

type PluginInitial = Record<string, unknown>

/** Derives engine component definitions that host the declared Sighty plugins. */
export function createPluginComponents(
  plugins: readonly SightyPluginDefinition[],
  registry?: PluginPortRegistry,
): readonly RuntimeComponentDefinition[] {
  const types = new Set<string>()
  return plugins.map((candidate) => {
    const plugin = createPluginDefinition(candidate)
    if (types.has(plugin.type)) throw new Error(`Sighty plugin type is declared more than once: ${plugin.type}.`)
    types.add(plugin.type)
    return createPluginComponent(plugin, registry)
  })
}

/** Creates the materialized host component for one plugin definition. */
function createPluginComponent(
  plugin: SightyPluginDefinition,
  registry: PluginPortRegistry | undefined,
): RuntimeComponentDefinition {
  /** Implements the plugin-owned content inside CodPlay's materialized host. */
  class SightyPluginComponent extends BaseHTMLComponent<PluginInitial> {
    /** Declares the standard root class, style and attribute services. */
    static readonly declaredServices = ['className', 'style', 'attr'] as const
    /** Port whose DOM and message handlers belong to the plugin provider. */
    private port: SightyPluginPort | undefined
    /** Removes this component occurrence from the runtime plugin registry. */
    private unregisterPort: (() => void) | undefined

    /** Creates one lightweight CodPlay root for the provider-owned plugin. */
    constructor(input: ComponentInput<PluginInitial>) {
      super(input)
      this.services.declare(SightyPluginComponent.declaredServices)
    }

    /** Returns the empty host element that the provider fills with its view. */
    render(): string {
      return '<div data-sighty-plugin-host></div>'
    }

    /** Creates the provider port after CodPlay materializes the host element. */
    initialize(): void {
      if (registry === undefined) {
        throw new Error(`Sighty plugin ${plugin.type} has no runtime port registry.`)
      }
      if (!(this.node instanceof HTMLElement)) {
        throw new Error(`Sighty plugin ${plugin.type} did not receive an HTML host.`)
      }
      const port = plugin.createPort(this.node, this.perso.initial, this.perso.id)
      assertPluginPort(plugin.type, port)
      this.port = port
      this.unregisterPort = registry.register(this.perso.id, port)
    }

    /** Keeps plugin rendering independent of CodPlay state updates. */
    update(_input: ComponentUpdateInput): void {}

    /** Unregisters and destroys provider-owned resources at scene teardown. */
    destroy(): void {
      this.unregisterPort?.()
      this.unregisterPort = undefined
      this.port?.destroy()
      this.port = undefined
    }
  }

  return {
    type: plugin.type,
    component: SightyPluginComponent,
    modules: [],
    validateInitial: plugin.validateInitial ?? (() => undefined),
  }
}

/** Rejects an incomplete provider port before it enters the runtime registry. */
function assertPluginPort(pluginType: string, value: unknown): asserts value is SightyPluginPort {
  if (typeof value !== 'object' || value === null
    || typeof (value as SightyPluginPort).receive !== 'function'
    || typeof (value as SightyPluginPort).onEmit !== 'function'
    || typeof (value as SightyPluginPort).destroy !== 'function') {
    throw new Error(`Sighty plugin ${pluginType} createPort() returned an invalid port.`)
  }
}
