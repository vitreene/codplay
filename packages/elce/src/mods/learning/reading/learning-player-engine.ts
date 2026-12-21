import type { CodPlayEngineOptions } from 'codplay'
import { createPluginComponents } from '@codplay/sighty'
import type { SightyRuntimeConfiguration } from '@codplay/sighty'
import { codplayOptions, ELCE_ENGINE_CAPABILITIES } from '../../../player/elce-player-engine'
import { createSummaryMenuPluginDefinition } from '../organization/reading/summary-menu/summary-menu-provider'

/** Plugin definitions registered by Learning preview and its standalone export. */
export const LEARNING_PLUGINS = [createSummaryMenuPluginDefinition()] as const

/** Adds Learning's plugin components to Elcé's shared base engine capabilities. */
export const LEARNING_ENGINE_CAPABILITIES: Pick<CodPlayEngineOptions, 'components' | 'modules' | 'libraries'> = {
  ...ELCE_ENGINE_CAPABILITIES,
  components: {
    ...(ELCE_ENGINE_CAPABILITIES.components ?? {}),
    register: [
      ...(ELCE_ENGINE_CAPABILITIES.components?.register ?? []),
      ...createPluginComponents(LEARNING_PLUGINS),
    ],
  },
}

/** Exposes the same Learning capabilities to the standalone scenario exporter. */
export const engineCapabilities = LEARNING_ENGINE_CAPABILITIES

/** Supplies Learning's plugin definitions to each Sighty runtime. */
export const runtimeOptions = {
  plugins: { register: LEARNING_PLUGINS },
} satisfies Pick<SightyRuntimeConfiguration, 'plugins'>

export { codplayOptions }
