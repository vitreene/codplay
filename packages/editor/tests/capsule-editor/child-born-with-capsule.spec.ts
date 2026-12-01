/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { CodPlay, type CodPlayFrameScheduler, type CodPlayInstance } from 'codplay'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import type { Decor, EditorScene } from '../../src/app/commands/types'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'

/** Keeps frame advancement under test control. */
const MANUAL_SCHEDULER: CodPlayFrameScheduler = { request: () => 1, cancel: () => undefined }

/** Decors of the block's middle keyframe: another cell, then the cell of its rank along a path. */
const MIDDLE_DECORS: Record<string, Omit<Decor, 'id'>> = {
  'another cell': { cell: { row: 1, col: 3 } },
  'its own cell along a path': { path: 'M 0 0 A 0.5 0.5 0 0 1 1 0' },
}

/**
 * A grid capsule born at 0 s and a root block with one middle keyframe, dropped into the capsule,
 * then moved to each of `nextParents` in turn. With a `cut` entry, the capsule needs no pre-roll.
 */
function sceneWithDroppedBlock(middle: Omit<Decor, 'id'>, nextParents: (string | null)[] = [], capsuleCut = false): EditorScene {
  const actor = createActor(controllerMachine).start()
  actor.send({
    type: 'SCENE_LOADED',
    scene: {
      id: 'child-born-with-capsule',
      meta: { title: 'Born with its capsule', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
      rootDecorId: 'root-decor',
      decors: {
        'root-decor': { id: 'root-decor' },
        'cap-decor': { id: 'cap-decor' },
        'in-decor': { id: 'in-decor', offset: { translate: { x: 10, y: 10 }, width: 20, height: 15 } },
        'middle-decor': { id: 'middle-decor' },
        'out-decor': { id: 'out-decor' },
      },
      contents: {},
      items: [
        {
          id: 'cap', type: 'capsule', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'cap-decor',
          capsule: { kind: 'grille', distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 } },
          keyframes: [
            {
              id: 'cap-in', timeMs: 0, decorId: 'cap-decor', channel: 'pose',
              ...(capsuleCut ? { transitionIn: { kind: 'named' as const, name: 'cut' as const, durationMs: 0 } } : {}),
            },
            { id: 'cap-out', timeMs: 5000, decorId: 'cap-decor', channel: 'pose' },
          ],
        },
        {
          id: 'block', type: 'bloc', parentId: null, order: 'b', visible: true, contentId: null, initialDecorId: 'in-decor',
          keyframes: [
            { id: 'in', timeMs: 0, decorId: 'in-decor', channel: 'pose' },
            { id: 'middle', timeMs: 1900, decorId: 'middle-decor', channel: 'pose' },
            { id: 'out', timeMs: 5000, decorId: 'out-decor', channel: 'pose' },
          ],
        },
      ],
      zones: {},
      markerTracks: {},
    },
  })
  actor.send({
    type: 'RUN_TRANSACTION',
    commands: [
      { name: 'attachItem', args: { itemId: 'block', parentId: 'cap' } },
      { name: 'setDecor', args: { decorId: 'middle-decor', patch: middle } },
    ],
  })
  for (const parentId of nextParents) {
    actor.send({ type: 'RUN_TRANSACTION', commands: [{ name: 'attachItem', args: { itemId: 'block', parentId } }] })
  }
  const scene = actor.getSnapshot().context.scene!
  actor.stop()
  return scene
}

/** What the instance shows of the block: its cell, its applied style and its active segment. */
function presentedBlock(instance: CodPlayInstance, root: HTMLElement) {
  const node = root.querySelector<HTMLElement>(`[data-item-id="${EDITOR_V2_STORY_ID}:block"]`)
  const entry = instance.presentation.get()?.items.find((item) => item.itemId.includes('block'))
  return {
    inDocument: node !== null,
    parentClassName: node?.parentElement?.className,
    style: node?.style.cssText,
    activeMotion: entry?.activeSegmentId === undefined ? null : { progress: entry.progress, pose: entry.pose },
  }
}

/** Plays for `durationMs` and checks that the time really advanced. */
async function playFor(owner: CodPlay, instance: CodPlayInstance, durationMs: number): Promise<void> {
  const from = instance.telco.getProgress().timelineMs
  // One position starts the engine clock, the next one starts this playback.
  owner.engine.advance(0)
  await instance.telco.play()
  owner.engine.advance(0)
  owner.engine.advance(durationMs)
  expect(instance.telco.getProgress().timelineMs).toBe(from + durationMs)
}

