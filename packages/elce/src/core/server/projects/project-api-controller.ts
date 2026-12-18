import { randomUUID } from 'node:crypto'
import type { ProjectPersistence, ProjectSummary } from './project-persistence'
import { lostProjectEditGrant, missingProjectEditGrant, projectEditGrantFrom } from './project-edit-grant'
import { ProjectRevisionEvents } from './project-revision-events'
import { InvalidUnitPatchError, readUnitPatch } from '../../units/unit-patch'

const API_ERROR = {
  INVALID_REQUEST: 'invalid_request',
  PROJECT_NOT_FOUND: 'project_not_found',
  PROJECT_ALREADY_EXISTS: 'project_already_exists',
  REVISION_MISMATCH: 'revision_mismatch',
  IF_MATCH_REQUIRED: 'if_match_required',
} as const

type JsonBody = Readonly<{ kind: 'valid'; value: unknown }> | Readonly<{ kind: 'invalid' }>
type ParsedRevision = Readonly<{ kind: 'valid'; revision: number }> | Readonly<{ kind: 'missing' }> | Readonly<{ kind: 'invalid' }>

/** Describes the common document fields used by the generic project API. */
export interface ProjectApiDocument {
  readonly id: string
  toJSON(): unknown
}

/** Carries a domain document or its safe boundary diagnostic into the API. */
export type IncomingProjectDocument<Document> =
  | Readonly<{ kind: 'valid'; document: Document }>
  | Readonly<{ kind: 'invalid'; reason: string; frames?: readonly string[] }>

/** Reads and validates one application document without binding the core API to its model. */
export type ReadIncomingProjectDocument<Document> = (value: unknown) => IncomingProjectDocument<Document>

/** Handles the HTTP operations for the local project catalog. */
export class ProjectApiController<Document extends ProjectApiDocument> {
  private readonly persistence: ProjectPersistence<Document>
  private readonly readIncomingDocument: ReadIncomingProjectDocument<Document>
  private readonly revisionEvents = new ProjectRevisionEvents()

  public constructor(
    persistence: ProjectPersistence<Document>,
    readIncomingDocument: ReadIncomingProjectDocument<Document>,
  ) {
    this.persistence = persistence
    this.readIncomingDocument = readIncomingDocument
  }

  /** Reserves editing for one page, or reports the current owner's exclusion. */
  public async acquireEditAccess(request: Request, projectId: string): Promise<Response> {
    const body = await readJsonBody(request)
    if (body.kind === 'invalid' || !isRecord(body.value)
      || typeof body.value.pageId !== 'string' || body.value.pageId.length === 0
      || body.value.force !== undefined && typeof body.value.force !== 'boolean') {
      return apiError(API_ERROR.INVALID_REQUEST, 400)
    }
    const result = await this.persistence.acquireEditAccess(projectId, body.value.pageId, body.value.force === true)
    switch (result.kind) {
      case 'granted': return Response.json({ grantId: result.grantId, recovered: result.recovered })
      case 'occupied': return apiError('edit_access_occupied', 409)
      case 'not-found': return apiError(API_ERROR.PROJECT_NOT_FOUND, 404)
    }
  }

  /** Renews the caller's exact grant when the page has active work. */
  public async renewEditAccess(request: Request, projectId: string): Promise<Response> {
    const grant = projectEditGrantFrom(request)
    if (grant === null) return missingProjectEditGrant()
    return await this.persistence.renewEditAccess(projectId, grant)
      ? new Response(null, { status: 204 }) : lostProjectEditGrant()
  }

  /** Checks a grant after a lost release response without acquiring anew. */
  public async hasEditAccess(request: Request, projectId: string): Promise<Response> {
    const grant = projectEditGrantFrom(request)
    if (grant === null) return missingProjectEditGrant()
    return Response.json({ held: await this.persistence.hasEditAccess(projectId, grant) })
  }

  /** Releases only the current page grant. */
  public async releaseEditAccess(request: Request, projectId: string): Promise<Response> {
    const grant = projectEditGrantFrom(request)
    if (grant === null) return missingProjectEditGrant()
    return await this.persistence.releaseEditAccess(projectId, grant)
      ? new Response(null, { status: 204 }) : lostProjectEditGrant()
  }

  /** Returns project summaries without loading their document bodies. */
  public async listProjects(): Promise<Response> {
    const projects = await this.persistence.listProjects()
    return Response.json({ projects })
  }

