import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { rawSql } from 'remix/data-table'
import { createFsFileStorage } from 'remix/file-storage/fs'
import { loadMigrations } from 'remix/data-table/migrations/node'
import { createSqliteDatabase, type SqliteDatabase } from 'remix/data-table/sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { EditorScene } from '../../src/app/commands/types'
import { MediaApiController } from '../../src/server/media/media-api-controller'
import { SqliteMediaCatalog } from '../../src/server/media/sqlite-media-catalog'
import { createEditorSceneApiRouter } from '../../src/server/projects/editor-scene-api-router'
import { openEditorDatabase } from '../../src/server/projects/sqlite/editor-database'
import { SqliteEditorScenePersistence } from '../../src/server/projects/sqlite/sqlite-editor-scene-persistence'

/** A real 1 × 1 PNG: the server stores bytes, it does not decode them. */
const PNG_BYTES = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='), (character) => character.charCodeAt(0))
const VIDEO_BYTES = Uint8Array.from({ length: 4096 }, (_value, index) => index % 251)

/** One empty scene, enough to own imported media. */
function sceneFixture(id: string, contents: EditorScene['contents'] = {}): EditorScene {
  return {
    id,
    meta: { title: id, durationMs: 2_000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [],
    contents,
    decors: { root: { id: 'root' } },
    rootDecorId: 'root',
    zones: {},
    markerTracks: {},
  }
}

describe('media import and serving', () => {
  let database: SqliteDatabase
  let directory: string
  let router: ReturnType<typeof createEditorSceneApiRouter>
  let persistence: SqliteEditorScenePersistence

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'editor-media-spec-'))
    database = await openEditorDatabase(':memory:')
    persistence = new SqliteEditorScenePersistence(database)
    router = createEditorSceneApiRouter(persistence, new MediaApiController(new SqliteMediaCatalog(database), createFsFileStorage(join(directory, 'media'))))
    for (const id of ['scene-a', 'scene-b']) await persistence.saveScene(sceneFixture(id), null)
  })

  afterEach(async () => {
    await database.close()
    await rm(directory, { recursive: true, force: true })
  })

  /** Posts one raw file into a scene, as the Editor client does. */
  const importFile = (sceneId: string, name: string, bytes: Uint8Array, size?: { width: number; height: number }) => router.fetch(new Request(
    `http://editor.test/api/scenes/${sceneId}/media?name=${encodeURIComponent(name)}${size === undefined ? '' : `&width=${size.width}&height=${size.height}`}`,
    { method: 'POST', body: bytes },
  ))
  /** Number of stored files; the storage keeps each one as `.dat` beside its metadata. */
  const storedFiles = async () => (await readdir(join(directory, 'media'), { recursive: true }).catch(() => [])).filter((path) => path.endsWith('.dat')).length

  it('imports a file, serves it back whole and by range, and catalogues it with its scene', async () => {
    const imported = await importFile('scene-a', 'Mon image.PNG', PNG_BYTES, { width: 1, height: 1 })
    expect(imported.status).toBe(201)
    const { media, created } = await imported.json() as { media: Record<string, unknown>; created: boolean }
    expect(created).toBe(true)
    expect(media).toMatchObject({ name: 'Mon image.PNG', kind: 'image', mimeType: 'image/png', size: PNG_BYTES.byteLength, width: 1, height: 1, sceneIds: ['scene-a'] })
    // CodPlay types a resource by the extension of its URL.
    expect(media.url).toMatch(/^\/api\/media\/media-[\w-]+\.png$/)

    const served = await router.fetch(new Request(`http://editor.test${media.url}`))
    expect(served.status).toBe(200)
    expect(served.headers.get('content-type')).toBe('image/png')
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(PNG_BYTES)

    const catalogue = await (await router.fetch(new Request('http://editor.test/api/media'))).json()
    expect(catalogue).toEqual({ media: [media] })
  })

  it('answers a range request on a video, which the player needs to seek', async () => {
    const { media } = await (await importFile('scene-a', 'clip.mp4', VIDEO_BYTES)).json() as { media: { url: string; kind: string } }
    expect(media.kind).toBe('video')
    const ranged = await router.fetch(new Request(`http://editor.test${media.url}`, { headers: { Range: 'bytes=100-199' } }))
    expect(ranged.status).toBe(206)
    expect(ranged.headers.get('content-range')).toBe(`bytes 100-199/${VIDEO_BYTES.byteLength}`)
    expect(new Uint8Array(await ranged.arrayBuffer())).toEqual(VIDEO_BYTES.slice(100, 200))
  })

  it('stores the same bytes once and gives the existing media to the other scene', async () => {
    const first = await (await importFile('scene-a', 'one.png', PNG_BYTES)).json() as { media: { id: string } }
    const again = await importFile('scene-b', 'copy-of-one.png', PNG_BYTES)
    expect(again.status).toBe(200)
    const second = await again.json() as { media: { id: string; name: string; sceneIds: string[] }; created: boolean }
    expect(second.created).toBe(false)
    expect(second.media).toMatchObject({ id: first.media.id, name: 'one.png' })
    expect(second.media.sceneIds.sort()).toEqual(['scene-a', 'scene-b'])
    expect(await storedFiles()).toBe(1)
  })

  it.each([
    { name: 'movie.mov', why: 'a format CodPlay does not preload' },
    { name: 'notes.txt', why: 'a file that is no media' },
    { name: 'no-extension', why: 'a name without extension' },
  ])('refuses $name, $why, and stores nothing', async ({ name }) => {
    const refused = await importFile('scene-a', name, PNG_BYTES)
    expect(refused.status).toBe(415)
    expect(await storedFiles()).toBe(0)
    expect(await (await router.fetch(new Request('http://editor.test/api/media'))).json()).toEqual({ media: [] })
  })

  it('refuses a missing scene, an empty body and an unknown file', async () => {
    expect((await importFile('nowhere', 'a.png', PNG_BYTES)).status).toBe(404)
    expect((await importFile('scene-a', 'a.png', new Uint8Array())).status).toBe(400)
    expect((await router.fetch(new Request('http://editor.test/api/media/media-unknown.png'))).status).toBe(404)
    expect(await storedFiles()).toBe(0)
  })

  it('lists a media for the scenes whose documents use it, and keeps its framing in the document', async () => {
    const { media } = await (await importFile('scene-a', 'used.png', PNG_BYTES)).json() as { media: { id: string; url: string } }
    const contents: EditorScene['contents'] = {
      picture: { id: 'picture', type: 'image', source: media.url, mediaId: media.id, mediaFit: 'contain' },
    }
    expect((await persistence.saveScene(sceneFixture('scene-b', contents), 0)).kind).toBe('saved')
    expect((await persistence.findScene('scene-b'))!.scene.contents).toEqual(contents)

    const catalogue = await (await router.fetch(new Request('http://editor.test/api/media'))).json() as { media: { sceneIds: string[] }[] }
    expect(catalogue.media[0]!.sceneIds.sort()).toEqual(['scene-a', 'scene-b'])
  })

  it('keeps a database made before the media catalogue, with its media and documents', async () => {
    const legacy = createSqliteDatabase({ filename: ':memory:', foreignKeys: true })
    try {
      const migrations = await loadMigrations(new URL('../../src/server/projects/sqlite/migrations/', import.meta.url).pathname)
      await legacy.migrate(migrations.slice(0, 3))
      await legacy.exec(rawSql(`
        INSERT INTO media_resources (media_id, name, mime_type, size_bytes, content_sha256, storage_key, created_at)
        VALUES ('media-old', 'old.png', 'image/png', 10, 'abc', 'media-old.png', '2026-10-28T00:00:00.000Z')`))
      // The old document is written by raw SQL: the current writer targets the current schema.
      await legacy.exec(rawSql(`
        INSERT INTO editor_scenes (scene_id, title, duration_ms, duration_source, time_unit, capsule_order, root_decor_id, marker_tracks_json, revision, created_at, updated_at)
        VALUES ('scene-old', 'scene-old', 2000, 'arbitrary', 'ms', 'forward', 'root', '{}', 0, '2026-10-28T00:00:00.000Z', '2026-10-28T00:00:00.000Z')`))
      await legacy.exec(rawSql(`INSERT INTO decors (scene_id, decor_id, decor_json) VALUES ('scene-old', 'root', '{"id":"root"}')`))
      await legacy.exec(rawSql(`
        INSERT INTO contents (scene_id, content_id, content_type, source, media_id)
        VALUES ('scene-old', 'picture', 'image', 'blob:x', 'media-old')`))
      await legacy.migrate(migrations)
      const catalog = new SqliteMediaCatalog(legacy)
      expect(await catalog.list()).toEqual([expect.objectContaining({ id: 'media-old', width: null, height: null, sceneIds: ['scene-old'] })])
      expect((await new SqliteEditorScenePersistence(legacy).findScene('scene-old'))!.scene.contents.picture).toEqual({
        id: 'picture', type: 'image', source: 'blob:x', mediaId: 'media-old',
      })
    } finally {
      await legacy.close()
    }
  })
  describe('analysis of a media', () => {
    const analysis = { waveform: { version: 1, sampleRate: 22_050, durationSec: 2, points: 2, min: [-0.5, -0.25], max: [0.5, 0.25] } }
    const putAnalysis = (mediaId: string, body: unknown) => router.fetch(new Request(`http://editor.test/api/media-analysis/${mediaId}`, {
      method: 'PUT', body: JSON.stringify(body), headers: { 'content-type': 'application/json' },
    }))
    const readAnalysis = (mediaId: string) => router.fetch(new Request(`http://editor.test/api/media-analysis/${mediaId}`))
    const importSound = async () => (await (await importFile('scene-a', 'voice.mp3', VIDEO_BYTES)).json() as { media: { id: string } }).media

    it('attaches an analysis to a media, serves it back, and flags the media as analyzed', async () => {
      const media = await importSound()
      expect(await (await readAnalysis(media.id)).json()).toEqual({ analysis: null })

      expect((await putAnalysis(media.id, analysis)).status).toBe(204)
      expect(await (await readAnalysis(media.id)).json()).toEqual({ analysis })
      const catalogue = await (await router.fetch(new Request('http://editor.test/api/media'))).json() as { media: Array<{ id: string; analyzed: boolean }> }
      expect(catalogue.media.find((candidate) => candidate.id === media.id)?.analyzed).toBe(true)

      // The same bytes imported again are the same media, and keep their analysis.
      const again = await (await importFile('scene-b', 'other-name.mp3', VIDEO_BYTES)).json() as { media: { id: string; analyzed: boolean }; created: boolean }
      expect(again).toMatchObject({ created: false, media: { id: media.id, analyzed: true } })
    })

    it('refuses what is not an analysis, and an unknown media', async () => {
      const media = await importSound()
      expect((await putAnalysis(media.id, { waveform: { ...analysis.waveform, max: [0.5] } })).status).toBe(400)
      expect((await putAnalysis(media.id, { waveform: { ...analysis.waveform, min: [-2, 0] } })).status).toBe(400)
      expect((await putAnalysis(media.id, { waveform: { ...analysis.waveform, points: 100_000, min: [], max: [] } })).status).toBe(400)
      expect((await putAnalysis(media.id, 'nonsense')).status).toBe(400)
      expect(await (await readAnalysis(media.id)).json()).toEqual({ analysis: null })

      expect((await putAnalysis('media-unknown', analysis)).status).toBe(404)
      expect((await readAnalysis('media-unknown')).status).toBe(404)
    })
  })
})
