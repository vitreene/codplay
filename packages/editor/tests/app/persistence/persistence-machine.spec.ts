import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import type { EditorScene } from '../../../src/app/commands/types'
import {
  outcomeOf,
  persistenceMachine,
  sceneWriterMachine,
  untilState,
  type PersistencePorts,
} from '../../../src/app/persistence/persistence-machine'

/** A document that only carries its id and a mark telling its snapshots apart. */
function snapshot(id: string, mark: string): EditorScene {
  return {
    id,
    meta: { title: mark, durationMs: 1000, durationSource: 'arbitrary', timeUnit: 's', capsuleOrder: 'forward' },
    items: [],
    contents: {},
    decors: {},
    zones: {},
    markerTracks: {},
  }
}

/** A request the test settles by hand, so that the phases can be observed while it is in flight. */
function deferred<Value = void>() {
  let resolve!: (value: Value) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<Value>((onResolve, onReject) => { resolve = onResolve; reject = onReject })
  return { promise, resolve, reject }
}

describe('the writer of one scene', () => {
  /** A writer whose requests wait for the test, with what it reports recorded in order. */
  function startWriter() {
    const requests: Array<{ scene: EditorScene; settle: ReturnType<typeof deferred> }> = []
    const writer = createActor(sceneWriterMachine, {
      input: {
        write: (scene) => {
          const settle = deferred()
          requests.push({ scene, settle })
          return settle.promise
        },
      },
    })
    const reports: string[] = []
    writer.on('written', ({ scene, superseded }) => reports.push(`written:${scene.meta.title}${superseded ? ':superseded' : ''}`))
    writer.on('writeFailed', ({ scene }) => reports.push(`failed:${scene.meta.title}`))
    writer.start()
    return { writer, requests, reports }
  }

  it('writes one snapshot at a time and keeps only the newest of those that arrive meanwhile', async () => {
    const { writer, requests, reports } = startWriter()
    writer.send({ type: 'SNAPSHOT', scene: snapshot('scene', 'first') })
    writer.send({ type: 'SNAPSHOT', scene: snapshot('scene', 'second') })
    writer.send({ type: 'SNAPSHOT', scene: snapshot('scene', 'third') })
    expect(requests.map((request) => request.scene.meta.title)).toEqual(['first'])
    expect(writer.getSnapshot().matches('writing')).toBe(true)

    requests[0]!.settle.resolve()
    await untilState(writer, () => requests.length === 2)
    expect(requests.map((request) => request.scene.meta.title)).toEqual(['first', 'third'])

    requests[1]!.settle.resolve()
    await untilState(writer, (state) => state.matches('idle'))
    expect(reports).toEqual(['written:first:superseded', 'written:third'])
  })

  it('reports a failed write and still writes the newest snapshot that waits', async () => {
    const { writer, requests, reports } = startWriter()
    writer.send({ type: 'SNAPSHOT', scene: snapshot('scene', 'first') })
    writer.send({ type: 'SNAPSHOT', scene: snapshot('scene', 'second') })

    requests[0]!.settle.reject(new Error('conflict'))
    await untilState(writer, () => requests.length === 2)
    requests[1]!.settle.resolve()
    await untilState(writer, (state) => state.matches('idle'))
    expect(reports).toEqual(['failed:first', 'written:second'])
  })

  it('is idle again, and ready for the next snapshot, once everything is written', async () => {
    const { writer, requests } = startWriter()
    writer.send({ type: 'SNAPSHOT', scene: snapshot('scene', 'first') })
    requests[0]!.settle.resolve()
    await untilState(writer, (state) => state.matches('idle'))
    writer.send({ type: 'SNAPSHOT', scene: snapshot('scene', 'later') })
    expect(requests.map((request) => request.scene.meta.title)).toEqual(['first', 'later'])
  })
})

describe('the phases of the persistence', () => {
  /** The phases with requests the test settles by hand. */
  function startPhases() {
    const activations: Array<{ scene: EditorScene; settle: ReturnType<typeof deferred> }> = []
    const removals: Array<{ sceneId: string; settle: ReturnType<typeof deferred<EditorScene | null>> }> = []
    const ports: PersistencePorts = {
      activate: (scene) => {
        const settle = deferred()
        activations.push({ scene, settle })
        return settle.promise
      },
      remove: (sceneId) => {
        const settle = deferred<EditorScene | null>()
        removals.push({ sceneId, settle })
        return settle.promise
      },
    }
    const phases = createActor(persistenceMachine, { input: ports })
    phases.start()
    return { phases, activations, removals }
  }

  it('shows the outcome as a state: ready, warning or error, with its message', () => {
    const { phases } = startPhases()
    expect(outcomeOf(phases.getSnapshot())).toEqual({ kind: 'ready', message: 'Connexion à la base SQLite locale…', ephemeralSourceCount: 0 })
    phases.send({ type: 'STATUS_SET', kind: 'warning', message: 'blob', ephemeralSourceCount: 2 })
    expect(outcomeOf(phases.getSnapshot())).toEqual({ kind: 'warning', message: 'blob', ephemeralSourceCount: 2 })
    phases.send({ type: 'STATUS_SET', kind: 'error', message: 'échec', ephemeralSourceCount: 0 })
    expect(outcomeOf(phases.getSnapshot()).kind).toBe('error')
  })

  it('stays activating until the latest loaded scene is activated, whatever the earlier one does', async () => {
    const { phases, activations } = startPhases()
    phases.send({ type: 'ACTIVATION_REQUESTED', scene: snapshot('first', 'first') })
    phases.send({ type: 'ACTIVATION_REQUESTED', scene: snapshot('second', 'second') })
    expect(activations.map((activation) => activation.scene.id)).toEqual(['first', 'second'])

    activations[0]!.settle.resolve()
    await Promise.resolve()
    expect(phases.getSnapshot().matches({ activation: 'activating' })).toBe(true)

    activations[1]!.settle.resolve()
    await untilState(phases, (state) => state.matches({ activation: 'idle' }))
  })

  it('deletes one scene at a time and hands over the scene that replaces it', async () => {
    const { phases, removals } = startPhases()
    const replacement = snapshot('other', 'other')
    phases.send({ type: 'DELETE_REQUESTED', sceneId: 'gone' })
    phases.send({ type: 'DELETE_REQUESTED', sceneId: 'second' })
    expect(removals.map((removal) => removal.sceneId)).toEqual(['gone'])
    expect(phases.getSnapshot().context.deletingSceneId).toBe('gone')

    removals[0]!.settle.resolve(replacement)
    await untilState(phases, (state) => state.matches({ deletion: 'idle' }))
    expect(phases.getSnapshot().context.removed).toBe(replacement)
    expect(phases.getSnapshot().context.deletingSceneId).toBeNull()
  })

  it('refuses a deletion while the outcome is an error, and accepts it again once the error is over', () => {
    const { phases, removals } = startPhases()
    phases.send({ type: 'STATUS_SET', kind: 'error', message: 'échec', ephemeralSourceCount: 0 })
    phases.send({ type: 'DELETE_REQUESTED', sceneId: 'gone' })
    expect(removals).toEqual([])
    expect(phases.getSnapshot().matches({ deletion: 'idle' })).toBe(true)

    phases.send({ type: 'STATUS_SET', kind: 'ready', message: 'ok', ephemeralSourceCount: 0 })
    phases.send({ type: 'DELETE_REQUESTED', sceneId: 'gone' })
    expect(removals.map((removal) => removal.sceneId)).toEqual(['gone'])
  })
})