  /** Creates a project from the current v10 document authored by the browser. */
  public async createProject(request: Request): Promise<Response> {
    const body = await readJsonBody(request)
    if (body.kind === 'invalid') return apiError(API_ERROR.INVALID_REQUEST, 400)

    const parsed = this.readIncomingDocument(body.value)
    if (parsed.kind === 'invalid') return apiError(API_ERROR.INVALID_REQUEST, 400)

    const result = await this.persistence.createProject(parsed.document)
    switch (result.kind) {
      case 'already-exists':
        return apiError(API_ERROR.PROJECT_ALREADY_EXISTS, 409)
      case 'created':
        return projectResponse(result.project, 201)
    }
  }

  /** Returns one project and its complete document with the current ETag. */
  public async getProject(projectId: string): Promise<Response> {
    const stored = await this.persistence.findProject(projectId)
    switch (stored) {
      case null:
        return apiError(API_ERROR.PROJECT_NOT_FOUND, 404)
      default:
        return Response.json(
          { project: stored.project, document: stored.document.toJSON() },
          { headers: { ETag: revisionEtag(stored.project.revision) } },
        )
    }
  }

  /** Subscribes to changes of a project belonging to this mod. */
  public async watchProject(projectId: string, signal: AbortSignal): Promise<Response> {
    if (await this.persistence.findProject(projectId) === null) return apiError(API_ERROR.PROJECT_NOT_FOUND, 404)
    return this.revisionEvents.subscribe(projectId, signal)
  }

  /** Publishes a valid stylesheet update without advancing document revision. */
  public publishStylesheet(projectId: string, cssText: string): void {
    this.revisionEvents.publishStylesheet(projectId, cssText)
  }

  /** Disconnects project readers before the API stops. */
  public closeProjectEvents(): void {
    this.revisionEvents.close()
  }

  /** Renames a project and returns the revision produced by persistence. */
  public async renameProject(request: Request, projectId: string): Promise<Response> {
    const grant = projectEditGrantFrom(request)
    if (grant === null) return missingProjectEditGrant()
    const body = await readJsonBody(request)
    if (body.kind === 'invalid') return apiError(API_ERROR.INVALID_REQUEST, 400)

    const name = projectNameFrom(body.value)
    if (name.kind === 'invalid') return apiError(API_ERROR.INVALID_REQUEST, 400)

    const result = await this.persistence.renameProject(projectId, name.value, grant)
    switch (result.kind) {
      case 'not-found':
        return apiError(API_ERROR.PROJECT_NOT_FOUND, 404)
      case 'edit-access-lost':
        return lostProjectEditGrant()
      case 'updated':
        this.revisionEvents.publish(projectId, result.project.revision)
        return projectResponse(result.project)
    }
  }

  /** Deletes a project and reports whether the identifier existed. */
  public async deleteProject(request: Request, projectId: string): Promise<Response> {
    const grant = projectEditGrantFrom(request)
    if (grant === null) return missingProjectEditGrant()
    const deleted = await this.persistence.deleteProject(projectId, grant)
    switch (deleted) {
      case 'not-found':
        return apiError(API_ERROR.PROJECT_NOT_FOUND, 404)
      case 'edit-access-lost':
        return lostProjectEditGrant()
      case 'deleted':
        this.revisionEvents.publish(projectId, null)
        return new Response(null, { status: 204 })
    }
  }

  /** Replaces a project document only when its current revision matches If-Match. */
  public async saveDocument(request: Request, projectId: string): Promise<Response> {
    const grant = projectEditGrantFrom(request)
    if (grant === null) return missingProjectEditGrant()
    const revision = revisionFrom(request.headers.get('If-Match'))
    switch (revision.kind) {
      case 'missing':
        return apiError(API_ERROR.IF_MATCH_REQUIRED, 428)
      case 'invalid':
        return this.invalidDocumentRequest(projectId, 'invalid_if_match')
      case 'valid':
        break
    }

    const body = await readJsonBody(request)
    if (body.kind === 'invalid') return this.invalidDocumentRequest(projectId, 'invalid_json')

    const parsed = this.readIncomingDocument(body.value)
    if (parsed.kind === 'invalid') {
      return this.invalidDocumentRequest(projectId, parsed.reason, 'frames' in parsed ? parsed.frames : undefined)
    }
    if (parsed.document.id !== projectId) return this.invalidDocumentRequest(projectId, 'document_id_mismatch')

    const result = await this.persistence.saveDocument(projectId, revision.revision, parsed.document, grant)
    switch (result.kind) {
      case 'edit-access-lost':
        return lostProjectEditGrant()
      case 'not-found':
        return apiError(API_ERROR.PROJECT_NOT_FOUND, 404)
      case 'revision-mismatch':
        return apiError(API_ERROR.REVISION_MISMATCH, 412)
      case 'saved':
        this.revisionEvents.publish(projectId, result.project.revision)
        return projectResponse(result.project)
    }
  }

