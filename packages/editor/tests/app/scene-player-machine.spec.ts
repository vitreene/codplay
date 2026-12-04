import { describe, expect, it } from 'vitest'
import { createActor, fromPromise } from 'xstate'
import type { CodPlayInstance } from 'codplay'
import { scenePlayerMachine, type StagedScene } from '../../src/app/bridges/scene-player/scene-player-machine'
import type { EditorScene } from '../../src/app/commands/types'

/** A document identity is enough for the cycle: the machine compares documents by reference. */
function scene(id: string): EditorScene {
  return { id } as EditorScene
}

/** One promise per call whose completion the test controls. */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

/** Lets the machine process settled promises. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve()
}

/** Starts the cycle with controllable build, seek and play actors and records each effect. */
function startPlayer(options: { playbackRequested?: () => boolean } = {}) {
  const builds: Array<{ scene: EditorScene; hold: StagedScene['hold']; signal: AbortSignal; done: ReturnType<typeof deferred<StagedScene | null>> }> = []
  const seeks: Array<{ timelineMs: number; done: ReturnType<typeof deferred<boolean>> }> = []
  const effects: string[] = []
  const player = createActor(scenePlayerMachine.provide({
    actors: {
      buildScene: fromPromise(({ input, signal }) => {
        const done = deferred<StagedScene | null>()
        builds.push({ scene: input.scene, hold: input.hold, signal, done })
        return done.promise
      }),
      seekScene: fromPromise(({ input }) => {
        const done = deferred<boolean>()
        seeks.push({ timelineMs: input.timelineMs, done })
        return done.promise
      }),
      startPlayback: fromPromise(async ({ input }) => { effects.push(`play:${input.published.scene.id}@${input.authorTimeMs}`) }),
    },
    actions: {
      publish: (_, { staged, previous }) => { effects.push(`publish:${staged.scene.id}${previous === null ? '' : `/replaces:${previous.scene.id}`}`) },
      close: (_, { published }) => { effects.push(`close:${published?.scene.id}`) },
      restoreStyleSheet: (_, { published }) => { effects.push(`stylesheet:${published?.scene.id}`) },
      notifySeekApplied: () => { effects.push('seekApplied') },
    },
    guards: { playbackRequested: options.playbackRequested ?? (() => false) },
  })).start()
  return { player, builds, seeks, effects }
}

/** A staged instance for one document. */
function staged(document: EditorScene, hold: StagedScene['hold'] = null): StagedScene {
  return {
    scene: document,
    hold,
    instance: { instanceId: document.id } as CodPlayInstance,
    root: {} as HTMLElement,
    resourceUrls: [],
    styleSheet: `css-${document.id}`,
    preRollMs: 0,
    durationMs: 1000,
    styleDefaultsByItem: new Map(),
  }
}

/** Builds and publishes one document, its presentation seek included. */
async function publish(harness: ReturnType<typeof startPlayer>, document: EditorScene): Promise<void> {
  harness.player.send({ type: 'BUILD_REQUESTED', scene: document })
  harness.builds.at(-1)!.done.resolve(staged(document))
  await settle()
  harness.seeks.at(-1)!.done.resolve(true)
  await settle()
}

