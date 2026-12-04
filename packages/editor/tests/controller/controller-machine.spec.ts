import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import type { EditorScene } from '../../src/app/commands/types'

function sceneFixture(): EditorScene {
  return {
    id: 'scene-1',
    meta: {
      title: 'Fixture scene',
      durationMs: 5000,
      durationSource: 'arbitrary',
      timeUnit: 's',
      capsuleOrder: 'forward',
    },
    items: [],
    contents: {},
    decors: {},
    zones: {},
    markerTracks: {},
  }
}

function keyedSceneFixture(): EditorScene {
  return {
    ...sceneFixture(),
    items: [{
      id: 'item-1',
      type: 'text',
      parentId: null,
      order: 'a',
      visible: true,
      contentId: null,
      initialDecorId: 'decor-a',
      keyframes: [
        { id: 'kf-a', timeMs: 0, decorId: 'decor-a' },
        { id: 'kf-b', timeMs: 1000, decorId: 'decor-b' },
      ],
    }],
  }
}

describe('controllerMachine — initial state', () => {
  it('starts idle, with no scene loaded and an empty selection', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    expect(actor.getSnapshot().value).toBe('idle')
    expect(actor.getSnapshot().context.scene).toBeNull()
    expect(actor.getSnapshot().context.selection).toEqual({ itemIds: [] })
  })
})

describe('controllerMachine — scene lifecycle', () => {
  it('loads a scene via SCENE_LOADED', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: sceneFixture() })

    expect(actor.getSnapshot().context.scene?.id).toBe('scene-1')
    expect(actor.getSnapshot().context.currentSceneId).toBe('scene-1')
  })

  it.each(['playing', 'creating'] as const)('leaves %s and clears the previous document selection on load', (mode) => {
    const actor = createActor(controllerMachine).start()
    const playbackChanges: boolean[] = []
    const creationChanges: unknown[] = []
    actor.on('playbackActiveChanged', ({ active }) => playbackChanges.push(active))
    actor.on('creationModeChanged', ({ mode }) => creationChanges.push(mode))
    actor.send({ type: 'SCENE_LOADED', scene: keyedSceneFixture() })
    actor.send({ type: 'SELECT_ITEM', itemIds: ['item-1'], keyframeId: 'kf-a' })
    actor.send(mode === 'playing'
      ? { type: 'TELCO_ACTION_REQUEST' }
      : { type: 'CREATE_MODE_ENTER', itemType: 'text', placementMode: 'transform' })

    actor.send({ type: 'SCENE_LOADED', scene: { ...sceneFixture(), id: 'next-scene' } })

    expect(actor.getSnapshot().value).toBe('idle')
    expect(actor.getSnapshot().context.currentSceneId).toBe('next-scene')
    expect(actor.getSnapshot().context.selection).toEqual({ itemIds: [] })
    expect(actor.getSnapshot().context.creatingType).toBeNull()
    expect(actor.getSnapshot().context.creatingPlacementMode).toBeNull()
    expect(playbackChanges).toEqual(mode === 'playing' ? [true, false] : [])
    expect(creationChanges.at(-1)).toEqual(mode === 'creating' ? null : undefined)
    actor.stop()
  })
})

