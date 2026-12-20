/** @vitest-environment jsdom */

import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { controllerMachine } from '../src/app/controller/controller-machine'
import { EditorCoordinationBridge } from '../src/app/bridges/editor-coordination-bridge'
import { createScenePlayerBridge } from '../src/app/bridges/scene-player-bridge'
import { createSequenceEditorBridge } from '../src/app/bridges/sequence-editor-bridge'
import { EditorActionsFacade } from '../src/app/facades/editor-actions-facade'
import { createDecorEditorBridge } from '../src/app/bridges/decor-editor-bridge'
import { EditorPlayerCommandFacade } from '../src/app/commands/editor-player-command-facade'
import type { EditorPlayerCommand } from '../src/app/commands/editor-player-command-facade'
import { setRootPlacementMode } from '../src/app/commands/root-placement-commands'
import { emptyCatalogue } from './app/media/empty-catalogue-fixture'

/** Creates the V2 position scene used by the real bridge integration. */
function scene() {
  return {
    id: 'position-repro',
    meta: { title: 'position', durationMs: 5000, durationSource: 'arbitrary' as const, timeUnit: 'ms' as const, capsuleOrder: 'forward' as const },
    items: [{ id: 'item', type: 'text' as const, parentId: null, order: 'a', visible: true, contentId: 'content', initialDecorId: 'first', keyframes: [{ id: 'a', timeMs: 0, decorId: 'first' }, { id: 'b', timeMs: 5000, decorId: 'second', transitionIn: { kind: 'interpolated', durationMs: 5000, easing: 'linear' } }] }],
    contents: { content: { id: 'content', type: 'text' as const, text: 'item' } },
    decors: {
      first: { id: 'first', offset: { translate: { x: 10, y: 10 }, width: 20, height: 20 }, style: { 'background-color': '#ff0000' } },
      second: { id: 'second', offset: { translate: { x: 50, y: 50 }, width: 20, height: 20 }, style: { 'background-color': '#0000ff' } },
    },
    zones: {}, markerTracks: {},
  }
}

/** Creates a multi-keyframe position chain whose projected ghosts can be compared across replay. */
function motionChainScene() {
  const keyframes = [0, 1_000, 2_000, 3_000, 4_000].map((timeMs, index) => ({
    id: `chain-kf-${index}`,
    timeMs,
    decorId: `chain-decor-${index}`,
  }))
  const decors = Object.fromEntries(keyframes.map((keyframe, index) => [keyframe.decorId, {
    id: keyframe.decorId,
    offset: { translate: { x: 10 + index * 8, y: 10 + index * 6 }, width: 20, height: 20 },
  }]))
  return {
    ...scene(),
    id: 'motion-chain-replay',
    items: [{
      ...scene().items[0]!,
      initialDecorId: 'chain-decor-0',
      keyframes,
    }],
    decors,
  }
}

/** Two-keyframe path scene used to verify the exact terminal pose after natural playback. */
function pathPlaybackScene() {
  const base = scene()
  return {
    ...base,
    id: 'path-playback-end',
    items: base.items.map((item) => ({ ...item, rotationMode: 'tangent' as const })),
    decors: {
      ...base.decors,
      second: {
        ...base.decors.second!,
        path: 'M 0 0 A 0.65 0.65 0 0 1 1 0',
      },
    },
  }
}

/** Same-parent scene with a style property authored only on the middle keyframe. */
function destinationOnlyStyleScene() {
  const base = scene()
  return {
    ...base,
    decors: {
      ...base.decors,
      middle: { id: 'middle', style: { color: '#ff0000' } },
    },
    items: base.items.map((item) => ({
      ...item,
      keyframes: [
        item.keyframes[0]!,
        { id: 'middle', timeMs: 2_500, decorId: 'middle', transitionIn: { kind: 'interpolated', durationMs: 2_500, easing: 'linear' } },
        { ...item.keyframes[1]!, transitionIn: { kind: 'interpolated', durationMs: 2_500, easing: 'linear' } },
      ],
    })),
  }
}

/** Adds a radius only at KF2 while an app class supplies its native initial default. */
function destinationOnlyRadiusScene() {
  const base = scene()
  return {
    ...base,
    id: 'destination-only-radius',
    decors: {
      ...base.decors,
      first: { ...base.decors.first!, classes: 'editor-radius-default' },
      second: { ...base.decors.second!, style: { ...base.decors.second!.style, 'border-radius': '8cqw' } },
    },
  }
}

/** Two-lane scene emitted by the editor's Test position + couleur demo. */
function positionColorScene() {
  return {
    id: 'position-color-repro',
    meta: { title: 'position + couleur', durationMs: 5000, durationSource: 'arbitrary' as const, timeUnit: 's' as const, capsuleOrder: 'forward' as const },
    items: [
      { id: 'item-a', type: 'text' as const, parentId: null, order: 'a', visible: true, contentId: 'content-a', initialDecorId: 'a-first', keyframes: [{ id: 'a-first-kf', timeMs: 0, decorId: 'a-first' }, { id: 'a-last-kf', timeMs: 5000, decorId: 'a-last' }] },
      { id: 'item-b', type: 'text' as const, parentId: null, order: 'b', visible: true, contentId: 'content-b', initialDecorId: 'b-first', keyframes: [{ id: 'b-first-kf', timeMs: 0, decorId: 'b-first' }, { id: 'b-last-kf', timeMs: 5000, decorId: 'b-last' }] },
    ],
    contents: {
      'content-a': { id: 'content-a', type: 'text' as const, text: 'Item A' },
      'content-b': { id: 'content-b', type: 'text' as const, text: 'Item B' },
    },
    decors: {
      'a-first': { id: 'a-first', offset: { translate: { x: 8, y: 15 }, width: 18, height: 18, rotate: 0 }, style: { 'background-color': 'oklch(0.6 0.24 25)' } },
      'a-last': { id: 'a-last', offset: { translate: { x: 8, y: 50 }, width: 18, height: 18, rotate: 15 }, style: { 'background-color': 'oklch(0.6 0.24 260)' } },
      'b-first': { id: 'b-first', offset: { translate: { x: 54, y: 15 }, width: 18, height: 18, rotate: 0 }, style: { 'background-color': 'oklch(0.6 0.24 145)' } },
      'b-last': { id: 'b-last', offset: { translate: { x: 54, y: 50 }, width: 18, height: 18, rotate: -15 }, style: { 'background-color': 'oklch(0.7 0.2 80)' } },
    },
    zones: {}, markerTracks: {},
  }
}

/** Empty document used to reproduce the menu's create-item transaction sequence. */
function emptyDemoScene() {
  return {
    id: 'demo-scene',
    meta: { title: 'demo', durationMs: 5_000, durationSource: 'arbitrary' as const, timeUnit: 's' as const, capsuleOrder: 'forward' as const },
    items: [], contents: {}, decors: {}, zones: {}, markerTracks: {},
  }
}

/** Lets the asynchronous V2 bridge finish one staged bind and its seek handoff. */
const waitTurns = async (count = 8): Promise<void> => {
  for (let i = 0; i < count; i += 1) await Promise.resolve()
}

/** Builds a pointer event with the capture fields used by the Selection Frame gesture. */
function pointerEvent(type: string, clientX: number, clientY: number): Event {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY })
  Object.defineProperty(event, 'pointerId', { value: 1 })
  Object.defineProperty(event, 'buttons', { value: type === 'pointerup' ? 0 : 1 })
  return event
}

beforeAll(() => {
  if (typeof HTMLElement.prototype.setPointerCapture !== 'function') {
    HTMLElement.prototype.setPointerCapture = function (): void {}
    HTMLElement.prototype.hasPointerCapture = function (): boolean { return false }
    HTMLElement.prototype.releasePointerCapture = function (): void {}
  }
})

