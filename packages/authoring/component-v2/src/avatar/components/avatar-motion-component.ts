import type { ComponentUpdateInput } from 'codplay'
import type { MotionOccurrence } from '../controller/contribution'
import { TH_POSES } from '../data/th-poses'
import { AvatarFeatureComponent } from './avatar-feature-component'
import { AVATAR_ACTION_PREFIX, AVATAR_RELEASE, finite, occurrencesOf } from './avatar-actions'
import type { AvatarMotionInitial } from './avatar-types'

/** Plays the clips of the avatar and sets its body postures. */
export class AvatarMotionComponent extends AvatarFeatureComponent<AvatarMotionInitial> {
  static readonly declaredServices = [] as const

  /** One occurrence per `avatar:motion:<name>`: a posture of TalkingHead, else a clip of the avatar; `release` lets either go. */
  protected contribution(input: ComponentUpdateInput<AvatarMotionInitial>): { motions: readonly MotionOccurrence[] } {
    const { state } = input
    const first: MotionOccurrence[] = typeof state.motion === 'string' ? [motionOf(0, state.motion, {}, state)] : []
    const played = occurrencesOf(input.activeActions, AVATAR_ACTION_PREFIX.motion).map(({ occurrence, name }) => {
      if (name !== AVATAR_RELEASE) return motionOf(occurrence.startAt, name, occurrence.action, state)
      const durationMs = finite(occurrence.action.durationMs)
      return { at: occurrence.startAt, kind: 'release' as const, ...(durationMs === undefined ? {} : { durationMs }) }
    })
    return { motions: [...first, ...played] }
  }
}

/** A posture or a clip started at `at`, with the speed and loop of its action, else of the perso. */
function motionOf(at: number, name: string, action: Readonly<Record<string, unknown>>, state: AvatarMotionInitial): MotionOccurrence {
  if (Object.hasOwn(TH_POSES, name)) return { at, kind: 'posture', name }
  const speed = finite(action.speed) ?? state.speed
  const loop = typeof action.loop === 'boolean' ? action.loop : state.loop
  return { at, kind: 'clip', name, ...(speed === undefined ? {} : { speed }), ...(loop === undefined ? {} : { loop }) }
}