describe('controllerMachine — selection, two emitters converging on one truth', () => {
  it('SELECT_ITEM sets the selection regardless of which module emitted it', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SELECT_ITEM', itemIds: ['item-1'], keyframeId: 'kf-1' })

    expect(actor.getSnapshot().context.selection).toEqual({ itemIds: ['item-1'], keyframeId: 'kf-1' })
  })

  it('derives the nearest keyframe only at released seek time, otherwise keeps the item alone', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: keyedSceneFixture() })
    actor.send({ type: 'SELECT_ITEM', itemIds: ['item-1'], keyframeId: 'kf-a' })

    actor.send({ type: 'SEEK_RELEASED', timelineMs: 500 })
    expect(actor.getSnapshot().context.selection).toEqual({ itemIds: ['item-1'] })

    actor.send({ type: 'SEEK_RELEASED', timelineMs: 949 })
    expect(actor.getSnapshot().context.selection).toEqual({ itemIds: ['item-1'] })

    actor.send({ type: 'SEEK_RELEASED', timelineMs: 950 })
    expect(actor.getSnapshot().context.selection).toEqual({ itemIds: ['item-1'], keyframeId: 'kf-b' })
  })

  it('does not derive a keyframe on Play, but derives it when the pause reports its final time', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: keyedSceneFixture() })
    actor.send({ type: 'SELECT_ITEM', itemIds: ['item-1'], keyframeId: 'kf-a' })

    actor.send({ type: 'TELCO_ACTION_REQUEST' })
    expect(actor.getSnapshot().context.selection).toEqual({ itemIds: ['item-1'], keyframeId: 'kf-a' })

    actor.send({ type: 'TELCO_PAUSE_REQUEST' })
    actor.send({ type: 'PLAYBACK_HANDED_OFF', timelineMs: 970 })
    expect(actor.getSnapshot().context.selection).toEqual({ itemIds: ['item-1'], keyframeId: 'kf-b' })
  })

  it('CLEAR_SELECTION empties the selection', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SELECT_ITEM', itemIds: ['item-1'] })
    actor.send({ type: 'CLEAR_SELECTION' })

    expect(actor.getSnapshot().context.selection).toEqual({ itemIds: [] })
  })

  it('selection survives independently of the create mode (context, not gated by state)', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SELECT_ITEM', itemIds: ['item-1'] })
    actor.send({ type: 'CREATE_MODE_ENTER', itemType: 'text', placementMode: 'transform' })

    expect(actor.getSnapshot().value).toBe('creating')
    expect(actor.getSnapshot().context.selection).toEqual({ itemIds: ['item-1'] })
  })
})

describe('controllerMachine — create mode', () => {
  it('CREATE_MODE_ENTER moves to creating and records the target type', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'CREATE_MODE_ENTER', itemType: 'image', placementMode: 'fine-grid' })

    expect(actor.getSnapshot().value).toBe('creating')
    expect(actor.getSnapshot().context.creatingType).toBe('image')
    expect(actor.getSnapshot().context.creatingPlacementMode).toBe('fine-grid')
  })

  it('CREATE_CANCEL returns to idle without mutating the document', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: sceneFixture() })
    actor.send({ type: 'CREATE_MODE_ENTER', itemType: 'text', placementMode: 'transform' })
    actor.send({ type: 'CREATE_CANCEL' })

    expect(actor.getSnapshot().value).toBe('idle')
    expect(actor.getSnapshot().context.creatingType).toBeNull()
    expect(actor.getSnapshot().context.creatingPlacementMode).toBeNull()
    expect(actor.getSnapshot().context.scene?.items).toHaveLength(0)
  })

  it('CREATE_COMMIT returns to idle and clears the recorded type', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'CREATE_MODE_ENTER', itemType: 'text', placementMode: 'transform' })
    actor.send({ type: 'CREATE_COMMIT' })

    expect(actor.getSnapshot().value).toBe('idle')
    expect(actor.getSnapshot().context.creatingType).toBeNull()
    expect(actor.getSnapshot().context.creatingPlacementMode).toBeNull()
  })

  it('publishes creation mode changes and clears the mode when playback leaves creation', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    const changes: unknown[] = []
    actor.on('creationModeChanged', (event) => changes.push(event.mode))

    actor.send({ type: 'CREATE_MODE_ENTER', itemType: 'bloc', placementMode: 'fine-grid' })
    actor.send({ type: 'TELCO_ACTION_REQUEST' })

    expect(changes).toEqual([
      { itemType: 'bloc', placementMode: 'fine-grid' },
      null,
    ])
    expect(actor.getSnapshot().context.creatingType).toBeNull()
    expect(actor.getSnapshot().context.creatingPlacementMode).toBeNull()
  })
})

