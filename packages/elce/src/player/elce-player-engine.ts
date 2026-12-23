import type { CodPlayEngineOptions, CodPlayOptions } from 'codplay'
import { RIVE_ENGINE } from '@codplay/component-v2'
import { createViewportExpansionKeyboardSource } from '../resources/viewport-expansion/viewport-expansion-keyboard-source.ts'

/** Holds the CodPlay capabilities required to compile every Elcé scene. */
export const ELCE_ENGINE_CAPABILITIES: Pick<CodPlayEngineOptions, 'components' | 'modules' | 'libraries' | 'formats'> = {
  ...RIVE_ENGINE,
  components: {
    ...(RIVE_ENGINE.components ?? {}),
    register: [...(RIVE_ENGINE.components?.register ?? [])],
  },
  libraries: {
    register: (RIVE_ENGINE.libraries?.register ?? []).map((library) => ({
      ...library,
      module: '@rive-app/canvas-advanced-single',
      delivery: { mode: 'package' },
    })),
  },
}

/** Exposes the same capabilities to the Sighty scene-package exporter. */
export const engineCapabilities = ELCE_ENGINE_CAPABILITIES

/** Shares Elcé's HTML source configuration between preview and Sighty distribution. */
export const codplayOptions = {
  htmlHost: { sourceAdapterFactories: [createViewportExpansionKeyboardSource] },
} satisfies Pick<CodPlayOptions, 'htmlHost'>
