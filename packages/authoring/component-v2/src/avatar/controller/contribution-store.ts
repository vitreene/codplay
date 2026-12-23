/**
 * What the feature persos asked of one avatar, kept apart from the controller:
 * the central avatar publishes it as its target at once, while its model is
 * still being parsed, and hands it to the controller when the model is ready.
 */
import type { AvatarContribution, AvatarTarget } from './contribution'

/** The latest contribution of every feature perso, with a revision that moves when any of them changes. */
export class ContributionStore implements AvatarTarget {
  private readonly signatures = new Map<string, string>()
  private readonly sources = new Map<string, AvatarContribution>()
  private count = 0

  /** Changes every time what the persos asked for changes. */
  get revision(): number {
    return this.count
  }

  /** Every contribution held, in the order the persos first made one. */
  list(): AvatarContribution[] {
    return [...this.sources.values()]
  }

  /** Replaces what a perso contributed; nothing changes if it is the same. */
  contribute(contribution: AvatarContribution): void {
    const signature = JSON.stringify(contribution)
    if (this.signatures.get(contribution.persoId) === signature) return
    this.signatures.set(contribution.persoId, signature)
    this.sources.set(contribution.persoId, contribution)
    this.count += 1
  }

  /** Removes everything a perso contributed. */
  withdraw(persoId: string): void {
    if (!this.signatures.delete(persoId)) return
    this.sources.delete(persoId)
    this.count += 1
  }
}
