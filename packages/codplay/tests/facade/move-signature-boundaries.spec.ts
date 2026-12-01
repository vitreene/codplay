/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay, type CodPlayFrameScheduler, type SceneDoc } from '../../src'
import { RuntimeTrackJournal } from '../../src/runtime/player'
import { RuntimePlayerLiveActionController } from '../../src/runtime/player/live-actions/live-action-controller'
import type { Diagnostic } from '../../src/diagnostics'

/** Creates a scheduler whose frame advancement stays under test control. */
function createManualScheduler(): CodPlayFrameScheduler {
  return { request: () => 1, cancel: () => undefined }
}

/**
 * One item placed in `start`; a story strap answers `go` with a `place` event whose data carries
 * the move written by the strap, as an author writes it.
 */
function createScene(strapMove: Record<string, unknown>, eventimeData?: Record<string, unknown>): SceneDoc {
  return {
    id: 'move-signature',
    name: 'move-signature',
    stories: {
      main: {
        id: 'main',
        listen: [{ on: 'go', straps: ['relocate'] }],
        straps: {
          relocate: () => ({ events: [{ name: 'place', data: { move: strapMove } }] }),
        },
        persos: [
          { id: 'root', name: 'root', type: 'list', initial: { move: '@root', tag: 'div' }, actions: {} },
          { id: 'start', name: 'start', type: 'list', initial: { move: 'root', tag: 'div' }, actions: {} },
          { id: 'dest', name: 'dest', type: 'list', initial: { move: 'root', tag: 'div' }, actions: {} },
          { id: 'item', name: 'item', type: 'tag', initial: { move: 'start', tag: 'div' }, actions: { place: true, go: true } },
        ],
        eventimes: eventimeData === undefined ? [] : [{ name: 'place', startAt: 500, data: eventimeData }],
      },
    },
  } as unknown as SceneDoc
}

describe('move signature analyzed at each entry boundary', () => {
  let codplay: CodPlay | undefined

  afterEach(() => {
    codplay?.destroy()
    codplay = undefined
    document.body.replaceChildren()
  })

  it('tags the move of authored eventime data at compilation, and refuses an invalid one', () => {
    codplay = new CodPlay({ frameScheduler: createManualScheduler(), pauseOnDocumentHidden: false })
    const build = codplay.build({ scene: createScene({ target: 'dest' }, { move: { target: 'dest', transition: { duration: 200 } } }) })
    expect(build.ok).toBe(true)
    if (!build.ok) return
    expect(build.compiledScene.scene.stories.main!.eventimes![0]!.data!.move).toEqual({ kind: 'position', target: 'dest', transition: { duration: 200 } })

    const invalid = codplay.build({ scene: createScene({ target: 'dest' }, { move: { target: 'dest', to: { x: 1 } } }) })
    expect(invalid.ok).toBe(false)
  })

  it('tags the move a strap writes when its output enters the journal', async () => {
    const root = document.createElement('main')
    document.body.append(root)
    codplay = new CodPlay({ frameScheduler: createManualScheduler(), pauseOnDocumentHidden: false })
    const build = codplay.build({ scene: createScene({ target: 'dest' }) })
    if (!build.ok) throw new Error(JSON.stringify(build.diagnostics))
    const instance = codplay.instances.create({ instanceId: 'strap-move', compiledScene: build.compiledScene, functions: build.functions, root })

    await instance.events.emit({ name: 'go' }, { scope: 'story', storyId: 'main' })

    const item = instance.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state
    expect(item?.move).toEqual({ kind: 'position', target: 'dest' })
  })

  it('refuses an invalid move at the journal, with its code', () => {
    codplay = new CodPlay({ frameScheduler: createManualScheduler(), pauseOnDocumentHidden: false })
    const build = codplay.build({ scene: createScene({ target: 'dest' }) })
    if (!build.ok) throw new Error(JSON.stringify(build.diagnostics))
    const journal = new RuntimeTrackJournal(build.compiledScene)
    const base = { trackId: 'main', storyId: 'main', name: 'place', applyAtMs: 100 }

    expect(journal.appendLiveEvent({ ...base, eventId: 'invalid', data: { move: { target: 'dest', to: { x: 1 } } } }))
      .toEqual({ ok: false, code: 'RUNTIME_EVENT_MOVE_INVALID', message: 'data.move cannot declare both target and to.' })
    const accepted = journal.appendLiveEvent({ ...base, eventId: 'valid', data: { move: { target: 'dest' } } })
    expect(accepted.ok && accepted.data.data).toEqual({ move: { kind: 'position', target: 'dest' } })
  })

  it('ignores a live action whose move is invalid, with a warning, and keeps the source’s valid actions', () => {
    codplay = new CodPlay({ frameScheduler: createManualScheduler(), pauseOnDocumentHidden: false })
    const build = codplay.build({ scene: createScene({ target: 'dest' }) })
    if (!build.ok) throw new Error(JSON.stringify(build.diagnostics))
    const diagnostics: Diagnostic[] = []
    const controller = new RuntimePlayerLiveActionController({
      compiledScene: build.compiledScene,
      componentRuntime: undefined,
      functions: {},
      getSolvedScene: () => undefined,
      diagnosticOutput: (diagnostic) => diagnostics.push(diagnostic),
    })

    controller.setLiveActions('capture', [
      { name: 'place', data: { move: { target: 7 } } },
      { name: 'go', data: { content: 'kept' } },
    ])

    expect(diagnostics.map((diagnostic) => [diagnostic.severity, diagnostic.code])).toEqual([['warning', 'RUNTIME_LIVE_ACTION_MOVE_INVALID']])
    expect(diagnostics[0]?.message).toBe('Live action place from capture is ignored: data.move.target must be a string.')
  })
})
