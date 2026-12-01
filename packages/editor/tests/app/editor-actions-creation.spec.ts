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

  it.each([
    { type: 'image' as const, source: '/api/media/media-1.png' },
    { type: 'video' as const, source: '/api/media/media-2.mp4' },
  ])('creates a $type item that shows its media, in one Undo step', ({ type, source }) => {
    const { controller, actions } = startEditor()
    const media = { id: source.slice(11, -4), url: source }
    actions.createItem({ type, media, geometry: { translate: { x: 5, y: 6 }, width: 40, height: 22.5 }, introTimeMs: 1000 })

    const { scene, selection } = controller.getSnapshot().context
    const item = scene!.items[0]!
    expect(item).toMatchObject({ type, parentId: null })
    expect(scene!.contents[item.contentId!]).toEqual({ id: item.contentId, type, source, mediaId: media.id })
    expect(scene!.decors[item.initialDecorId]!.offset).toMatchObject({ translate: { x: 5, y: 6 }, width: 40, height: 22.5 })
    expect(selection.itemIds).toEqual([item.id])

    actions.undo()
    expect(controller.getSnapshot().context.scene!.items).toEqual([])
    expect(controller.getSnapshot().context.scene!.contents).toEqual({})
  })

  it('traces the root zone of a media with the item, in the same Undo step', () => {
    const controller = createActor(controllerMachine).start()
    const actions = new EditorActionsFacade(controller)
    actions.loadScene(createEmptyEditorScene('Fine grid'))
    const area = { row: 10, col: 20, rowSpan: 30, colSpan: 40 }
    actions.createItem({ type: 'image', media: { id: 'm', url: '/api/media/m.png' }, geometry: {}, area, introTimeMs: 0 })

    const scene = controller.getSnapshot().context.scene!
    const item = scene.items[0]!
    const zone = Object.values(scene.zones)[0]!
    expect(zone).toMatchObject({ capsuleId: null, surfaces: { landscape: area } })
    expect(scene.decors[item.initialDecorId]!.zoneId).toBe(zone.id)

    actions.undo()
    expect(controller.getSnapshot().context.scene).toMatchObject({ items: [], zones: {} })
  })

  it('creates a block without typing it', () => {
    const { controller, actions } = startEditor()
    actions.createItem({ type: 'bloc', geometry: { translate: { x: 0, y: 0 }, width: 10, height: 10 }, introTimeMs: 0 })
    const item = controller.getSnapshot().context.scene!.items[0]!
    expect(item.type).toBe('bloc')
    expect(item.contentId).toBeNull()
  })

  describe('place of a new item — in the selected capsule, or above the selected item', () => {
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

    it('puts it on top, at the root, without a single selected item', () => {
      const { actions, orderOf, createText } = startWithItems()
      createText()
      expect(orderOf(null)).toEqual(['low', 'high', 'cap', 'new'])
      actions.undo()
      actions.selectItem(['low', 'high'])
      createText()
      expect(orderOf(null)).toEqual(['low', 'high', 'cap', 'new'])
    })

    it('creates it in the selected capsule, above its children, with the time and place of a dropped one', () => {
      const { actions, controller, orderOf, createText, created, sceneOf } = startWithItems()
      const before = sceneOf()
      actions.selectItem(['cap'])
      createText()
      expect(orderOf('cap')).toEqual(['one', 'two', 'new'])
      expect(orderOf(null)).toEqual(['low', 'high', 'cap'])
      expect(created().keyframes.map(({ autoBound }) => autoBound)).toEqual(['intro', 'outro'])
      expect(automaticCell(sceneOf(), created())).toEqual({ row: 1, col: 3 })
      expect(sceneOf().decors[created().initialDecorId]!.offset).toBeUndefined()

      // One Undo step removes the whole creation.
      actions.undo()
      expect(controller.getSnapshot().context.scene).toEqual(before)
    })

    it('fills an empty selected capsule: the first item enters it, the next one goes above the first', () => {
      const { actions, orderOf, createText, created } = startWithItems()
      actions.runTransaction(['one', 'two'].map((itemId) => ({ name: 'deleteItem' as const, args: { itemId } })))
      actions.selectItem(['cap'])
      createText()
      const first = created().id
      createText()
      expect(created()).toMatchObject({ parentId: 'cap' })
      expect(created().id).not.toBe(first)
      expect(orderOf('cap')).toEqual(['new', 'new'])
      expect(orderOf(null)).toEqual(['low', 'high', 'cap'])
    })

    it('creates it in a selected capsule that is itself in a capsule', () => {
      const { actions, orderOf, createText } = startWithItems()
      actions.runTransaction([
        { name: 'createCapsule', args: { itemId: 'inner', geometry: FREE, capsuleDef: { kind: 'card', distribution: { mode: 'sequential' } }, introTimeMs: 0 } },
        { name: 'attachItem', args: { itemId: 'inner', parentId: 'cap' } },
      ])
      actions.selectItem(['inner'])
      createText()
      expect(orderOf('inner')).toEqual(['new'])
      expect(orderOf('cap')).toEqual(['one', 'two', 'new']) // `inner`, named `new` by `orderOf`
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

      actions.undo()
      actions.selectItem(['cap'])
      actions.beginItemCreation('bloc', 'transform')
      actions.commitItemCreation('traced', [{ name: 'createItem', args: { itemId: 'traced', geometry: FREE, introTimeMs: 0 } }])
      expect(orderOf('cap')).toEqual(['one', 'two', 'new'])
    })
  })
})
