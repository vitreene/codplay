import { createRouter } from 'remix/router'
import { isEditorScene } from '../../app/persistence/editor-scene-guard'
import type { MediaApiController } from '../media/media-api-controller'
import type { SqliteEditorScenePersistence } from './sqlite/sqlite-editor-scene-persistence'

/** Creates the local scene catalogue and document routes, and the media routes when a media controller is given. */
export function createEditorSceneApiRouter(persistence: SqliteEditorScenePersistence, media?: MediaApiController) {
  const router = createRouter({
    defaultHandler() {
      return Response.json({ error: 'Route introuvable.' }, { status: 404 })
    },
  })

  router.get('/api/scenes', async () => Response.json({
    scenes: await persistence.listScenes(),
    activeSceneId: await persistence.findActiveSceneId(),
  }))

  router.get('/api/scenes/:sceneId', async ({ params }) => {
    const stored = await persistence.findScene(params.sceneId!)
    if (stored === null) return errorResponse('Scène introuvable.', 404)
    return Response.json(stored)
  })

  router.put('/api/scenes/:sceneId', async ({ params, request }) => {
    const body = await readJsonBody(request)
    if (body === null || !isRecord(body) || !isEditorScene(body.scene)
      || body.scene.id !== params.sceneId
      || !(body.expectedRevision === null
        || typeof body.expectedRevision === 'number' && Number.isInteger(body.expectedRevision) && body.expectedRevision >= 0)) {
      return errorResponse('La scène ou sa révision attendue est invalide.', 400)
    }

    const result = await persistence.saveScene(body.scene, body.expectedRevision)
    if (result.kind === 'conflict') {
      return Response.json({ error: 'La scène a été modifiée depuis son dernier chargement.', ...result }, { status: 409 })
    }
    return Response.json(result)
  })

  router.delete('/api/scenes/:sceneId', async ({ params, request }) => {
    const body = await readJsonBody(request)
    if (body === null || !isRecord(body)
      || typeof body.expectedRevision !== 'number'
      || !Number.isInteger(body.expectedRevision)
      || body.expectedRevision < 0) {
      return errorResponse('La révision attendue est invalide.', 400)
    }

    const result = await persistence.deleteScene(params.sceneId!, body.expectedRevision)
    if (result.kind === 'missing') return errorResponse('Scène introuvable.', 404)
    if (result.kind === 'last-scene') return errorResponse('Au moins une scène doit rester enregistrée.', 409)
    if (result.kind === 'conflict') {
      return Response.json({ error: 'La scène a été modifiée depuis son dernier chargement.', ...result }, { status: 409 })
    }
    return Response.json(result)
  })

  router.put('/api/active-scene', async ({ request }) => {
    const body = await readJsonBody(request)
    if (body === null || !isRecord(body)
      || !(body.sceneId === null || typeof body.sceneId === 'string')) {
      return errorResponse('L’identifiant de scène active est invalide.', 400)
    }
    const stored = await persistence.setActiveSceneId(body.sceneId)
    return stored ? new Response(null, { status: 204 }) : errorResponse('Scène introuvable.', 404)
  })

  if (media !== undefined) {
    router.get('/api/media', () => media.list())
    router.post('/api/scenes/:sceneId/media', ({ params, request }) => media.importMedia(request, params.sceneId!))
    router.get('/api/media-analysis/:mediaId', ({ params }) => media.readAnalysis(params.mediaId!))
    router.put('/api/media-analysis/:mediaId', ({ params, request }) => media.writeAnalysis(request, params.mediaId!))
    // A variable stops at the dot of the file name: a wildcard keeps it whole.
    router.get('/api/media/*fileName', ({ params, request }) => media.read(request, params.fileName!))
  }

  return router
}

/** Reads a request JSON body, returning null for malformed JSON. */
async function readJsonBody(request: Request): Promise<unknown> {
  try {
    return await request.json()
  } catch {
    return null
  }
}

/** Creates a compact JSON error response for local API callers. */
function errorResponse(message: string, status: number): Response {
  return Response.json({ error: message }, { status })
}

/** Narrows unknown request objects without accepting arrays. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
