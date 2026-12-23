import type { ComponentUpdateInput } from 'codplay'
import type { VisemeOccurrence } from '../controller/contribution'
import { AvatarFeatureComponent } from './avatar-feature-component'
import { AVATAR_VISEMES, AVATAR_VISEME_ACTION, finite } from './avatar-actions'
import type { AvatarLipSyncInitial } from './avatar-types'

/** Moves the mouth: one viseme per `avatar:viseme` action. */
export class AvatarLipSyncComponent extends AvatarFeatureComponent<AvatarLipSyncInitial> {
  static readonly declaredServices = [] as const

  /** The visemes the actions carry, in time order; an action without a viseme (a pause) is a closed mouth and adds nothing. */
  protected contribution(input: ComponentUpdateInput<AvatarLipSyncInitial>): { visemes: readonly VisemeOccurrence[] } {
    const visemes: VisemeOccurrence[] = []
    for (const { name, startAt, action } of input.activeActions ?? []) {
      if (name !== AVATAR_VISEME_ACTION || typeof action.viseme !== 'string' || !AVATAR_VISEMES.includes(action.viseme)) continue
      const durationMs = finite(action.durationMs) ?? input.state.durationMs
      if (durationMs === undefined) throw new Error(`Avatar viseme "${action.viseme}" at ${startAt} ms needs a durationMs.`)
      visemes.push({ at: startAt, viseme: action.viseme, durationMs, weight: finite(action.weight) ?? input.state.weight ?? 1 })
    }
    return { visemes: visemes.sort((a, b) => a.at - b.at) }
  }
}
