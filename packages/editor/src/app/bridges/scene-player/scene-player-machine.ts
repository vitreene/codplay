import { assign, fromPromise, raise, setup } from 'xstate'
import type { CodPlayInstance } from 'codplay'
import type { ItemHold, StyleDefaultCapture } from '../../../builder-v2/types'
import type { EditorScene } from '../../commands/types'

/**
 * Cycle of the editor's player instance (M5, `plan/2026-11-24-revue-interface-items-plan.md`). Two
 * regions: `build` stages the instance of a document, `presentation` publishes it, seeks it and
 * starts its playback. A newer request re-enters the state whose actor it replaces: the replaced
 * actor's abort signal stops its work, instead of revision counters compared after each await.
 */

/** The instance shown on the scene host, with what its replacement must release. */
export type PublishedScene = Readonly<{
  scene: EditorScene
  /** The item this variant holds still during an editing gesture, or null for the normal scene. */
  hold: ItemHold | null
  instance: CodPlayInstance
  root: HTMLElement
  resourceUrls: readonly string[]
  styleSheet: string
  preRollMs: number
}>

/** An instance built and staged for one document, ready to replace the published one. */
export type StagedScene = PublishedScene & Readonly<{
  durationMs: number
  styleDefaultsByItem: ReadonlyMap<string, StyleDefaultCapture>
}>

export type ScenePlayerContext = Readonly<{
  /** Document whose instance is being built, while `build.building`. */
  target: EditorScene | null
  published: PublishedScene | null
  /** Author time of the latest seek or playback reconciliation, presented after each publication. */
  authorTimeMs: number
  /** Play was asked while the instance could not start yet (building or seeking). */
  playQueued: boolean
  /** Hold wanted now: set by an editing gesture on an item a `move` places, cleared at its end. */
  holding: ItemHold | null
  /** Hold of the build underway. */
  targetHold: ItemHold | null
}>

export type ScenePlayerEvent =
  /** Builds a document's instance, unless it is already published or being built. */
  | { type: 'BUILD_REQUESTED'; scene: EditorScene }
  /** A committed document: rebuilt when it differs from the published one; Play follows if wanted. */
  | { type: 'SCENE_COMMITTED'; scene: EditorScene }
  /** A newly loaded document: another document's instance is closed first; time returns to 0. */
  | { type: 'SCENE_LOADED'; scene: EditorScene }
  | { type: 'SEEK'; timelineMs: number }
  /** The controller entered playback. */
  | { type: 'PLAY_REQUESTED'; scene: EditorScene | null }
  /** The controller left playback: a queued or starting Play is withdrawn. */
  | { type: 'PLAY_WITHDRAWN' }
  /** Natural playback moved the author time. */
  | { type: 'TIME_RECONCILED'; timelineMs: number }
  /** The edited story changed: the author time counts from another zero, without a new instance. */
  | { type: 'TIME_BASE_CHANGED' }
  /** Internal: a staged instance replaces the published one. */
  | { type: 'PUBLISH'; staged: StagedScene }
  /** An editing gesture neutralizes the reading of one item: a variant holds it still (P1). */
  | { type: 'HOLD_REQUESTED'; scene: EditorScene; hold: ItemHold }
  /** The gesture ended: the normal scene of this document comes back. */
  | { type: 'HOLD_RELEASED'; scene: EditorScene }

