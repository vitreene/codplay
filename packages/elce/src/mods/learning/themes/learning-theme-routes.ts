import type { ProjectApiRouter } from '../../../core/server/http/project-api-router'
import type { NetworkPreviewApiRequest } from '../../../core/server/http/network-preview-api-policy'
import type { LearningThemeApiController } from './learning-theme-api-controller'

/** Registers the Learning-owned local theme catalog routes. */
export function registerLearningThemeRoutes(
  router: ProjectApiRouter,
  controller: LearningThemeApiController,
): void {
  router.get('/api/learning/themes', () => controller.list())
  router.post('/api/learning/themes', ({ request }) => controller.create(request))
  router.delete('/api/learning/themes/:themeId', ({ params }) => controller.delete(params.themeId!))
  router.get('/api/learning/projects/:projectId/themes', ({ params }) => controller.readProjectSettings(params.projectId!))
  router.put('/api/learning/projects/:projectId/themes', ({ request, params }) => controller.setProjectSettings(request, params.projectId!))
  router.get('/api/learning/projects/:projectId/themes.css', ({ params }) => controller.readProjectStylesheet(params.projectId!))
}

/** Allows network readers to load theme CSS and observe valid CSS changes. */
export function isLearningThemeNetworkPreviewRequestAllowed(
  request: NetworkPreviewApiRequest,
  previewOrigin: string,
): boolean {
  if (request.origin !== previewOrigin) return false
  if (request.method === 'GET' || request.method === 'HEAD') {
    return /^\/api\/projects\/[^/]+\/events$/.test(request.pathname)
      || /^\/api\/learning\/projects\/[^/]+\/themes\.css$/.test(request.pathname)
  }
  if (request.method !== 'OPTIONS') return false
  return /^\/api\/learning\/projects\/[^/]+\/themes\.css$/.test(request.pathname)
    && (request.requestedMethod === 'GET' || request.requestedMethod === 'HEAD')
}
