/**
 * The body pose over time. Every pose property (a bone's rotation, the hips'
 * position) is a list of changes `{ at, durationMs, target }`; its value at `t`
 * is the value it had when the last change began, moved toward the target by
 * TalkingHead's in-place slerp (`poseProgress`). A change never reads what was
 * rendered, so the pose is a function of the time alone.
 *
 * Changes are recorded in time order by the scenario, with the same state
 * TalkingHead keeps: the current template, which leg carries the weight, and
 * the gesture that overrides some properties.
 *
 * Attribution: TalkingHead by Mika Suominen (met4citizen), MIT
 * (`setPoseFromTemplate`, `playGesture`, `stopGesture`, l. 1881-2040, 4596-4730).
 * Source: https://github.com/met4citizen/TalkingHead (commit 7dfb8c08)
 */
import type { Euler, Quaternion, Vector3 } from 'three'
import { GESTURE_DEFAULT_HOLD_MS, GESTURE_TRANSITION_MS, POSE_INTERMEDIATE_MS, POSE_TRANSITION_MS } from '../config/avatar-config'
import { GESTURE_TEMPLATES } from '../data/th-gestures'
import type { GestureValue } from '../data/th-gestures'
import { TH_POSES } from '../data/th-poses'
import type { PoseTemplate } from '../data/th-poses'
import { poseProgress } from '../time/th-curves'
import { createRng, gaussianRandom } from '../time/prng'
import type { ThreeRuntime } from '../../threejs/core'
import { poseKeyOf } from '../rig/pose-props'
import type { PoseValue, RigPose } from '../rig/avatar-rig'

/** A change of one pose property; `from` replaces the value it would start from (a clip hands its pose over). */
type PoseChange = Readonly<{ at: number; durationMs: number; target: PoseValue; from?: PoseValue }>

/** The stance the body heads to from `at`: a template, and which leg carries the weight. */
type Stance = Readonly<{ at: number; template: PoseTemplate; weightOnLeft: boolean }>

/** A property value being written: where it starts and how long it takes. */
type Override = Readonly<{ at: number; durationMs: number; target: PoseValue }>

/** Name of the template pose TalkingHead goes through between standing and lying. */
const INTERMEDIATE_POSE = 'oneknee'

/** Arms of the male model that `namaste` turns inward so the hands meet (l. 4623-4624). */
const NAMASTE_ARMS = ['RightArm.quaternion', 'LeftArm.quaternion'] as const
const NAMASTE_TURN = -0.25

/** Left and right bones swap under a mirror. */
function mirroredKey(key: string): string {
  if (key.startsWith('Left')) return `Right${key.slice(4)}`
  if (key.startsWith('Right')) return `Left${key.slice(5)}`
  return key
}

/** The pose properties of a template, rotations as quaternions. */
export class PoseTimeline {
  private readonly three: ThreeRuntime
  private readonly changes = new Map<string, PoseChange[]>()
  private readonly initial: Map<string, PoseValue>
  private readonly euler: Euler
  private readonly body: string | undefined
  private readonly stances: Stance[] = []
  private templateName: string
  private template: PoseTemplate
  private weightOnLeft = true
  private gestureOverrides: Map<string, Override> | null = null
  private pending: { at: number; name: string; durationMs: number }[] = []

  /** Starts in `initialName`, with the rest pose of the rig for every property the template lacks. */
  constructor(three: ThreeRuntime, rest: RigPose, initialName: string, body?: string) {
    this.three = three
    this.euler = new three.Euler()
    this.body = body
    this.templateName = initialName
    this.template = TH_POSES[initialName]!
    this.initial = new Map([...rest].map(([key, value]) => [key, value.clone()]))
    for (const [key, value] of this.templateValues(this.template)) this.initial.set(key, value)
    this.stances.push({ at: -Infinity, template: this.template, weightOnLeft: true })
  }

  /** Name of the pose template the body is heading to. */
  get currentName(): string {
    return this.templateName
  }

  /** Whether the body is standing and not bending, so talking hands may move (TalkingHead l. 4191). */
  get isStanding(): boolean {
    return this.template.standing === true && this.template.bend !== true
  }

  /** Whether a gesture currently overrides some properties. */
  get hasGesture(): boolean {
    return this.gestureOverrides !== null
  }

  /** Time of the next change that was scheduled, such as the second half of a pose through `oneknee`. */
  get nextScheduled(): number {
    return this.pending.length === 0 ? Infinity : Math.min(...this.pending.map((call) => call.at))
  }

