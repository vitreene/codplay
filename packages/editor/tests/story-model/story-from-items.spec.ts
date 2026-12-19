/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import type { EditorScene, Item, Zone } from '../../src/app/commands/types'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { editedSceneOf } from '../../src/app/controller/edited-scene'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { buildSceneDocV2 } from '../../src/builder-v2'
import { resolveStoryResolutions } from '../../src/scene-bounds/scene-bounds'
import { validateStories } from '../../src/story-model/story-validation'
import { item, storyScene } from './story-scene-fixture'

/** The intro and the outro of an item, locked at the given times of its story. */
function bounds(id: string, introMs: number, outroMs: number): Item['keyframes'] {
  return [
    { id: `${id}-in`, timeMs: introMs, channel: 'pose', decorId: 'decor' },
    { id: `${id}-out`, timeMs: outroMs, channel: 'pose', decorId: 'decor' },
  ]
}

/**
 * Story 1 holds, on a scene of 10 s: `early` (1 s to 3 s, with a keyframe of its own between), `late` (2 s to 6 s)
 * and `linked`, which the root places (its bounds are linked, so it lasts the whole story). Story 1 is shown by `block-1`
 * from 0 to 10 s; `zoned` is placed by a root zone.
 */
function sceneToSplit(): EditorScene {
  const base = storyScene()
  const zone: Zone = { id: 'zone', capsuleId: null, storyId: 'story-1', name: 'z-01', surfaces: { landscape: { row: 1, col: 1, rowSpan: 2, colSpan: 2 }, portrait: { row: 1, col: 1, rowSpan: 2, colSpan: 2 } } }
  return {
    ...base,
    meta: { ...base.meta, durationMs: 10000 },
    items: [
      item({ id: 'block-1', type: 'story', storyId: 'scene-layout', order: 'a', storyBlock: { storyId: 'story-1' }, keyframes: bounds('block-1', 0, 10000) }),
      item({ id: 'early', type: 'text', storyId: 'story-1', order: 'a', contentId: 'content', keyframes: [...bounds('early', 1000, 3000), { id: 'early-mid', timeMs: 2000, channel: 'decor', decorId: 'decor' }] }),
      item({ id: 'late', type: 'text', storyId: 'story-1', order: 'b', contentId: 'content', keyframes: bounds('late', 2000, 6000) }),
      item({ id: 'linked', type: 'text', storyId: 'story-1', order: 'c', contentId: 'content', keyframes: [{ id: 'linked-in', timeMs: 4000, channel: 'pose', decorId: 'decor' }, { id: 'linked-out', timeMs: 10000, channel: 'pose', decorId: 'decor', autoBound: 'outro' }] }),
      item({ id: 'zoned', type: 'text', storyId: 'story-1', order: 'd', contentId: 'content', initialDecorId: 'zoned-decor', keyframes: bounds('zoned', 5000, 7000) }),
    ],
    decors: { decor: { id: 'decor' }, 'zoned-decor': { id: 'zoned-decor', zoneId: 'zone' } },
    zones: { zone },
    stories: { 'story-1': { ...base.stories!['story-1']!, rootCapsule: { kind: 'card', distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 }, grid: { rows: 90, cols: 160 } } } },
  }
}

