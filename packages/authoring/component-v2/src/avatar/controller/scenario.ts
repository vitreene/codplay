/**
 * Everything the avatar does, in time order. The contributions of the feature
 * persos become the queue of animations, the pose changes and the clip runs of
 * TalkingHead's `animate` (l. 2426-2630). The scenario is built from the
 * contributions alone and extended in time order up to the time asked, so any
 * order of samples meets the same events (Play = Seek).
 *
 * TalkingHead runs these events frame by frame as its clock crosses them; here
 * each one runs at its own time. What an event needs from the past, such as
 * the value of a morph at that moment, is read from what was built before it.
 *
 * Attribution: TalkingHead by Mika Suominen (met4citizen), MIT.
 * Source: https://github.com/met4citizen/TalkingHead (commit 7dfb8c08)
 */
import type { Quaternion, Vector3 } from 'three'
import type { ThreeRuntime } from '../../threejs/core'
import { AnimChain } from '../anim/anim-chain'
import type { ChainContext } from '../anim/anim-chain'
import { instantiate } from '../anim/anim-instance'
import type { AnimInstance } from '../anim/anim-instance'
import type { AnimValue } from '../anim/anim-template'
import { fitDuration } from '../anim/rescale'
import {
  AVATAR_VIEW_NAME,
  CATALOG_GESTURE_CUT_FADE_MS,
  CATALOG_GESTURE_FADE_OUT_MS,
  CLIP_FADE_IN_MS,
  CLIP_RELEASE_MS,
  CLIP_GESTURE_RESUME_MS,
  GESTURE_TRANSITION_MS,
  OVERLAY_RAMP_MS,
  IDLE_ANIMATIONS,
  LOOK_AT_HOLD_MS,
  LOOK_AT_MOVE_MS,
  POSE_TRANSITION_MS,
} from '../config/avatar-config'
import { AVATAR_MOODS } from '../data/avatar-moods'
import { IK_REACH } from '../data/th-ik'
import type { Hand } from '../data/th-ik'
import { GESTURE_TEMPLATES } from '../data/th-gestures'
import { getAvatarMotion } from '../gesture/motion-catalog'
import type { AvatarOverlay } from '../gesture/overlay'
import type { AvatarRig, PoseValue } from '../rig/avatar-rig'
import { createRng, gaussianRandom, seedFrom } from '../time/prng'
import { AnimEntry } from './anim-entry'
import type { ClipSampler } from './clip-sampler'
import { ClipRun } from './clip-run'
import type {
  AvatarContribution,
  GazeOccurrence,
  GestureOccurrence,
  IdleSettings,
  MotionOccurrence,
  ReachOccurrence,
  TalkingHandsOccurrence,
} from './contribution'
import { EntryScan, hasEventChannels } from './entry-events'
import type { EntryEvent } from './entry-events'
import { ExpressionVariation } from './expression-variation'
import { lookInstance } from './gaze-model'
import type { LookSpec } from './gaze-model'
import type { IkSolver } from './ik-solver'
import { MoodTimeline } from './mood-timeline'
import { MorphResolver } from './morph-resolver'
import { PoseTimeline } from './pose-timeline'
import { SpeechTimeline } from './speech-timeline'
import { talkingHandsInstance } from './talking-hands'
import type { HandsMove } from './talking-hands'

/** What the scenario is built from. */
export type ScenarioInput = Readonly<{
  three: ThreeRuntime
  rig: AvatarRig
  ik: IkSolver
  clips: ClipSampler
  /** Identity of the avatar: every seed of the scenario comes from it or from the perso an occurrence came from. */
  seedKey: string
  mood: string
  body?: string
  contributions: readonly AvatarContribution[]
}>

/** A look and the entry of the queue that plays it. */
export type LookRecord = Readonly<{ spec: LookSpec; entry: AnimEntry }>

/** The oscillation of a catalogue motion, from its start; `released` is when a release cut its motion short. */
export type OverlayRun = Readonly<{ overlay: AvatarOverlay; at: number; released?: number }>

