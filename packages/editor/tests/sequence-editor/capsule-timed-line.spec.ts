// @vitest-environment jsdom

import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { runCommand } from '../../src/app/commands/facade'
import type { EditorScene, Item, Keyframe } from '../../src/app/commands/types'
import { isTimedByCapsule } from '../../src/scene-bounds/scene-bounds'
import { SequenceEditorController } from '../../src/sequence-editor/controller'
import { mountSequenceEditor } from '../../src/sequence-editor/mount'

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
  }
})

/** Keyframe dressed by the shared decor; a linked bound when `autoBound` is given. */
function keyframe(id: string, timeMs: number, autoBound?: Keyframe['autoBound'], channel: Keyframe['channel'] = 'pose'): Keyframe {
  return { id, timeMs, decorId: 'decor', channel, ...(autoBound === undefined ? {} : { autoBound }) }
}

/** Block with the given keyframes. */
function block(id: string, parentId: string | null, order: string, keyframes: Keyframe[]): Item {
  return { id, type: 'bloc', parentId, order, visible: true, contentId: null, initialDecorId: 'decor', keyframes }
}

/** A grid capsule with one child per case, and a root item. */
function scene(): EditorScene {
  return {
    id: 'capsule-timed-line',
    meta: { title: 'Ligne', durationMs: 5000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    decors: { decor: { id: 'decor' } },
    contents: {},
    items: [
      {
        ...block('cap', null, 'a', [keyframe('cap-in', 0), keyframe('cap-out', 5000)]),
        type: 'capsule',
        capsule: { kind: 'grille', distribution: { mode: 'stagger' } },
      },
      block('linked', 'cap', 'a', [keyframe('linked-in', 0, 'intro'), keyframe('linked-mid', 2000), keyframe('linked-out', 5000, 'outro')]),
      block('half-locked', 'cap', 'b', [keyframe('half-in', 1000), keyframe('half-out', 5000, 'outro')]),
      block('two-lanes', 'cap', 'c', [
        keyframe('lanes-in', 0, 'intro'), keyframe('lanes-decor', 1000, undefined, 'decor'),
        keyframe('lanes-decor-2', 2000, undefined, 'decor'), keyframe('lanes-out', 5000, 'outro'),
      ]),
      block('implicit', 'cap', 'd', []),
      block('root', null, 'b', [keyframe('root-in', 0), keyframe('root-out', 5000, 'outro')]),
      block('root-implicit', null, 'c', []),
    ],
    zones: {},
    markerTracks: {},
  }
}

describe('item timed by its capsule — neither bound is locked', () => {
  let controller: SequenceEditorController | undefined
  let handle: { destroy(): void } | undefined

  afterEach(() => {
    handle?.destroy()
    controller?.destroy()
    handle = controller = undefined
    document.body.replaceChildren()
  })

  /** Mounts the timeline and lists, for one item, each of its lines: its lane and its signal. */
  function linesOf(document_: EditorScene, itemId: string): Array<[string, boolean]> {
    handle?.destroy()
    controller?.destroy()
    controller = new SequenceEditorController(document_)
    const container = document.createElement('div')
    document.body.replaceChildren(container)
    handle = mountSequenceEditor(container, controller)
    return [...container.querySelectorAll(`.seq-row[data-track-id="${itemId}"] .seq-row__segment`)].map((line) => [
      line.classList.contains('seq-row__segment--decor') ? 'decor' : 'pose',
      line.classList.contains('seq-row__segment--capsule-timed'),
    ])
  }

  it('is a capsule child whose bounds are both linked or implicit, never a root item', () => {
    const document_ = scene()
    const timed = document_.items.filter((item) => isTimedByCapsule(document_, item)).map((item) => item.id)
    expect(timed).toEqual(['linked', 'two-lanes', 'implicit'])
  })

  it('signals the line of such an item, its pose line only when it has two lanes', () => {
    expect(linesOf(scene(), 'linked')).toEqual([['pose', true], ['pose', true]])
    expect(linesOf(scene(), 'two-lanes')).toEqual([['decor', false], ['pose', true]])
    expect(linesOf(scene(), 'half-locked')).toEqual([['pose', false]])
    expect(linesOf(scene(), 'root')).toEqual([['pose', false]])
    expect(linesOf(scene(), 'cap')).toEqual([['pose', false]])
  })

  it('drops the signal once a bound is locked, and shows it again for the item back in the capsule', () => {
    const locked = runCommand(scene(), { name: 'lockKeyframeBound', args: { itemId: 'linked', keyframeId: 'linked-in' } })
    expect(linesOf(locked, 'linked')).toEqual([['pose', false], ['pose', false]])

    const outside = runCommand(locked, { name: 'attachItem', args: { itemId: 'linked', parentId: null } })
    expect(linesOf(outside, 'linked')).toEqual([['pose', false], ['pose', false]])
    const back = runCommand(outside, { name: 'attachItem', args: { itemId: 'linked', parentId: 'cap' } })
    expect(linesOf(back, 'linked')).toEqual([['pose', true], ['pose', true]])
  })
})
