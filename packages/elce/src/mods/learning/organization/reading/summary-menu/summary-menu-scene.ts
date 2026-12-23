import type { LearningReadingOrganization } from '../../../reading/learning-reading-organization'
import { createPluginScene } from '@codplay/sighty'
import type { ElceResolvedPlayerSettings } from '../../../../../domain/editor-settings/editor-settings-types'
import { buildSummaryMenuModel } from './summary-menu-model-builder'
import { SUMMARY_MENU_PLUGIN_TYPE } from './summary-menu-provider'

/** Builds the data-only scene that replaces Elcé's former menu SceneDoc. */
export function createSummaryMenuScene(
  document: LearningReadingOrganization,
  motion: ElceResolvedPlayerSettings['navigation']['summaryDrawerMotion'],
) {
  return createPluginScene({
    sceneId: `${document.id}-menu-summary-scene`,
    type: SUMMARY_MENU_PLUGIN_TYPE,
    initial: { ...buildSummaryMenuModel(document, motion) },
  })
}
