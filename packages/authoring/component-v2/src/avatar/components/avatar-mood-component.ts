import type { ComponentUpdateInput } from 'codplay'
import type { MoodOccurrence } from '../controller/contribution'
import { AvatarFeatureComponent } from './avatar-feature-component'
import { AVATAR_ACTION_PREFIX, finite, occurrencesOf } from './avatar-actions'
import type { AvatarMoodInitial } from './avatar-types'

/** Tells the avatar which mood it is in, and when it changes. */
export class AvatarMoodComponent extends AvatarFeatureComponent<AvatarMoodInitial> {
  static readonly declaredServices = [] as const

  /** One occurrence per `avatar:mood:<name>` action, after the mood the perso starts with. */
  protected contribution(input: ComponentUpdateInput<AvatarMoodInitial>): { mood: readonly MoodOccurrence[] } {
    const first: MoodOccurrence[] = input.state.mood === undefined ? [] : [{ at: 0, name: input.state.mood }]
    const changes = occurrencesOf(input.activeActions, AVATAR_ACTION_PREFIX.mood).map(({ occurrence, name }) => {
      const durationMs = finite(occurrence.action.durationMs) ?? input.state.durationMs
      return { at: occurrence.startAt, name, ...(durationMs === undefined ? {} : { durationMs }) }
    })
    return { mood: [...first, ...changes] }
  }
}
