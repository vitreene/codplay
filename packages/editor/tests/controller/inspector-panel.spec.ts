import { afterEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import type { EditorScene, Item } from '../../src/app/commands/types'
import { shownInspectorPanel } from '../../src/app/controller/inspector-panel'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'

/** A block and two capsules, on a root with a grid. */
function panelScene(): EditorScene {
  const base = { parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'decor', keyframes: [] }
  const capsule = (id: string, order: string): Item => ({
    ...base, id, order, type: 'capsule', capsule: { kind: 'grille', distribution: { mode: 'sequential' } },
  })
  return {
    id: 'panels',
    meta: { title: 'Panneaux', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 's', capsuleOrder: 'forward' },
    items: [{ ...base, id: 'block', type: 'bloc' }, capsule('capsule-1', 'b'), capsule('capsule-2', 'c')],
    contents: {},
    decors: { decor: { id: 'decor' } },
    zones: {},
    markerTracks: {},
    rootCapsule: { kind: 'card', distribution: { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 }, grid: { rows: 1, cols: 1 } },
  }
}

describe('the panel of the inspector, a state of the controller', () => {
  let controller: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  let actions: EditorActionsFacade | undefined
  afterEach(() => { actions?.destroy(); controller?.stop(); controller = actions = undefined })

  function started() {
    controller = createActor(controllerMachine).start()
    actions = new EditorActionsFacade(controller)
    actions.loadScene(panelScene())
    return actions
  }
  const shown = () => shownInspectorPanel(controller!.getSnapshot().context.inspector)
  const target = () => controller!.getSnapshot().context.inspector.target

  it('shows the settings of the scene when nothing is selected, and the palette for a block', () => {
    const facade = started()
    expect([target(), shown()]).toEqual(['root', 'capsule'])
    facade.selectItem(['block'])
    expect([target(), shown()]).toEqual([null, 'decor'])
  })

  it('opens the settings of a capsule when it is selected', () => {
    const facade = started()
    facade.selectItem(['capsule-1'])
    expect([target(), shown()]).toEqual(['capsule-1', 'capsule'])
  })

  it('keeps the panel the author chose while the target stays, and brings the default one back for a new target', () => {
    const facade = started()
    facade.selectItem(['capsule-1'])
    facade.setInspectorPanel('decor')
    expect(shown()).toBe('decor')
    facade.selectItem(['capsule-1'])
    expect(shown()).toBe('decor')

    facade.selectItem(['capsule-2'])
    expect([target(), shown()]).toEqual(['capsule-2', 'capsule'])
  })

  it('has no panel to choose for a selection without scene settings: the palette shows', () => {
    const facade = started()
    facade.selectItem(['block'])
    facade.setInspectorPanel('capsule')
    expect(shown()).toBe('decor')
  })

  it('follows a change of scene', () => {
    const facade = started()
    facade.selectItem(['capsule-1'])
    facade.setInspectorPanel('decor')
    facade.loadScene({ ...panelScene(), id: 'other' })
    expect([target(), shown()]).toEqual(['root', 'capsule'])
  })
})