/**
 * Share of an overlay shown at `timeMs`: all of it until a release, then
 * fading out over `OVERLAY_RAMP_MS`, as the overlay fades at its own end
 * (MotionEngine `RAMP`), instead of stopping at once.
 */
export function overlayWeight(run: OverlayRun, timeMs: number): number {
  if (timeMs < run.at) return 0
  if (run.released === undefined || timeMs <= run.released) return 1
  return Math.max(0, 1 - (timeMs - run.released) / OVERLAY_RAMP_MS)
}

/** The default idle: every switch on, standing straight. */
export const DEFAULT_IDLE: IdleSettings = {
  blink: true,
  breathe: true,
  headDrift: true,
  eyes: true,
  posture: true,
  variation: true,
  pose: 'straight',
}

type Occurrence<T> = T & Readonly<{ persoId: string }>

/** One thing that happens at a time, from outside the queue. */
type Step = Readonly<{ at: number; run: () => void }>

/** One list of every contribution, in time order, each item knowing its perso. */
function collect<T extends { at: number }>(
  contributions: readonly AvatarContribution[],
  pick: (contribution: AvatarContribution) => readonly T[] | undefined,
): Occurrence<T>[] {
  return contributions
    .flatMap((contribution) => (pick(contribution) ?? []).map((item) => ({ ...item, persoId: contribution.persoId })))
    .sort((a, b) => a.at - b.at)
}

/** Builds and extends the scenario of one avatar. */
export class Scenario {
  readonly moods: MoodTimeline
  readonly speech: SpeechTimeline
  readonly pose: PoseTimeline
  readonly resolver: MorphResolver
  readonly idle: IdleSettings
  readonly looks: LookRecord[] = []
  readonly clipRuns: ClipRun[] = []
  readonly overlays: OverlayRun[] = []
  readonly reaches: Readonly<Record<Hand, readonly Occurrence<ReachOccurrence>[]>>

  private readonly input: ScenarioInput
  private readonly queue: AnimEntry[] = []
  private readonly scans: EntryScan[] = []
  private readonly steps: Step[] = []
  private readonly calls: Step[] = []
  private readonly gaze: readonly Occurrence<GazeOccurrence>[]
  private readonly talking: readonly Occurrence<TalkingHandsOccurrence>[]
  private readonly openMotions = new Map<string, AnimEntry>()
  private nextStep = 0
  private nextOrder = 0
  private horizon = -Infinity
  private restingPose: string
  private activeClip: ClipRun | undefined
  private imposedPosture = false
  private gestureOwner: unknown

  /** Builds the animations that exist from the start: the moods and the visemes. */
  constructor(input: ScenarioInput) {
    this.input = input
    const { contributions } = input
    this.idle = contributions.findLast((contribution) => contribution.idle !== undefined)?.idle ?? DEFAULT_IDLE
    this.restingPose = this.idle.pose
    this.moods = new MoodTimeline(input.mood, collect(contributions, (c) => c.mood))
    this.speech = new SpeechTimeline(collect(contributions, (c) => c.visemes))
    this.pose = new PoseTimeline(input.three, input.rig.createRestPose(), this.idle.pose, input.body)
    const variation = this.idle.variation ? new ExpressionVariation(input.seedKey) : undefined
    this.resolver = new MorphResolver(() => this.queue, this.moods, variation)
    this.gaze = collect(contributions, (c) => c.gaze)
    this.talking = collect(contributions, (c) => c.talkingHands)
    const reaches = collect(contributions, (c) => c.reaches)
    this.reaches = {
      left: reaches.filter((reach) => reach.hand === 'left'),
      right: reaches.filter((reach) => reach.hand === 'right'),
    }
    this.addMoodEntries()
    this.addVisemeEntries()
    this.addSteps()
  }

  /** The queue, lowest priority first. */
  get entries(): readonly AnimEntry[] {
    return this.queue
  }

  /** Extends the scenario to `timeMs`: every event up to it has run, in time order. */
  advanceTo(timeMs: number): void {
    if (timeMs <= this.horizon) return
    for (let next = this.next(timeMs); next !== undefined; next = this.next(timeMs)) next()
    this.horizon = timeMs
  }