/** Default implementations; the bridge provides the real ones (`machine.provide`). */
export const scenePlayerMachine = setup({
  types: {
    context: {} as ScenePlayerContext,
    events: {} as ScenePlayerEvent,
  },
  actors: {
    /** Builds, preloads, probes and stages one document's instance; null when it cannot be shown. */
    buildScene: fromPromise<StagedScene | null, { scene: EditorScene; hold: ItemHold | null }>(async () => null),
    /** Presents one author time; true when the instance reached exactly that time. */
    seekScene: fromPromise<boolean, { instance: CodPlayInstance; timelineMs: number }>(async () => false),
    /** Starts playback from the presented pose, repairing it first when it drifted. */
    startPlayback: fromPromise<void, { published: PublishedScene; authorTimeMs: number }>(async () => undefined),
  },
  actions: {
    /** Shows the staged instance and releases the replaced one. */
    publish: (_, _params: { staged: StagedScene; previous: PublishedScene | null }) => undefined,
    /** Destroys the published instance and empties the scene host. */
    close: (_, _params: { published: PublishedScene | null }) => undefined,
    /** Gives the scene stylesheet back to the published document after an abandoned build. */
    restoreStyleSheet: (_, _params: { published: PublishedScene | null }) => undefined,
    /** Tells the controller that the requested time is presented. */
    notifySeekApplied: () => undefined,
    /** Binds the published instance to the player facade again, with the time base of the edited story. */
    rebindTimeBase: (_, _params: { published: PublishedScene | null }) => undefined,
  },
  guards: {
    /** The controller is in `playing.running`. */
    playbackRequested: () => false,
  },
}).createMachine({
  id: 'scenePlayer',
  type: 'parallel',
  context: { target: null, published: null, authorTimeMs: 0, playQueued: false, holding: null, targetHold: null },
  on: {
    BUILD_REQUESTED: [
      { guard: ({ context, event }) => context.target === event.scene && context.targetHold === context.holding },
      // Back to the published document while an older build stages: that build may not publish
      // over it, nor may a Play queued behind it start.
      {
        guard: ({ context, event }) => context.published?.scene === event.scene
          && context.published.hold === context.holding && context.target !== null,
        target: '.build.idle',
        actions: [
          assign({ target: null, targetHold: null, playQueued: false }),
          { type: 'restoreStyleSheet', params: ({ context }) => ({ published: context.published }) },
        ],
      },
      { guard: ({ context, event }) => context.published?.scene === event.scene && context.published.hold === context.holding },
      {
        target: '.build.building',
        reenter: true,
        actions: assign({ target: ({ event }) => event.scene, targetHold: ({ context }) => context.holding }),
      },
    ],
    HOLD_REQUESTED: {
      actions: [
        assign({ holding: ({ event }) => event.hold }),
        raise(({ event }) => ({ type: 'BUILD_REQUESTED' as const, scene: event.scene })),
      ],
    },
    HOLD_RELEASED: {
      guard: ({ context }) => context.holding !== null,
      actions: [
        assign({ holding: null }),
        raise(({ event }) => ({ type: 'BUILD_REQUESTED' as const, scene: event.scene })),
      ],
    },
    SCENE_COMMITTED: [
      { guard: ({ context, event }) => context.published?.scene === event.scene },
      // A document committed during playback plays once rebuilt.
      {
        guard: 'playbackRequested',
        actions: [
          assign({ playQueued: true }),
          raise(({ event }) => ({ type: 'BUILD_REQUESTED' as const, scene: event.scene })),
        ],
      },
      { actions: raise(({ event }) => ({ type: 'BUILD_REQUESTED' as const, scene: event.scene })) },
    ],
    SCENE_LOADED: [
      {
        guard: ({ context, event }) => context.published !== null && context.published.scene.id !== event.scene.id,
        target: ['.build.idle', '.presentation.empty'],
        actions: [
          { type: 'close', params: ({ context }) => ({ published: context.published }) },
          assign({ target: null, targetHold: null, published: null, playQueued: false, authorTimeMs: 0, holding: null }),
          raise(({ event }) => ({ type: 'BUILD_REQUESTED' as const, scene: event.scene })),
        ],
      },
      {
        actions: [
          assign({ authorTimeMs: 0 }),
          raise(({ event }) => ({ type: 'BUILD_REQUESTED' as const, scene: event.scene })),
        ],
      },
    ],
    SEEK: { actions: assign({ authorTimeMs: ({ event }) => event.timelineMs }) },
    TIME_RECONCILED: { actions: assign({ authorTimeMs: ({ event }) => event.timelineMs }) },
    TIME_BASE_CHANGED: { actions: { type: 'rebindTimeBase', params: ({ context }) => ({ published: context.published }) } },
    PLAY_WITHDRAWN: { actions: assign({ playQueued: false }) },
    PLAY_REQUESTED: [
      // Nothing to play without a document.
      { guard: ({ event }) => event.scene === null },
      { actions: [assign({ playQueued: true }), raise(({ event }) => ({ type: 'BUILD_REQUESTED' as const, scene: event.scene! }))] },
    ],
  },
  states: {
    build: {
      initial: 'idle',
      states: {
        idle: {},
        building: {
          invoke: {
            src: 'buildScene',
            input: ({ context }) => ({ scene: context.target!, hold: context.targetHold }),
            onDone: [
              { guard: ({ event }) => event.output === null, target: 'idle', actions: assign({ target: null, targetHold: null }) },
              {
                target: 'idle',
                actions: [
                  assign({ target: null, targetHold: null }),
                  raise(({ event }) => ({ type: 'PUBLISH' as const, staged: event.output! })),
                ],
              },
            ],
            onError: {
              target: 'idle',
              actions: [assign({ target: null, targetHold: null }), ({ event }) => console.error('[scenePlayer bridge] V2 rebuild failed', event.error)],
            },
          },
        },
      },
    },
    presentation: {
      initial: 'empty',
      on: {
        PUBLISH: {
          target: '.published.seeking',
          reenter: true,
          actions: [
            { type: 'publish', params: ({ context, event }) => ({ staged: event.staged, previous: context.published }) },
            assign({ published: ({ event }) => event.staged }),
          ],
        },
      },
      states: {
        empty: {},
        published: {
          initial: 'seeking',
          on: {
            SEEK: { target: '.seeking', reenter: true, actions: assign({ authorTimeMs: ({ event }) => event.timelineMs }) },
          },
          states: {
            idle: {
              on: {
                PLAY_REQUESTED: [
                  { guard: ({ event }) => event.scene === null },
                  // The published instance already shows this document: Play keeps it.
                  {
                    guard: ({ context, event }) => context.published?.scene === event.scene && context.target === null,
                    target: 'starting',
                  },
                  { actions: [assign({ playQueued: true }), raise(({ event }) => ({ type: 'BUILD_REQUESTED' as const, scene: event.scene! }))] },
                ],
              },
            },
            seeking: {
              invoke: {
                src: 'seekScene',
                input: ({ context }) => ({ instance: context.published!.instance, timelineMs: context.authorTimeMs }),
                onDone: [
                  {
                    guard: ({ context, event }) => event.output && context.playQueued && context.target === null,
                    target: 'starting',
                    actions: 'notifySeekApplied',
                  },
                  { guard: ({ event }) => event.output, target: 'idle', actions: 'notifySeekApplied' },
                  { guard: ({ context }) => context.playQueued && context.target === null, target: 'starting' },
                  { target: 'idle' },
                ],
                onError: { target: 'idle' },
              },
              on: {
                // Play waits for the seek underway, then starts from the pose it presents.
                PLAY_REQUESTED: [
                  { guard: ({ event }) => event.scene === null },
                  {
                    guard: ({ context, event }) => context.published?.scene === event.scene,
                    actions: assign({ playQueued: true }),
                  },
                  { actions: [assign({ playQueued: true }), raise(({ event }) => ({ type: 'BUILD_REQUESTED' as const, scene: event.scene! }))] },
                ],
              },
            },
            starting: {
              entry: assign({ playQueued: false }),
              invoke: {
                src: 'startPlayback',
                input: ({ context }) => ({ published: context.published!, authorTimeMs: context.authorTimeMs }),
                onDone: { target: 'idle' },
                onError: { target: 'idle' },
              },
              on: {
                PLAY_WITHDRAWN: { target: 'idle', actions: assign({ playQueued: false }) },
              },
            },
          },
        },
      },
    },
  },
})
