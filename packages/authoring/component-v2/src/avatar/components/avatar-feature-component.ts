import {
  BaseComponent,
  type ComponentUpdateInput,
} from 'codplay'
import type { AvatarContribution, AvatarTarget } from '../controller/contribution'

/**
 * Base of the feature persos of an Avatar. A feature perso keeps nothing: at
 * each update it tells the avatar everything it was asked to do so far, as a
 * list of occurrences, and the avatar's controller turns them into motion.
 */
export abstract class AvatarFeatureComponent<Initial extends Record<string, unknown>>
  extends BaseComponent<Initial> {
  private target: AvatarTarget | undefined

  /** Hands the contribution of this perso to the avatar selected by `rel`. */
  update(input: ComponentUpdateInput<Initial>): void {
    const target = input.target as AvatarTarget | undefined
    if (target === undefined) return
    this.target = target
    target.contribute({ persoId: this.perso.id, ...this.contribution(input) })
  }

  /** Withdraws everything this perso contributed. */
  destroy(): void {
    this.target?.withdraw(this.perso.id)
    this.target = undefined
  }

  /** Builds the occurrences of this perso from its actions, its state and its initial data. */
  protected abstract contribution(input: ComponentUpdateInput<Initial>): Omit<AvatarContribution, 'persoId'>
}