  /** Whether the eyes meet the camera at `timeMs`: one animation that forbids it is enough (l. 2536-2538). */
  eyeContactAt(timeMs: number): boolean {
    let contact = false
    for (const entry of this.queue) {
      const value = entry.stateAt('eyeContact', timeMs)
      if (value === null) continue
      if (!value) return false
      contact = true
    }
    return contact
  }

  /** Whether the clip of the run, if any, drives the pose at `timeMs`. */
  clipAt(timeMs: number): ClipRun | undefined {
    return this.clipRuns.findLast((run) => run.activeAt(timeMs))
  }

  /** The context an animation instantiates in at `timeMs`. */
  contextAt(timeMs: number): ChainContext {
    const index = this.moods.indexAt(timeMs)
    return {
      state: this.speech.speakingAt(timeMs) ? 'speaking' : 'idle',
      view: AVATAR_VIEW_NAME,
      ...(this.input.body === undefined ? {} : { body: this.input.body }),
      baselineAt: (morph) => this.moods.baselineOf(morph, index),
    }
  }

  // — Queue —

  /** Puts an entry in the queue by priority: its creation time, then its order. */
  private addEntry(entry: AnimEntry, fires: boolean): void {
    const index = this.queue.findIndex((other) => other.createdAt > entry.createdAt)
    this.queue.splice(index < 0 ? this.queue.length : index, 0, entry)
    if (fires) this.scans.push(new EntryScan(entry))
    this.resolver.reset()
  }

  /** The animations of each mood, from the time the mood is set until the next mood. */
  private addMoodEntries(): void {
    const { steps } = this.moods
    steps.forEach((step, index) => {
      for (const template of AVATAR_MOODS[step.name]!.anims) {
        if (!this.idleAllows(template.name!)) continue
        const seedKey = `${this.input.seedKey}|mood|${index}|${template.name}`
        const start = Math.max(0, step.at)
        const chain = new AnimChain(template, start, seedKey, (time) => this.contextAt(time))
        const entry = new AnimEntry(template.name!, 'mood', start, this.nextOrder++, chain)
        entry.until = steps[index + 1]?.at ?? Infinity
        this.addEntry(entry, hasEventChannels(template))
      }
    })
  }

  /** Whether the idle switches let a mood's animation run. */
  private idleAllows(name: string): boolean {
    return (Object.keys(IDLE_ANIMATIONS) as (keyof typeof IDLE_ANIMATIONS)[]).every(
      (switchName) => this.idle[switchName] || !(IDLE_ANIMATIONS[switchName] as readonly string[]).includes(name),
    )
  }

  /** One entry per viseme. */
  private addVisemeEntries(): void {
    for (const instance of this.speech.instances) {
      this.addEntry(new AnimEntry('viseme', 'viseme', instance.ts[0]!, this.nextOrder++, instance), false)
    }
  }

  // — Steps from outside the queue —

  /** Lists what the contributions make happen, in time order. */
  private addSteps(): void {
    const { contributions } = this.input
    for (const occurrence of collect(contributions, (c) => c.expressions)) {
      this.step(occurrence.at, () => this.startMotion(occurrence.at, occurrence, occurrence.persoId))
      if (occurrence.released !== undefined) this.step(occurrence.released, () => this.endMotion(occurrence))
    }
    for (const occurrence of collect(contributions, (c) => c.gestures)) {
      this.step(occurrence.at, () => this.startGesture(occurrence))
      if (occurrence.released !== undefined) this.step(occurrence.released, () => this.endGesture(occurrence))
    }
    for (const occurrence of collect(contributions, (c) => c.motions)) this.step(occurrence.at, () => this.motion(occurrence))
    for (const occurrence of this.gaze) this.step(occurrence.at, () => this.startGaze(occurrence))
    this.speech.segments.forEach((segment, index) => {
      this.step(segment.start, () => {
        this.lookAtCamera(segment.start)
        this.speakWithHands(segment.start, index)
      })
    })
    this.steps.sort((a, b) => a.at - b.at)
  }

