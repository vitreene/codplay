import { assign, emit, fromPromise, not, setup, stateIn, waitFor } from 'xstate'
import type { Actor, AnyActorRef, SnapshotFrom } from 'xstate'
import type { EditorScene } from '../commands/types'

/**
 * Phases of the local SQLite persistence: what each scene's writer is doing, whether a loaded
 * document is being activated, whether a scene is being deleted, and the outcome shown to the author.
 * The machines own the phases only; the revisions, the caches and the requests belong to
 * `EditorScenePersistence`, which hands them over as ports.
 */

// ─── Writer of one scene ────────────────────────────────────────────────────

/** Writes one snapshot of one scene; rejects when the write fails. */
export type SnapshotWriter = (scene: EditorScene) => Promise<void>

/**
 * Serializes the writes of one scene: one request in flight, and the snapshots that arrive meanwhile
 * replaced by the newest one, written next.
 */
export const sceneWriterMachine = setup({
  types: {
    context: {} as { write: SnapshotWriter; writing: EditorScene | null; pending: EditorScene | null },
    events: {} as { type: 'SNAPSHOT'; scene: EditorScene },
    input: {} as { write: SnapshotWriter },
    emitted: {} as
      /** A snapshot is saved; `superseded` says a newer one waits to be written. */
      | { type: 'written'; scene: EditorScene; superseded: boolean }
      /** A snapshot could not be saved; the newest waiting one is still written. */
      | { type: 'writeFailed'; scene: EditorScene; error: unknown },
  },
  actors: {
    write: fromPromise(({ input }: { input: { write: SnapshotWriter; scene: EditorScene } }) => input.write(input.scene)),
  },
}).createMachine({
  id: 'sceneWriter',
  context: ({ input }) => ({ write: input.write, writing: null, pending: null }),
  initial: 'idle',
  states: {
    idle: {
      on: { SNAPSHOT: { target: 'writing', actions: assign({ writing: ({ event }) => event.scene }) } },
    },
    writing: {
      invoke: {
        src: 'write',
        input: ({ context }) => ({ write: context.write, scene: context.writing! }),
        onDone: [
          {
            guard: ({ context }) => context.pending !== null,
            target: 'writing',
            reenter: true,
            actions: [
              emit(({ context }) => ({ type: 'written' as const, scene: context.writing!, superseded: true })),
              assign(({ context }) => ({ writing: context.pending, pending: null })),
            ],
          },
          {
            target: 'idle',
            actions: [
              emit(({ context }) => ({ type: 'written' as const, scene: context.writing!, superseded: false })),
              assign({ writing: null }),
            ],
          },
        ],
        onError: [
          {
            guard: ({ context }) => context.pending !== null,
            target: 'writing',
            reenter: true,
            actions: [
              emit(({ context, event }) => ({ type: 'writeFailed' as const, scene: context.writing!, error: event.error })),
              assign(({ context }) => ({ writing: context.pending, pending: null })),
            ],
          },
          {
            target: 'idle',
            actions: [
              emit(({ context, event }) => ({ type: 'writeFailed' as const, scene: context.writing!, error: event.error })),
              assign({ writing: null }),
            ],
          },
        ],
      },
      on: { SNAPSHOT: { actions: assign({ pending: ({ event }) => event.scene }) } },
    },
  },
})

export type SceneWriter = Actor<typeof sceneWriterMachine>

// ─── Persistence as a whole ─────────────────────────────────────────────────

export type PersistenceStatusKind = 'ready' | 'warning' | 'error'

/** The requests the phases run; each one answers by itself for its failures and never rejects. */
export type PersistencePorts = Readonly<{
  /** Makes a loaded document the active one, saving it first when it has no stored revision. */
  activate: (scene: EditorScene) => Promise<void>
  /** Deletes a saved scene once its writes reached the database; resolves to the scene that replaces it, null on failure. */
  remove: (sceneId: string) => Promise<EditorScene | null>
}>

/**
 * Three independent phases: the outcome shown to the author (a deletion is refused while it is an
 * error), the activation of the loaded document (the latest load replaces a running one), and the
 * deletion of a scene.
 */