  /** Returns the requested units with the project revision they were read at. */
  public async getUnits(request: Request, projectId: string): Promise<Response> {
    if (this.persistence.readUnits === undefined) return apiError(API_ERROR.INVALID_REQUEST, 501)
    const keys = new URL(request.url).searchParams.get('keys')?.split(',').filter((key) => key.length > 0) ?? []
    if (keys.length === 0) return apiError(API_ERROR.INVALID_REQUEST, 400)
    const read = await this.persistence.readUnits(projectId, keys)
    if (read === null) return apiError(API_ERROR.PROJECT_NOT_FOUND, 404)
    return Response.json(
      { project: read.project, units: read.units },
      { headers: { ETag: revisionEtag(read.project.revision) } },
    )
  }

  /** Applies the units of a patch only when the current revision matches If-Match. */
  public async patchDocument(request: Request, projectId: string): Promise<Response> {
    const grant = projectEditGrantFrom(request)
    if (grant === null) return missingProjectEditGrant()
    const revision = revisionFrom(request.headers.get('If-Match'))
    switch (revision.kind) {
      case 'missing':
        return apiError(API_ERROR.IF_MATCH_REQUIRED, 428)
      case 'invalid':
        return this.invalidDocumentRequest(projectId, 'invalid_if_match', undefined, 'PATCH')
      case 'valid':
        break
    }
    const body = await readJsonBody(request)
    if (body.kind === 'invalid') return this.invalidDocumentRequest(projectId, 'invalid_json', undefined, 'PATCH')
    if (this.persistence.patchDocument === undefined) return apiError(API_ERROR.INVALID_REQUEST, 501)

    try {
      const patch = readUnitPatch(body.value)
      const keys = patch.units.map((unit) => unit.key)
      const result = await this.persistence.patchDocument(projectId, revision.revision, patch, grant)
      switch (result.kind) {
        case 'edit-access-lost':
          return lostProjectEditGrant()
        case 'not-found':
          return apiError(API_ERROR.PROJECT_NOT_FOUND, 404)
        case 'revision-mismatch':
          return apiError(API_ERROR.REVISION_MISMATCH, 412)
        case 'saved':
          this.revisionEvents.publishUnits(projectId, result.project.revision, keys)
          return projectResponse(result.project)
      }
    } catch (error) {
      if (error instanceof InvalidUnitPatchError) return this.invalidDocumentRequest(projectId, error.message, undefined, 'PATCH')
      throw error
    }
  }

  /** Logs a safe rejection trace and returns its correlation details to the editor. */
  private invalidDocumentRequest(
    projectId: string,
    diagnosticReason: string,
    validationFrames?: readonly string[],
    method: 'PUT' | 'PATCH' = 'PUT',
  ): Response {
    const diagnosticId = randomUUID()
    console.error('Elcé API rejected project document.', {
      diagnosticId,
      projectId,
      method,
      route: '/api/projects/:projectId/document',
      diagnosticReason,
      ...(validationFrames === undefined ? {} : { validationFrames }),
    })
    return Response.json({ error: API_ERROR.INVALID_REQUEST, diagnosticId, diagnosticReason }, { status: 400 })
  }
}

/** Reads a JSON request body without leaking parse errors through the router. */
async function readJsonBody(request: Request): Promise<JsonBody> {
  try {
    return { kind: 'valid', value: await request.json() as unknown }
  } catch {
    return { kind: 'invalid' }
  }
}

/** Extracts the project name from a rename request body. */
function projectNameFrom(value: unknown): Readonly<{ kind: 'valid'; value: string }> | Readonly<{ kind: 'invalid' }> {
  if (!isRecord(value) || typeof value.name !== 'string') return { kind: 'invalid' }
  return { kind: 'valid', value: value.name }
}

/** Checks whether a parsed JSON value can be addressed by string properties. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Parses the strong revision ETag required by document replacement. */
function revisionFrom(value: string | null): ParsedRevision {
  switch (value) {
    case null:
      return { kind: 'missing' }
    default: {
      const match = /^"(0|[1-9]\d*)"$/.exec(value)
      switch (match) {
        case null:
          return { kind: 'invalid' }
        default: {
          const revision = Number(match[1])
          switch (Number.isSafeInteger(revision)) {
            case true:
              return { kind: 'valid', revision }
            case false:
              return { kind: 'invalid' }
          }
        }
      }
    }
  }
}

/** Formats a project summary and exposes its revision as an ETag. */
function projectResponse(project: ProjectSummary, status = 200): Response {
  return Response.json(
    { project },
    { status, headers: { ETag: revisionEtag(project.revision) } },
  )
}

/** Encodes a project revision as a strong HTTP ETag. */
function revisionEtag(revision: number): string {
  return `"${revision}"`
}

/** Returns a consistent JSON error response for project API failures. */
function apiError(code: string, status: number): Response {
  return Response.json({ error: code }, { status })
}