describe('controllerMachine — RUN_COMMAND is the only write path', () => {
  it('applies a createItem command onto the loaded scene', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: sceneFixture() })
    actor.send({ type: 'RUN_COMMAND', command: { name: 'createItem', args: { geometry: {} } } })

    expect(actor.getSnapshot().context.scene?.items).toHaveLength(1)
  })

  it('a mutation from one region (RUN_COMMAND) reflects onto what any other region reads (context is the single source)', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: sceneFixture() })
    actor.send({ type: 'RUN_COMMAND', command: { name: 'createItem', args: { geometry: {} } } })

    const itemId = actor.getSnapshot().context.scene!.items[0]!.id
    actor.send({ type: 'SELECT_ITEM', itemIds: [itemId] })

    const snapshot = actor.getSnapshot()
    expect(snapshot.context.selection.itemIds).toEqual([itemId])
    expect(snapshot.context.scene?.items.find((i) => i.id === itemId)).toBeDefined()
  })

  it('RUN_TRANSACTION applies N commands as one resulting document', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: sceneFixture() })
    actor.send({
      type: 'RUN_TRANSACTION',
      commands: [
        { name: 'createItem', args: { geometry: {} } },
        { name: 'createItem', args: { geometry: {} } },
      ],
    })

    expect(actor.getSnapshot().context.scene?.items).toHaveLength(2)
  })

  it('does nothing when no scene is loaded yet (no crash, no-op)', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'RUN_COMMAND', command: { name: 'createItem', args: { geometry: {} } } })

    expect(actor.getSnapshot().context.scene).toBeNull()
  })
})

describe('controllerMachine — panels', () => {
  it('OPEN_PANEL adds a panel without duplicating it', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'OPEN_PANEL', panel: 'decor' })
    actor.send({ type: 'OPEN_PANEL', panel: 'decor' })

    expect(actor.getSnapshot().context.openPanels).toEqual(['decor'])
  })

  it('CLOSE_PANEL removes just that panel', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'OPEN_PANEL', panel: 'decor' })
    actor.send({ type: 'OPEN_PANEL', panel: 'capsule' })
    actor.send({ type: 'CLOSE_PANEL', panel: 'decor' })

    expect(actor.getSnapshot().context.openPanels).toEqual(['capsule'])
  })
})

describe('controllerMachine — playing state', () => {
  it('TELCO_ACTION_REQUEST moves from idle to playing and emits playbackActiveChanged(active: true)', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    const activeChanges: boolean[] = []
    actor.on('playbackActiveChanged', (e) => activeChanges.push(e.active))

    actor.send({ type: 'TELCO_ACTION_REQUEST' })

    expect(actor.getSnapshot().matches('playing')).toBe(true)
    expect(activeChanges).toEqual([true])
  })

  it('TELCO_ACTION_REQUEST also flushes pending edits (emitFlushPending unchanged)', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    const flushes: unknown[] = []
    actor.on('flushPending', (e) => flushes.push(e))

    actor.send({ type: 'TELCO_ACTION_REQUEST' })

    expect(flushes).toHaveLength(1)
  })

  it('TELCO_ACTION_REQUEST moves from creating to playing too (root-level target, not nested under idle)', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'CREATE_MODE_ENTER', itemType: 'text', placementMode: 'transform' })
    actor.send({ type: 'TELCO_ACTION_REQUEST' })

    expect(actor.getSnapshot().matches('playing')).toBe(true)
  })

  it.each([
    ['TELCO_PAUSE_REQUEST', 'pause'],
    ['TELCO_REWIND_REQUEST', 'rewind'],
  ] as const)('%s asks the player to stop and leaves playing only once it has handed off', (type, command) => {
    const actor = createActor(controllerMachine).start()
    actor.send({ type: 'TELCO_ACTION_REQUEST' })
    const activeChanges: boolean[] = []
    const handoffs: string[] = []
    actor.on('playbackActiveChanged', (e) => activeChanges.push(e.active))
    actor.on('playbackHandoffRequested', (e) => handoffs.push(e.command))

    actor.send({ type })

    expect(actor.getSnapshot().value).toEqual({ playing: 'pausing' })
    expect(handoffs).toEqual([command])
    expect(activeChanges).toEqual([])

    actor.send({ type: 'PLAYBACK_HANDED_OFF', timelineMs: 0 })

    expect(actor.getSnapshot().value).toBe('idle')
    expect(activeChanges).toEqual([false])
  })

  it('keeps playing when Play comes before the player has handed off', () => {
    const actor = createActor(controllerMachine).start()
    actor.send({ type: 'TELCO_ACTION_REQUEST' })
    actor.send({ type: 'TELCO_REWIND_REQUEST' })

    actor.send({ type: 'TELCO_ACTION_REQUEST' })
    actor.send({ type: 'PLAYBACK_HANDED_OFF', timelineMs: 0 })

    expect(actor.getSnapshot().value).toEqual({ playing: 'running' })
  })

  it('forwards a rewind to the player outside playback without changing state', () => {
    const actor = createActor(controllerMachine).start()
    const handoffs: string[] = []
    actor.on('playbackHandoffRequested', (e) => handoffs.push(e.command))

    actor.send({ type: 'TELCO_REWIND_REQUEST' })

    expect(handoffs).toEqual(['rewind'])
    expect(actor.getSnapshot().value).toBe('idle')
  })

  it('SEEK also returns to idle (covers Stop and scrub-while-playing) and still emits seek', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'TELCO_ACTION_REQUEST' })
    const activeChanges: boolean[] = []
    const seeks: number[] = []
    actor.on('playbackActiveChanged', (e) => activeChanges.push(e.active))
    actor.on('seek', (e) => seeks.push(e.timelineMs))

    actor.send({ type: 'SEEK', timelineMs: 1200 })

    expect(actor.getSnapshot().value).toBe('idle')
    expect(activeChanges).toEqual([false])
    expect(seeks).toEqual([1200])
  })

  it('SEEK outside playing stays in the current state (unchanged root-level behaviour)', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    const seeks: number[] = []
    actor.on('seek', (e) => seeks.push(e.timelineMs))

    actor.send({ type: 'SEEK', timelineMs: 300 })

    expect(actor.getSnapshot().value).toBe('idle')
    expect(seeks).toEqual([300])
  })

  it('selection made while playing still applies (SELECT_ITEM is a root-level event, not gated by state)', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'TELCO_ACTION_REQUEST' })
    actor.send({ type: 'SELECT_ITEM', itemIds: ['item-1'] })

    expect(actor.getSnapshot().matches('playing')).toBe(true)
    expect(actor.getSnapshot().context.selection).toEqual({ itemIds: ['item-1'] })
  })
})

