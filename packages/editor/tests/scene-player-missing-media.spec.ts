/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createActor } from 'xstate'
import { controllerMachine } from '../src/app/controller/controller-machine'
import { EditorCoordinationBridge } from '../src/app/bridges/editor-coordination-bridge'
import { createScenePlayerBridge } from '../src/app/bridges/scene-player-bridge'
import { EditorPlayerCommandFacade } from '../src/app/commands/editor-player-command-facade'
import type { EditorScene } from '../src/app/commands/types'

const FOUND = '/api/media/media-found.png'
const MISSING = '/api/media/media-missing.png'

/** Two pictures at the root: the server serves one of them, the other file is gone. */
function sceneWithTwoPictures(): EditorScene {
  const picture = (id: string, order: string): EditorScene['items'][number] => ({
    id, type: 'image', parentId: null, order, visible: true, contentId: `${id}-content`, initialDecorId: `${id}-decor`,
    keyframes: [{ id: `${id}-in`, timeMs: 0, decorId: `${id}-decor`, channel: 'pose' }],
  })
  const decor = (id: string, x: number) => ({ id, offset: { translate: { x, y: 10 }, width: 30, height: 20 } })
  return {
    id: 'missing-media',
    meta: { title: 'Missing media', durationMs: 3000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root-decor',
    items: [picture('found', 'a'), picture('missing', 'b')],
    contents: {
      'found-content': { id: 'found-content', type: 'image', source: FOUND },
      'missing-content': { id: 'missing-content', type: 'image', source: MISSING },
    },
    decors: { 'root-decor': { id: 'root-decor' }, 'found-decor': decor('found-decor', 10), 'missing-decor': decor('missing-decor', 50) },
    zones: {},
    markerTracks: {},
  }
}

/** jsdom loads no image: this one answers the preload as the network would, by URL. */
class NetworkImage extends EventTarget {
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  set src(url: string) {
    queueMicrotask(() => (url === MISSING ? this.onerror : this.onload)?.())
  }
}

describe('scene whose media file is missing', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  let coordination: EditorCoordinationBridge | undefined
  let bridge: ReturnType<typeof createScenePlayerBridge> | undefined

  beforeEach(() => {
    vi.stubGlobal('Image', NetworkImage)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    bridge?.destroy()
    coordination?.destroy()
    actor?.stop()
    document.body.replaceChildren()
  })

  it('reports the files a scene needs and cannot load, and shows the scene again once they are not needed', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    actor = createActor(controllerMachine).start()
    actor.send({ type: 'SCENE_LOADED', scene: sceneWithTwoPictures() })
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    const host = document.createElement('div')
    document.body.append(host)
    const reported: string[][] = []
    bridge = createScenePlayerBridge(host, actor, coordination, { onMissingResources: (urls) => reported.push([...urls]) })

    await expect.poll(() => reported).toEqual([[MISSING]])
    expect(host.querySelectorAll('img')).toHaveLength(0)
    expect(logged).toHaveBeenCalledWith('[scenePlayer bridge] V2 preload failed', expect.objectContaining({ code: 'RUNTIME_PRELOAD_RESOURCES_UNAVAILABLE' }))

    // The author removes the item whose file is gone: the scene is built and the report is emptied.
    actor.send({ type: 'RUN_COMMAND', command: { name: 'deleteItem', args: { itemId: 'missing' } } })
    await expect.poll(() => host.querySelectorAll('img').length).toBe(1)
    expect(reported.at(-1)).toEqual([])
  })
})
