import { describe, expect, it } from 'vitest'
import type { ComponentActionOccurrence } from 'codplay'
import {
  AVATAR_COMPONENTS,
  AvatarExpressionComponent,
  AvatarGazeComponent,
  AvatarGestureComponent,
  AvatarIdleComponent,
  AvatarLipSyncComponent,
  AvatarMoodComponent,
  AvatarMotionComponent,
} from '../../src'
import {
  validateAvatarExpression,
  validateAvatarGesture,
  validateAvatarInitial,
} from '../../src/avatar/components/avatar-validation'
import { ContributionStore } from '../../src/avatar/controller/contribution-store'

/** One occurrence of an action, as the player lists it in `activeActions`. */
function occurrence(name: string, startAt: number, action: Record<string, unknown> = {}): ComponentActionOccurrence {
  return { name, startAt, elapsedMs: 0, action, eventSeq: startAt } as ComponentActionOccurrence
}

/** Builds a feature perso with its initial data, updates it once and returns what it told the avatar. */
function contribute<Component extends { update: (input: never) => void; destroy: () => void }>(
  Class: new (input: never) => Component,
  initial: Record<string, unknown>,
  activeActions: readonly ComponentActionOccurrence[],
): { contribution: ReturnType<ContributionStore['list']>[number]; store: ContributionStore; component: Component } {
  const store = new ContributionStore()
  const component = new Class({ services: {}, perso: { id: 'perso', storyId: 'main', initial } } as never)
  component.update({ state: initial, timeMs: 0, target: store, activeActions } as never)
  return { contribution: store.list()[0]!, store, component }
}

/** A validation context that keeps the codes of the diagnostics it receives. */
function collector(actionName?: string): { codes: string[]; context: Parameters<typeof validateAvatarInitial>[1] } {
  const codes: string[] = []
  const context = {
    path: 'persos.avatar',
    refs: [],
    actionName,
    diagnostics: { error: (code: string) => { codes.push(code) } },
  } as unknown as Parameters<typeof validateAvatarInitial>[1]
  return { codes, context }
}