describe('controllerMachine — author editing gesture', () => {
  it('leaves reading during a gesture: seek, Play, pause, rewind, scene change, creation and history have no transition', () => {
    const actor = createActor(controllerMachine).start()
    const seeks: number[] = []
    const handoffs: string[] = []
    const flushes: string[] = []
    actor.on('seek', (e) => seeks.push(e.timelineMs))
    actor.on('playbackHandoffRequested', (e) => handoffs.push(e.command))
    actor.on('flushPending', (e) => flushes.push(e.type))

    actor.send({ type: 'AUTHOR_GESTURE_START' })
    expect(actor.getSnapshot().value).toBe('editing')

    actor.send({ type: 'SEEK', timelineMs: 1200 })
    actor.send({ type: 'SEEK_RELEASED', timelineMs: 1200 })
    actor.send({ type: 'TELCO_ACTION_REQUEST' })
    actor.send({ type: 'TELCO_PAUSE_REQUEST' })
    actor.send({ type: 'TELCO_REWIND_REQUEST' })
    actor.send({ type: 'SCENE_SWITCH_REQUEST', sceneSwitch: { prepare: async () => null, activate: async () => undefined } })
    actor.send({ type: 'CREATE_MODE_ENTER', itemType: 'bloc', placementMode: 'transform' })
    actor.send({ type: 'HISTORY_BOUNDARY' })

    expect(actor.getSnapshot().value).toBe('editing')
    expect(seeks).toEqual([])
    expect(handoffs).toEqual([])
    expect(flushes).toEqual([])
  })

  it('commits the gesture inside the phase, then returns to idle and announces each boundary', () => {
    const actor = createActor(controllerMachine).start()
    actor.send({ type: 'SCENE_LOADED', scene: keyedSceneFixture() })
    const changes: boolean[] = []
    actor.on('authorGestureChanged', (e) => changes.push(e.active))

    actor.send({ type: 'AUTHOR_GESTURE_START' })
    actor.send({ type: 'RUN_COMMAND', command: { name: 'moveKeyframe', args: { itemId: 'item-1', keyframeId: 'kf-b', timeMs: 1500 } } })
    expect(actor.getSnapshot().context.scene?.items[0]?.keyframes[1]?.timeMs).toBe(1500)
    actor.send({ type: 'AUTHOR_GESTURE_END' })

    expect(actor.getSnapshot().value).toBe('idle')
    expect(changes).toEqual([true, false])
  })

  it('does not start a gesture phase during playback', () => {
    const actor = createActor(controllerMachine).start()
    actor.send({ type: 'TELCO_ACTION_REQUEST' })
    actor.send({ type: 'AUTHOR_GESTURE_START' })
    expect(actor.getSnapshot().matches('playing')).toBe(true)
  })
})