  /** Runs the scheduled changes that fall at or before `timeMs`. */
  runScheduled(timeMs: number): void {
    for (;;) {
      const due = this.pending.filter((call) => call.at <= timeMs).sort((a, b) => a.at - b.at)[0]
      if (due === undefined) return
      this.pending = this.pending.filter((call) => call !== due)
      this.setPose(due.at, due.name, due.durationMs)
    }
  }

  /** TalkingHead `setPoseFromTemplate`: heads for a pose template, shifting weight, going through `oneknee` when needed. */
  setPose(at: number, name: string, durationMs: number = POSE_TRANSITION_MS): void {
    const next = TH_POSES[name]!
    const crossing = (this.template.standing === true && next.lying === true) || (this.template.lying === true && next.standing === true)
    const same = name === this.templateName
    const weighedLeft = this.weightOnLeft
    const duration = crossing ? POSE_INTERMEDIATE_MS : durationMs
    if (crossing) {
      this.pending.push({ at: at + duration, name, durationMs })
      this.templateName = INTERMEDIATE_POSE
      this.template = TH_POSES[INTERMEDIATE_POSE]!
    } else {
      this.templateName = name
      this.template = next
    }
    this.weightOnLeft = true
    const mirror = (!same && !weighedLeft) || (same && weighedLeft)
    if (mirror) this.weightOnLeft = false
    this.stances.push({ at, template: this.template, weightOnLeft: this.weightOnLeft })
    for (const [key, value] of this.templateValues(this.template)) {
      const side = mirror ? mirroredKey(key) : key
      if (this.gestureOverrides?.has(side)) continue
      this.addChange(side, { at, durationMs: duration, target: mirror ? this.mirrored(key, value) : value })
    }
  }

  /** TalkingHead `playGesture` for a hand template: hold it for `holdMs`, then let it go. Returns when it lets go, if ever. */
  playGesture(at: number, name: string, seed: number, mirror: boolean, durationMs: number | undefined, transitionMs = GESTURE_TRANSITION_MS): number | undefined {
    const rng = createRng(seed)
    const props = new Map<string, PoseValue>()
    for (const [key, rotation] of Object.entries(GESTURE_TEMPLATES[name]!)) {
      const draw = (value: GestureValue): number => (typeof value === 'number' ? value : gaussianRandom(rng, value[0] ?? 0, value[1] ?? 0, value[2], value[3]))
      props.set(poseKeyOf(key), new this.three.Quaternion().setFromEuler(this.euler.set(draw(rotation.x), draw(rotation.y), draw(rotation.z), 'XYZ')).normalize())
    }
    const overrides = new Map<string, Override>()
    for (const [key, value] of props) {
      const side = mirror ? mirroredKey(key) : key
      const target = mirror ? this.mirrored(key, value) : value
      if (this.body === 'M' && name === 'namaste' && (NAMASTE_ARMS as readonly string[]).includes(side)) {
        ;(target as Quaternion).rotateTowards(new this.three.Quaternion(0, 1, 0, 0), NAMASTE_TURN)
      }
      overrides.set(side, { at, durationMs: transitionMs, target })
      this.addChange(side, { at, durationMs: transitionMs, target })
    }
    this.gestureOverrides = overrides
    const hold = durationMs ?? GESTURE_DEFAULT_HOLD_MS
    return Number.isFinite(hold) ? at + hold : undefined
  }

  /** TalkingHead `stopGesture`: the properties the gesture held head back to the template. */
  stopGesture(at: number, transitionMs = GESTURE_TRANSITION_MS): void {
    const overrides = this.gestureOverrides
    if (overrides === null) return
    this.gestureOverrides = null
    for (const key of overrides.keys()) {
      this.addChange(key, { at, durationMs: transitionMs, target: this.templateProp(key) })
    }
  }

  /** TalkingHead `moveto`: sets targets for some properties; a missing target returns the property to the template. */
  moveTo(at: number, targets: ReadonlyMap<string, PoseValue | null>, durationMs: number = POSE_TRANSITION_MS): void {
    for (const [key, value] of targets) {
      this.addChange(key, { at, durationMs, target: value ?? this.templateProp(key) })
    }
  }

  /** The value a property has at `timeMs`, written into `out`. */
  valueAt(key: string, timeMs: number, out: PoseValue): void {
    const changes = this.changes.get(key)
    let index = -1
    if (changes !== undefined) {
      for (let i = changes.length - 1; i >= 0; i -= 1) {
        if (changes[i]!.at <= timeMs) {
          index = i
          break
        }
      }
    }
    if (index < 0) {
      assign(out, this.initial.get(key)!)
      return
    }
    const change = changes![index]!
    if (change.from !== undefined) assign(out, change.from)
    else this.valueBefore(key, index, change.at, out)
    const progress = poseProgress(timeMs - change.at, change.durationMs)
    if ('isQuaternion' in out) out.slerp(change.target as Quaternion, progress)
    else out.lerp(change.target as Vector3, progress)
  }

