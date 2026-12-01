import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { creationDisabledReason } from '../../src/app/commands/item-creation/creation-availability'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { createEmptyEditorScene } from '../../src/app/scenes/editor-scene'

describe('availability of item creation', () => {
  it('allows creating on a loaded scene, and says why it is not otherwise', () => {
    const controller = createActor(controllerMachine).start()
    const actions = new EditorActionsFacade(controller)
    expect(creationDisabledReason(controller.getSnapshot())).toBe('Charger une scène pour créer')

    actions.loadScene(createEmptyEditorScene('Availability'))
    expect(creationDisabledReason(controller.getSnapshot())).toBeNull()

    actions.beginItemCreation('bloc', 'fine-grid')
    expect(creationDisabledReason(controller.getSnapshot())).toBe('Terminer ou annuler la création en cours')
    actions.cancelCreation()
    expect(creationDisabledReason(controller.getSnapshot())).toBeNull()

    actions.loadScene({ ...createEmptyEditorScene('Unknown grid'), rootCapsule: { kind: 'card', distribution: { mode: 'sequential' }, grid: { rows: 3, cols: 5 } } })
    expect(creationDisabledReason(controller.getSnapshot())).toBe('Définir la grille racine pour créer')
    actions.destroy()
    controller.stop()
  })
})