describe('controllerMachine — zones visibility (ephemeral toggle)', () => {
  it('TOGGLE_ZONES_VISIBLE flips the flag', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    expect(actor.getSnapshot().context.zonesVisible).toBe(false)

    actor.send({ type: 'TOGGLE_ZONES_VISIBLE' })
    expect(actor.getSnapshot().context.zonesVisible).toBe(true)

    actor.send({ type: 'TOGGLE_ZONES_VISIBLE' })
    expect(actor.getSnapshot().context.zonesVisible).toBe(false)
  })
})

describe('controllerMachine — item tools follow the capsule, not the authoring mode', () => {
  it('chooses Décalage out of Zone mode, and starts each new selection on repositioning', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: sceneFixture() })

    actor.send({ type: 'SET_EDIT_GESTURE', gesture: 'offset' })
    expect(actor.getSnapshot().context.editGesture).toBe('offset')
    actor.send({ type: 'SELECT_ITEM', itemIds: ['item-1'] })
    expect(actor.getSnapshot().context.editGesture).toBeNull()

    actor.send({ type: 'SET_AUTHORING_MODE', mode: 'zone' })
    actor.send({ type: 'SET_EDIT_GESTURE', gesture: 'offset' })
    expect(actor.getSnapshot().context.editGesture).toBeNull()
  })
})

describe('controllerMachine — refused document command', () => {
  it('stops explicitly in the failed state, naming the command, without changing the document', () => {
    const scene: EditorScene = {
      ...sceneFixture(),
      rootCapsule: { kind: 'card', distribution: { mode: 'stagger' }, grid: { rows: 90, cols: 160 } },
      zones: {
        'zone-root': {
          id: 'zone-root', capsuleId: null, name: 'z1',
          surfaces: { portrait: { row: 1, col: 1, rowSpan: 1, colSpan: 1 }, landscape: { row: 1, col: 1, rowSpan: 1, colSpan: 1 } },
        },
      },
    }
    const actor = createActor(controllerMachine)
    const committed: unknown[] = []
    actor.on('documentCommitted', (event) => committed.push(event))
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene })
    const errors = console.error
    console.error = () => {}
    try {
      actor.send({ type: 'RUN_COMMAND', command: { name: 'setRootPlacementMode', args: { mode: 'transform' } } })
    } finally {
      console.error = errors
    }

    const snapshot = actor.getSnapshot()
    expect(snapshot.value).toBe('failed')
    expect(snapshot.status).toBe('done')
    expect(snapshot.context.failure).toMatchObject({ commandName: 'setRootPlacementMode' })
    expect(snapshot.context.failure?.message).toMatch(/root zones must be removed/)
    expect(snapshot.context.scene).toBe(scene)
    expect(committed).toEqual([])
  })

  it('names the refused command inside a transaction', () => {
    const actor = createActor(controllerMachine)
    actor.start()
    actor.send({ type: 'SCENE_LOADED', scene: sceneFixture() })
    const errors = console.error
    console.error = () => {}
    try {
      actor.send({ type: 'RUN_TRANSACTION', commands: [{ name: 'deleteItem', args: { itemId: 'missing' } }, {
        name: 'setDecor', args: { decorId: 'missing-decor', patch: {} },
      }] })
    } finally {
      console.error = errors
    }
    expect(actor.getSnapshot().value).toBe('failed')
    expect(actor.getSnapshot().context.failure?.commandName).toBe('setDecor')
  })
})

