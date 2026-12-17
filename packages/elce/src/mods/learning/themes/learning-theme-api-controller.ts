import type { ProjectPersistence } from '../../../core/server/projects/project-persistence'
import type { LearningDocument } from '../document/learning-document'
import type { LearningThemeCatalogStore } from './theme-catalog-store'

const INVALID_REQUEST = 'invalid_request'

/** Serves the local theme catalog and its per-document assignment boundary. */
export class LearningThemeApiController {
  private readonly persistence: ProjectPersistence<LearningDocument>
  private readonly themes: LearningThemeCatalogStore
  private readonly adminEnabled: boolean

  public constructor(
    persistence: ProjectPersistence<LearningDocument>,
    themes: LearningThemeCatalogStore,
    adminEnabled: boolean,
  ) {
    this.persistence = persistence
    this.themes = themes
    this.adminEnabled = adminEnabled
  }

  /** Lists local custom themes for the configured Admin panel. */
  public async list(): Promise<Response> {
    if (!this.adminEnabled) return error('admin_disabled', 403)
    return Response.json({ themes: await this.themes.list() })
  }

  /** Creates one named editable stylesheet in the local theme directory. */
  public async create(request: Request): Promise<Response> {
    if (!this.adminEnabled) return error('admin_disabled', 403)
    const body = await readBody(request)
    if (!isRecord(body) || typeof body.name !== 'string') return error(INVALID_REQUEST, 400)
    try {
      return Response.json({ theme: await this.themes.create(body.name) }, { status: 201 })
    } catch (cause: unknown) {
      return error(cause instanceof Error ? cause.message : INVALID_REQUEST, 400)
    }
  }

  /** Deletes one local custom theme and removes its document assignments. */
  public async delete(themeId: string): Promise<Response> {
    if (!this.adminEnabled) return error('admin_disabled', 403)
    try {
      await this.themes.delete(themeId)
      return new Response(null, { status: 204 })
    } catch (cause: unknown) {
      return error(cause instanceof Error ? cause.message : INVALID_REQUEST, 400)
    }
  }

  /** Reads assigned and active custom files for one stored document. */
  public async readProjectSettings(projectId: string): Promise<Response> {
    if (!this.adminEnabled) return error('admin_disabled', 403)
    if (await this.persistence.findProject(projectId) === null) return error('project_not_found', 404)
    return Response.json({ settings: await this.themes.projectSettings(projectId) })
  }

  /** Saves the assigned and active files for one stored document. */
  public async setProjectSettings(request: Request, projectId: string): Promise<Response> {
    if (!this.adminEnabled) return error('admin_disabled', 403)
    if (await this.persistence.findProject(projectId) === null) return error('project_not_found', 404)
    const body = await readBody(request)
    if (!isRecord(body) || !isStringArray(body.assignedThemeIds) || !isStringArray(body.activeThemeIds)) {
      return error(INVALID_REQUEST, 400)
    }
    try {
      const settings = { assignedThemeIds: body.assignedThemeIds, activeThemeIds: body.activeThemeIds }
      await this.themes.setProjectSettings(projectId, settings)
      return Response.json({ settings })
    } catch (cause: unknown) {
      return error(cause instanceof Error ? cause.message : INVALID_REQUEST, 400)
    }
  }

  /** Returns the last valid compiled stylesheet for reading and preview. */
  public async readProjectStylesheet(projectId: string): Promise<Response> {
    if (await this.persistence.findProject(projectId) === null) return error('project_not_found', 404)
    const cssText = await this.themes.projectStylesheet(projectId)
    return new Response(cssText, {
      headers: { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }
}

/** Parses one JSON request at the API boundary. */
async function readBody(request: Request): Promise<unknown> {
  try {
    return await request.json() as unknown
  } catch {
    return null
  }
}

/** Recognizes a non-array JSON record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Checks a serialized list of stable theme identifiers. */
function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
}

/** Creates one stable JSON API error. */
function error(code: string, status: number): Response {
  return Response.json({ error: code }, { status })
}
