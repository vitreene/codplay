import type { SightyScenarioDefinition } from '@codplay/sighty'
import { createZoneScene, createZonesLayout } from './scenes'

/** Keys of the scenes of the trial: the layout and the four zones. */
export type ZonesSceneKey = 'layout' | 'zone-a' | 'zone-b' | 'zone-c' | 'zone-d'

/** Names of the slots of the layout, one per zone. */
export type ZonesSlotName = 'A' | 'B' | 'C' | 'D'

/**
 * Builds the starting scenario: a layout with three zones filled and a fourth
 * that has no view yet. The host fills it later by adding a scene and its view.
 */
export function createZonesScenario(): SightyScenarioDefinition<ZonesSceneKey, ZonesSlotName> {
  return {
    format: 'sighty',
    version: 1,
    id: 'zones',
    views: [{
      id: 'layout-view',
      view: {
        scene: 'layout',
        slots: {
          A: [{ id: 'view-zone-a', view: { scene: 'zone-a' } }],
          B: [{ id: 'view-zone-b', view: { scene: 'zone-b' } }],
          C: [{ id: 'view-zone-c', view: { scene: 'zone-c' } }],
        },
      },
    }],
    scenes: {
      layout: createZonesLayout(1),
      'zone-a': createZoneScene('a', 1),
      'zone-b': createZoneScene('b', 1),
      'zone-c': createZoneScene('c', 1),
    },
  }
}
