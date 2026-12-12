import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { sequenceEditorMachine } from '../../src/sequence-editor/machine'
import type { EditorScene } from '../../src/sequence-editor/types'

/** An empty 10 s scene: only the playhead, the play range and the playback end matter here. */
function scene(): EditorScene {
  return {
    id: 'playback-phases',
    meta: { title: 'Phases', durationMs: 10_000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    items: [],
    contents: {},
    decors: {},
    zones: {},
    markerTracks: {},
  }
}

/** The timeline machine, with what it asks of the player recorded in order. */
function started() {
  const actor = createActor(sequenceEditorMachine, { input: { scene: scene() } })
  const asked: string[] = []
  actor.on('playheadRelayed', (event) => asked.push(`relay:${event.timeMs}`))
  actor.on('loopRestartRequested', (event) => asked.push(`restart:${event.inMs}`))
  actor.on('pauseRequested', () => asked.push('pause'))
  actor.start()
  return { actor, asked }
}

describe('timeline machine — the time given to the player', () => {
  it('relays nothing before the mount presents the playhead for the first time', () => {
    const { actor, asked } = started()
    actor.send({ type: 'PLAYHEAD.SET', timeMs: 3000 })
    expect(asked).toEqual([])
    actor.send({ type: 'PLAYHEAD.RELAY' })
    expect(asked).toEqual(['relay:3000'])
  })

  it('relays an author time once, and not again while it is unchanged', () => {
    const { actor, asked } = started()
    actor.send({ type: 'PLAYHEAD.RELAY' })
    actor.send({ type: 'PLAYHEAD.SET', timeMs: 2000 })
    actor.send({ type: 'PLAYHEAD.SET', timeMs: 2000 })
    expect(asked).toEqual(['relay:0', 'relay:2000'])
  })

  it('relays the time the playhead takes whatever moves it, within the scene', () => {
    const { actor, asked } = started()
    actor.send({ type: 'PLAYHEAD.RELAY' })
    actor.send({ type: 'PLAYHEAD.SET', timeMs: 99_000 })
    expect(asked).toEqual(['relay:0', 'relay:10000'])
  })

  it('relays the keyframe time the playhead takes when a keyframe is selected', () => {
    const withKeyframe = scene()
    withKeyframe.items.push({
      id: 'title', type: 'text', label: 'Title', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: 'decor',
      keyframes: [{ id: 'kf-1', timeMs: 4000, decorId: 'decor', channel: 'pose' }],
    })
    const actor = createActor(sequenceEditorMachine, { input: { scene: withKeyframe } })
    const asked: number[] = []
    actor.on('playheadRelayed', (event) => asked.push(event.timeMs))
    actor.start()
    actor.send({ type: 'PLAYHEAD.RELAY' })
    actor.send({ type: 'KEYFRAME.SELECT', trackId: 'title', keyframeId: 'kf-1' })
    expect(asked).toEqual([0, 4000])
  })

  it('adopts a time reconciled from the player without relaying it, and relays a return to the time relayed before', () => {
    const { actor, asked } = started()
    actor.send({ type: 'PLAYHEAD.RELAY' })
    actor.send({ type: 'PLAYHEAD.RECONCILE', timelineMs: 10_000 })
    expect(asked).toEqual(['relay:0'])
    actor.send({ type: 'PLAYHEAD.SET', timeMs: 0 })
    expect(asked).toEqual(['relay:0', 'relay:0'])
  })
})

describe('timeline machine — Stop', () => {
  /** The machine with its playhead already relayed at `timeMs`. */
  function relayedAt(timeMs: number) {
    const fixture = started()
    fixture.actor.send({ type: 'PLAYHEAD.SET', timeMs })
    fixture.actor.send({ type: 'PLAYHEAD.RELAY' })
    fixture.asked.length = 0
    return fixture
  }

  it('gives the player the stop time when the playhead was elsewhere', () => {
    const { actor, asked } = relayedAt(5000)
    actor.send({ type: 'PLAYHEAD.STOP', timeMs: 0, presentedByPlayer: false })
    expect(actor.getSnapshot().context.playheadMs).toBe(0)
    expect(asked).toEqual(['relay:0'])
  })

  it('gives the player the stop time again when the playhead already was there but the player shows another frame', () => {
    const { actor, asked } = relayedAt(0)
    actor.send({ type: 'PLAYHEAD.STOP', timeMs: 0, presentedByPlayer: false })
    expect(asked).toEqual(['relay:0'])
  })

  it('does nothing more when the idle player already presents the stop time that was relayed', () => {
    const { actor, asked } = relayedAt(0)
    actor.send({ type: 'PLAYHEAD.STOP', timeMs: 0, presentedByPlayer: true })
    expect(asked).toEqual([])
  })

  it('gives the player the stop time when it presents it but was not given it by the editor', () => {
    const { actor, asked } = relayedAt(4000)
    actor.send({ type: 'PLAYHEAD.STOP', timeMs: 0, presentedByPlayer: true })
    expect(asked).toEqual(['relay:0'])
  })
})

describe('timeline machine — the end of the playback', () => {
  it('pauses at the end of the scene when no range is active, even if the loop is on', () => {
    const { actor, asked } = started()
    actor.send({ type: 'PLAYRANGE.LOOP_TOGGLE' })
    actor.send({ type: 'PLAYBACK.END_REACHED' })
    expect(asked).toEqual(['pause'])
  })

  it('pauses at the end of a range that does not loop', () => {
    const { actor, asked } = started()
    actor.send({ type: 'PLAYRANGE.SET', inMs: 2000, outMs: 6000 })
    actor.send({ type: 'PLAYBACK.END_REACHED' })
    expect(asked).toEqual(['pause'])
  })

  it('restarts a looping range once, however many ends are reported while the restart is under way', () => {
    const { actor, asked } = started()
    actor.send({ type: 'PLAYRANGE.SET', inMs: 2000, outMs: 6000 })
    actor.send({ type: 'PLAYRANGE.LOOP_TOGGLE' })
    actor.send({ type: 'PLAYBACK.END_REACHED' })
    actor.send({ type: 'PLAYBACK.END_REACHED' })
    expect(asked).toEqual(['restart:2000'])
    expect(actor.getSnapshot().context.loopRestarting).toBe(true)
  })

  it('restarts again at the next end once the restart is over', () => {
    const { actor, asked } = started()
    actor.send({ type: 'PLAYRANGE.SET', inMs: 2000, outMs: 6000 })
    actor.send({ type: 'PLAYRANGE.LOOP_TOGGLE' })
    actor.send({ type: 'PLAYBACK.END_REACHED' })
    actor.send({ type: 'LOOP.RESTART_DONE' })
    expect(actor.getSnapshot().context.loopRestarting).toBe(false)
    actor.send({ type: 'PLAYBACK.END_REACHED' })
    expect(asked).toEqual(['restart:2000', 'restart:2000'])
  })
})
