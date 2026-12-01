import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { createEmptyEditorScene } from '../../src/app/scenes/editor-scene'

/** The real editor with one block, born at 0 s with its linked outro, at the root. */
function editorWithBlock() {
  const controller = createActor(controllerMachine).start()
  const actions = new EditorActionsFacade(controller)
  const scene = createEmptyEditorScene('Transitions')
  actions.loadScene({ ...scene, rootCapsule: { ...scene.rootCapsule!, grid: { rows: 1, cols: 1 } } })
  actions.createItem({ type: 'bloc', geometry: { translate: { x: 10, y: 10 }, width: 30, height: 20 }, introTimeMs: 0 })
  const itemId = controller.getSnapshot().context.scene!.items[0]!.id
  const item = () => controller.getSnapshot().context.scene!.items[0]!
  return { controller, actions, itemId, item }
}

describe('EditorActionsFacade — transition of an item', () => {
  it('writes the entry on the intro keyframe, with the duration of the transition, and the exit on the outro one', () => {
    const { actions, itemId, item } = editorWithBlock()
    actions.setItemTransition(itemId, 'intro', 'fade')
    actions.setItemTransition(itemId, 'outro', 'swipe-left')
    const [intro, outro] = [item().keyframes.find((keyframe) => keyframe.autoBound !== 'outro')!, item().keyframes.find((keyframe) => keyframe.autoBound === 'outro')!]
    expect(intro.transitionIn).toEqual({ kind: 'named', name: 'fade', durationMs: 300 })
    expect(outro.transitionOut).toEqual({ kind: 'named', name: 'swipe-left', durationMs: 300 })
    expect(intro.transitionOut).toBeUndefined()
    expect(outro.transitionIn).toBeUndefined()
  })

  it('gives a cut no duration, and gives the choice back to the capsule with null', () => {
    const { actions, itemId, item } = editorWithBlock()
    actions.setItemTransition(itemId, 'intro', 'cut')
    expect(item().keyframes[0]!.transitionIn).toEqual({ kind: 'named', name: 'cut', durationMs: 0 })
    actions.setItemTransition(itemId, 'intro', null)
    expect(item().keyframes[0]!.transitionIn).toBeUndefined()
  })

  it('is one Undo step', () => {
    const { actions, controller, itemId } = editorWithBlock()
    const before = controller.getSnapshot().context.scene
    actions.setItemTransition(itemId, 'intro', 'zoom')
    actions.undo()
    expect(controller.getSnapshot().context.scene).toEqual(before)
  })

  it('changes what the item plays on entry in the scene the builder compiles', () => {
    const { actions, controller, itemId } = editorWithBlock()
    const entryTweens = () => {
      const result = buildSceneDocV2(controller.getSnapshot().context.scene!)
      if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
      const perso = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((candidate) => candidate.id === itemId)!
      const intro = Object.entries(perso.actions as Record<string, { style?: Record<string, unknown> }>).find(([name]) => /intro/.test(name))
      return Object.keys(intro?.[1].style ?? {}).sort()
    }
    actions.setItemTransition(itemId, 'intro', 'fade')
    expect(entryTweens()).toEqual(['opacity'])
    actions.setItemTransition(itemId, 'intro', 'swipe-left')
    expect(entryTweens()).toEqual(['opacity', 'x'])
    actions.setItemTransition(itemId, 'intro', 'cut')
    expect(entryTweens()).toEqual([])
  })

  it('does nothing for an item without the bound keyframe', () => {
    const { actions, controller } = editorWithBlock()
    const before = controller.getSnapshot().context.scene
    actions.setItemTransition('missing', 'intro', 'fade')
    expect(controller.getSnapshot().context.scene).toBe(before)
  })
})
