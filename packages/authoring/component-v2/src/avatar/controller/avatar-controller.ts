/**
 * The controller of one avatar. The feature persos tell it what they were
 * asked to do, as lists of occurrences (`contribute`); at any time `t`,
 * `sample` works out the whole state of the avatar from those lists and writes
 * it into the model, in the order of TalkingHead's `animate`: morphs, pose,
 * clip, virtual-morph deltas, hip-feet balance, system values, limits. Eye
 * contact reads the head with the deltas, as TalkingHead reads the bone.
 *
 * `sample` reads nothing that an earlier sample left behind, so reaching a time
 * by playing, by seeking, or by seeking back gives the same model.
 *
 * Attribution: TalkingHead by Mika Suominen (met4citizen), MIT.
 * Source: https://github.com/met4citizen/TalkingHead (commit 7dfb8c08)
 */
import type { AnimationClip, Euler, Quaternion, Vector3 } from 'three'
import type { ThreeRuntime } from '../../threejs/core'
import { MORPH_HISTORY_MS } from '../config/avatar-config'
import { IK_REACH } from '../data/th-ik'
import type { Hand } from '../data/th-ik'
import { sampleOverlay } from '../gesture/overlay'
import type { AvatarRig, PoseValue } from '../rig/avatar-rig'
import { computeVirtualMorphDeltas } from '../rig/virtual-morph-deltas'
import type { PoseDelta } from '../rig/virtual-morph-deltas'
import { ClipSampler } from './clip-sampler'
import type { AvatarContribution, AvatarTarget } from './contribution'
import { ContributionStore } from './contribution-store'
import type { AvatarEnvironment } from './environment'
import { GazeModel, lookInstance } from './gaze-model'
import type { LookRecord } from './scenario'
import { IkSolver } from './ik-solver'
import { reachState } from './reach'
import { overlayWeight, Scenario } from './scenario'
import { applyEyeContact, clampMorphs, limitMorphs } from './system-morphs'

/** What a controller needs to know about its avatar. */
export type AvatarControllerInput = Readonly<{
  three: ThreeRuntime
  rig: AvatarRig
  /** The clips the avatar can play, by the name an author uses. */
  clips: ReadonlyMap<string, AnimationClip>
  environment: AvatarEnvironment
  /** Identity of the avatar: it seeds every random draw that no occurrence owns. */
  seedKey: string
  /** The mood the avatar starts in. */
  mood: string
  body?: string
  /** What the feature persos asked for; the controller keeps its own when none is given. */
  contributions?: ContributionStore
}>

/** Reads the occurrences of the feature persos and turns them into the state of the model at any time. */
export class AvatarController implements AvatarTarget {
  private readonly input: AvatarControllerInput
  private readonly ik: IkSolver
  private readonly sampler: ClipSampler
  private readonly store: ContributionStore
  private readonly values: Record<string, number> = {}
  private readonly pose = new Map<string, PoseValue>()
  private readonly euler: Euler
  private readonly point: Vector3
  private readonly head: Quaternion
  private readonly turn: Quaternion
  private scenario: Scenario | undefined
  private builtRevision = -1
  private gaze: GazeModel | undefined
  private readonly lookDirections = new WeakMap<LookRecord, string>()

  constructor(input: AvatarControllerInput) {
    this.input = input
    this.store = input.contributions ?? new ContributionStore()
    this.ik = new IkSolver(input.three, input.rig)
    this.sampler = new ClipSampler(input.three, input.clips)
    this.euler = new input.three.Euler()
    this.point = new input.three.Vector3()
    this.head = new input.three.Quaternion()
    this.turn = new input.three.Quaternion()
  }

  /** Changes every time what the personas asked for changes. */
  get contributionsRevision(): number {
    return this.store.revision
  }

  /** Replaces what a perso contributed; nothing changes if it is the same. */
  contribute(contribution: AvatarContribution): void {
    this.store.contribute(contribution)
  }

  /** Removes everything a perso contributed. */
  withdraw(persoId: string): void {
    this.store.withdraw(persoId)
  }

  /** Writes the state of the avatar at `timeMs` into the model. */
  sample(timeMs: number): void {
    const scenario = this.build()
    scenario.advanceTo(timeMs)
    this.refreshLooks(scenario, timeMs)
    const values = this.morphValues(scenario, timeMs)
    const pose = this.poseAt(scenario, timeMs)
    clampMorphs(values)
    const deltas = this.deltas(scenario, values, timeMs)
    if (scenario.eyeContactAt(timeMs)) applyEyeContact(this.headAsWritten(pose, deltas), this.euler, values)
    limitMorphs(values)
    this.input.rig.writePose(pose, deltas)
    this.input.rig.writeMorphs(values)
  }

  /** The Head rotation the bone receives: the pose turned by its delta, as `writePose` lays it. */
  private headAsWritten(pose: ReadonlyMap<string, PoseValue>, deltas: ReadonlyMap<string, PoseDelta>): Quaternion {
    const head = this.head.copy(pose.get('Head.quaternion') as Quaternion)
    const delta = deltas.get('Head.quaternion')
    if (delta === undefined) return head
    return head.multiply(this.turn.setFromEuler(this.euler.set(delta.x, delta.y, delta.z)))
  }