describe('scene player cycle (M5)', () => {
  it('aborts a superseded build and publishes only the latest document, then presents the author time', async () => {
    const harness = startPlayer()
    const first = scene('a')
    const second = scene('b')
    harness.player.send({ type: 'SEEK', timelineMs: 400 })
    harness.player.send({ type: 'BUILD_REQUESTED', scene: first })
    harness.player.send({ type: 'BUILD_REQUESTED', scene: second })

    expect(harness.builds[0]!.signal.aborted).toBe(true)
    harness.builds[0]!.done.resolve(staged(first))
    harness.builds[1]!.done.resolve(staged(second))
    await settle()
    expect(harness.seeks.map((seek) => seek.timelineMs)).toEqual([400])
    harness.seeks[0]!.done.resolve(true)
    await settle()

    expect(harness.effects).toEqual(['publish:b', 'seekApplied'])
    expect(harness.player.getSnapshot().context.published?.scene).toBe(second)
  })

  it('coalesces a request for the document already being built', () => {
    const harness = startPlayer()
    const document = scene('a')
    harness.player.send({ type: 'BUILD_REQUESTED', scene: document })
    harness.player.send({ type: 'SCENE_COMMITTED', scene: document })
    expect(harness.builds).toHaveLength(1)
  })

  it('abandons an older build when the published document becomes current again, with its stylesheet and queued Play', async () => {
    const harness = startPlayer({ playbackRequested: () => true })
    const published = scene('a')
    await publish(harness, published)
    harness.player.send({ type: 'SCENE_COMMITTED', scene: scene('b') })
    expect(harness.player.getSnapshot().context.playQueued).toBe(true)

    harness.player.send({ type: 'BUILD_REQUESTED', scene: published })

    expect(harness.builds.at(-1)!.signal.aborted).toBe(true)
    expect(harness.player.getSnapshot().context.playQueued).toBe(false)
    expect(harness.effects.at(-1)).toBe('stylesheet:a')
  })

  it('reports only the latest of successive seeks', async () => {
    const harness = startPlayer()
    await publish(harness, scene('a'))
    harness.player.send({ type: 'SEEK', timelineMs: 100 })
    harness.player.send({ type: 'SEEK', timelineMs: 200 })
    harness.seeks.at(-2)!.done.resolve(true)
    harness.seeks.at(-1)!.done.resolve(true)
    await settle()
    expect(harness.effects.filter((effect) => effect === 'seekApplied')).toHaveLength(2)
    expect(harness.player.getSnapshot().context.authorTimeMs).toBe(200)
  })

  it('starts Play at once on the published document, after the seek underway, or after the rebuild', async () => {
    const harness = startPlayer()
    const document = scene('a')
    await publish(harness, document)
    harness.player.send({ type: 'PLAY_REQUESTED', scene: document })
    await settle()
    expect(harness.effects.at(-1)).toBe('play:a@0')

    harness.player.send({ type: 'SEEK', timelineMs: 300 })
    harness.player.send({ type: 'PLAY_REQUESTED', scene: document })
    expect(harness.effects.at(-1)).toBe('play:a@0')
    harness.seeks.at(-1)!.done.resolve(true)
    await settle()
    expect(harness.effects.at(-1)).toBe('play:a@300')

    const next = scene('b')
    harness.player.send({ type: 'PLAY_REQUESTED', scene: next })
    harness.builds.at(-1)!.done.resolve(staged(next))
    await settle()
    harness.seeks.at(-1)!.done.resolve(true)
    await settle()
    expect(harness.effects.slice(-3)).toEqual(['publish:b/replaces:a', 'seekApplied', 'play:b@300'])
  })

  it('withdraws a Play queued behind a rebuild', async () => {
    const harness = startPlayer()
    const next = scene('b')
    await publish(harness, scene('a'))
    harness.player.send({ type: 'PLAY_REQUESTED', scene: next })
    harness.player.send({ type: 'PLAY_WITHDRAWN' })
    harness.builds.at(-1)!.done.resolve(staged(next))
    await settle()
    harness.seeks.at(-1)!.done.resolve(true)
    await settle()
    expect(harness.effects.some((effect) => effect.startsWith('play:'))).toBe(false)
  })

  it('holds an item still during an editing gesture, then rebuilds the normal scene of the document', async () => {
    const harness = startPlayer()
    const document = scene('a')
    await publish(harness, document)
    const hold = { itemId: 'item', offset: { translate: { x: 10, y: 20 }, width: 30, height: 15 } }

    harness.player.send({ type: 'HOLD_REQUESTED', scene: document, hold })
    expect(harness.builds.at(-1)).toMatchObject({ scene: document, hold })
    harness.builds.at(-1)!.done.resolve(staged(document, hold))
    await settle()
    expect(harness.player.getSnapshot().context.published?.hold).toBe(hold)

    harness.player.send({ type: 'HOLD_RELEASED', scene: document })
    expect(harness.builds.at(-1)).toMatchObject({ scene: document, hold: null })
    harness.builds.at(-1)!.done.resolve(staged(document))
    await settle()
    expect(harness.player.getSnapshot().context.published?.hold).toBeNull()

    // Without a hold underway, the end of a gesture rebuilds nothing.
    const buildCount = harness.builds.length
    harness.player.send({ type: 'HOLD_RELEASED', scene: document })
    expect(harness.builds).toHaveLength(buildCount)
  })

  it('closes another document before building the loaded one, from author time 0', async () => {
    const harness = startPlayer()
    await publish(harness, scene('a'))
    harness.player.send({ type: 'SEEK', timelineMs: 500 })
    harness.player.send({ type: 'SCENE_LOADED', scene: scene('b') })
    expect(harness.effects).toContain('close:a')
    expect(harness.player.getSnapshot().matches({ presentation: 'empty' })).toBe(true)
    expect(harness.player.getSnapshot().context.authorTimeMs).toBe(0)
    expect(harness.builds.at(-1)!.scene.id).toBe('b')
  })
})

