/** @vitest-environment jsdom */

import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { createSequenceEditorBridge } from '../../src/app/bridges/sequence-editor-bridge'
import { EditorCoordinationBridge } from '../../src/app/bridges/editor-coordination-bridge'
import { EditorPlayerCommandFacade } from '../../src/app/commands/editor-player-command-facade'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { storyScene } from './story-scene-fixture'

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
  }
})

describe('timeline of a document with stories, through the real controller and bridge', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  let coordination: EditorCoordinationBridge | undefined
  let bridge: { destroy(): void } | undefined

  afterEach(() => {
    bridge?.destroy()
    coordination?.destroy()
    actor?.stop()
    document.body.replaceChildren()
    bridge = coordination = actor = undefined
  })

  /** The real controller, timeline and actions facade on the fixture document. */
  function mount() {
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: storyScene() })
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    const root = document.createElement('div')
    document.body.append(root)
    const actions = new EditorActionsFacade(actor)
    bridge = createSequenceEditorBridge(root, actor, coordination, actions)
    return { root, actions }
  }
  /** The tracks the timeline shows, in order. */
  const tracks = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('.seq-row[data-track-id]')].map((row) => row.dataset.trackId)

  it('shows only the items of the edited story', () => {
    const { root } = mount()
    expect(new Set(tracks(root))).toEqual(new Set(['text-1', 'block-2']))
  })

  it('shows another story when it is edited, and the layout\'s blocks for the layout', () => {
    const { root } = mount()
    actor!.send({ type: 'EDITED_STORY_SET', storyId: 'story-2' })
    expect(new Set(tracks(root))).toEqual(new Set(['text-2', 'empty-block']))
    actor!.send({ type: 'EDITED_STORY_SET', storyId: 'scene-layout' })
    expect(tracks(root)).toEqual(['block-1'])
  })

  it('shows a new item created through the facade in the edited story, and none in the others', () => {
    const { root, actions } = mount()
    actions.createItem({ type: 'bloc', geometry: { width: 10, height: 10 } })
    const created = actor!.getSnapshot().context.scene!.items.filter((item) => !storyScene().items.some((known) => known.id === item.id))
    expect(created).toHaveLength(1)
    expect(created[0]).toMatchObject({ parentId: null, storyId: 'story-1' })
    expect(tracks(root)).toContain(created[0]!.id)

    actor!.send({ type: 'EDITED_STORY_SET', storyId: 'story-2' })
    expect(tracks(root)).not.toContain(created[0]!.id)
  })
})
