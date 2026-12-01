import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { createEmptyEditorScene } from '../../src/app/scenes/editor-scene'
import { automaticCell } from '../../src/capsule-editor/capsule-placement'
import { childrenOf } from '../../src/scene-bounds/scene-bounds'

/** Starts the real controller and actions facade on an empty free-placement scene. */
function startEditor() {
  const controller = createActor(controllerMachine)
  controller.start()
  const actions = new EditorActionsFacade(controller)
  const scene = createEmptyEditorScene('Creation')
  actions.loadScene({ ...scene, rootCapsule: { ...scene.rootCapsule!, grid: { rows: 1, cols: 1 } } })
  return { controller, actions }
}

describe('EditorActionsFacade — item creation', () => {
  it('creates a text item in one transaction: one Undo step removes it completely', () => {
    const { controller, actions } = startEditor()
    actions.createItem({ type: 'text', geometry: { translate: { x: 20, y: 18 }, width: 60, height: 18 }, introTimeMs: 2000 })

    const { scene, selection } = controller.getSnapshot().context
    const item = scene!.items[0]!
    expect(scene!.items).toHaveLength(1)
    expect(item.type).toBe('text')
    // The item is born at the playhead with its two bounds: the intro at that time, sharing the initial
    // decor, and the outro linked, placed by the root at the end of the scene.
    expect(item.keyframes.map((keyframe) => [keyframe.timeMs, keyframe.decorId === item.initialDecorId, keyframe.autoBound]))
      .toEqual([[2000, true, undefined], [scene!.meta.durationMs, false, 'outro']])
    expect(scene!.contents[item.contentId!]?.text).toBe('Nouveau texte')
    expect(selection.itemIds).toEqual([item.id])

    actions.undo()
    expect(controller.getSnapshot().context.scene!.items).toEqual([])
    expect(actions.getHistoryState().canUndo).toBe(false)
  })

  it('creates a block without typing it', () => {
    const { controller, actions } = startEditor()
    actions.createItem({ type: 'bloc', geometry: { translate: { x: 0, y: 0 }, width: 10, height: 10 }, introTimeMs: 0 })
    const item = controller.getSnapshot().context.scene!.items[0]!
    expect(item.type).toBe('bloc')
    expect(item.contentId).toBeNull()
  })

  describe('place of a new item — above the selected one, in its capsule', () => {
    const FREE = { translate: { x: 20, y: 18 }, width: 30, height: 18 }

    /** Two root blocks `low` and `high`, and a capsule holding `one` and `two`. */
    function startWithItems() {
      const editor = startEditor()
      const { controller, actions } = editor
      actions.runTransaction([
        ...['low', 'high', 'one', 'two'].map((itemId) => ({ name: 'createItem' as const, args: { itemId, geometry: FREE, introTimeMs: 0 } })),
        { name: 'createCapsule', args: { itemId: 'cap', geometry: FREE, capsuleDef: { kind: 'grille', distribution: { mode: 'sequential' } }, introTimeMs: 0 } },
        { name: 'attachItem', args: { itemId: 'one', parentId: 'cap' } },
        { name: 'attachItem', args: { itemId: 'two', parentId: 'cap' } },
      ])
      actions.clearSelection()
      const sceneOf = () => controller.getSnapshot().context.scene!
      /** Children of one parent from the lowest to the highest; the created item is `new`. */
      const orderOf = (parentId: string | null) => childrenOf(sceneOf().items, parentId)
        .map(({ id }) => ['low', 'high', 'cap', 'one', 'two'].includes(id) ? id : 'new')
      const createText = () => actions.createItem({ type: 'text', geometry: FREE, introTimeMs: 1000 })
      const created = () => sceneOf().items.find((item) => item.id === controller.getSnapshot().context.selection.itemIds[0])!
      return { ...editor, sceneOf, orderOf, createText, created }
    }

    it('puts it just above the selected root item, at its own place and time', () => {
      const { actions, orderOf, createText, created, sceneOf } = startWithItems()
      actions.selectItem(['low'])
      createText()
      expect(orderOf(null)).toEqual(['low', 'new', 'high', 'cap'])
      expect(created().keyframes[0]).toMatchObject({ timeMs: 1000 })
      expect(sceneOf().decors[created().initialDecorId]!.offset).toMatchObject(FREE)
    })

    it('puts it just above the selected capsule, at the root, and on top without a selection', () => {
      const { actions, orderOf, createText } = startWithItems()
      actions.selectItem(['cap'])
      createText()
      expect(orderOf(null)).toEqual(['low', 'high', 'cap', 'new'])
      actions.undo()
      actions.clearSelection()
      createText()
      expect(orderOf(null)).toEqual(['low', 'high', 'cap', 'new'])
      actions.undo()
      actions.selectItem(['low', 'high'])
      createText()
      expect(orderOf(null)).toEqual(['low', 'high', 'cap', 'new'])
    })

    it('creates it in the capsule of the selected item, with the time and place of a dropped one', () => {
      const { actions, controller, orderOf, createText, created, sceneOf } = startWithItems()
      const before = sceneOf()
      actions.selectItem(['one'])
      createText()
      expect(orderOf('cap')).toEqual(['one', 'new', 'two'])
      expect(orderOf(null)).toEqual(['low', 'high', 'cap'])
      expect(created()).toMatchObject({ type: 'text', parentId: 'cap' })
      expect(created().keyframes.map(({ autoBound }) => autoBound)).toEqual(['intro', 'outro'])
      expect(automaticCell(sceneOf(), created())).toEqual({ row: 1, col: 2 })
      expect(automaticCell(sceneOf(), sceneOf().items.find(({ id }) => id === 'two')!)).toEqual({ row: 1, col: 3 })
      const decor = sceneOf().decors[created().initialDecorId]!
      expect(decor.offset).toBeUndefined()
      expect(decor.style).toMatchObject({ width: '100%', height: '100%' })

      // One Undo step removes the whole creation.
      actions.undo()
      expect(controller.getSnapshot().context.scene).toEqual(before)
    })

    it('places a traced item by the same rule', () => {
      const { actions, orderOf } = startWithItems()
      actions.selectItem(['two'])
      actions.beginItemCreation('bloc', 'transform')
      actions.commitItemCreation('traced', [{ name: 'createItem', args: { itemId: 'traced', geometry: FREE, introTimeMs: 0 } }])
      expect(orderOf('cap')).toEqual(['one', 'two', 'new'])
    })
  })
})