describe('Avatar V2 persos', () => {
  it('registers the central avatar and its six feature persos', () => {
    expect(AVATAR_COMPONENTS.map((definition) => definition.type)).toEqual([
      'avatar',
      'avatar-mood',
      'avatar-expression',
      'avatar-lip-sync',
      'avatar-gesture',
      'avatar-idle',
      'avatar-gaze',
      'avatar-motion',
    ])
  })

  it('lists the moods a perso starts with, then each mood action with its own transition', () => {
    const { contribution } = contribute(AvatarMoodComponent, { mood: 'happy', durationMs: 400 }, [
      occurrence('avatar:mood:angry', 2000, { durationMs: 900 }),
      occurrence('avatar:mood:sad', 5000),
    ])
    expect(contribution.mood).toEqual([
      { at: 0, name: 'happy' },
      { at: 2000, name: 'angry', durationMs: 900 },
      { at: 5000, name: 'sad', durationMs: 400 },
    ])
  })

  it('ends an expression at the first release that follows it', () => {
    const { contribution } = contribute(AvatarExpressionComponent, {}, [
      occurrence('avatar:expression:nod_yes', 1000),
      occurrence('avatar:expression:release', 1600),
      occurrence('avatar:expression:bow', 3000, { durationMs: 1200 }),
    ])
    expect(contribution.expressions).toMatchObject([
      { at: 1000, name: 'nod_yes', released: 1600 },
      { at: 3000, name: 'bow', durationMs: 1200 },
    ])
    expect(contribution.expressions![1]).not.toHaveProperty('released')
  })

  it('keeps one viseme per action, sorted, and refuses a viseme without a length', () => {
    const { contribution } = contribute(AvatarLipSyncComponent, { weight: 0.5 }, [
      occurrence('avatar:viseme', 900, { viseme: 'aa', durationMs: 200 }),
      occurrence('avatar:viseme', 300, { viseme: 'PP', durationMs: 120, weight: 1 }),
      occurrence('avatar:viseme', 600, { viseme: 'not-a-viseme', durationMs: 100 }),
    ])
    expect(contribution.visemes).toEqual([
      { at: 300, viseme: 'PP', durationMs: 120, weight: 1 },
      { at: 900, viseme: 'aa', durationMs: 200, weight: 0.5 },
    ])
    expect(() => contribute(AvatarLipSyncComponent, {}, [occurrence('avatar:viseme', 0, { viseme: 'aa' })])).toThrow(/durationMs/)
  })

  it('turns gestures, talking hands and reaches into occurrences', () => {
    const { contribution } = contribute(AvatarGestureComponent, { talkingHands: false }, [
      occurrence('avatar:gesture:handup', 1000, { durationMs: 2000, mirror: true }),
      occurrence('avatar:gesture:release', 2500),
      occurrence('avatar:hands:talk', 3000),
      occurrence('avatar:reach:cup', 4000, { hand: 'left', durationMs: 600 }),
      occurrence('avatar:reach:release', 5000),
    ])
    expect(contribution.gestures).toMatchObject([{ at: 1000, name: 'handup', durationMs: 2000, mirror: true, released: 2500 }])
    expect(contribution.talkingHands).toEqual([{ at: 0, enabled: false }, { at: 3000, enabled: true }])
    expect(contribution.reaches).toEqual([
      { at: 4000, targetId: 'cup', hand: 'left', durationMs: 600 },
      { at: 5000, targetId: null, hand: 'left', durationMs: expect.any(Number) },
      { at: 5000, targetId: null, hand: 'right', durationMs: expect.any(Number) },
    ])
  })

  it('tells a posture from a clip by its name, and lets either go', () => {
    const { contribution } = contribute(AvatarMotionComponent, { speed: 2 }, [
      occurrence('avatar:motion:side', 500),
      occurrence('avatar:motion:walk', 1000, { loop: true }),
      occurrence('avatar:motion:release', 4000, { durationMs: 800 }),
      occurrence('avatar:motion:constructor', 5000),
    ])
    expect(contribution.motions).toEqual([
      { at: 500, kind: 'posture', name: 'side' },
      { at: 1000, kind: 'clip', name: 'walk', speed: 2, loop: true },
      { at: 4000, kind: 'release', durationMs: 800 },
      { at: 5000, kind: 'clip', name: 'constructor', speed: 2 },
    ])
  })

  it('reads gaze actions as camera, off, ahead or a perso', () => {
    const { contribution } = contribute(AvatarGazeComponent, { enabled: false }, [
      occurrence('avatar:gaze:on', 1000, { durationMs: 300 }),
      occurrence('avatar:gaze:away', 2000),
      occurrence('avatar:gaze:cup', 3000),
      occurrence('avatar:gaze:off', 4000),
    ])
    expect(contribution.gaze).toEqual([
      { at: 0, mode: 'off' },
      { at: 1000, mode: 'camera', durationMs: 300 },
      { at: 2000, mode: 'ahead' },
      { at: 3000, mode: 'target', targetId: 'cup' },
      { at: 4000, mode: 'off' },
    ])
  })

  it('leaves every idle switch on unless the perso turns it off', () => {
    const { contribution } = contribute(AvatarIdleComponent, { blink: false, pose: 'side' }, [])
    expect(contribution.idle).toEqual({ blink: false, breathe: true, headDrift: true, eyes: true, posture: true, variation: true, pose: 'side' })
  })

  it('withdraws what it contributed when it is destroyed', () => {
    const { store, component } = contribute(AvatarIdleComponent, {}, [])
    expect(store.list()).toHaveLength(1)
    component.destroy()
    expect(store.list()).toHaveLength(0)
  })

  it('does not count a repeated contribution as a change', () => {
    const { store, component } = contribute(AvatarIdleComponent, {}, [])
    const revision = store.revision
    component.update({ state: {}, timeMs: 10, target: store, activeActions: [] } as never)
    expect(store.revision).toBe(revision)
  })
})

describe('Avatar V2 validation', () => {
  it('refuses a name that only exists on every object', () => {
    const mood = collector()
    validateAvatarInitial({ src: 'a.glb', mood: 'toString' }, mood.context)
    expect(mood.codes).toContain('AUTHOR_AVATAR_MOOD_NAME_INVALID')
  })

  it('refuses an unknown expression, an unknown gesture and an action of another perso', () => {
    const expression = collector('avatar:expression:not_an_expression')
    validateAvatarExpression({}, expression.context)
    expect(expression.codes.length).toBeGreaterThan(0)

    const gesture = collector('avatar:gesture:not_a_gesture')
    validateAvatarGesture({}, gesture.context)
    expect(gesture.codes.length).toBeGreaterThan(0)

    const foreign = collector('avatar:mood:happy')
    validateAvatarGesture({}, foreign.context)
    expect(foreign.codes).toContain('AUTHOR_AVATAR_ACTION_UNKNOWN')
  })

  it('accepts the names of the catalogue', () => {
    const expression = collector('avatar:expression:nod_yes')
    validateAvatarExpression({}, expression.context)
    const gesture = collector('avatar:gesture:handup')
    validateAvatarGesture({}, gesture.context)
    expect([...expression.codes, ...gesture.codes]).toEqual([])
  })
})