describe('controllerMachine — scene switch', () => {
  /** Builds switch steps whose completion each test releases explicitly. */
  function switchFixture() {
    const calls: string[] = []
    let resolvePrepare!: (scene: EditorScene | null) => void
    let resolveActivate!: () => void
    const sceneSwitch = {
      prepare: () => {
        calls.push('prepare')
        return new Promise<EditorScene | null>((resolve) => { resolvePrepare = resolve })
      },
      activate: () => {
        calls.push('activate')
        return new Promise<void>((resolve) => { resolveActivate = resolve })
      },
    }
    return {
      calls,
      request: { type: 'SCENE_SWITCH_REQUEST' as const, sceneSwitch },
      prepared: async (scene: EditorScene | null) => { resolvePrepare(scene); await Promise.resolve() },
      activated: async () => { resolveActivate(); await Promise.resolve() },
    }
  }

  const nextScene: EditorScene = { ...sceneFixture(), id: 'next-scene' }

  it('saves, loads, then waits for the activation before returning to idle', async () => {
    const actor = createActor(controllerMachine).start()
    actor.send({ type: 'SCENE_LOADED', scene: sceneFixture() })
    const loaded: string[] = []
    actor.on('sceneLoaded', ({ scene }) => loaded.push(scene.id))
    const steps = switchFixture()

    actor.send(steps.request)
    expect(actor.getSnapshot().value).toEqual({ switchingScene: 'preparing' })

    await steps.prepared(nextScene)
    expect(actor.getSnapshot().value).toEqual({ switchingScene: 'activating' })
    expect(actor.getSnapshot().context.currentSceneId).toBe('next-scene')
    expect(actor.getSnapshot().context.sceneSwitch).not.toBeNull()
    expect(loaded).toEqual(['next-scene'])

    await steps.activated()
    expect(actor.getSnapshot().value).toBe('idle')
    expect(actor.getSnapshot().context.sceneSwitch).toBeNull()
    actor.stop()
  })

  it('ignores Play, creation and a second choice while a switch is underway', async () => {
    const actor = createActor(controllerMachine).start()
    actor.send({ type: 'SCENE_LOADED', scene: sceneFixture() })
    const steps = switchFixture()
    const other = switchFixture()
    actor.send(steps.request)

    actor.send({ type: 'TELCO_ACTION_REQUEST' })
    actor.send({ type: 'CREATE_MODE_ENTER', itemType: 'text', placementMode: 'transform' })
    actor.send(other.request)

    expect(actor.getSnapshot().value).toEqual({ switchingScene: 'preparing' })
    expect(other.calls).toEqual([])
    actor.stop()
  })

  it('pauses a running playback before preparing the next scene', async () => {
    const actor = createActor(controllerMachine).start()
    actor.send({ type: 'SCENE_LOADED', scene: sceneFixture() })
    actor.send({ type: 'TELCO_ACTION_REQUEST' })
    const handoffs: string[] = []
    actor.on('playbackHandoffRequested', (e) => handoffs.push(e.command))
    const steps = switchFixture()

    actor.send(steps.request)

    expect(handoffs).toEqual(['pause'])
    expect(actor.getSnapshot().value).toEqual({ playing: 'pausing' })
    expect(steps.calls).toEqual([])

    actor.send({ type: 'PLAYBACK_HANDED_OFF', timelineMs: 400 })

    expect(actor.getSnapshot().value).toEqual({ switchingScene: 'preparing' })
    expect(steps.calls).toEqual(['prepare'])
    actor.stop()
  })

  it.each(['idle', 'playing'] as const)('keeps the current scene, stopped, when preparation fails from %s', async (from) => {
    const actor = createActor(controllerMachine).start()
    actor.send({ type: 'SCENE_LOADED', scene: sceneFixture() })
    if (from === 'playing') actor.send({ type: 'TELCO_ACTION_REQUEST' })
    const steps = switchFixture()
    actor.send(steps.request)
    if (from === 'playing') actor.send({ type: 'PLAYBACK_HANDED_OFF', timelineMs: 400 })

    await steps.prepared(null)

    expect(actor.getSnapshot().value).toBe('idle')
    expect(actor.getSnapshot().context.currentSceneId).toBe('scene-1')
    expect(actor.getSnapshot().context.sceneSwitch).toBeNull()
    actor.stop()
  })
})
