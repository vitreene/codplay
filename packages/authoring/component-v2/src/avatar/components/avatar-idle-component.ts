import type { ComponentUpdateInput } from 'codplay'
import type { IdleSettings } from '../controller/contribution'
import { DEFAULT_IDLE } from '../controller/scenario'
import { AvatarFeatureComponent } from './avatar-feature-component'
import type { AvatarIdleInitial } from './avatar-types'

/** Switches the idle behaviours of the mood on and off, and chooses the pose the body starts in. */
export class AvatarIdleComponent extends AvatarFeatureComponent<AvatarIdleInitial> {
  static readonly declaredServices = [] as const

  /** Every switch is on unless the perso turns it off. */
  protected contribution(input: ComponentUpdateInput<AvatarIdleInitial>): { idle: IdleSettings } {
    const { state } = input
    return {
      idle: {
        blink: state.blink ?? DEFAULT_IDLE.blink,
        breathe: state.breathe ?? DEFAULT_IDLE.breathe,
        headDrift: state.headDrift ?? DEFAULT_IDLE.headDrift,
        eyes: state.eyes ?? DEFAULT_IDLE.eyes,
        posture: state.posture ?? DEFAULT_IDLE.posture,
        variation: state.variation ?? DEFAULT_IDLE.variation,
        pose: state.pose ?? DEFAULT_IDLE.pose,
      },
    }
  }
}