  private step(at: number, run: () => void): void {
    this.steps.push({ at, run })
  }

  /** Runs `run` at `at`, once the scenario reaches it. */
  private schedule(at: number, run: () => void): void {
    this.calls.push({ at, run })
  }

  /** The next thing to happen at or before `horizon`, as a function that does it; `undefined` when nothing is left. */
  private next(horizon: number): (() => void) | undefined {
    let best: { time: number; run: () => void } | undefined
    const offer = (time: number, run: () => void): void => {
      if (time <= horizon && (best === undefined || time < best.time)) best = { time, run }
    }
    const step = this.steps[this.nextStep]
    if (step !== undefined) offer(step.at, () => { this.nextStep += 1; step.run() })
    const call = this.calls.reduce<Step | undefined>((first, other) => (first === undefined || other.at < first.at ? other : first), undefined)
    if (call !== undefined) offer(call.at, () => { this.calls.splice(this.calls.indexOf(call), 1); call.run() })
    offer(this.pose.nextScheduled, () => this.pose.runScheduled(this.pose.nextScheduled))
    for (const scan of this.scans) {
      const event = scan.peek(horizon)
      if (event !== undefined) offer(event.time, () => { scan.consume(); this.run(scan.entry, event) })
    }
    return best?.run
  }

  // — Events of the queue —

  /** TalkingHead's task switch (l. 2563-2630). */
  private run(entry: AnimEntry, event: EntryEvent): void {
    const { time, value } = event
    if (event.channel === 'pose') this.spontaneousPose(time, value as string)
    else if (event.channel === 'gesture') this.frameGesture(time, entry, value as readonly unknown[])
    else if (event.channel === 'moveto') this.moveTo(time, value as HandsMove)
    else if (event.channel === 'headMove') this.headMove(time, entry, event)
    else this.reachTask(time, event.channel === 'handLeft' ? 'left' : 'right', value as { x?: number; y?: number; z?: number; d?: number })
  }

  /** A pose from the idle animations, unless a clip or an imposed posture holds the body. */
  private spontaneousPose(at: number, name: string): void {
    if (this.activeClip !== undefined || this.imposedPosture) return
    this.restingPose = name
    this.pose.setPose(at, name)
  }

  /** A `gesture` keyframe of a catalogue motion: `[name, seconds, mirror, transition ms]`. */
  private frameGesture(at: number, entry: AnimEntry, frame: readonly unknown[]): void {
    const [name, seconds, mirror, transition] = frame as [string, number, boolean, number]
    this.playHandGesture(at, name, seedFrom(this.input.seedKey, 'gesture', entry.name, entry.createdAt, at), mirror, seconds * 1000, transition, entry)
  }

  /** A `moveto` keyframe: properties head for the given rotation, or back for the template. */
  private moveTo(at: number, move: HandsMove): void {
    const targets = new Map<string, PoseValue | null>(Object.entries(move.props))
    this.pose.moveTo(at, targets, POSE_TRANSITION_MS)
  }

  /** TalkingHead `handLeft` and `handRight` tasks: solve an arm toward a point relative to its shoulder, and apply it in `d` ms. */
  private reachTask(at: number, hand: Hand, task: { x?: number; y?: number; z?: number; d?: number }): void {
    if (!task.d) return
    const { three, ik } = this.input
    const arm = IK_REACH[hand]
    const valueOf = (key: string): PoseValue | undefined => (this.pose.has(key) ? this.pose.templateProp(key, at) : undefined)
    const shoulder = ik.shoulderPosition(arm, valueOf, new three.Vector3())
    const target = task.x ? shoulder.add(new three.Vector3(task.x, task.y, task.z)) : null
    const solution = ik.solve(arm, valueOf, target, (key) => this.pose.templateProp(key, at) as Quaternion)
    this.pose.moveTo(at, solution, task.d)
  }

