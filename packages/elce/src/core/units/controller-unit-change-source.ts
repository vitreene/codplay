import type { UnitStore } from './unit-store'
import type { ChangeBatch } from './unit-types'

/** Tells a follower which units each gesture of a document owner changed. */
export interface UnitChangeSource {
  /**
   * Calls the listener with the batch of each gesture, before the owner's snapshot listeners run.
   * It calls it with `null` when a change cannot be told as a batch, for instance when the owner
   * replaced its whole document. Returns the way to stop.
   */
  subscribe(listener: (batch: ChangeBatch | null) => void): () => void
}

/** What the source reads from the document controller: its unit store and its change notifications. */
export interface UnitControllerLike {
  getSnapshot(): Readonly<{ context: Readonly<{ units: Readonly<{ units: UnitStore }> }> }>
  subscribe(listener: () => void): Readonly<{ unsubscribe(): void }>
}

/**
 * Reports to a preview host the batch of each gesture the controller commits. The controller
 * can replace its whole unit store (a document loaded or swapped): the source then follows the
 * new store and reports `null`, because that change has no batch.
 */
export class ControllerUnitChangeSource implements UnitChangeSource {
  /** The controller whose unit store is followed. */
  private readonly controller: UnitControllerLike

  /** Follows the unit store of the given controller. */
  public constructor(controller: UnitControllerLike) {
    this.controller = controller
  }

  /** Starts reporting to the listener; returns the way to stop. */
  public subscribe(listener: (batch: ChangeBatch | null) => void): () => void {
    const following = new FollowedUnitStore(this.controller, listener)
    return () => following.stop()
  }
}

/** Holds the unit store a subscription currently listens to, and moves to the controller's next store. */
class FollowedUnitStore {
  /** The controller whose store is followed. */
  private readonly controller: UnitControllerLike
  /** Receives the batch of each commit, or `null` when the store was replaced. */
  private readonly listener: (batch: ChangeBatch | null) => void
  /** The store whose commits are reported now. */
  private followed: UnitStore
  /** Stops listening to the followed store. */
  private stopCommits: () => void
  /** Stops listening to the controller. */
  private readonly subscription: Readonly<{ unsubscribe(): void }>

  /** Listens to the controller's current store and to the controller itself. */
  public constructor(controller: UnitControllerLike, listener: (batch: ChangeBatch | null) => void) {
    this.controller = controller
    this.listener = listener
    this.followed = controller.getSnapshot().context.units.units
    this.stopCommits = this.followed.onCommit(listener)
    this.subscription = controller.subscribe(() => this.followReplacedStore())
  }

  /** Stops reporting. */
  public stop(): void {
    this.stopCommits()
    this.subscription.unsubscribe()
  }

  /** Moves to the controller's store when it replaced the followed one, and reports that change as `null`. */
  private followReplacedStore(): void {
    const current = this.controller.getSnapshot().context.units.units
    if (current === this.followed) return
    this.stopCommits()
    this.followed = current
    this.stopCommits = current.onCommit(this.listener)
    this.listener(null)
  }
}