describe('child of a grid capsule born at 0 s with it', () => {
  let owner: CodPlay | undefined

  afterEach(() => {
    owner?.destroy()
    owner = undefined
    document.body.replaceChildren()
  })

  it.each(Object.keys(MIDDLE_DECORS).flatMap((name) => [{ name, capsuleCut: false }, { name, capsuleCut: true }]))('creates its instance, plays, and shows the same instant 0 again ($name, cut entry: $capsuleCut)', async ({ name, capsuleCut }) => {
    const scene = sceneWithDroppedBlock(MIDDLE_DECORS[name]!, [], capsuleCut)
    expect(scene.items.find((item) => item.id === 'block')!.keyframes.map(({ timeMs }) => timeMs)).toEqual([0, 1900, 5000])
    const result = buildSceneDocV2(scene)
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
    const story = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!
    const actions = story.persos.find((perso) => perso.id === 'block')!.actions as Record<string, { move?: unknown }>
    const moveStarts = story.eventimes!.filter((event) => actions[event.name]?.move !== undefined).map((event) => event.startAt)
    // The first move starts at the intro; without a pre-roll, at the instant 0 of the runtime.
    expect(result.preRollMs).toBe(capsuleCut ? 0 : 300)
    expect(moveStarts).toContain(result.preRollMs)

    owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, frameScheduler: MANUAL_SCHEDULER, pauseOnDocumentHidden: false })
    const compiled = owner.build({ scene: result.sceneDoc })
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
    const root = document.createElement('div')
    document.body.append(root)
    const instance = owner.instances.create({ instanceId: scene.id, ...compiled, root })

    if (!capsuleCut) await instance.telco.seek(result.preRollMs)
    const initial = presentedBlock(instance, root)
    expect(initial.inDocument).toBe(true)
    expect(initial.activeMotion?.progress).toBe(0)

    await playFor(owner, instance, 1000)
    const progress = presentedBlock(instance, root).activeMotion?.progress
    expect(progress).toBeGreaterThan(0)
    expect(progress).toBeLessThan(1)

    for (const timeMs of [0, 1, result.preRollMs, 1500]) {
      await instance.telco.seek(timeMs)
      await instance.telco.seek(result.preRollMs)
      expect(presentedBlock(instance, root)).toEqual(initial)
    }
  })

  it.each([
    { name: 'taken out to the root', nextParents: [null], intro: { timeMs: 0 } },
    { name: 'taken out, then dropped again', nextParents: [null, 'cap'], intro: { timeMs: 0, autoBound: 'intro' } },
  ])('still builds, plays and returns to 0 once $name', async ({ nextParents, intro }) => {
    const scene = sceneWithDroppedBlock(MIDDLE_DECORS['another cell']!, nextParents)
    const { timeMs, autoBound } = scene.items.find((item) => item.id === 'block')!.keyframes[0]!
    expect({ timeMs, autoBound }).toEqual({ autoBound: undefined, ...intro })
    const result = buildSceneDocV2(scene)
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))

    owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, frameScheduler: MANUAL_SCHEDULER, pauseOnDocumentHidden: false })
    const compiled = owner.build({ scene: result.sceneDoc })
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
    const root = document.createElement('div')
    document.body.append(root)
    const instance = owner.instances.create({ instanceId: scene.id, ...compiled, root })
    await instance.telco.seek(result.preRollMs)
    const initial = presentedBlock(instance, root)
    expect(initial.inDocument).toBe(true)

    await playFor(owner, instance, 1000)
    await instance.telco.seek(result.preRollMs)
    expect(presentedBlock(instance, root)).toEqual(initial)
  })

  it('creates the first item of an empty selected capsule, then plays it and returns to 0', async () => {
    const controller = createActor(controllerMachine).start()
    const actions = new EditorActionsFacade(controller)
    const source = sceneWithDroppedBlock({})
    actions.loadScene({ ...source, items: source.items.filter(({ id }) => id !== 'block') })
    actions.selectItem(['cap'])
    actions.beginItemCreation('bloc', 'transform')
    actions.commitItemCreation('block', [{
      name: 'createItem',
      args: { itemId: 'block', geometry: { translate: { x: 10, y: 10 }, width: 20, height: 15 }, introTimeMs: 1000 },
    }])
    const scene = controller.getSnapshot().context.scene!
    actions.destroy()
    controller.stop()
    expect(scene.items.find(({ id }) => id === 'block')).toMatchObject({ parentId: 'cap' })
    const result = buildSceneDocV2(scene)
    if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))

    owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, frameScheduler: MANUAL_SCHEDULER, pauseOnDocumentHidden: false })
    const compiled = owner.build({ scene: result.sceneDoc })
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
    const root = document.createElement('div')
    document.body.append(root)
    const instance = owner.instances.create({ instanceId: scene.id, ...compiled, root })
    await instance.telco.seek(result.preRollMs)
    const initial = presentedBlock(instance, root)
    expect(initial.inDocument).toBe(true)
    expect(root.querySelector(`[data-item-id="${EDITOR_V2_STORY_ID}:cap"]`)!
      .contains(root.querySelector(`[data-item-id="${EDITOR_V2_STORY_ID}:block"]`))).toBe(true)

    await playFor(owner, instance, 1000)
    await instance.telco.seek(result.preRollMs)
    expect(presentedBlock(instance, root)).toEqual(initial)
  })
})
