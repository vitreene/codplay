import type { MediaApiController } from '../../../../core/server/media/media-api-controller'
import { ProjectApiController } from '../../../../core/server/projects/project-api-controller'
import type { ProjectPersistence } from '../../../../core/server/projects/project-persistence'
import { createProjectApiRouter } from '../../../../core/server/http/project-api-router'
import { LearningDocument } from '../../document/learning-document'
import type { LearningTestStatePersistence } from '../../persistence/server/learning-test-state-persistence'
import { LearningTestStateApiController } from '../../persistence/server/learning-test-state-api-controller'
import { registerLearningTestStateRoutes } from '../../persistence/server/learning-test-state-routes'
import { readIncomingLearningDocument } from '../../persistence/server/learning-project-document-reader'
import { SightyExportApiController } from '../../../../server/export/sighty-export-api-controller'
import { ScormExportApiController } from '../../../../server/export/scorm-export-api-controller'
import { LearningThemeApiController } from '../../themes/learning-theme-api-controller'
import { registerLearningThemeRoutes } from '../../themes/learning-theme-routes'
import type { LearningThemeCatalogStore } from '../../themes/theme-catalog-store'

/** Composes Learning's codecs and routes on the shared project/media router. */
export function createLearningApiRouter(
  persistence: ProjectPersistence<LearningDocument> & LearningTestStatePersistence,
  media?: MediaApiController,
  sightyExport = new SightyExportApiController(),
  scormExport = new ScormExportApiController(),
  themes?: LearningThemeCatalogStore,
  adminEnabled = false,
) {
  const projects = new ProjectApiController(persistence, readIncomingLearningDocument)
  const testState = new LearningTestStateApiController(persistence)
  themes?.setStylesheetPublisher((projectId, cssText) => projects.publishStylesheet(projectId, cssText))
  return createProjectApiRouter(projects, media, (router) => {
    router.post('/api/exports/sighty', ({ request }) => sightyExport.export(request))
    router.post('/api/exports/scorm', ({ request }) => scormExport.export(request))
    registerLearningTestStateRoutes(router, testState)
    if (themes !== undefined) {
      registerLearningThemeRoutes(router, new LearningThemeApiController(persistence, themes, adminEnabled))
    }
  })
}
