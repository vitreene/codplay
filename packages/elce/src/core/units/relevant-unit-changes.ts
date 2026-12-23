import { ControllerUnitChangeSource } from './controller-unit-change-source'
import type { UnitControllerLike } from './controller-unit-change-source'
import { unitKindOf } from './unit-key'

/**
 * Tells a view that a gesture touched a unit kind or exact unit key it shows. A commit reports its
 * batch before the controller publishes its new snapshot, so the follower only notes that the view
 * is stale and calls back once the snapshot is up to date: the view then reads the current units. A
 * gesture that touches no selected unit never calls back; a store replaced without a batch always does.
 */
export class RelevantUnitChanges {
  /** True from a relevant commit until the next snapshot of the controller. */
  private stale = false
  /** Stops the batch reports. */
  private readonly stopBatches: () => void
  /** Stops the snapshot notifications. */
  private readonly subscription: Readonly<{ unsubscribe(): void }>

  /** Follows the controller's commits; `onStale` runs once per snapshot that follows a relevant commit. */
  public constructor(
    controller: UnitControllerLike,
    kinds: readonly string[],
    onStale: () => void,
    keys: readonly string[] = [],
  ) {
    const shown = new Set(kinds)
    const shownKeys = new Set(keys)
    // Registered first: the source runs before the listener below when a snapshot is published.
    this.stopBatches = new ControllerUnitChangeSource(controller).subscribe((batch) => {
      if (batch === null || batch.changes.some((change) => shownKeys.has(change.key) || shown.has(unitKindOf(change.key)))) {
        this.stale = true
      }
    })
    this.subscription = controller.subscribe(() => {
      if (!this.stale) return
      this.stale = false
      onStale()
    })
  }

  /** Stops following the controller. */
  public stop(): void {
    this.stopBatches()
    this.subscription.unsubscribe()
  }
}
