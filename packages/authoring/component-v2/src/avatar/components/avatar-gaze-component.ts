import type { ComponentUpdateInput } from 'codplay'
import type { GazeOccurrence } from '../controller/contribution'
import { AvatarFeatureComponent } from './avatar-feature-component'
import { AVATAR_ACTION_PREFIX, finite, occurrencesOf } from './avatar-actions'
import type { AvatarGazeInitial } from './avatar-types'

/** Where the avatar looks: at the camera, at a perso, ahead, or nowhere in particular. */
export class AvatarGazeComponent extends AvatarFeatureComponent<AvatarGazeInitial> {
  static readonly declaredServices = [] as const

  /** One occurrence per `avatar:gaze:*` action; the perso may start with the gaze on or off. */
  protected contribution(input: ComponentUpdateInput<AvatarGazeInitial>): { gaze: readonly GazeOccurrence[] } {
    const { state } = input
    const first: GazeOccurrence[] = state.enabled === undefined ? [] : [{ at: 0, mode: state.enabled ? 'camera' : 'off' }]
    const changes = occurrencesOf(input.activeActions, AVATAR_ACTION_PREFIX.gaze).map(({ occurrence, name }): GazeOccurrence => {
      const durationMs = finite(occurrence.action.durationMs) ?? state.durationMs
      const move = durationMs === undefined ? {} : { durationMs }
      if (name === 'on') return { at: occurrence.startAt, mode: 'camera', ...move }
      if (name === 'off') return { at: occurrence.startAt, mode: 'off' }
      if (name === 'away') return { at: occurrence.startAt, mode: 'ahead', ...move }
      return { at: occurrence.startAt, mode: 'target', targetId: name, ...move }
    })
    return { gaze: [...first, ...changes] }
  }
}