export const persistenceMachine = setup({
  types: {
    context: {} as {
      ports: PersistencePorts
      message: string
      ephemeralSourceCount: number
      activating: EditorScene | null
      deletingSceneId: string | null
      removed: EditorScene | null
    },
    events: {} as
      | { type: 'STATUS_SET'; kind: PersistenceStatusKind; message: string; ephemeralSourceCount: number }
      | { type: 'ACTIVATION_REQUESTED'; scene: EditorScene }
      | { type: 'DELETE_REQUESTED'; sceneId: string },
    input: {} as PersistencePorts,
  },
  actors: {
    activateScene: fromPromise(({ input }: { input: () => Promise<void> }) => input()),
    removeScene: fromPromise(({ input }: { input: () => Promise<EditorScene | null> }) => input()),
  },
  guards: {
    outcomeIsError: stateIn({ outcome: 'error' }),
  },
  actions: {
    setStatus: assign({
      message: ({ event }) => (event.type === 'STATUS_SET' ? event.message : ''),
      ephemeralSourceCount: ({ event }) => (event.type === 'STATUS_SET' ? event.ephemeralSourceCount : 0),
    }),
    requestActivation: assign({ activating: ({ event }) => (event.type === 'ACTIVATION_REQUESTED' ? event.scene : null) }),
  },
}).createMachine({
  id: 'persistence',
  type: 'parallel',
  context: ({ input }) => ({
    ports: input,
    message: 'Connexion à la base SQLite locale…',
    ephemeralSourceCount: 0,
    activating: null,
    deletingSceneId: null,
    removed: null,
  }),
  states: {
    outcome: {
      initial: 'ready',
      on: {
        STATUS_SET: [
          { guard: ({ event }) => event.kind === 'error', target: '.error', actions: 'setStatus' },
          { guard: ({ event }) => event.kind === 'warning', target: '.warning', actions: 'setStatus' },
          { target: '.ready', actions: 'setStatus' },
        ],
      },
      states: { ready: {}, warning: {}, error: {} },
    },
    activation: {
      initial: 'idle',
      states: {
        idle: { on: { ACTIVATION_REQUESTED: { target: 'activating', actions: 'requestActivation' } } },
        activating: {
          on: { ACTIVATION_REQUESTED: { target: 'activating', reenter: true, actions: 'requestActivation' } },
          invoke: {
            src: 'activateScene',
            input: ({ context }) => () => context.ports.activate(context.activating!),
            onDone: { target: 'idle', actions: assign({ activating: null }) },
          },
        },
      },
    },
    deletion: {
      initial: 'idle',
      states: {
        idle: {
          on: {
            DELETE_REQUESTED: {
              guard: not('outcomeIsError'),
              target: 'deleting',
              actions: assign({ deletingSceneId: ({ event }) => event.sceneId, removed: null }),
            },
          },
        },
        deleting: {
          invoke: {
            src: 'removeScene',
            input: ({ context }) => () => context.ports.remove(context.deletingSceneId!),
            onDone: { target: 'idle', actions: assign({ removed: ({ event }) => event.output, deletingSceneId: null }) },
          },
        },
      },
    },
  },
})

export type PersistenceActor = Actor<typeof persistenceMachine>

/** The outcome shown to the author, read from the states of the machine. */
export function outcomeOf(snapshot: SnapshotFrom<typeof persistenceMachine>): Readonly<{ kind: PersistenceStatusKind; message: string; ephemeralSourceCount: number }> {
  const kind = snapshot.matches({ outcome: 'error' }) ? 'error' : snapshot.matches({ outcome: 'warning' }) ? 'warning' : 'ready'
  return { kind, message: snapshot.context.message, ephemeralSourceCount: snapshot.context.ephemeralSourceCount }
}

/** Resolves when the actor reaches a state, however long the requests it waits for take. */
export function untilState<Actor extends AnyActorRef>(actor: Actor, predicate: (snapshot: SnapshotFrom<Actor>) => boolean): Promise<SnapshotFrom<Actor>> {
  return waitFor(actor, predicate, { timeout: Infinity })
}
