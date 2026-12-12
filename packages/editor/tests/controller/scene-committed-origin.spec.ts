import { afterEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import type { EditorScene } from '../../src/app/commands/types'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'

/** Two blocks on a root: enough to select one, then the other, and to rename one. */
function originScene(): EditorScene {
  const base = { parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'decor', keyframes: [] }
  return {
    id: 'origin',
    meta: { title: 'Origine', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 's', capsuleOrder: 'forward' },
    items: [{ ...base, id: 'first', type: 'bloc' }, { ...base, id: 'second', order: 'b', type: 'bloc' }],
    contents: {},
    decors: { decor: { id: 'decor' } },
    zones: {},
    markerTracks: {},
    rootCapsule: { kind: 'card', distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 }, grid: { rows: 1, cols: 1 } },
  }
}

describe('what a `sceneCommitted` says changed since the previous one', () => {
  let controller: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  let actions: EditorActionsFacade | undefined
  afterEach(() => { actions?.destroy(); controller?.stop(); controller = actions = undefined })

  /** The controller with its scene loaded, and the origin flags of every `sceneCommitted` it emits afterwards. */
  function started() {
    controller = createActor(controllerMachine).start()
    actions = new EditorActionsFacade(controller)
    actions.loadScene(originScene())
    const origins: Array<{ sceneChanged: boolean; selectionChanged: boolean }> = []
    controller.on('sceneCommitted', ({ sceneChanged, selectionChanged }) => origins.push({ sceneChanged, selectionChanged }))
    return { facade: actions, origins }
  }

  it('says the selection changed when another item is selected, the document being the same', () => {
    const { facade, origins } = started()
    facade.selectItem(['first'])
    expect(origins).toEqual([{ sceneChanged: false, selectionChanged: true }])
  })

  it('says nothing changed when the same selection is made again', () => {
    const { facade, origins } = started()
    facade.selectItem(['first'])
    facade.selectItem(['first'])
    expect(origins[1]).toEqual({ sceneChanged: false, selectionChanged: false })
  })

  it('says the document changed when a command edits it, the selection being the same', () => {
    const { facade, origins } = started()
    facade.selectItem(['first'])
    facade.setItemLabel({ itemId: 'first', label: 'Titre' })
    expect(origins[1]).toEqual({ sceneChanged: true, selectionChanged: false })
  })

  it('compares with the document loaded, not only with the previous commit', () => {
    const { facade, origins } = started()
    facade.clearSelection()
    expect(origins).toEqual([{ sceneChanged: false, selectionChanged: false }])
  })

  it('tells a keyframe selection from an item selection', () => {
    const { facade, origins } = started()
    facade.selectItem(['first'])
    facade.selectItem(['first'], 'keyframe-1')
    expect(origins[1]).toEqual({ sceneChanged: false, selectionChanged: true })
  })
})
