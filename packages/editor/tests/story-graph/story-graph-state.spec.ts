import { afterEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { creationDisabledReason } from '../../src/app/commands/item-creation/creation-availability'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { emptyRootScene } from '../story-model/new-scene-fixture'
import { storyScene } from '../story-model/story-scene-fixture'

describe('the graph of the stories, a state of the controller machine', () => {
  let controller: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  let actions: EditorActionsFacade | undefined
  afterEach(() => { actions?.destroy(); controller?.stop(); controller = actions = undefined })

  function started() {
    controller = createActor(controllerMachine).start()
    actions = new EditorActionsFacade(controller)
    actions.loadScene(storyScene())
    return actions
  }
  const state = () => controller!.getSnapshot()

  it('opens from idle and gives the scene back, as a state of its own beside idle, creating and playing', () => {
    const facade = started()
    expect(state().matches('idle')).toBe(true)
    facade.showStoryGraph(true)
    expect(state().matches('graph')).toBe(true)
    facade.showStoryGraph(false)
    expect(state().matches('idle')).toBe(true)
  })

  it('does not open while the author plays, traces an item or makes a gesture: only idle opens it', () => {
    const facade = started()
    controller!.send({ type: 'TELCO_ACTION_REQUEST' })
    facade.showStoryGraph(true)
    expect(state().matches('playing')).toBe(true)

    controller!.send({ type: 'SCENE_LOADED', scene: storyScene() })
    facade.beginItemCreation('bloc', 'fine-grid')
    facade.showStoryGraph(true)
    expect(state().matches('creating')).toBe(true)

    controller!.send({ type: 'CREATE_CANCEL' })
    controller!.send({ type: 'AUTHOR_GESTURE_START', hold: null })
    facade.showStoryGraph(true)
    expect(state().matches('editing')).toBe(true)
  })

  it('leaves the graph when the author plays, which needs the scene', () => {
    const facade = started()
    facade.showStoryGraph(true)
    controller!.send({ type: 'TELCO_ACTION_REQUEST' })
    expect(state().matches('playing')).toBe(true)
  })

  it('has no transition for a creation or an editing gesture: nothing writes to a scene that is not shown', () => {
    const facade = started()
    facade.loadScene(emptyRootScene('Racine à grille'))
    facade.showStoryGraph(true)
    facade.beginItemCreation('bloc', 'fine-grid')
    expect(state().matches('graph')).toBe(true)
    controller!.send({ type: 'AUTHOR_GESTURE_START', hold: null })
    expect(state().matches('graph')).toBe(true)
    expect(creationDisabledReason(state())).toBe('Fermer le graphe pour créer')
  })

  it('gives the scene back when a scene is loaded, the same one or another', () => {
    const facade = started()
    facade.showStoryGraph(true)
    controller!.send({ type: 'SCENE_LOADED', scene: storyScene() })
    expect(state().matches('idle')).toBe(true)
    facade.showStoryGraph(true)
    facade.loadScene(emptyRootScene('Autre'))
    expect(state().matches('idle')).toBe(true)
  })

  it('keeps the graph from changing the document or the edited story', () => {
    const facade = started()
    const before = state().context
    facade.showStoryGraph(true)
    const after = state().context
    expect(after.scene).toBe(before.scene)
    expect(after.editedStoryId).toBe(before.editedStoryId)
  })
})
