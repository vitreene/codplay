/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import type { CapsuleDef, CapsuleKind, EditorScene } from '../../src/app/commands/types'
import { EDITOR_CAPSULE_KINDS } from '../../src/capsule-editor/capsule-kinds'
import { capsuleTimingRules } from '../../src/capsule-editor/capsule-timing-rules'
import { mountCapsuleDefinitionEditor } from '../../src/capsule-editor/mount'
import { createEmptyEditorScene } from '../../src/app/scenes/editor-scene'
import { resolveSceneBounds } from '../../src/scene-bounds/scene-bounds'

/** Mounts the Capsule tab on a controller holding one capsule from 0 to 5 s and two linked blocks. */
function mountTab(capsule: CapsuleDef) {
  const actor = createActor(controllerMachine).start()
  actor.send({ type: 'SCENE_LOADED', scene: createEmptyEditorScene('Temps') })
  const run = (commands: Parameters<typeof actor.send>[0] & { type: 'RUN_TRANSACTION' }) => actor.send(commands)
  run({ type: 'RUN_TRANSACTION', commands: [
    { name: 'createCapsule', args: { itemId: 'cap', geometry: { translate: { x: 0, y: 0 }, width: 60, height: 40 }, capsuleDef: capsule, introTimeMs: 0 } },
    ...['a', 'b'].flatMap((itemId) => [
      { name: 'createItem' as const, args: { itemId, geometry: {}, introTimeMs: 0 } },
      { name: 'attachItem' as const, args: { itemId, parentId: 'cap' } },
    ]),
  ] })
  const sceneOf = (): EditorScene => actor.getSnapshot().context.scene!
  const capsuleOf = () => sceneOf().items.find((item) => item.id === 'cap')!.capsule!
  const host = document.createElement('div')
  document.body.append(host)
  const editor = mountCapsuleDefinitionEditor(host, () => ({ itemId: 'cap', capsule: capsuleOf() }), (itemId, patch) => {
    actor.send({ type: 'RUN_COMMAND', command: { name: 'setCapsuleDef', args: { itemId, patch } } })
    editor.render()
  }, (itemId) => actor.send({ type: 'RUN_COMMAND', command: { name: 'placeChildrenAutomatically', args: { itemId } } }))
  /** Changes one labelled control as the author does. */
  const change = (label: string, value: string) => {
    const control = host.querySelector<HTMLInputElement | HTMLSelectElement>(`[aria-label="${label}"]`)!
    control.value = value
    control.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const labels = () => [...host.querySelectorAll('[aria-label]')].map((control) => control.getAttribute('aria-label'))
  const boundsOf = (id: string) => {
    const node = resolveSceneBounds(sceneOf()).nodes.get(id)!
    return [node.intro.timeMs, node.outro.timeMs]
  }
  return { host, change, labels, capsuleOf, sceneOf, boundsOf, run }
}

const SEQUENTIAL: CapsuleDef = { kind: 'grille', distribution: { mode: 'sequential' } }

afterEach(() => { document.body.replaceChildren() })

describe('time rules of each capsule kind — read from Capsule Automation', () => {
  it('offers the stagger to every kind but the single-cell carousel, and an exit only where one is generated', () => {
    const rules = Object.fromEntries(EDITOR_CAPSULE_KINDS.map((kind: CapsuleKind) => {
      const { modes, defaultTransitionIn, defaultTransitionOut } = capsuleTimingRules(kind)
      return [kind, [modes.join('+'), defaultTransitionIn, defaultTransitionOut]]
    }))
    expect(rules).toEqual({
      carousel: ['sequential', 'fade', 'fade'],
      grille: ['sequential+stagger', 'fade', 'fade'],
      card: ['sequential+stagger', 'fade', 'fade'],
      rangee: ['sequential+stagger', 'fade', null],
      colonne: ['sequential+stagger', 'fade', null],
      liste: ['sequential+stagger', 'fade', null],
    })
  })
})

describe('Capsule tab — how its content is shown over time', () => {
  it('divides the time equally, then by a fixed duration, and back', () => {
    const { host, change, labels, capsuleOf, boundsOf } = mountTab(SEQUENTIAL)
    expect([boundsOf('a'), boundsOf('b')]).toEqual([[0, 2500], [2500, 5000]])
    expect(labels()).not.toContain('Durée de chaque élément (ms)')
    expect(labels()).not.toContain('Décalage d’entrée (ms)')

    change('Durée des éléments', 'fixed')
    expect(capsuleOf().distribution).toEqual({ mode: 'sequential', childDurationMs: 2000 })
    const duration = host.querySelector<HTMLInputElement>('[aria-label="Durée de chaque élément (ms)"]')!
    // Arrow steps are counted from the minimum: 2000 must be one of them.
    expect((Number(duration.value) - Number(duration.min)) % Number(duration.step)).toBe(0)
    change('Durée de chaque élément (ms)', '1500')
    expect([boundsOf('a'), boundsOf('b')]).toEqual([[0, 1500], [1500, 3000]])

    change('Durée des éléments', 'automatic')
    expect(capsuleOf().distribution).toEqual({ mode: 'sequential' })
    expect([boundsOf('a'), boundsOf('b')]).toEqual([[0, 2500], [2500, 5000]])
  })

  it('staggers the entries and the exits separately', () => {
    const { change, labels, boundsOf } = mountTab(SEQUENTIAL)
    change('Répartition', 'stagger')
    expect(labels()).not.toContain('Durée des éléments')
    expect([boundsOf('a'), boundsOf('b')]).toEqual([[0, 5000], [0, 5000]])
    change('Décalage d’entrée (ms)', '500')
    change('Décalage de sortie (ms)', '400')
    expect([boundsOf('a'), boundsOf('b')]).toEqual([[0, 4600], [500, 5000]])
  })

  it('shows its children one after the other once it becomes a carousel', () => {
    const { host, change, capsuleOf } = mountTab({ kind: 'grille', distribution: { mode: 'stagger', staggerInMs: 500, staggerOutMs: 0 } })
    change('Type de capsule', 'carousel')
    expect(capsuleOf()).toMatchObject({ kind: 'carousel', distribution: { mode: 'sequential' } })
    expect([...host.querySelector<HTMLSelectElement>('[aria-label="Répartition"]')!.options].map((option) => option.value)).toEqual(['sequential'])
  })

  it('sets the default transitions of the children, compiles them, then returns to the kind default', () => {
    const { change, labels, capsuleOf, sceneOf } = mountTab(SEQUENTIAL)
    change('Transition d’entrée', 'zoom')
    change('Transition de sortie', 'swipe-left')
    const build = buildSceneDocV2(sceneOf())
    if (!build.ok) throw new Error(JSON.stringify(build.diagnostics))
    const child = build.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'b')!
    expect(JSON.stringify(child.actions)).toContain('"scale"')

    change('Transition d’entrée', '')
    expect(Object.hasOwn(capsuleOf(), 'defaultTransitionIn')).toBe(false)
    change('Type de capsule', 'rangee')
    expect(labels()).toContain('Transition d’entrée')
    expect(labels()).not.toContain('Transition de sortie')
  })

  it('places the children automatically again, for the kinds that place them in several cells', () => {
    const { host, change, sceneOf, run } = mountTab(SEQUENTIAL)
    const button = () => [...host.querySelectorAll('button')].find((candidate) => candidate.textContent === 'Replacer automatiquement')
    const decorId = sceneOf().items.find((item) => item.id === 'a')!.initialDecorId
    change('Type de capsule', 'rangee')
    expect(button()).toBeDefined()
    change('Type de capsule', 'card')
    expect(button()).toBeUndefined()
    change('Type de capsule', 'grille')
    run({ type: 'RUN_TRANSACTION', commands: [{ name: 'setDecor', args: { decorId, patch: { cell: { row: 2, col: 2 } } } }] })
    expect(sceneOf().decors[decorId]!.cell).toEqual({ row: 2, col: 2 })
    button()!.click()
    expect(Object.hasOwn(sceneOf().decors[decorId]!, 'cell')).toBe(false)
  })

  it('ignores a negative stagger and a duration that is not positive', () => {
    const fixed = mountTab({ kind: 'grille', distribution: { mode: 'sequential', childDurationMs: 2000 } })
    fixed.change('Durée de chaque élément (ms)', '0')
    expect(fixed.capsuleOf().distribution.childDurationMs).toBe(2000)
    document.body.replaceChildren()
    const staggered = mountTab({ kind: 'grille', distribution: { mode: 'stagger', staggerInMs: 300, staggerOutMs: 0 } })
    staggered.change('Décalage d’entrée (ms)', '-100')
    expect(staggered.capsuleOf().distribution.staggerInMs).toBe(300)
  })
})
