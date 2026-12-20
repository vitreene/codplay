import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createFsFileStorage } from 'remix/file-storage/fs'
import type { SqliteDatabase } from 'remix/data-table/sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { EditorScene } from '../../../src/app/commands/types'
import type { MediaAnalysis } from '../../../src/app/media/media-analysis'
import { MediaCatalogue, type MediaCatalogueState } from '../../../src/app/media/media-catalogue'
import { MediaApiController } from '../../../src/server/media/media-api-controller'
import { SqliteMediaCatalog } from '../../../src/server/media/sqlite-media-catalog'
import { createEditorSceneApiRouter } from '../../../src/server/projects/editor-scene-api-router'
import { openEditorDatabase } from '../../../src/server/projects/sqlite/editor-database'
import { SqliteEditorScenePersistence } from '../../../src/server/projects/sqlite/sqlite-editor-scene-persistence'

/** One empty scene, enough to own imported media. */
function sceneFixture(id: string): EditorScene {
  return {
    id,
    meta: { title: id, durationMs: 2_000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [], contents: {}, decors: { root: { id: 'root' } }, rootDecorId: 'root', zones: {}, markerTracks: {},
  }
}

/** A file of `length` distinct bytes. */
function fileOf(name: string, length: number, seed = 1): File {
  return new File([Uint8Array.from({ length }, (_value, index) => (index * seed) % 251)], name)
}

describe('media catalogue of the Editor client', () => {
  let database: SqliteDatabase
  let directory: string
  let router: ReturnType<typeof createEditorSceneApiRouter>
  /** Requests that reached the server, to tell what the client sent. */
  let requests: string[]
  let saved: string[]
  let catalogue: MediaCatalogue

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'editor-media-client-'))
    database = await openEditorDatabase(':memory:')
    const persistence = new SqliteEditorScenePersistence(database)
    router = createEditorSceneApiRouter(persistence, new MediaApiController(new SqliteMediaCatalog(database), createFsFileStorage(join(directory, 'media'))))
    await persistence.saveScene(sceneFixture('scene-a'), null)
    await persistence.saveScene(sceneFixture('scene-b'), null)
    requests = []
    saved = []
    catalogue = new MediaCatalogue({
      fetch: async (input, init) => {
        const request = new Request(new URL(String(input), 'http://editor.test'), init)
        requests.push(`${request.method} ${new URL(request.url).pathname}`)
        return router.fetch(request)
      },
      readSize: async (file) => file.name.endsWith('.txt') ? null : { width: 160, height: 90 },
      ensureSceneSaved: async () => { saved.push(`saved after ${requests.length} requests`) },
    })
  })

  afterEach(async () => {
    await database.close()
    await rm(directory, { recursive: true, force: true })
  })

  it('imports files one after the other into a scene, and tells which media each scene owns', async () => {
    await catalogue.open()
    const imported = await catalogue.importFiles('scene-a', [fileOf('one.png', 40), fileOf('two.mp4', 80, 3)])
    expect(imported.map((media) => [media.name, media.kind, media.width, media.height])).toEqual([
      ['one.png', 'image', 160, 90], ['two.mp4', 'video', 160, 90],
    ])
    expect(saved).toEqual(['saved after 1 requests'])
    expect(requests).toEqual(['GET /api/media', 'POST /api/scenes/scene-a/media', 'POST /api/scenes/scene-a/media'])
    expect(catalogue.getState().media.map((media) => media.name)).toEqual(['one.png', 'two.mp4'])
    expect(catalogue.mediaOfScene('scene-a')).toHaveLength(2)
    expect(catalogue.mediaOfScene('scene-b')).toEqual([])
  })

  it('gives a media already imported by another scene to this one, without a second copy', async () => {
    await catalogue.importFiles('scene-a', [fileOf('one.png', 40)])
    const [again] = await catalogue.importFiles('scene-b', [fileOf('same-bytes.png', 40)])
    expect(again).toMatchObject({ name: 'one.png', sceneIds: ['scene-a', 'scene-b'] })
    expect(catalogue.getState().media).toHaveLength(1)
    expect(catalogue.mediaOfScene('scene-b')).toHaveLength(1)
  })

  it('refuses a format before sending anything and imports the other files', async () => {
    const imported = await catalogue.importFiles('scene-a', [fileOf('clip.mov', 40), fileOf('notes.txt', 40), fileOf('ok.webp', 40, 5)])
    expect(imported.map((media) => media.name)).toEqual(['ok.webp'])
    expect(requests).toEqual(['POST /api/scenes/scene-a/media'])
    expect(catalogue.getState().errors).toEqual([
      { name: 'clip.mov', message: 'Format non accepté : clip.mov' },
      { name: 'notes.txt', message: 'Format non accepté : notes.txt' },
    ])
  })

  it('reports a server refusal for one file and goes on with the next', async () => {
    const imported = await catalogue.importFiles('nowhere', [fileOf('lost.png', 40)])
    expect(imported).toEqual([])
    expect(catalogue.getState().errors).toEqual([{ name: 'lost.png', message: 'Import impossible : lost.png (scene_not_found)' }])
    expect(catalogue.getState().pending).toEqual([])
  })

  it('shows what is being imported, and tells its subscribers at each change', async () => {
    const seen: MediaCatalogueState[] = []
    const stop = catalogue.subscribe(() => seen.push(catalogue.getState()))
    await catalogue.importFiles('scene-a', [fileOf('one.png', 40)])
    stop()
    expect(seen.map((state) => state.pending)).toContainEqual(['one.png'])
    expect(seen.at(-1)).toMatchObject({ pending: [], errors: [], media: [expect.objectContaining({ name: 'one.png' })] })
    const count = seen.length
    await catalogue.importFiles('scene-a', [fileOf('two.png', 41)])
    expect(seen).toHaveLength(count)
  })

  it('flags the media whose file the player could not load, and forgets the errors once closed', async () => {
    const [one] = await catalogue.importFiles('scene-a', [fileOf('one.png', 40)])
    await catalogue.importFiles('scene-a', [fileOf('notes.txt', 40)])
    const seen: number[] = []
    catalogue.subscribe(() => seen.push(seen.length))
    catalogue.setMissing([one!.url])
    expect(catalogue.getState().missing).toEqual([one!.url])
    expect(catalogue.isMissing(one!)).toBe(true)
    catalogue.setMissing([one!.url])
    expect(seen).toHaveLength(1)
    catalogue.setMissing([])
    expect(catalogue.isMissing(one!)).toBe(false)
    catalogue.clearErrors()
    expect(catalogue.getState().errors).toEqual([])
  })

  it('says why the catalogue could not be loaded', async () => {
    const broken = new MediaCatalogue({
      fetch: async () => Response.json({ error: 'boom' }, { status: 500 }),
      readSize: async () => null,
      ensureSceneSaved: async () => undefined,
    })
    await broken.open()
    expect(broken.getState()).toMatchObject({ media: [], loadError: 'Catalogue des médias indisponible (boom)' })

    const unreachable = new MediaCatalogue({
      fetch: async () => { throw new TypeError('Failed to fetch') },
      readSize: async () => null,
      ensureSceneSaved: async () => undefined,
    })
    await unreachable.open()
    expect(unreachable.getState().loadError).toBe('Catalogue des médias indisponible (serveur injoignable)')
  })

  describe('analysis of the sounds', () => {
    const ANALYSIS: MediaAnalysis = { waveform: { version: 1, sampleRate: 22_050, durationSec: 4.5, points: 2, min: [-0.5, -0.25], max: [0.5, 0.25] } }

    /** A catalogue over the same server, whose analysis is computed by `analyze` and counted by `analyzed`. */
    function catalogueAnalyzing(analyze: (file: File) => Promise<MediaAnalysis>): MediaCatalogue {
      return new MediaCatalogue({
        fetch: async (input, init) => {
          const request = new Request(new URL(String(input), 'http://editor.test'), init)
          requests.push(`${request.method} ${new URL(request.url).pathname}`)
          return router.fetch(request)
        },
        readSize: async () => null,
        ensureSceneSaved: async () => undefined,
        analyze,
      })
    }

    it('analyzes a sound at its import, once, and keeps the analysis on its media', async () => {
      const analyzed: string[] = []
      const analyzing = catalogueAnalyzing(async (file) => { analyzed.push(file.name); return ANALYSIS })

      const [voice] = await analyzing.importFiles('scene-a', [fileOf('voice.mp3', 60)])
      expect(analyzed).toEqual(['voice.mp3'])
      expect(voice).toMatchObject({ kind: 'audio', analyzed: true })
      expect(requests.filter((request) => request.startsWith('PUT'))).toEqual([`PUT /api/media-analysis/${voice!.id}`])

      // The same bytes in another scene are the same media, already analyzed: nothing is computed again.
      const [again] = await analyzing.importFiles('scene-b', [fileOf('copy.mp3', 60)])
      expect(again).toMatchObject({ id: voice!.id, analyzed: true })
      expect(analyzed).toEqual(['voice.mp3'])
      expect(requests.filter((request) => request.startsWith('PUT'))).toHaveLength(1)
    })

    it('hands the analysis back without asking the server again, then from the server after a reload', async () => {
      const analyzing = catalogueAnalyzing(async () => ANALYSIS)
      const [voice] = await analyzing.importFiles('scene-a', [fileOf('voice.mp3', 60)])
      requests.length = 0

      expect(await analyzing.getAnalysis(voice!.id)).toEqual(ANALYSIS)
      expect(requests).toEqual([])

      const reloaded = catalogueAnalyzing(async () => { throw new Error('must not analyze') })
      expect(await reloaded.getAnalysis(voice!.id)).toEqual(ANALYSIS)
      expect(requests).toEqual([`GET /api/media-analysis/${voice!.id}`])
      expect(await reloaded.getAnalysis('media-unknown')).toBeNull()
    })

    it('analyzes nothing but sounds', async () => {
      const analyzed: string[] = []
      const analyzing = catalogueAnalyzing(async (file) => { analyzed.push(file.name); return ANALYSIS })
      const [image, video] = await analyzing.importFiles('scene-a', [fileOf('one.png', 40), fileOf('two.mp4', 80, 3)])
      expect(analyzed).toEqual([])
      expect([image!.analyzed, video!.analyzed]).toEqual([false, false])
    })

    it('keeps a sound imported when its analysis fails, and says so', async () => {
      const analyzing = catalogueAnalyzing(async () => { throw new Error('undecodable') })
      const [voice] = await analyzing.importFiles('scene-a', [fileOf('voice.mp3', 60)])

      expect(voice).toMatchObject({ name: 'voice.mp3', analyzed: false })
      expect(analyzing.getState().errors).toEqual([{ name: 'voice.mp3', message: 'Analyse impossible : voice.mp3' }])
      expect(analyzing.getState().pending).toEqual([])
      expect(await analyzing.getAnalysis(voice!.id)).toBeNull()
    })
  })
})