describe('a story made from the items of another', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  let actions: EditorActionsFacade | undefined
  afterEach(() => { actions?.destroy(); actor?.stop(); actor = actions = undefined })

  /** The real controller and facade on a document, with story 1 edited. */
  function started(scene: EditorScene) {
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene })
    actions = new EditorActionsFacade(actor)
    return actions
  }
  const context = () => actor!.getSnapshot().context
  const scene = () => context().scene!
  const itemOf = (id: string) => scene().items.find((entry) => entry.id === id)!
  /** The scene time of the intro of an item, whatever the story that holds it. */
  function sceneIntroOf(id: string): number {
    const resolution = resolveStoryResolutions(scene()).find((candidate) => candidate.view.items.some((entry) => entry.id === id))!
    return resolution.startMs + resolution.bounds.nodes.get(id)!.intro.timeMs
  }

  it('moves the items into a new story held by a block that lasts as long as they do, each where it was in the scene', () => {
    const facade = started(sceneToSplit())
    const before = { early: sceneIntroOf('early'), late: sceneIntroOf('late') }
    const storyId = facade.createStoryFromItems(['early', 'late'], 'Extrait')!

    expect(scene().stories![storyId]).toMatchObject({ label: 'Extrait', rootCapsule: { grid: { rows: 90, cols: 160 } } })
    const block = scene().items.find((entry) => entry.storyBlock?.storyId === storyId)!
    expect(block).toMatchObject({ type: 'story', parentId: null, storyId: 'story-1' })
    expect(block.keyframes.map((keyframe) => keyframe.timeMs)).toEqual([1000, 6000])
    expect(itemOf('early')).toMatchObject({ storyId, parentId: null })
    expect(itemOf('late').storyId).toBe(storyId)
    // Their times are those of the new story, which begins when the block does.
    expect(itemOf('early').keyframes.filter((keyframe) => keyframe.channel === 'pose').map((keyframe) => keyframe.timeMs)).toEqual([0, 2000])
    expect(itemOf('late').keyframes.map((keyframe) => keyframe.timeMs)).toEqual([1000, 5000])
    expect([sceneIntroOf('early'), sceneIntroOf('late')]).toEqual([before.early, before.late])
    // What the author edits stays Story 1: the block is there, and selected.
    expect(context().editedStoryId).toBe('story-1')
    expect(context().selection.itemIds).toEqual([block.id])
    expect(editedSceneOf(context())!.items.map((entry) => entry.id)).toEqual(expect.arrayContaining([block.id, 'linked', 'zoned']))
    expect(validateStories(scene())).toEqual([])
  })

  it('compiles, with the moved items on the canvas of their new block', () => {
    const facade = started(sceneToSplit())
    const storyId = facade.createStoryFromItems(['early', 'late'], 'Extrait')!
    const block = scene().items.find((entry) => entry.storyBlock?.storyId === storyId)!
    const built = buildSceneDocV2(scene())
    if (!built.ok) throw new Error(JSON.stringify(built.diagnostics))
    const persos = Object.values(built.sceneDoc.stories).flatMap((story) => story.persos)
    const moveTarget = (id: string) => (persos.find((perso) => perso.id === id)!.initial as { move: { target: string } }).move.target
    expect(moveTarget('early')).toBe(`${block.id}-canvas`)
    expect(moveTarget('linked')).toBe('block-1-canvas')
  })

  it('is one step of history: one Undo gives the document back', () => {
    const facade = started(sceneToSplit())
    const before = scene()
    facade.createStoryFromItems(['early'], 'Extrait')
    expect(scene()).not.toBe(before)
    facade.undo()
    expect(scene()).toEqual(before)
    facade.redo()
    expect(scene().items.find((entry) => entry.id === 'early')!.storyId).not.toBe('story-1')
  })

  it('freezes a bound the root placed at the instant the root gave it', () => {
    const facade = started(sceneToSplit())
    facade.createStoryFromItems(['early', 'linked'], 'Extrait')
    // `linked` lasted from 4 s to the end of story 1 (10 s): the block starts at 1 s, so 3 s to 9 s in the new story.
    expect(itemOf('linked').keyframes.map((keyframe) => [keyframe.timeMs, keyframe.autoBound])).toEqual([[3000, undefined], [9000, undefined]])
    expect(itemOf('early').keyframes.find((keyframe) => keyframe.id === 'early-mid')!.timeMs).toBe(1000)
  })

  it('detaches from its marker a keyframe of the layout that goes into a story, keeping its instant', () => {
    const base = sceneToSplit()
    const marked = base.items.map((entry) => entry.id === 'block-1' ? { ...entry, keyframes: entry.keyframes.map((keyframe) => keyframe.timeMs === 0 ? { ...keyframe, timeMs: 2000, referenceId: 'marker' } : keyframe) } : entry)
    const facade = started({ ...base, items: marked, markerTracks: { track: { id: 'track', label: 'Repères', visible: true, markers: [{ id: 'marker', timeMs: 2000, label: 'Départ' }] } } })
    facade.setEditedStory('scene-layout')
    facade.createStoryFromItems(['block-1'], 'Tout')
    expect(itemOf('block-1').keyframes.some((keyframe) => keyframe.referenceId !== undefined)).toBe(false)
    expect(context().failure).toBeNull()
  })

  it('keeps the outro of the block linked when the items last to the end of the story', () => {
    const facade = started(sceneToSplit())
    const storyId = facade.createStoryFromItems(['linked'], 'Fin')!
    const block = scene().items.find((entry) => entry.storyBlock?.storyId === storyId)!
    expect(block.keyframes.map((keyframe) => keyframe.autoBound)).toEqual([undefined, 'outro'])
  })

  it('takes the root zone that places an item along with it, and puts the block over the highest of the items', () => {
    const facade = started(sceneToSplit())
    const storyId = facade.createStoryFromItems(['late', 'zoned'], 'Zones')!
    expect(scene().zones['zone']!.storyId).toBe(storyId)
    const block = scene().items.find((entry) => entry.storyBlock?.storyId === storyId)!
    const order = editedSceneOf(context())!.items.sort((left, right) => left.order < right.order ? -1 : 1).map((entry) => entry.id)
    expect(order).toEqual(['early', 'linked', block.id])
  })

  it('refuses an item that is inside a capsule, an unknown item and nothing, and leaves the document alone', () => {
    const base = sceneToSplit()
    const facade = started({ ...base, items: [...base.items, item({ id: 'capsule', type: 'capsule', storyId: 'story-1', order: 'e', capsule: { kind: 'grille', distribution: { mode: 'sequential' } } }), item({ id: 'inside', type: 'text', parentId: 'capsule', order: 'a', contentId: 'content' })] })
    const before = scene()
    expect(facade.createStoryFromItems(['inside'], 'x')).toBeNull()
    expect(facade.createStoryFromItems(['nowhere'], 'x')).toBeNull()
    expect(facade.createStoryFromItems([], 'x')).toBeNull()
    expect(scene()).toBe(before)
  })

  it('moves a capsule with its subtree', () => {
    const base = sceneToSplit()
    const facade = started({ ...base, items: [...base.items, item({ id: 'capsule', type: 'capsule', storyId: 'story-1', order: 'e', capsule: { kind: 'grille', distribution: { mode: 'sequential' } }, keyframes: bounds('capsule', 2000, 8000) }), item({ id: 'inside', type: 'text', parentId: 'capsule', order: 'a', contentId: 'content', keyframes: bounds('inside', 3000, 5000) })] })
    const storyId = facade.createStoryFromItems(['capsule'], 'Capsule')!
    expect(itemOf('capsule').storyId).toBe(storyId)
    expect(itemOf('inside')).toMatchObject({ parentId: 'capsule' })
    expect(itemOf('inside').storyId).toBeUndefined()
    expect(itemOf('inside').keyframes.map((keyframe) => keyframe.timeMs)).toEqual([1000, 3000])
    expect(validateStories(scene())).toEqual([])
  })
})