  /**
   * The template value of a property (TalkingHead `getPoseTemplateProp`): for
   * the stance the scenario has reached, gesture included, or, given `at`, for
   * the stance the body headed to at that time.
   */
  templateProp(key: string, at?: number): PoseValue {
    if (at === undefined) {
      const held = this.gestureOverrides?.get(key)
      if (held !== undefined) return held.target.clone()
    }
    const { template, weightOnLeft } = at === undefined ? { template: this.template, weightOnLeft: this.weightOnLeft } : this.stanceAt(at)
    const source = weightOnLeft ? key : mirroredKey(key)
    const value = this.templateValues(template).get(source) ?? this.initial.get(key)!
    return weightOnLeft ? value : this.mirrored(source, value)
  }

  /** The value a property is heading to at `timeMs`, written into `out`. */
  targetAt(key: string, timeMs: number, out: PoseValue): void {
    const changes = this.changes.get(key) ?? []
    for (let index = changes.length - 1; index >= 0; index -= 1) {
      if (changes[index]!.at <= timeMs) {
        assign(out, changes[index]!.target)
        return
      }
    }
    assign(out, this.initial.get(key)!)
  }

  /** Whether the pose property exists, whether a template sets it or not. */
  has(key: string): boolean {
    return this.initial.has(key)
  }

  /** Every pose property. */
  keys(): IterableIterator<string> {
    return this.initial.keys()
  }

  /** A new value holding a property at `timeMs`. */
  sample(key: string, timeMs: number): PoseValue {
    const out = key.endsWith('.quaternion') ? new this.three.Quaternion() : new this.three.Vector3()
    this.valueAt(key, timeMs, out)
    return out
  }

  /**
   * A clip ends or is released at `at`: every property it carried leaves
   * `values` for the template. Those a gesture holds take `gestureMs`
   * (TalkingHead `stopAnimation`, l. 4455-4482), the others `durationMs`.
   */
  handOver(at: number, values: ReadonlyMap<string, PoseValue>, durationMs: number, gestureMs: number): void {
    for (const [key, from] of values) {
      const held = this.gestureOverrides?.has(key) === true
      this.addChange(key, { at, durationMs: held ? gestureMs : durationMs, target: this.templateProp(key), from: from.clone() })
    }
  }

  /** The stance in force at `timeMs`. */
  private stanceAt(timeMs: number): Stance {
    for (let index = this.stances.length - 1; index > 0; index -= 1) {
      if (this.stances[index]!.at <= timeMs) return this.stances[index]!
    }
    return this.stances[0]!
  }

  /** Records one change. */
  private addChange(key: string, change: PoseChange): void {
    const list = this.changes.get(key) ?? []
    list.push(change)
    this.changes.set(key, list)
  }

  /** The value of a property just before its change number `index` begins. */
  private valueBefore(key: string, index: number, at: number, out: PoseValue): void {
    if (index === 0) {
      assign(out, this.initial.get(key)!)
      return
    }
    const previous = this.changes.get(key)![index - 1]!
    if (at >= previous.at + previous.durationMs) {
      assign(out, previous.target)
      return
    }
    this.valueAt(key, at - 1e-9, out)
  }

  /** The properties of a template as values. */
  private templateValues(template: PoseTemplate): Map<string, PoseValue> {
    const values = new Map<string, PoseValue>()
    for (const [key, prop] of Object.entries(template.props)) {
      if (key.endsWith('.rotation')) {
        values.set(poseKeyOf(key), new this.three.Quaternion().setFromEuler(this.euler.set(prop.x, prop.y, prop.z, 'XYZ')).normalize())
      } else {
        values.set(key, new this.three.Vector3(prop.x, prop.y, prop.z))
      }
    }
    return values
  }

  /** A value as the other leg sees it: rotations turn about the mirror plane. */
  private mirrored(key: string, value: PoseValue): PoseValue {
    if (!key.endsWith('.quaternion')) return value.clone()
    const mirrored = (value as Quaternion).clone()
    mirrored.x *= -1
    mirrored.w *= -1
    return mirrored
  }
}

/** Copies a pose value into another of the same kind. */
function assign(target: PoseValue, value: PoseValue): void {
  if ('isQuaternion' in target) target.copy(value as Quaternion)
  else target.copy(value as Vector3)
}