describe('V2 editor position seek integration', () => {
  let actor: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  let coordination: EditorCoordinationBridge | undefined
  let sceneBridge: ReturnType<typeof createScenePlayerBridge> | undefined
  let sequenceBridge: ReturnType<typeof createSequenceEditorBridge> | undefined
  let decorBridge: ReturnType<typeof createDecorEditorBridge> | undefined
  let root: HTMLElement | undefined
  let now = 0
  let nextFrameId = 1
  const frames = new Map<number, () => void>()

  afterEach(() => {
    sceneBridge?.destroy()
    sequenceBridge?.destroy()
    decorBridge?.destroy()
    coordination?.destroy()
    actor?.stop()
    sceneBridge = undefined
    sequenceBridge = undefined
    decorBridge = undefined
    coordination = undefined
    actor = undefined
    root = undefined
    frames.clear()
    document.head.querySelectorAll('[data-style-default-test]').forEach((element) => element.remove())
  })

  it('keeps the scene frame at 16:9 while root placement switches between free and grid', async () => {
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: setRootPlacementMode(scene(), { mode: 'fine-grid' }) })
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    root = document.createElement('div')
    Object.defineProperty(root, 'getBoundingClientRect', {
      value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }),
    })
    document.body.append(root)
    sceneBridge = createScenePlayerBridge(root, actor, coordination)
    await waitTurns(32)

    expect(root.style.aspectRatio).toBe('16 / 9')

    actor.send({ type: 'SCENE_LOADED', scene: setRootPlacementMode(scene(), { mode: 'transform' }) })
    await waitTurns(32)

    expect(actor.getSnapshot().context.scene?.rootCapsule?.grid).toEqual({ rows: 1, cols: 1 })
    expect(root.style.aspectRatio).toBe('16 / 9')
  })

  it('closes the previous document before building its replacement and discards its pending rebuild', async () => {
    actor = createActor(controllerMachine).start()
    actor.send({ type: 'SCENE_LOADED', scene: scene() })
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    root = document.createElement('div')
    document.body.append(root)
    sceneBridge = createScenePlayerBridge(root, actor, coordination)
    await waitTurns(32)
    const previousRoot = root.querySelector('.editor-v2-instance-root')!
    expect(previousRoot).not.toBeNull()
    coordination.transport.play()
    await waitTurns(32)
    expect(coordination.transport.getState()?.status).toBe('playing')

    actor.send({ type: 'RUN_COMMAND', command: { name: 'setDecor', args: { decorId: 'first', patch: { style: { color: 'green' } } } } })
    const nextScene = {
      ...scene(),
      id: 'replacement-scene',
      contents: { content: { id: 'content', type: 'text' as const, text: 'Replacement' } },
    }
    actor.send({ type: 'SCENE_LOADED', scene: nextScene })

    expect(actor.getSnapshot().value).toBe('idle')
    expect(previousRoot.isConnected).toBe(false)
    expect(root.querySelectorAll('.editor-v2-instance-root')).toHaveLength(0)
    expect(coordination.transport.getState()).toBeNull()
    expect(coordination.snapshot.get()).toBeNull()

    await waitTurns(64)
    expect(root.querySelectorAll('.editor-v2-instance-root')).toHaveLength(1)
    expect(root.textContent).toContain('Replacement')
    expect(coordination.transport.getProgress()?.timelineMs).toBe(0)
    coordination.transport.seek(2_000)
    await waitTurns(32)
    expect(coordination.transport.getProgress()?.timelineMs).toBe(2_000)
    coordination.transport.play()
    await waitTurns(32)
    expect(coordination.transport.getState()?.status).toBe('playing')
    coordination.transport.rewind()
    await waitTurns(32)
    expect(coordination.transport.getProgress()?.timelineMs).toBe(0)
  })

  it('plays, seeks back, plays again, then seeks again without freezing the scene', async () => {
    const originalNow = Date.now
    const originalRaf = globalThis.requestAnimationFrame
    const originalCancelRaf = globalThis.cancelAnimationFrame
    now = 0
    Date.now = () => now
    globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => {
      const id = nextFrameId++
      frames.set(id, () => callback(now))
      return id
    }
    globalThis.cancelAnimationFrame = (id: number) => { frames.delete(id) }
    try {
      actor = createActor(controllerMachine)
      actor.start()
      actor.send({ type: 'SCENE_LOADED', scene: scene() })
      coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
      root = document.createElement('div')
      Object.defineProperty(root, 'getBoundingClientRect', { value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }) })
      document.body.append(root)
      sceneBridge = createScenePlayerBridge(root, actor, coordination)
      await waitTurns()
      const initialNode = root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')
      expect(initialNode).not.toBeNull()

      coordination.transport.play()
      await waitTurns()
      now = 100
      const firstFrame = [...frames.values()][0]
      expect(firstFrame).toBeDefined()
      firstFrame?.()
      await waitTurns()
      now = 1100
      const secondFrame = [...frames.values()][0]
      secondFrame?.()
      await waitTurns()
      const node = root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')
      expect(node).toBe(initialNode)
      expect(coordination.transport.getProgress()?.timelineMs).toBe(1000)
      expect(getComputedStyle(node!).transform).toContain('translate(')

      coordination.transport.pause()
      await waitTurns()
      expect(actor.getSnapshot().value).toBe('idle')
      expect(coordination.transport.getProgress()?.timelineMs).toBe(1000)
      coordination.transport.play()
      await waitTurns()
      expect(root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')).toBe(initialNode)
      expect(coordination.transport.getProgress()?.timelineMs).toBe(1000)

      actor.send({ type: 'SEEK', timelineMs: 500 })
      await waitTurns()
      expect(root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')).toBe(initialNode)
      expect(coordination.transport.getProgress()?.timelineMs).toBe(500)
      expect(getComputedStyle(node!).transform).toContain('translate(')

      coordination.transport.play()
      await waitTurns()
      now = 1200
      const thirdFrame = [...frames.values()][0]
      thirdFrame?.()
      await waitTurns()
      now = 2200
      const fourthFrame = [...frames.values()][0]
      fourthFrame?.()
      await waitTurns()
      const afterResume = coordination.transport.getProgress()?.timelineMs
      expect(afterResume).toBe(1500)
      expect(root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')).toBe(initialNode)
      const resumedTransform = getComputedStyle(root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')!).transform

      actor.send({ type: 'SEEK', timelineMs: 250 })
      await waitTurns()
      expect(root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')).toBe(initialNode)
      expect(coordination.transport.getProgress()?.timelineMs).toBe(250)
      expect(getComputedStyle(root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')!).transform).toContain('translate(')

      coordination.transport.play()
      await waitTurns()
      now = 2300
      ;[...frames.values()][0]?.()
      await waitTurns()
      now = 3300
      ;[...frames.values()][0]?.()
      await waitTurns()
      // A simple play/seek cycle keeps the same instance and resumes from the author seek (250 ms),
      // not from a rebuilt runtime horizon. The second frame advances the preserved author
      // position by 1,000 ms.
      expect(coordination.transport.getProgress()?.timelineMs).toBe(1250)
      expect(root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')).toBe(initialNode)
      expect(getComputedStyle(root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')!).transform).not.toBe(resumedTransform)
    } finally {
      Date.now = originalNow
      globalThis.requestAnimationFrame = originalRaf
      globalThis.cancelAnimationFrame = originalCancelRaf
    }
  })

  it('resynchronizes every motion ghost after natural playback reaches the end', async () => {
    const originalNow = Date.now
    const originalRaf = globalThis.requestAnimationFrame
    const originalCancelRaf = globalThis.cancelAnimationFrame
    const originalResizeObserver = globalThis.ResizeObserver
    now = 0
    Date.now = () => now
    globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => {
      const id = nextFrameId++
      frames.set(id, () => callback(now))
      return id
    }
    globalThis.cancelAnimationFrame = (id: number) => { frames.delete(id) }
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
    try {
      actor = createActor(controllerMachine)
      actor.start()
      actor.send({ type: 'SCENE_LOADED', scene: motionChainScene() })
      coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
      const sceneRoot = document.createElement('div')
      sceneRoot.style.width = '800px'
      Object.defineProperty(sceneRoot, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }),
      })
      const timelineRoot = document.createElement('div')
      const panelRoot = document.createElement('div')
      document.body.append(sceneRoot, timelineRoot, panelRoot)
      sceneBridge = createScenePlayerBridge(sceneRoot, actor, coordination)
      sequenceBridge = createSequenceEditorBridge(timelineRoot, actor, coordination, new EditorActionsFacade(actor), emptyCatalogue())
      decorBridge = createDecorEditorBridge(panelRoot, actor, coordination, new EditorActionsFacade(actor))
      await waitTurns(32)

      // Reproduce a selection after the author has worked on a middle keyframe. The bridge must
      // still resolve the complete chain when playback starts from that pose.
      actor.send({ type: 'SELECT_ITEM', itemIds: ['item'], keyframeId: 'chain-kf-2' })
      actor.send({ type: 'SEEK', timelineMs: 2_000 })
      await waitTurns(32)

      const selectionFrame = sceneRoot.querySelector<HTMLElement>('[data-selection-frame="v2"]')
      expect(selectionFrame).not.toBeNull()
      // Leave the CS edit pending, as it is in the application until the next phase boundary. Play
      // must flush this accepted pose before suspending the authoring overlays.
      selectionFrame!.dispatchEvent(pointerEvent('pointerdown', 240, 200))
      selectionFrame!.dispatchEvent(pointerEvent('pointermove', 320, 280))
      selectionFrame!.dispatchEvent(pointerEvent('pointerup', 320, 280))
      await waitTurns(16)

      const readGhostPositions = (): Map<string, string> => new Map(
        [...sceneRoot.querySelectorAll<HTMLElement>('[data-motion-ghost]')]
          .flatMap((ghost) => ghost.dataset.motionKeyframeId === undefined
            ? []
            : [[ghost.dataset.motionKeyframeId, `${ghost.style.left}|${ghost.style.top}`] as const]),
      )
      const ghostPositionsBeforePlay = readGhostPositions()
      expect(ghostPositionsBeforePlay.get('chain-kf-0')).toBe('80px|80px')
      expect(ghostPositionsBeforePlay.get('chain-kf-4')).toBe('336px|272px')

      // An endpoint ghost must use the same author-seek owner as the timeline. The visible source
      // ghost is the persisted 1 s KF of the active 1 s → 2 s segment.
      sceneRoot.querySelector<HTMLElement>('[data-motion-ghost="source"]')?.click()
      await waitTurns(48)
      expect(coordination.transport.getProgress()?.timelineMs).toBe(1_000)
      expect(timelineRoot.querySelector<HTMLElement>('.seq-toolbar__time')?.textContent).toBe('1.0 s')
      expect(actor.getSnapshot().context.selection).toMatchObject({ itemIds: ['item'], keyframeId: 'chain-kf-1' })

      // Restore the original active segment before exercising playback/reconciliation below.
      actor.send({ type: 'SELECT_ITEM', itemIds: ['item'], keyframeId: 'chain-kf-2' })
      coordination.requestAuthorSeek(2_000)
      await waitTurns(48)

      timelineRoot.querySelector<HTMLButtonElement>('button[title="Play / Pause"]')?.click()
      await waitTurns(32)
      expect(actor.getSnapshot().value).toEqual({ playing: 'running' })
      now = 100
      ;[...frames.values()][0]?.()
      await waitTurns(32)
      now = 6_000
      ;[...frames.values()][0]?.()
      await waitTurns(64)

      expect(actor.getSnapshot().value).toBe('idle')
      expect(sceneRoot.querySelector<HTMLElement>('[data-selection-frame="v2"]')?.style.display).not.toBe('none')
      expect(actor.getSnapshot().context.selection).toEqual({ itemIds: ['item'] })
      const ghostPositionsAfterPlay = readGhostPositions()
      expect(ghostPositionsAfterPlay).toEqual(ghostPositionsBeforePlay)
    } finally {
      Date.now = originalNow
      globalThis.requestAnimationFrame = originalRaf
      globalThis.cancelAnimationFrame = originalCancelRaf
      globalThis.ResizeObserver = originalResizeObserver
    }
  })

  it('preserves the terminal motion frame without a compensating seek before restoring the CS', async () => {
    const originalNow = Date.now
    const originalRaf = globalThis.requestAnimationFrame
    const originalCancelRaf = globalThis.cancelAnimationFrame
    const originalResizeObserver = globalThis.ResizeObserver
    const player = new EditorPlayerCommandFacade()
    const execute = player.execute.bind(player)
    const commands: EditorPlayerCommand[] = []
    player.execute = async (command) => {
      commands.push(command)
      return execute(command)
    }
    now = 0
    Date.now = () => now
    globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => {
      const id = nextFrameId++
      frames.set(id, () => callback(now))
      return id
    }
    globalThis.cancelAnimationFrame = (id: number) => { frames.delete(id) }
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
    try {
      actor = createActor(controllerMachine)
      actor.start()
      actor.send({ type: 'SCENE_LOADED', scene: pathPlaybackScene() })
      coordination = new EditorCoordinationBridge(actor, player)
      const sceneRoot = document.createElement('div')
      sceneRoot.style.width = '800px'
      Object.defineProperty(sceneRoot, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }),
      })
      const timelineRoot = document.createElement('div')
      const panelRoot = document.createElement('div')
      document.body.append(sceneRoot, timelineRoot, panelRoot)
      sceneBridge = createScenePlayerBridge(sceneRoot, actor, coordination)
      sequenceBridge = createSequenceEditorBridge(timelineRoot, actor, coordination, new EditorActionsFacade(actor), emptyCatalogue())
      decorBridge = createDecorEditorBridge(panelRoot, actor, coordination, new EditorActionsFacade(actor))
      await waitTurns(32)

      actor.send({ type: 'SELECT_ITEM', itemIds: ['item'], keyframeId: 'b' })
      coordination.requestAuthorSeek(0)
      await waitTurns(32)
      timelineRoot.querySelector<HTMLButtonElement>('button[title="Play / Pause"]')?.click()
      await waitTurns(32)
      now = 100
      ;[...frames.values()][0]?.()
      await waitTurns(32)
      now = 5_099
      ;[...frames.values()][0]?.()
      await waitTurns(32)
      const itemNode = sceneRoot.querySelector<HTMLElement>('[data-item-id="story-main:item"]')!
      // jsdom has no layout: the matrix the writer derives from it is the identity. The logical
      // state of the item tells whether the terminal frame replaced the last live one.
      const itemState = () => JSON.stringify(coordination.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state.style)
      const lastLiveState = itemState()
      now = 5_100
      ;[...frames.values()][0]?.()
      await waitTurns(96)

      expect(actor.getSnapshot().value).toBe('idle')
      expect(coordination.transport.getProgress()?.timelineMs).toBe(5_000)
      const pauseIndex = commands.map((command) => command.type).lastIndexOf('pause')
      expect(pauseIndex).toBeGreaterThanOrEqual(0)
      expect(commands.slice(pauseIndex + 1)).toEqual([])
      const terminalItemTransform = itemNode.style.transform
      expect(itemState()).not.toBe(lastLiveState)
      const selectionFrame = sceneRoot.querySelector<HTMLElement>('[data-selection-frame="v2"]')!
      expect(selectionFrame.style.display).not.toBe('none')
      // The path tween writes the terminal oriented rotation in the state; nothing is presented.
      expect(coordination.presentation.get()?.items.find(({ itemId }) => itemId === 'story-main:item')).toBeUndefined()
      const terminalRotation = Number(coordination.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state.style?.rotate)
      const itemMatrix = terminalItemTransform.match(/matrix\(([^)]+)\)/)?.[1]?.split(',').map(Number)
      const itemRotation = itemMatrix === undefined
        ? Number(terminalItemTransform.match(/rotate\(([-+\d.eE]+)deg\)/)?.[1] ?? 0)
        : Math.atan2(itemMatrix[1]!, itemMatrix[0]!) * 180 / Math.PI
      // The Selection Frame writes its affine projection as `matrix(...)`, or `rotate(...)` otherwise.
      const selectionMatrix = selectionFrame.style.transform.match(/matrix\(([^)]+)\)/)?.[1]?.split(',').map(Number)
      const selectionRotation = selectionMatrix === undefined
        ? Number(selectionFrame.style.transform.match(/rotate\(([-+\d.eE]+)deg\)/)?.[1])
        : Math.atan2(selectionMatrix[1]!, selectionMatrix[0]!) * 180 / Math.PI
      expect(itemRotation).toBeCloseTo(terminalRotation, 3)
      expect(selectionRotation).toBeCloseTo(terminalRotation, 3)

      expect((await coordination.execute({ type: 'seek', timelineMs: 4_200 })).ok).toBe(true)
      expect((await coordination.execute({ type: 'seek', timelineMs: 5_000 })).ok).toBe(true)
      expect(itemNode.style.transform).toBe(terminalItemTransform)
      expect((await coordination.execute({ type: 'seek', timelineMs: 5_000 })).ok).toBe(true)
      expect(itemNode.style.transform).toBe(terminalItemTransform)

      const stopButton = timelineRoot.querySelector<HTMLButtonElement>('button[title="Stop"]')!
      const initialTimeSeekCount = commands.filter(
        (command) => command.type === 'seek' && command.timelineMs === 0,
      ).length
      stopButton.click()
      await waitTurns(96)
      expect(coordination.transport.getProgress()?.timelineMs).toBe(0)
      const firstStopItemTransform = itemNode.style.transform
      const firstStopSelectionTransform = selectionFrame.style.transform

      stopButton.click()
      await waitTurns(96)
      expect(
        commands.filter((command) => command.type === 'seek' && command.timelineMs === 0),
      ).toHaveLength(initialTimeSeekCount + 1)
      expect(itemNode.style.transform).toBe(firstStopItemTransform)
      expect(selectionFrame.style.transform).toBe(firstStopSelectionTransform)
    } finally {
      player.destroy()
      Date.now = originalNow
      globalThis.requestAnimationFrame = originalRaf
      globalThis.cancelAnimationFrame = originalCancelRaf
      globalThis.ResizeObserver = originalResizeObserver
    }
  })

  it('keeps the complete ghost chain after creating successive displaced keyframes and playing to the end', async () => {
    const originalNow = Date.now
    const originalRaf = globalThis.requestAnimationFrame
    const originalCancelRaf = globalThis.cancelAnimationFrame
    const originalResizeObserver = globalThis.ResizeObserver
    now = 0
    Date.now = () => now
    globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => {
      const id = nextFrameId++
      frames.set(id, () => callback(now))
      return id
    }
    globalThis.cancelAnimationFrame = (id: number) => { frames.delete(id) }
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
    try {
      actor = createActor(controllerMachine)
      actor.start()
      actor.send({ type: 'SCENE_LOADED', scene: scene() })
      coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
      const sceneRoot = document.createElement('div')
      sceneRoot.style.width = '800px'
      Object.defineProperty(sceneRoot, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }),
      })
      const timelineRoot = document.createElement('div')
      const panelRoot = document.createElement('div')
      document.body.append(sceneRoot, timelineRoot, panelRoot)
      sceneBridge = createScenePlayerBridge(sceneRoot, actor, coordination)
      sequenceBridge = createSequenceEditorBridge(timelineRoot, actor, coordination, new EditorActionsFacade(actor), emptyCatalogue())
      decorBridge = createDecorEditorBridge(panelRoot, actor, coordination, new EditorActionsFacade(actor))
      await waitTurns(32)

      await waitTurns(32)

      // A movement-surface drop on a real KF updates that KF. To create a chain, each gesture therefore
      // starts from an unkeyed playhead between its neighbours and is written at that exact time.
      for (const [timeMs, dx, dy] of [[1_000, 80, 40], [2_000, 70, 35], [3_000, 60, 30]]) {
        actor.send({ type: 'SELECT_ITEM', itemIds: ['item'] })
        actor.send({ type: 'SEEK', timelineMs: timeMs })
        await waitTurns(32)
        const moveZone = sceneRoot.querySelector<HTMLElement>('[data-selection-frame="v2"]')
        expect(moveZone).not.toBeNull()
        moveZone!.dispatchEvent(pointerEvent('pointerdown', 100, 100))
        moveZone!.dispatchEvent(pointerEvent('pointermove', 100 + dx, 100 + dy))
        moveZone!.dispatchEvent(pointerEvent('pointerup', 100 + dx, 100 + dy))
        await waitTurns(48)
      }

      const createdItem = actor.getSnapshot().context.scene?.items.find((item) => item.id === 'item')
      expect(createdItem?.keyframes).toHaveLength(5)
      actor.send({ type: 'SEEK', timelineMs: 0 })
      await waitTurns(48)
      const readGhostPositions = (): Map<string, string> => new Map(
        [...sceneRoot.querySelectorAll<HTMLElement>('[data-motion-ghost]')]
          .flatMap((ghost) => ghost.dataset.motionKeyframeId === undefined
            ? []
            : [[ghost.dataset.motionKeyframeId, `${ghost.style.left}|${ghost.style.top}`] as const]),
      )
      const ghostPositionsBeforePlay = readGhostPositions()
      expect(ghostPositionsBeforePlay.size).toBe(5)

      timelineRoot.querySelector<HTMLButtonElement>('button[title="Play / Pause"]')?.click()
      await waitTurns(48)
      expect(actor.getSnapshot().value).toEqual({ playing: 'running' })
      now = 100
      ;[...frames.values()][0]?.()
      await waitTurns(32)
      now = 6_000
      ;[...frames.values()][0]?.()
      await waitTurns(96)

      expect(actor.getSnapshot().value).toBe('idle')
      expect(sceneRoot.querySelector<HTMLElement>('[data-selection-frame="v2"]')?.style.display).not.toBe('none')
      expect(coordination.transport.getProgress()?.timelineMs).toBe(5_000)
      // Without an authored move the motion presentation may be absent; the logical snapshot
      // still has to acknowledge the same final player time as the transport.
      expect(coordination.snapshot.get()?.timeMs).toBe(coordination.transport.getProgress()?.playerTimeMs)
      expect(actor.getSnapshot().context.selection).toEqual({ itemIds: ['item'], keyframeId: 'b' })
      expect(readGhostPositions()).toEqual(ghostPositionsBeforePlay)
    } finally {
      Date.now = originalNow
      globalThis.requestAnimationFrame = originalRaf
      globalThis.cancelAnimationFrame = originalCancelRaf
      globalThis.ResizeObserver = originalResizeObserver
    }
  })

  it('rebuilds after a committed document change, then keeps that instance for Play', async () => {
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: scene() })
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    root = document.createElement('div')
    Object.defineProperty(root, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }),
    })
    document.body.append(root)
    sceneBridge = createScenePlayerBridge(root, actor, coordination)
    await waitTurns(24)

    const initialNode = root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')
    expect(initialNode).not.toBeNull()
    actor.send({
      type: 'RUN_COMMAND',
      command: { name: 'moveKeyframe', args: { itemId: 'item', keyframeId: 'b', timeMs: 4000 } },
    })
    await waitTurns(24)
    const committedNode = root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')
    expect(committedNode).not.toBeNull()
    expect(committedNode).not.toBe(initialNode)

    coordination.transport.play()
    await waitTurns(24)
    expect(actor.getSnapshot().value).toEqual({ playing: 'running' })
    expect(root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')).toBe(committedNode)
  })

  it('rebuilds the rendered sibling order after an attachItem reorder', async () => {
    actor = createActor(controllerMachine)
    actor.start()
    const currentScene = scene()
    currentScene.items.push({
      ...currentScene.items[0]!,
      id: 'item-back',
      order: 'b',
      contentId: 'content-back',
      initialDecorId: 'decor-back',
      keyframes: [],
    })
    currentScene.contents['content-back'] = { id: 'content-back', type: 'text', text: 'back item' }
    currentScene.decors['decor-back'] = {
      id: 'decor-back',
      offset: { translate: { x: 10, y: 10 }, width: 20, height: 20 },
      style: { 'background-color': '#00ff00' },
    }
    actor.send({ type: 'SCENE_LOADED', scene: currentScene })
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    root = document.createElement('div')
    Object.defineProperty(root, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }),
    })
    document.body.append(root)
    sceneBridge = createScenePlayerBridge(root, actor, coordination)
    await waitTurns(24)

    const initialFront = root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')
    const initialBack = root.querySelector<HTMLElement>('[data-item-id="story-main:item-back"]')
    expect(initialFront).not.toBeNull()
    expect(initialBack).not.toBeNull()
    actor.send({
      type: 'RUN_COMMAND',
      command: { name: 'attachItem', args: { itemId: 'item', parentId: null, afterItemId: 'item-back' } },
    })
    await waitTurns(24)

    const committedFront = root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')
    const committedBack = root.querySelector<HTMLElement>('[data-item-id="story-main:item-back"]')
    expect(committedFront).not.toBeNull()
    expect(committedBack).not.toBeNull()
    expect(committedFront).not.toBe(initialFront)
    expect(committedBack).not.toBe(initialBack)
    expect(committedBack!.classList.contains('editor-stack-0')).toBe(true)
    expect(committedFront!.classList.contains('editor-stack-1')).toBe(true)
    expect(committedBack!.compareDocumentPosition(committedFront!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('creates the bridge instance when a destination-only style property is present', async () => {
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: destinationOnlyStyleScene() })
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    root = document.createElement('div')
    Object.defineProperty(root, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }),
    })
    document.body.append(root)
    sceneBridge = createScenePlayerBridge(root, actor, coordination)
    await waitTurns(24)

    expect(root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')).not.toBeNull()
    coordination.transport.play()
    await waitTurns(24)
    expect(actor.getSnapshot().value).toEqual({ playing: 'running' })
    expect(coordination.transport.getState()?.status).toBe('playing')
  })

  it('measures a destination-only CSS default once at the initial pose, then presents the ACE tween', async () => {
    const appStyle = document.createElement('style')
    appStyle.dataset.styleDefaultTest = ''
    appStyle.textContent = '.editor-radius-default { border-radius: 0px !important; }'
    document.head.append(appStyle)

    actor = createActor(controllerMachine)
    actor.start()
    const loadedScene = destinationOnlyRadiusScene()
    actor.send({ type: 'SCENE_LOADED', scene: loadedScene })
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
    root = document.createElement('div')
    root.style.width = '800px'
    Object.defineProperty(root, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }),
    })
    document.body.append(root)
    sceneBridge = createScenePlayerBridge(root, actor, coordination)
    await waitTurns(40)

    actor.send({ type: 'SEEK', timelineMs: 2_500 })
    await waitTurns(32)

    const state = coordination.snapshot.get()?.states.find((entry) => entry.target.persoId === 'item')?.state
    expect(state?.style).toMatchObject({ 'border-radius': '4cqw' })
    expect(root.querySelector<HTMLElement>('[data-item-id="story-main:item"]')?.style.borderRadius).toBe('4cqw')
    expect(loadedScene.decors.first?.style).not.toHaveProperty('border-radius')
    expect(loadedScene.decors.second?.style?.['border-radius']).toBe('8cqw')
    expect(actor.getSnapshot().context.scene?.decors.first?.style).not.toHaveProperty('border-radius')
  })

  it('plays after a keyframe commit followed by rewind and Play', async () => {
    const originalNow = Date.now
    const originalRaf = globalThis.requestAnimationFrame
    const originalCancelRaf = globalThis.cancelAnimationFrame
    now = 0
    Date.now = () => now
    globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => {
      const id = nextFrameId++
      frames.set(id, () => callback(now))
      return id
    }
    globalThis.cancelAnimationFrame = (id: number) => { frames.delete(id) }
    try {
      actor = createActor(controllerMachine)
      actor.start()
      actor.send({ type: 'SCENE_LOADED', scene: scene() })
      coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
      root = document.createElement('div')
      Object.defineProperty(root, 'getBoundingClientRect', { value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }) })
      document.body.append(root)
      sceneBridge = createScenePlayerBridge(root, actor, coordination)
      await waitTurns(24)

      actor.send({
        type: 'RUN_TRANSACTION',
        commands: [
          { name: 'createNamedKeyframe', args: { itemId: 'item', keyframeId: 'middle', timeMs: 2_500, decorId: 'decor-middle' } },
          {
            name: 'setDecor',
            args: {
              decorId: 'decor-middle',
              patch: {
                offset: { translate: { x: 30, y: 30 }, width: 20, height: 20 },
                path: 'M 0 0 A 0.65 0.65 0 0 1 1 0',
              },
            },
          },
        ],
      })
      // Exercise the user-visible race as well: the rewind and Play can arrive while the
      // committed scene is still being staged. Playback must queue behind that one rebuild.
      coordination.transport.rewind()
      coordination.transport.play()
      await waitTurns(24)
      expect(actor.getSnapshot().context.scene?.items[0]?.keyframes).toHaveLength(3)
      expect(actor.getSnapshot().value).toEqual({ playing: 'running' })

      coordination.transport.rewind()
      await waitTurns(24)
      expect(coordination.transport.getProgress()?.timelineMs).toBe(0)

      coordination.transport.play()
      await waitTurns(24)
      expect(actor.getSnapshot().value).toEqual({ playing: 'running' })
      now = 100
      ;[...frames.values()][0]?.()
      await waitTurns(24)
      now = 200
      ;[...frames.values()][0]?.()
      await waitTurns(24)
      expect(coordination.transport.getProgress()?.timelineMs).toBeGreaterThan(0)

      coordination.transport.pause()
      await waitTurns(24)
      actor.send({ type: 'SEEK', timelineMs: 0 })
      coordination.transport.play()
      await waitTurns(24)
      expect(coordination.transport.getProgress()?.timelineMs).toBe(0)
      now = 300
      ;[...frames.values()][0]?.()
      await waitTurns(24)
      now = 400
      ;[...frames.values()][0]?.()
      await waitTurns(24)
      expect(coordination.transport.getProgress()?.timelineMs).toBeGreaterThan(0)
    } finally {
      Date.now = originalNow
      globalThis.requestAnimationFrame = originalRaf
      globalThis.cancelAnimationFrame = originalCancelRaf
    }
  })

  it('keeps the real timeline Play control active after a keyframe commit and Stop', async () => {
    const originalNow = Date.now
    const originalRaf = globalThis.requestAnimationFrame
    const originalCancelRaf = globalThis.cancelAnimationFrame
    const originalResizeObserver = globalThis.ResizeObserver
    now = 0
    Date.now = () => now
    globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => {
      const id = nextFrameId++
      frames.set(id, () => callback(now))
      return id
    }
    globalThis.cancelAnimationFrame = (id: number) => { frames.delete(id) }
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
    try {
      actor = createActor(controllerMachine)
      actor.start()
      actor.send({ type: 'SCENE_LOADED', scene: scene() })
      coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
      const sceneRoot = document.createElement('div')
      sceneRoot.style.width = '800px'
      Object.defineProperty(sceneRoot, 'getBoundingClientRect', { value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }) })
      document.body.append(sceneRoot)
      sceneBridge = createScenePlayerBridge(sceneRoot, actor, coordination)
      const timelineRoot = document.createElement('div')
      document.body.append(timelineRoot)
      sequenceBridge = createSequenceEditorBridge(timelineRoot, actor, coordination, new EditorActionsFacade(actor), emptyCatalogue())
      const panelRoot = document.createElement('div')
      document.body.append(panelRoot)
      decorBridge = createDecorEditorBridge(panelRoot, actor, coordination, new EditorActionsFacade(actor))
      await waitTurns(24)

      actor.send({ type: 'SELECT_ITEM', itemIds: ['item'], keyframeId: 'a' })
      const row = timelineRoot.querySelector<HTMLElement>('.seq-row[data-track-id="item"]')
      expect(row).not.toBeNull()
      Object.defineProperty(row!, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({ left: 0, top: 0, right: 800, bottom: 28, width: 800, height: 28 }),
      })
      // This is the actual sequence-editor double-click path: it first seeks to the insertion
      // time, then captures the presented frame and commits the new keyframe.
      // The inserted KF reuses the adjacent decor when no property was edited. Advance past the
      // insertion time before asserting that Play changes the pose.
      row!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 20, clientY: 14, detail: 2 }))
      await waitTurns(24)
      expect(actor.getSnapshot().context.scene?.items[0]?.keyframes).toHaveLength(3)
      await waitTurns(24)

      timelineRoot.querySelector<HTMLButtonElement>('button[title="Stop"]')?.click()
      timelineRoot.querySelector<HTMLButtonElement>('button[title="Play / Pause"]')?.click()
      await waitTurns(24)
      expect(actor.getSnapshot().value).toEqual({ playing: 'running' })
      expect(coordination.transport.getState()?.status).toBe('playing')
      const initialTransform = getComputedStyle(sceneRoot.querySelector<HTMLElement>('[data-item-id="story-main:item"]')!).transform

      // The insertion is intentionally before the destination, so advancing beyond its author
      // time also verifies that Play continues through the newly created segment.
      now = 100
      ;[...frames.values()][0]?.()
      await waitTurns(24)
      now = 200
      ;[...frames.values()][0]?.()
      await waitTurns(24)
      expect(coordination.transport.getProgress()?.timelineMs).toBeGreaterThan(0)
      now = 3_000
      ;[...frames.values()][0]?.()
      await waitTurns(24)
      expect(getComputedStyle(sceneRoot.querySelector<HTMLElement>('[data-item-id="story-main:item"]')!).transform).not.toBe(initialTransform)
    } finally {
      Date.now = originalNow
      globalThis.requestAnimationFrame = originalRaf
      globalThis.cancelAnimationFrame = originalCancelRaf
      globalThis.ResizeObserver = originalResizeObserver
    }
  })

  it('plays only the active play range through the real timeline, player and controller', async () => {
    const originalNow = Date.now
    const originalRaf = globalThis.requestAnimationFrame
    const originalCancelRaf = globalThis.cancelAnimationFrame
    const originalResizeObserver = globalThis.ResizeObserver
    now = 0
    Date.now = () => now
    globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => {
      const id = nextFrameId++
      frames.set(id, () => callback(now))
      return id
    }
    globalThis.cancelAnimationFrame = (id: number) => { frames.delete(id) }
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
    try {
      actor = createActor(controllerMachine)
      actor.start()
      actor.send({ type: 'SCENE_LOADED', scene: scene() })
      coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
      // The bridge hands the sequence controller to the coordination: keep it to draw the range.
      let sequence: Parameters<EditorCoordinationBridge['attachSequenceEditor']>[0] | undefined
      const attach = coordination.attachSequenceEditor.bind(coordination)
      coordination.attachSequenceEditor = (controller) => { sequence = controller; attach(controller) }
      const sceneRoot = document.createElement('div')
      sceneRoot.style.width = '800px'
      Object.defineProperty(sceneRoot, 'getBoundingClientRect', { value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }) })
      document.body.append(sceneRoot)
      sceneBridge = createScenePlayerBridge(sceneRoot, actor, coordination)
      const timelineRoot = document.createElement('div')
      document.body.append(timelineRoot)
      sequenceBridge = createSequenceEditorBridge(timelineRoot, actor, coordination, new EditorActionsFacade(actor), emptyCatalogue())
      await waitTurns(24)
      const controller = (sequence as unknown as { setPlayRange(inMs: number, outMs: number): void; seek(timeMs: number): void; getPlayheadMs(): number })
      controller.setPlayRange(1_000, 2_000)
      // A head inside the range is not before it: Play starts from the range start.
      controller.seek(1_500)
      await waitTurns(24)

      timelineRoot.querySelector<HTMLButtonElement>('button[title="Play / Pause"]')?.click()
      await waitTurns(24)
      expect(coordination.transport.getState()?.status).toBe('playing')
      expect(controller.getPlayheadMs()).toBe(1_000)
      expect(coordination.transport.getProgress()?.timelineMs).toBeCloseTo(1_000, -1)

      now = 500
      ;[...frames.values()][0]?.()
      await waitTurns(24)
      expect(coordination.transport.getState()?.status).toBe('playing')

      // Frames carry the playback past the range end, well inside the 5 s scene.
      for (let step = 0; step < 12 && coordination.transport.getState()?.status === 'playing'; step += 1) {
        now += 300
        ;[...frames.values()][0]?.()
        await waitTurns(24)
      }
      expect(coordination.transport.getState()?.status).not.toBe('playing')
      expect(actor.getSnapshot().value).toBe('idle')
      expect(controller.getPlayheadMs()).toBe(2_000)
    } finally {
      Date.now = originalNow
      globalThis.requestAnimationFrame = originalRaf
      globalThis.cancelAnimationFrame = originalCancelRaf
      globalThis.ResizeObserver = originalResizeObserver
    }
  })

  it('loops the active play range through the real timeline, player and controller', async () => {
    const originalNow = Date.now
    const originalRaf = globalThis.requestAnimationFrame
    const originalCancelRaf = globalThis.cancelAnimationFrame
    const originalResizeObserver = globalThis.ResizeObserver
    now = 0
    Date.now = () => now
    globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => {
      const id = nextFrameId++
      frames.set(id, () => callback(now))
      return id
    }
    globalThis.cancelAnimationFrame = (id: number) => { frames.delete(id) }
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
    try {
      actor = createActor(controllerMachine)
      actor.start()
      actor.send({ type: 'SCENE_LOADED', scene: scene() })
      coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
      let sequence: Parameters<EditorCoordinationBridge['attachSequenceEditor']>[0] | undefined
      const attach = coordination.attachSequenceEditor.bind(coordination)
      coordination.attachSequenceEditor = (controller) => { sequence = controller; attach(controller) }
      const sceneRoot = document.createElement('div')
      sceneRoot.style.width = '800px'
      Object.defineProperty(sceneRoot, 'getBoundingClientRect', { value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }) })
      document.body.append(sceneRoot)
      sceneBridge = createScenePlayerBridge(sceneRoot, actor, coordination)
      const timelineRoot = document.createElement('div')
      document.body.append(timelineRoot)
      sequenceBridge = createSequenceEditorBridge(timelineRoot, actor, coordination, new EditorActionsFacade(actor), emptyCatalogue())
      await waitTurns(24)
      const controller = (sequence as unknown as { setPlayRange(inMs: number, outMs: number): void; toggleLoopPlayRange(): void; seek(timeMs: number): void })
      controller.setPlayRange(1_000, 2_000)
      controller.toggleLoopPlayRange()
      controller.seek(1_500)
      await waitTurns(24)

      timelineRoot.querySelector<HTMLButtonElement>('button[title="Play / Pause"]')?.click()
      await waitTurns(24)
      expect(coordination.transport.getState()?.status).toBe('playing')

      // Frames carry the playback past the range end: it restarts at the range start and keeps playing.
      let restarted = false
      let peak = 0
      for (let step = 0; step < 14 && !restarted; step += 1) {
        now += 300
        ;[...frames.values()][0]?.()
        await waitTurns(24)
        const timelineMs = coordination.transport.getProgress()?.timelineMs ?? 0
        restarted = peak > 1_500 && timelineMs < peak
        peak = Math.max(peak, timelineMs)
      }
      expect(restarted).toBe(true)
      expect(coordination.transport.getState()?.status).toBe('playing')
      expect(actor.getSnapshot().value).toEqual({ playing: 'running' })
      expect(coordination.transport.getProgress()?.timelineMs).toBeLessThan(2_000)
    } finally {
      Date.now = originalNow
      globalThis.requestAnimationFrame = originalRaf
      globalThis.cancelAnimationFrame = originalCancelRaf
      globalThis.ResizeObserver = originalResizeObserver
    }
  })

  it('plays the generated demo item after its menu creation and a timeline keyframe', async () => {
    const originalNow = Date.now
    const originalRaf = globalThis.requestAnimationFrame
    const originalCancelRaf = globalThis.cancelAnimationFrame
    const originalResizeObserver = globalThis.ResizeObserver
    now = 0
    Date.now = () => now
    globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => {
      const id = nextFrameId++
      frames.set(id, () => callback(now))
      return id
    }
    globalThis.cancelAnimationFrame = (id: number) => { frames.delete(id) }
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
    try {
      actor = createActor(controllerMachine)
      actor.start()
      actor.send({ type: 'SCENE_LOADED', scene: emptyDemoScene() })
      coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
      const sceneRoot = document.createElement('div')
      sceneRoot.style.width = '800px'
      Object.defineProperty(sceneRoot, 'getBoundingClientRect', { value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }) })
      const timelineRoot = document.createElement('div')
      const panelRoot = document.createElement('div')
      document.body.append(sceneRoot, timelineRoot, panelRoot)
      sceneBridge = createScenePlayerBridge(sceneRoot, actor, coordination)
      sequenceBridge = createSequenceEditorBridge(timelineRoot, actor, coordination, new EditorActionsFacade(actor), emptyCatalogue())
      decorBridge = createDecorEditorBridge(panelRoot, actor, coordination, new EditorActionsFacade(actor))
      await waitTurns(24)

      actor.send({ type: 'RUN_COMMAND', command: { name: 'createItem', args: { geometry: {} } } })
      const itemId = actor.getSnapshot().context.scene?.items.at(-1)?.id
      expect(itemId).toBeDefined()
      actor.send({
        type: 'RUN_TRANSACTION',
        commands: [
          { name: 'assignType', args: { itemId: itemId!, type: 'text' } },
          { name: 'assignContent', args: { itemId: itemId!, content: { type: 'text', text: 'Nouvel item' } } },
          { name: 'createNamedKeyframe', args: { itemId: itemId!, keyframeId: `kf-1-${itemId}`, timeMs: 0, decorId: `decor-1-${itemId}` } },
          { name: 'createNamedKeyframe', args: { itemId: itemId!, keyframeId: `kf-2-${itemId}`, timeMs: 5_000, decorId: `decor-2-${itemId}` } },
        ],
      })
      const generatedItem = actor.getSnapshot().context.scene?.items.find((item) => item.id === itemId)
      expect(generatedItem).toBeDefined()
      actor.send({
        type: 'RUN_TRANSACTION',
        commands: generatedItem!.keyframes.flatMap((keyframe, index) => [{
          name: 'setDecor' as const,
          args: {
            decorId: keyframe.decorId,
            patch: {
              offset: { translate: { x: index === 0 ? 8 : 54, y: index === 0 ? 15 : 50 }, width: 18, height: 18, ...(index === 0 ? {} : { rotate: 15 }) },
              style: { 'background-color': index === 0 ? 'oklch(0.6 0.24 25)' : 'oklch(0.6 0.24 260)' },
            },
          },
        }]),
      })
      actor.send({ type: 'RUN_COMMAND', command: { name: 'createItem', args: { geometry: {} } } })
      const secondItemId = actor.getSnapshot().context.scene?.items.at(-1)?.id
      expect(secondItemId).toBeDefined()
      actor.send({
        type: 'RUN_TRANSACTION',
        commands: [
          { name: 'assignType', args: { itemId: secondItemId!, type: 'text' } },
          { name: 'assignContent', args: { itemId: secondItemId!, content: { type: 'text', text: 'Item B' } } },
          { name: 'createNamedKeyframe', args: { itemId: secondItemId!, keyframeId: `kf-3-${secondItemId}`, timeMs: 0, decorId: `decor-3-${secondItemId}` } },
          { name: 'createNamedKeyframe', args: { itemId: secondItemId!, keyframeId: `kf-4-${secondItemId}`, timeMs: 5_000, decorId: `decor-4-${secondItemId}` } },
        ],
      })
      actor.send({ type: 'SELECT_ITEM', itemIds: [itemId!] })
      await waitTurns(24)

      const row = timelineRoot.querySelector<HTMLElement>(`.seq-row[data-track-id="${itemId}"]`)
      expect(row).not.toBeNull()
      Object.defineProperty(row!, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({ left: 0, top: 0, right: 800, bottom: 28, width: 800, height: 28 }),
      })
      // The inserted KF reuses the adjacent decor when no property was edited. Advance past the
      // insertion time before asserting that Play changes the pose.
      row!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 20, clientY: 14, detail: 2 }))
      await waitTurns(24)
      expect(actor.getSnapshot().context.scene?.items[0]?.keyframes).toHaveLength(3)

      timelineRoot.querySelector<HTMLButtonElement>('button[title="Stop"]')?.click()
      timelineRoot.querySelector<HTMLButtonElement>('button[title="Play / Pause"]')?.click()
      await waitTurns(24)
      expect(actor.getSnapshot().value).toEqual({ playing: 'running' })
      expect(coordination.transport.getState()?.status).toBe('playing')
    } finally {
      Date.now = originalNow
      globalThis.requestAnimationFrame = originalRaf
      globalThis.cancelAnimationFrame = originalCancelRaf
      globalThis.ResizeObserver = originalResizeObserver
    }
  })

  it('keeps a menu-created item bounded and exposes its selection frame', async () => {
    actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: emptyDemoScene() })
    coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())

    const sceneRoot = document.createElement('div')
    sceneRoot.style.width = '800px'
    Object.defineProperty(sceneRoot, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }),
    })
    const panelRoot = document.createElement('div')
    document.body.append(sceneRoot, panelRoot)
    sceneBridge = createScenePlayerBridge(sceneRoot, actor, coordination)
    decorBridge = createDecorEditorBridge(panelRoot, actor, coordination, new EditorActionsFacade(actor))
    await waitTurns(24)

    const geometry = { translate: { x: 20, y: 18 }, width: 60, height: 18 }
    actor.send({ type: 'RUN_COMMAND', command: { name: 'createItem', args: { geometry } } })
    const itemId = actor.getSnapshot().context.scene?.items.at(-1)?.id
    expect(itemId).toBeDefined()
    actor.send({
      type: 'RUN_TRANSACTION',
      commands: [
        { name: 'assignType', args: { itemId: itemId!, type: 'text' } },
        { name: 'assignContent', args: { itemId: itemId!, content: { type: 'text', text: 'Nouvel item' } } },
        { name: 'createNamedKeyframe', args: { itemId: itemId!, keyframeId: `kf-5-${itemId}`, timeMs: 0, decorId: `decor-5-${itemId}` } },
        { name: 'createNamedKeyframe', args: { itemId: itemId!, keyframeId: `kf-6-${itemId}`, timeMs: 5_000, decorId: `decor-6-${itemId}` } },
      ],
    })
    actor.send({ type: 'SELECT_ITEM', itemIds: [itemId!] })
    await waitTurns(48)

    const item = actor.getSnapshot().context.scene?.items.find((candidate) => candidate.id === itemId)
    expect(item).toBeDefined()
    expect(actor.getSnapshot().context.scene?.decors[item!.initialDecorId]?.offset).toEqual(geometry)

    const itemNode = sceneRoot.querySelector<HTMLElement>(`[data-item-id="story-main:${itemId}"]`)
    expect(itemNode).not.toBeNull()
    // The jsdom fixture has no layout box for the staged instance root, so the runtime's
    // numeric-length scale falls back to 1 here. The important invariant is that authored cqw
    // geometry reaches the item instead of the root card's full-surface stretch.
    // One element: the item's root is its native root and carries the authored border-box size.
    expect(itemNode!.style.width).toBe('60px')
    expect(itemNode!.style.height).toBe('18px')

    const selectionFrame = sceneRoot.querySelector<HTMLElement>('[data-selection-frame]')
    expect(selectionFrame?.style.display).not.toBe('none')
    // The CS is aligned on the authored border box: the preset border lies inside it.
    expect(selectionFrame?.style.left).toBe('160px')
    expect(selectionFrame?.style.top).toBe('144px')
    expect(selectionFrame?.style.width).toBe('480px')
    expect(selectionFrame?.style.height).toBe('144px')
  })

  it('plays the two-item position demo after adding a keyframe, Stop, and Play', async () => {
    const originalNow = Date.now
    const originalRaf = globalThis.requestAnimationFrame
    const originalCancelRaf = globalThis.cancelAnimationFrame
    const originalResizeObserver = globalThis.ResizeObserver
    now = 0
    Date.now = () => now
    globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => {
      const id = nextFrameId++
      frames.set(id, () => callback(now))
      return id
    }
    globalThis.cancelAnimationFrame = (id: number) => { frames.delete(id) }
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
    try {
      actor = createActor(controllerMachine)
      actor.start()
      actor.send({ type: 'SCENE_LOADED', scene: positionColorScene() })
      coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
      const sceneRoot = document.createElement('div')
      sceneRoot.style.width = '800px'
      Object.defineProperty(sceneRoot, 'getBoundingClientRect', { value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }) })
      const timelineRoot = document.createElement('div')
      const panelRoot = document.createElement('div')
      document.body.append(sceneRoot, timelineRoot, panelRoot)
      sceneBridge = createScenePlayerBridge(sceneRoot, actor, coordination)
      sequenceBridge = createSequenceEditorBridge(timelineRoot, actor, coordination, new EditorActionsFacade(actor), emptyCatalogue())
      decorBridge = createDecorEditorBridge(panelRoot, actor, coordination, new EditorActionsFacade(actor))
      await waitTurns(24)

      actor.send({ type: 'SELECT_ITEM', itemIds: ['item-a'], keyframeId: 'a-last-kf' })
      const row = timelineRoot.querySelector<HTMLElement>('.seq-row[data-track-id="item-a"]')
      expect(row).not.toBeNull()
      Object.defineProperty(row!, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({ left: 0, top: 0, right: 800, bottom: 28, width: 800, height: 28 }),
      })
      row!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 200, clientY: 14, detail: 2 }))
      await waitTurns(32)
      expect(actor.getSnapshot().context.scene?.items.find((item) => item.id === 'item-a')?.keyframes).toHaveLength(3)

      timelineRoot.querySelector<HTMLButtonElement>('button[title="Stop"]')?.click()
      timelineRoot.querySelector<HTMLButtonElement>('button[title="Play / Pause"]')?.click()
      await waitTurns(32)
      expect(actor.getSnapshot().value).toEqual({ playing: 'running' })
      expect(coordination.transport.getState()?.status).toBe('playing')
      const initialTransform = getComputedStyle(sceneRoot.querySelector<HTMLElement>('[data-item-id="story-main:item-a"]')!).transform
      // The insertion is intentionally before the destination, so advancing beyond its author
      // time also verifies that Play continues through the newly created segment.
      now = 100
      ;[...frames.values()][0]?.()
      await waitTurns(32)
      now = 200
      ;[...frames.values()][0]?.()
      await waitTurns(32)
      expect(coordination.transport.getProgress()?.timelineMs).toBeGreaterThan(0)
      now = 3_000
      ;[...frames.values()][0]?.()
      await waitTurns(32)
      expect(getComputedStyle(sceneRoot.querySelector<HTMLElement>('[data-item-id="story-main:item-a"]')!).transform).not.toBe(initialTransform)
    } finally {
      Date.now = originalNow
      globalThis.requestAnimationFrame = originalRaf
      globalThis.cancelAnimationFrame = originalCancelRaf
      globalThis.ResizeObserver = originalResizeObserver
    }
  })

  it('does not turn an immediate Stop then Play into a paused no-op', async () => {
    const originalNow = Date.now
    const originalRaf = globalThis.requestAnimationFrame
    const originalCancelRaf = globalThis.cancelAnimationFrame
    const originalResizeObserver = globalThis.ResizeObserver
    now = 0
    Date.now = () => now
    globalThis.requestAnimationFrame = (callback: FrameRequestCallback) => {
      const id = nextFrameId++
      frames.set(id, () => callback(now))
      return id
    }
    globalThis.cancelAnimationFrame = (id: number) => { frames.delete(id) }
    globalThis.ResizeObserver = class {
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver
    try {
      actor = createActor(controllerMachine)
      actor.start()
      actor.send({ type: 'SCENE_LOADED', scene: positionColorScene() })
      coordination = new EditorCoordinationBridge(actor, new EditorPlayerCommandFacade())
      const sceneRoot = document.createElement('div')
      sceneRoot.style.width = '800px'
      Object.defineProperty(sceneRoot, 'getBoundingClientRect', { value: () => ({ width: 800, height: 450, top: 0, left: 0, right: 800, bottom: 450 }) })
      const timelineRoot = document.createElement('div')
      const panelRoot = document.createElement('div')
      document.body.append(sceneRoot, timelineRoot, panelRoot)
      sceneBridge = createScenePlayerBridge(sceneRoot, actor, coordination)
      sequenceBridge = createSequenceEditorBridge(timelineRoot, actor, coordination, new EditorActionsFacade(actor), emptyCatalogue())
      decorBridge = createDecorEditorBridge(panelRoot, actor, coordination, new EditorActionsFacade(actor))
      await waitTurns(24)

      actor.send({ type: 'SELECT_ITEM', itemIds: ['item-a'], keyframeId: 'a-last-kf' })
      const row = timelineRoot.querySelector<HTMLElement>('.seq-row[data-track-id="item-a"]')
      expect(row).not.toBeNull()
      Object.defineProperty(row!, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({ left: 0, top: 0, right: 800, bottom: 28, width: 800, height: 28 }),
      })
      row!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 200, clientY: 14, detail: 2 }))
      // Do not wait for the rebuild/seek handoff: this is the ordering a user can produce by
      // clicking Stop and Play immediately after the keyframe is inserted.
      timelineRoot.querySelector<HTMLButtonElement>('button[title="Stop"]')?.click()
      timelineRoot.querySelector<HTMLButtonElement>('button[title="Play / Pause"]')?.click()
      await waitTurns(200)
      expect(actor.getSnapshot().value).toEqual({ playing: 'running' })
      expect(coordination.transport.getState()?.status).toBe('playing')
      now = 100
      ;[...frames.values()][0]?.()
      await waitTurns(24)
      now = 200
      ;[...frames.values()][0]?.()
      await waitTurns(24)
      expect(coordination.transport.getProgress()?.timelineMs).toBeGreaterThan(0)
    } finally {
      Date.now = originalNow
      globalThis.requestAnimationFrame = originalRaf
      globalThis.cancelAnimationFrame = originalCancelRaf
      globalThis.ResizeObserver = originalResizeObserver
    }
  })
})
