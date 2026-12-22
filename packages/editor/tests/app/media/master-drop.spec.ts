/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { controllerMachine } from '../../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../../src/app/facades/editor-actions-facade'
import type { MediaAnalysis } from '../../../src/app/media/media-analysis'
import { MediaCatalogue } from '../../../src/app/media/media-catalogue'
import { MEDIA_DRAG_TYPE, SOUND_DRAG_TYPE } from '../../../src/app/media/media-config'
import type { StoredMedia } from '../../../src/app/media/media-types'
import { createMasterDrop, type MasterDrop } from '../../../src/app/media/master-drop/master-drop'
import { emptyRootScene } from '../../story-model/new-scene-fixture'
import { storyScene } from '../../story-model/story-scene-fixture'

/** A catalogue entry owned by the scene; the sound is already analyzed on the server. */
function media(id: string, name: string, kind: StoredMedia['kind'], analyzed = false): StoredMedia {
  return { id, name, kind, mimeType: `${kind}/x`, size: 10, width: 1600, height: 900, url: `/api/media/${id}.${name.split('.').pop()}`, sceneIds: ['master-scene'], analyzed }
}
const KNOWN = [media('m-image', 'known.png', 'image'), media('m-voice', 'voice.mp3', 'audio', true), media('m-raw', 'raw.mp3', 'audio')]

/** The analysis of a 4.2 second sound. */
const ANALYSIS: MediaAnalysis = { waveform: { durationSec: 4.2, points: 2, min: [-0.5, -0.2], max: [0.5, 0.2] } }

/** The payload of a drag, as the browser delivers it to a drop target. */
function transferOf(payload: { data?: Record<string, string>; files?: File[]; types?: string[] }): DataTransfer {
  const data = payload.data ?? {}
  return { types: payload.types ?? Object.keys(data), files: payload.files ?? [], getData: (key: string) => data[key] ?? '' } as unknown as DataTransfer
}
const binSound = (id: string) => transferOf({ data: { [SOUND_DRAG_TYPE]: id } })

describe('sound dropped on the master track', () => {
  let controller: ReturnType<typeof createActor<typeof controllerMachine>>
  let actions: EditorActionsFacade
  let catalogue: MediaCatalogue
  let masterDrop: MasterDrop
  let posted: string[]
  let analyses: Record<string, MediaAnalysis | undefined>

  beforeEach(async () => {
    posted = []
    analyses = { 'm-voice': ANALYSIS }
    controller = createActor(controllerMachine).start()
    actions = new EditorActionsFacade(controller)
    actions.loadScene({ ...emptyRootScene('Master'), id: 'master-scene' })
    catalogue = new MediaCatalogue({
      fetch: async (input, init) => {
        const url = new URL(input, 'http://editor.test')
        if (url.pathname.startsWith('/api/media-analysis/')) {
          const mediaId = decodeURIComponent(url.pathname.split('/').pop()!)
          if (init?.method === 'PUT') {
            analyses[mediaId] = JSON.parse(String(init.body)) as MediaAnalysis
            return new Response(null, { status: 204 })
          }
          return Response.json({ analysis: analyses[mediaId] ?? null })
        }
        if (init?.method !== 'POST') return Response.json({ media: KNOWN })
        const name = url.searchParams.get('name')!
        posted.push(name)
        return Response.json({ media: media(`m-new-${posted.length}`, name, name.endsWith('.mp3') ? 'audio' : 'image'), created: true }, { status: 201 })
      },
      readSize: async () => null,
      ensureSceneSaved: async () => undefined,
      analyze: async () => ANALYSIS,
    })
    await catalogue.open()
    masterDrop = createMasterDrop({ controller, actions, catalogue })
  })

  afterEach(() => {
    actions.destroy()
    controller.stop()
  })

  const scene = () => controller.getSnapshot().context.scene!
  const dropped = async (transfer: DataTransfer) => {
    masterDrop.drop(transfer)
    await expect.poll(() => catalogue.getState().pending).toEqual([])
    await new Promise((resolve) => setTimeout(resolve, 0))
  }

  it('lays a sound of the bin on the master track and gives the scene its duration', async () => {
    await dropped(binSound('m-voice'))
    expect(scene().masterTrack?.ranges).toEqual([
      expect.objectContaining({ mediaId: 'm-voice', source: '/api/media/m-voice.mp3', startMs: 0, durationMs: 4200 }),
    ])
    expect(scene().meta).toMatchObject({ durationMs: 4200, durationSource: 'audio-primary', authorDurationMs: 5000 })
  })

  it('imports a sound file dropped from the desktop, analyzes it, then lays it', async () => {
    await dropped(transferOf({ types: ['Files'], files: [new File(['x'], 'desktop.mp3')] }))
    expect(posted).toEqual(['desktop.mp3'])
    expect(analyses['m-new-1']).toEqual(ANALYSIS)
    expect(scene().masterTrack?.ranges[0]).toMatchObject({ mediaId: 'm-new-1', durationMs: 4200 })
  })

  it('refuses a file that is not a sound before importing it, with a message', async () => {
    await dropped(transferOf({ types: ['Files'], files: [new File(['x'], 'picture.png')] }))
    expect(posted).toEqual([])
    expect(scene().masterTrack).toBeUndefined()
    expect(catalogue.getState().errors).toEqual([{ name: 'picture.png', message: 'Seul un son se pose sur la piste master.' }])
  })

  it('refuses several files at once with a message', async () => {
    await dropped(transferOf({ types: ['Files'], files: [new File(['x'], 'one.mp3'), new File(['y'], 'two.mp3')] }))
    expect(posted).toEqual([])
    expect(catalogue.getState().errors).toEqual([{ name: '', message: 'Déposer un seul fichier à la fois sur la piste master.' }])
  })

  it('says so when a sound of the bin was never analyzed, and lays nothing', async () => {
    await dropped(binSound('m-raw'))
    expect(scene().masterTrack).toBeUndefined()
    expect(catalogue.getState().errors).toEqual([{ name: 'raw.mp3', message: 'Son sans analyse : raw.mp3' }])
  })

  it('ignores a media the bin does not know and an image of the bin', async () => {
    await dropped(binSound('unknown'))
    await dropped(transferOf({ data: { [SOUND_DRAG_TYPE]: 'm-image' } }))
    expect(scene().masterTrack).toBeUndefined()
  })

  it('accepts a sound or files only, and only while the master track is empty', async () => {
    expect(masterDrop.accepts(binSound('m-voice'))).toBe(true)
    expect(masterDrop.accepts(transferOf({ types: ['Files'] }))).toBe(true)
    expect(masterDrop.accepts(transferOf({ data: { [MEDIA_DRAG_TYPE]: 'm-image' } }))).toBe(false)
    expect(masterDrop.accepts(transferOf({ types: ['text/plain'] }))).toBe(false)
    await dropped(binSound('m-voice'))
    expect(masterDrop.accepts(binSound('m-voice'))).toBe(false)
  })

  it('is available while the layout is edited, not while a story is', () => {
    actions.loadScene({ ...storyScene(), id: 'master-scene' })
    actions.setEditedStory('scene-layout')
    expect(masterDrop.available()).toBe(true)
    actions.setEditedStory('story-1')
    expect(masterDrop.available()).toBe(false)
    expect(masterDrop.accepts(binSound('m-voice'))).toBe(false)
  })
})
