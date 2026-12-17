import { createSightyTransport } from '../layout/transport'
import type { SightyDemoDefinition } from '../layout/types'
import { createScenesModifiablesComposition } from './composition'

/**
 * Registers the trial of scene operations: a layout split into zones whose
 * buttons make the host replace, add and remove scenes while they play.
 */
export const scenesModifiablesDemo: SightyDemoDefinition = {
  id: 'scenes-modifiables',
  title: 'Scènes modifiables · zones',
  create: ({ stage, onLog }) => {
    const composition = createScenesModifiablesComposition({ stage, onLog })
    return {
      transport: createSightyTransport(composition.runtime),
      initialize: composition.initialize,
      destroy: composition.destroy,
    }
  },
}
