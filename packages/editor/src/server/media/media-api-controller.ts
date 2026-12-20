import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { FileStorage } from 'remix/file-storage'
import { openLazyFile, writeFile } from 'remix/fs'
import type { LazyFile } from 'remix/lazy-file'
import { createFileResponse } from 'remix/response/file'
import { mediaFormatOf } from '../../app/media/media-config'
import { isMediaAnalysis } from '../../app/media/media-analysis'
import type { MediaImportResult } from '../../app/media/media-types'
import type { SqliteMediaCatalog } from './sqlite-media-catalog'

/** Imports raw files into the media storage and serves them back, whole or by range. */
export class MediaApiController {
  private readonly catalog: SqliteMediaCatalog
  private readonly storage: FileStorage<LazyFile>

  /** Creates the controller over the catalogue and the storage that holds the bytes. */
  constructor(catalog: SqliteMediaCatalog, storage: FileStorage<LazyFile>) {
    this.catalog = catalog
    this.storage = storage
  }

  /** Lists the catalogue. */
  async list(): Promise<Response> {
    return Response.json({ media: await this.catalog.list() })
  }

  /**
   * Imports the raw body of a request as a media of one scene. Bytes already known are not stored
   * again: the existing media is given to the scene. The name, whose extension decides the format,
   * and the pixel size read by the browser come in the query.
   */
  async importMedia(request: Request, sceneId: string): Promise<Response> {
    const query = new URL(request.url).searchParams
    const name = query.get('name') ?? ''
    const format = mediaFormatOf(name)
    if (format === null) return mediaError('unsupported_media_type', 415)
    if (!await this.catalog.sceneExists(sceneId)) return mediaError('scene_not_found', 404)
    if (request.body === null) return mediaError('invalid_media_body', 400)

    const directory = await mkdtemp(join(tmpdir(), 'editor-media-'))
    try {
      const path = join(directory, 'upload')
      const hash = createHash('sha256')
      let size = 0
      await writeFile(path, {
        stream: () => request.body!.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
          transform(chunk, controller) {
            size += chunk.byteLength
            hash.update(chunk)
            controller.enqueue(chunk)
          },
        })),
      })
      if (size === 0) return mediaError('invalid_media_body', 400)

      const sha256 = hash.digest('hex')
      const known = await this.catalog.findByHash(sha256)
      if (known !== null) return resultResponse({ media: await this.catalog.giveToScene(known.id, sceneId), created: false })

      const id = `media-${randomUUID()}`
      const fileName = `${id}${format.extension}`
      await mkdir(directory, { recursive: true })
      await this.storage.put(fileName, openLazyFile(path, { name, type: format.mimeType }))
      try {
        const media = await this.catalog.add({
          id, name, mimeType: format.mimeType, size, sha256, fileName,
          width: positiveInteger(query.get('width')), height: positiveInteger(query.get('height')),
        }, sceneId)
        return resultResponse({ media, created: true })
      } catch (error) {
        await this.storage.remove(fileName)
        throw error
      }
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  }

  /** Answers the analysis attached to a media, or null when it has none yet. */
  async readAnalysis(mediaId: string): Promise<Response> {
    if (!await this.catalog.hasMedia(mediaId)) return mediaError('media_not_found', 404)
    return Response.json({ analysis: await this.catalog.analysisOf(mediaId) })
  }

  /** Attaches the analysis of a request body to a media, once the browser has computed it. */
  async writeAnalysis(request: Request, mediaId: string): Promise<Response> {
    const body: unknown = await request.json().catch(() => null)
    if (!isMediaAnalysis(body)) return mediaError('invalid_media_analysis', 400)
    if (!await this.catalog.setAnalysis(mediaId, body)) return mediaError('media_not_found', 404)
    return new Response(null, { status: 204 })
  }

  /** Serves one stored file with its type, and byte ranges, which the player needs to seek a video. */
  async read(request: Request, fileName: string): Promise<Response> {
    if (await this.catalog.findByFileName(fileName) === null) return mediaError('media_not_found', 404)
    const file = await this.storage.get(fileName)
    if (file === null) return mediaError('media_not_found', 404)
    return createFileResponse(file, request, { cacheControl: 'public, max-age=31536000, immutable' })
  }
}

/** Reads an optional pixel size from a query value. */
function positiveInteger(value: string | null): number | null {
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : null
}

/** Answers an import: 201 for a new file, 200 for one already known. */
function resultResponse(result: MediaImportResult): Response {
  return Response.json(result, { status: result.created ? 201 : 200 })
}

/** Answers a media error with a code the client can read. */
function mediaError(code: string, status: number): Response {
  return Response.json({ error: code }, { status })
}