describe('the markers of the scene', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  let actions: EditorActionsFacade | undefined
  afterEach(() => { actions?.destroy(); actor?.stop(); actor = actions = undefined })

  /** A scene whose layout block hangs on a marker, with Story 1 edited. */
  function started() {
    const base = sceneToSplit()
    const scene: EditorScene = {
      ...base,
      markerTracks: { track: { id: 'track', label: 'Repères', visible: true, markers: [{ id: 'marker', timeMs: 2000, label: 'Départ' }] } },
      items: base.items.map((entry) => entry.id === 'block-1' ? { ...entry, keyframes: entry.keyframes.map((keyframe) => keyframe.timeMs === 0 ? { ...keyframe, timeMs: 2000, referenceId: 'marker' } : keyframe) } : { ...entry, keyframes: entry.keyframes.map(({ referenceId: _referenceId, ...keyframe }) => keyframe) }),
    }
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene })
    actions = new EditorActionsFacade(actor)
    return actions
  }
  const scene = () => actor!.getSnapshot().context.scene!

  it('moves the keyframes of the layout that hang on a marker, whichever story is edited', () => {
    const facade = started()
    expect(actor!.getSnapshot().context.editedStoryId).toBe('story-1')
    facade.runCommand({ name: 'moveMarker', args: { markerId: 'marker', timeMs: 3500 } })
    expect(actor!.getSnapshot().context.failure).toBeNull()
    expect(scene().markerTracks['track']!.markers[0]!.timeMs).toBe(3500)
    expect(scene().items.find((entry) => entry.id === 'block-1')!.keyframes[0]!.timeMs).toBe(3500)
  })

  it('detaches the keyframes of the layout when a marker is removed, whichever story is edited', () => {
    const facade = started()
    facade.runCommand({ name: 'removeMarker', args: { markerId: 'marker' } })
    expect(scene().items.some((entry) => entry.keyframes.some((keyframe) => keyframe.referenceId !== undefined))).toBe(false)
    expect(scene().items.find((entry) => entry.id === 'block-1')!.keyframes[0]!.timeMs).toBe(2000)
  })

  it('refuses to hang a keyframe inside a story on a marker of the scene', () => {
    const facade = started()
    const before = scene()
    facade.runCommand({ name: 'attachReferenceToKeyframe', args: { itemId: 'early', keyframeId: 'early-in', referenceId: 'marker' } })
    expect(actor!.getSnapshot().context.failure?.message).toContain('repère de scène')
    expect(scene()).toBe(before)
  })
})
