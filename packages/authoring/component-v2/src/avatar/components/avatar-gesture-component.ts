import type { ComponentUpdateInput } from 'codplay'
import type { GestureOccurrence, ReachOccurrence, TalkingHandsOccurrence } from '../controller/contribution'
import { REACH_DEFAULT_MS } from '../config/avatar-config'
import { AvatarFeatureComponent } from './avatar-feature-component'
import { AVATAR_ACTION_PREFIX, AVATAR_RELEASE, finite, occurrenceKey, occurrencesOf, releaseAfter } from './avatar-actions'
import type { AvatarGestureInitial } from './avatar-types'

/** Plays the hands: gestures, talking hands and arms reaching for a perso. */
export class AvatarGestureComponent extends AvatarFeatureComponent<AvatarGestureInitial> {
  static readonly declaredServices = [] as const

  /** Occurrences of the gesture, hands and reach actions. */
  protected contribution(input: ComponentUpdateInput<AvatarGestureInitial>): {
    gestures: readonly GestureOccurrence[]
    talkingHands: readonly TalkingHandsOccurrence[]
    reaches: readonly ReachOccurrence[]
  } {
    const { activeActions } = input
    return {
      gestures: gestures(activeActions),
      talkingHands: [
        { at: 0, enabled: input.state.talkingHands ?? true },
        ...occurrencesOf(activeActions, AVATAR_ACTION_PREFIX.hands).map(({ occurrence, name }) => ({
          at: occurrence.startAt,
          enabled: name === 'talk',
        })),
      ],
      reaches: reaches(activeActions),
    }
  }
}

type Actions = ComponentUpdateInput['activeActions']

/** One occurrence per `avatar:gesture:<name>`, ended by the next `avatar:gesture:release`. */
function gestures(actions: Actions): GestureOccurrence[] {
  const named = occurrencesOf(actions, AVATAR_ACTION_PREFIX.gesture)
  const releases = named.filter(({ name }) => name === AVATAR_RELEASE).map(({ occurrence }) => occurrence.startAt)
  return named.filter(({ name }) => name !== AVATAR_RELEASE).map(({ occurrence, name }) => {
    const durationMs = finite(occurrence.action.durationMs)
    const released = releaseAfter(releases, occurrence.startAt)
    return {
      at: occurrence.startAt,
      key: occurrenceKey(occurrence),
      name,
      mirror: occurrence.action.mirror === true,
      ...(durationMs === undefined ? {} : { durationMs }),
      ...(released === undefined ? {} : { released }),
    }
  })
}

/** One reach per `avatar:reach:<persoId>`; `avatar:reach:release` lets the arm go (both arms without a `hand`). */
function reaches(actions: Actions): ReachOccurrence[] {
  return occurrencesOf(actions, AVATAR_ACTION_PREFIX.reach).flatMap(({ occurrence, name }) => {
    const release = name === AVATAR_RELEASE
    const hand = occurrence.action.hand
    const hands: readonly ('left' | 'right')[] = hand === 'left' || hand === 'right' ? [hand] : release ? ['left', 'right'] : ['right']
    return hands.map((side) => ({
      at: occurrence.startAt,
      targetId: release ? null : name,
      hand: side,
      durationMs: finite(occurrence.action.durationMs) ?? REACH_DEFAULT_MS,
    }))
  })
}