  /** The scenario of the current contributions, built when they change. */
  private build(): Scenario {
    if (this.scenario === undefined || this.builtRevision !== this.store.revision) {
      this.builtRevision = this.store.revision
      const { three, rig, seedKey, mood, body } = this.input
      this.scenario = new Scenario({
        three,
        rig,
        ik: this.ik,
        clips: this.sampler,
        seedKey,
        mood,
        ...(body === undefined ? {} : { body }),
        contributions: this.store.list(),
      })
      this.gaze = new GazeModel(three, rig, this.input.environment, this.scenario.pose)
      this.pose.clear()
      for (const key of this.scenario.pose.keys()) {
        this.pose.set(key, key.endsWith('.quaternion') ? new three.Quaternion() : new three.Vector3())
      }
    }
    return this.scenario
  }

  /** Looks follow their target: each look is worked out again for where the camera or the perso is now. */
  private refreshLooks(scenario: Scenario, timeMs: number): void {
    let changed = false
    for (const look of scenario.looks) {
      if (look.entry.createdAt > timeMs || look.entry.until < timeMs - MORPH_HISTORY_MS) continue
      const direction = this.gaze!.direction(look.spec, timeMs)
      const signature = `${direction.rotx}|${direction.roty}`
      if (this.lookDirections.get(look) === signature) continue
      this.lookDirections.set(look, signature)
      look.entry.setInstance(lookInstance(look.spec, direction, scenario.contextAt(look.spec.at)))
      changed = true
    }
    if (changed) scenario.resolver.reset()
  }

  /** Steps 1 and 2: the value of every morph the model has. */
  private morphValues(scenario: Scenario, timeMs: number): Record<string, number> {
    for (const name of this.input.rig.morphNames) this.values[name] = scenario.resolver.valueAt(name, timeMs)
    return this.values
  }

  /** Steps 3 and 4: the body pose, then the clip and the reaching arms over it. */
  private poseAt(scenario: Scenario, timeMs: number): ReadonlyMap<string, PoseValue> {
    for (const [key, value] of this.pose) scenario.pose.valueAt(key, timeMs, value)
    const run = scenario.clipAt(timeMs)
    if (run !== undefined) {
      const sample = this.sampler.sample(run.name, run.clipMs(timeMs, this.sampler.durationMs(run.name)))
      for (const [key, value] of sample) blend(this.pose.get(key)!, value, run.weight(timeMs))
    }
    for (const hand of ['left', 'right'] as const) this.reach(scenario, hand, timeMs)
    return this.pose
  }

  /** Step 4, reaching arms: inverse kinematics toward the perso, worked out again at this time. */
  private reach(scenario: Scenario, hand: Hand, timeMs: number): void {
    const { weight, targetId } = reachState(scenario.reaches[hand], timeMs)
    if (weight <= 0 || targetId === null) return
    const { rig, environment } = this.input
    if (environment.targetPosition(targetId, this.point) === null) return
    rig.scene.updateWorldMatrix(true, false)
    rig.scene.worldToLocal(this.point)
    const valueOf = (key: string): PoseValue | undefined => (scenario.pose.has(key) ? scenario.pose.templateProp(key, timeMs) : undefined)
    const solution = this.ik.solve(IK_REACH[hand], valueOf, this.point, (key) => scenario.pose.templateProp(key, timeMs) as Quaternion)
    for (const [key, rotation] of solution) blend(this.pose.get(key)!, rotation, weight)
  }

  /** Step 5: the virtual morphs move bones; a catalogue overlay replaces the delta of the bones it animates. */
  private deltas(scenario: Scenario, values: Readonly<Record<string, number>>, timeMs: number): ReadonlyMap<string, PoseDelta> {
    const deltas = new Map(computeVirtualMorphDeltas(values))
    for (const run of scenario.overlays) {
      const weight = overlayWeight(run, timeMs)
      if (weight <= 0) continue
      for (const [bone, frame] of Object.entries(sampleOverlay(run.overlay, timeMs - run.at) ?? {})) {
        if (frame.rotation !== undefined) deltas.set(`${bone}.quaternion`, scaled(frame.rotation, weight))
        if (frame.position !== undefined) deltas.set(`${bone}.position`, scaled(frame.position, weight))
      }
    }
    return deltas
  }
}

/** A delta shown at `weight` of its size. */
function scaled(delta: PoseDelta, weight: number): PoseDelta {
  return weight === 1 ? delta : { x: delta.x * weight, y: delta.y * weight, z: delta.z * weight }
}

/** Moves a pose value toward another by `weight`. */
function blend(value: PoseValue, other: PoseValue, weight: number): void {
  if ('isQuaternion' in value) value.slerp(other as Quaternion, weight)
  else value.lerp(other as Vector3, weight)
}