  /** A `headMove` chance: the head turns with the eyes (TalkingHead l. 2538-2542 and 2642-2677). */
  private headMove(at: number, entry: AnimEntry, event: EntryEvent): void {
    const rng = createRng(seedFrom(this.input.seedKey, 'headMove', entry.name, entry.createdAt, event.instanceIndex, event.frame))
    if (rng() >= (event.value as number)) return
    if (this.entries.some((other) => other.stateAt('headMove', at) === 0)) return
    const tilt = gaussianRandom(rng, -0.2, 0.2)
    const steps = [[1000, 2000], [1000, 2000, 1, 2], [1000, 2000], [1000, 2000, 1, 2]]
    const contact = this.eyeContactAt(at)
    const turn = contact
      ? -this.resolver.valueAt('bodyRotateY', at)
      : this.resolver.valueAt('eyeLookInLeft', at) - this.resolver.valueAt('eyeLookOutLeft', at)
    const lead: readonly AnimValue[] = contact ? [] : [null]
    const vs: Record<string, readonly AnimValue[]> = {
      headRotateY: [...lead, turn, turn, 0],
      headRotateX: [...lead, tilt, tilt, 0],
      headRotateZ: [...lead, -turn / 4, -turn / 4, 0],
    }
    if (!contact) {
      for (const morph of ['eyeLookInLeft', 'eyeLookOutLeft', 'eyeLookInRight', 'eyeLookOutRight']) vs[morph] = [null, 0]
      vs.eyeContact = [0]
    }
    const context = { ...this.contextAt(at), startMs: at, rng }
    const instance = instantiate({ name: 'headmove', dt: steps, vs }, context)
    this.addEntry(new AnimEntry('headmove', 'headmove', at, this.nextOrder++, instance), false)
  }

  // — Motions and gestures —

  /** An expression or a gesture of the catalogue, played as an animation of the queue. */
  private startMotion(at: number, occurrence: Readonly<{ name: string; key: string; durationMs?: number; released?: number }>, persoId: string): void {
    const motion = getAvatarMotion(occurrence.name)!
    const rng = createRng(seedFrom(persoId, occurrence.key))
    let instance = instantiate(motion.template, { ...this.contextAt(at), startMs: at, rng })
    if (occurrence.durationMs !== undefined) instance = fitDuration(instance, occurrence.durationMs, motion.template.rescale)
    const entry = new AnimEntry(occurrence.name, 'expression', at, this.nextOrder++, instance)
    entry.until = occurrence.released ?? Infinity
    this.addEntry(entry, hasEventChannels(motion.template))
    if (motion.overlay !== undefined) {
      this.overlays.push({ overlay: motion.overlay, at, ...(occurrence.released === undefined ? {} : { released: occurrence.released }) })
    }
    this.lookAtCamera(at)
    this.openMotions.set(occurrence.key + persoId, entry)
    if (motion.motionClass === 'gesture') this.ownGesture(entry, instance)
  }

  /** A catalogue gesture lets its arms go when its animation ends. */
  private ownGesture(entry: AnimEntry, instance: AnimInstance): void {
    const end = entry.endOf(instance)
    if (Number.isFinite(end)) this.schedule(end, () => this.stopHandGesture(end, CATALOG_GESTURE_FADE_OUT_MS, entry))
  }

  /** A release cuts an expression or a catalogue gesture short. */
  private endMotion(occurrence: Readonly<{ key: string; released?: number }> & { persoId: string }): void {
    const entry = this.openMotions.get(occurrence.key + occurrence.persoId)
    if (entry !== undefined) this.stopHandGesture(occurrence.released!, CATALOG_GESTURE_CUT_FADE_MS, entry)
  }

  /** A gesture occurrence: a TalkingHead hand template, or an entry of the catalogue that carries hand frames. */
  private startGesture(occurrence: Occurrence<GestureOccurrence>): void {
    if (!Object.hasOwn(GESTURE_TEMPLATES, occurrence.name)) {
      this.startMotion(occurrence.at, occurrence, occurrence.persoId)
      return
    }
    const seed = seedFrom(occurrence.persoId, occurrence.key)
    const hold = occurrence.durationMs
    this.playHandGesture(occurrence.at, occurrence.name, seed, occurrence.mirror, hold, GESTURE_TRANSITION_MS, occurrence)
  }

  /** A release of a gesture occurrence. */
  private endGesture(occurrence: Occurrence<GestureOccurrence>): void {
    if (Object.hasOwn(GESTURE_TEMPLATES, occurrence.name)) this.stopHandGesture(occurrence.released!, GESTURE_TRANSITION_MS, occurrence)
    else this.endMotion(occurrence)
  }

  /** TalkingHead `playGesture` for a hand template: a new gesture always overrides the one before, and stops the talking hands. */
  private playHandGesture(at: number, name: string, seed: number, mirror: boolean, durationMs: number | undefined, transitionMs: number, owner: unknown): void {
    this.cancelTalkingHands(at)
    this.gestureOwner = owner
    const letGo = this.pose.playGesture(at, name, seed, mirror, durationMs, transitionMs)
    if (letGo !== undefined) this.schedule(letGo, () => this.stopHandGesture(letGo, transitionMs, owner))
  }

  /** TalkingHead `stopGesture`, for the gesture `owner` started; a later gesture has taken over otherwise. */
  private stopHandGesture(at: number, transitionMs: number, owner: unknown): void {
    if (this.gestureOwner !== owner) return
    this.gestureOwner = undefined
    this.pose.stopGesture(at, transitionMs)
  }

  /** A gesture stops the talking hands: what has not moved yet is dropped, and the arms go back to the template (l. 4538-4544). */
  private cancelTalkingHands(at: number): void {
    for (const entry of this.queue) {
      if (entry.kind !== 'hands' || at < entry.createdAt || at >= entry.until) continue
      const instance = entry.instance(0)!
      if (at < instance.ts[2]!) {
        const move = (instance.vs.moveto![2] as unknown) as HandsMove
        this.moveTo(at, move)
      }
      entry.until = at
    }
  }

  /** TalkingHead `speakWithHands`, called as a speech starts. */
  private speakWithHands(at: number, index: number): void {
    const enabled = this.talking.findLast((occurrence) => occurrence.at <= at)?.enabled ?? true
    if (!enabled || this.activeClip !== undefined || this.pose.hasGesture || !this.pose.isStanding) return
    const { three, ik, seedKey } = this.input
    const instance = talkingHandsInstance(three, ik, this.pose, at, seedFrom(seedKey, 'hands', index))
    if (instance !== undefined) this.addEntry(new AnimEntry('talkinghands', 'hands', at, this.nextOrder++, instance), true)
  }

  // — Looks —

  /** `lookAtCamera(500)`: a short look, unless the author has taken the gaze. */
  private lookAtCamera(at: number): void {
    if (this.gaze.some((occurrence) => occurrence.at <= at)) return
    this.addLook({ at, moveMs: LOOK_AT_MOVE_MS, holdMs: LOOK_AT_HOLD_MS, mode: 'camera', contact: false, seed: seedFrom(this.input.seedKey, 'look', at) })
  }

  /** An occurrence of the gaze perso: a look that holds until the next occurrence, or none. */
  private startGaze(occurrence: Occurrence<GazeOccurrence>): void {
    if (occurrence.mode === 'off') {
      this.endLook(occurrence.at)
      return
    }
    const { mode } = occurrence
    this.addLook({
      at: occurrence.at,
      moveMs: occurrence.durationMs ?? LOOK_AT_MOVE_MS,
      holdMs: Infinity,
      mode,
      ...(occurrence.targetId === undefined ? {} : { targetId: occurrence.targetId }),
      contact: mode !== 'ahead',
      seed: seedFrom(occurrence.persoId, 'gaze', occurrence.at),
    })
  }

  /** The look in force at `at` ends: TalkingHead removes the old `lookat` animation before it adds a new one. */
  private endLook(at: number): void {
    const current = this.looks.findLast(({ entry }) => entry.createdAt <= at && at < entry.until)
    if (current !== undefined) current.entry.until = at
  }

  private addLook(spec: LookSpec): void {
    this.endLook(spec.at)
    const instance = lookInstance(spec, { rotx: 0, roty: 0 }, this.contextAt(spec.at))
    const entry = new AnimEntry('lookat', 'look', spec.at, this.nextOrder++, instance)
    this.looks.push({ spec, entry })
    this.addEntry(entry, false)
  }

  // — Clips and postures —

  /** A motion occurrence: a clip, a posture of TalkingHead, or the release of either. */
  private motion(occurrence: Occurrence<MotionOccurrence>): void {
    const { at } = occurrence
    if (occurrence.kind === 'clip') this.startClip(at, occurrence)
    else if (occurrence.kind === 'posture') this.startPosture(at, occurrence.name!)
    else this.release(at, occurrence.durationMs)
  }

  private startClip(at: number, occurrence: MotionOccurrence): void {
    const { clips } = this.input
    if (!clips.has(occurrence.name!)) throw new Error(`Avatar has no animation clip named "${occurrence.name}".`)
    if (this.activeClip !== undefined) this.endClip(this.activeClip, at, CLIP_FADE_IN_MS)
    this.settleReleasing(at)
    this.imposedPosture = false
    const run = new ClipRun(occurrence.name!, at, occurrence.speed ?? 1, occurrence.loop ?? false)
    this.clipRuns.push(run)
    this.activeClip = run
    if (!run.loop) {
      const end = run.naturalEnd(clips.durationMs(run.name))
      this.schedule(end, () => {
        if (this.activeClip === run) this.endClip(run, end, CLIP_RELEASE_MS)
      })
    }
  }

  private startPosture(at: number, name: string): void {
    if (this.activeClip !== undefined) this.endClip(this.activeClip, at, CLIP_FADE_IN_MS)
    this.settleReleasing(at)
    this.imposedPosture = true
    this.pose.setPose(at, name)
  }

  /**
   * A release: the clip keeps playing while it slows to a stop and fades out
   * over the pose, so a walk finishes its step (a deliberate departure from
   * `stopAnimation`, which stops the mixer at once); or the body returns to the
   * pose it had.
   */
  private release(at: number, durationMs: number | undefined): void {
    if (this.activeClip !== undefined) {
      this.activeClip.endAt = at
      this.activeClip.releaseMs = durationMs ?? CLIP_RELEASE_MS
      this.activeClip = undefined
    } else if (this.imposedPosture) {
      this.imposedPosture = false
      this.pose.setPose(at, this.restingPose, durationMs ?? POSE_TRANSITION_MS)
    }
  }

  /**
   * A clip ends at `at`: the pose it showed then, a blend of the body pose and
   * the clip, goes back to the template over `durationMs`, and the gestures it
   * held down resume in `CLIP_GESTURE_RESUME_MS` (`stopAnimation`, l. 4455-4482).
   */
  private endClip(run: ClipRun, at: number, durationMs: number): void {
    run.endAt = at
    this.activeClip = undefined
    this.handOverClip(run, at, durationMs)
  }

  /** A clip still slowing down when another clip or a posture starts hands its pose over at once. */
  private settleReleasing(at: number): void {
    for (const run of this.clipRuns) {
      if (!run.releasingAt(at)) continue
      this.handOverClip(run, at, CLIP_FADE_IN_MS)
      run.releaseMs = at - run.endAt
    }
  }

  /** The pose a clip shows at `at`, a blend of the body pose and the clip, goes back to the template over `durationMs`. */
  private handOverClip(run: ClipRun, at: number, durationMs: number): void {
    const { clips } = this.input
    const shown = new Map<string, PoseValue>()
    for (const [key, value] of clips.sample(run.name, run.clipMs(at, clips.durationMs(run.name)))) {
      const base = this.pose.sample(key, at)
      if ('isQuaternion' in base) base.slerp(value as Quaternion, run.weight(at))
      else (base as Vector3).lerp(value as Vector3, run.weight(at))
      shown.set(key, base)
    }
    this.pose.handOver(at, shown, durationMs, CLIP_GESTURE_RESUME_MS)
  }
}
