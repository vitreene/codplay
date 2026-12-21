import { createRoot } from 'remix/component'
import type { Handle, RemixNode, VirtualRoot } from 'remix/component'
import type { UnitControllerLike } from '../../units/controller-unit-change-source'
import { RelevantUnitChanges } from '../../units/relevant-unit-changes'

/** What an isolated region needs: where it sits, what redraws it, and how it draws itself. */
export interface IsolatedRegionProps {
  /** Identifier of the host element the region fills. */
  readonly id: string
  /** Class of the host element. */
  readonly className?: string
  /** The controller whose commits redraw the region. */
  readonly controller: UnitControllerLike
  /** The unit kinds the region shows: a commit that touches none of them leaves the region alone. */
  readonly kinds: readonly string[]
  /** Exact unit keys the region shows, in addition to the selected kinds. */
  readonly keys?: readonly string[] | (() => readonly string[])
  /** Subscribes to the selected non-document state owned by this region. */
  readonly subscribeTo?: (listener: () => void) => () => void
  /** The non-unit values the region shows (selection, drop target…): a change of one redraws it. */
  readonly signature: readonly unknown[]
  /** Draws the region from the current document; read again at each redraw. */
  readonly render: () => RemixNode
}

/** Holds the virtual root of a region and the signature it was last drawn with. */
class IsolatedRegionDrawing {
  /** The component handle, which carries the region's current props. */
  private readonly handle: Handle<IsolatedRegionProps>
  /** The region's own root, once its host element exists. */
  private root: VirtualRoot | null = null
  /** The signature the region was last drawn with. */
  private drawn: readonly unknown[] = []
  /** Stops the current unit follower. */
  private stopChanges: (() => void) | null = null
  /** The controller currently followed. */
  private followedController: UnitControllerLike | null = null
  /** The kinds currently followed. */
  private followedKinds: readonly string[] = []
  /** The keys currently followed. */
  private followedKeys: readonly string[] = []
  /** Current subscription to the selected non-document state. */
  private followedSubscription: IsolatedRegionProps['subscribeTo'] | undefined
  /** Distinguishes an initial undefined subscription from a removed one. */
  private hasFollowedSubscription = false
  /** Stops the selected non-document state subscription. */
  private stopSubscription: (() => void) | null = null

  /** Binds the drawing to the component that owns it. */
  public constructor(handle: Handle<IsolatedRegionProps>) {
    this.handle = handle
  }

  /** Creates the root in the host element, draws the region and follows the commits that concern it. */
  public mount(node: Element, lifetime: AbortSignal): void {
    if (!(node instanceof HTMLElement)) return
    this.root = createRoot(node)
    this.drawn = this.handle.props.signature
    this.draw()
    this.followChanges()
    this.followSubscription()
    lifetime.addEventListener('abort', () => {
      this.stopChanges?.()
      this.stopChanges = null
      this.stopSubscription?.()
      this.stopSubscription = null
      this.root?.dispose()
      this.root = null
    }, { once: true })
  }

  /** Redraws, once the parent's render is committed, when the parent passed another signature. */
  public redrawIfSignatureChanged(): void {
    const { signature } = this.handle.props
    if (this.root === null) return
    const signatureChanged = !sameValues(this.drawn, signature)
    const changesChanged = this.followChanges()
    const subscriptionChanged = this.followSubscription()
    if (!signatureChanged && !changesChanged && !subscriptionChanged) return
    if (signatureChanged) this.drawn = signature
    this.handle.queueTask(() => this.draw())
  }

  /** Rebinds when a region's exact resource keys change. */
  private followChanges(): boolean {
    const { controller, kinds, keys } = this.handle.props
    const exactKeys = typeof keys === 'function' ? keys() : keys ?? []
    if (controller === this.followedController
      && sameValues(kinds, this.followedKinds)
      && sameValues(exactKeys, this.followedKeys)) return false

    this.stopChanges?.()
    this.followedController = controller
    this.followedKinds = [...kinds]
    this.followedKeys = [...exactKeys]
    const changes = new RelevantUnitChanges(controller, kinds, () => {
      this.followChanges()
      this.draw()
    }, exactKeys)
    this.stopChanges = () => changes.stop()
    return true
  }

  /** Rebinds and redraws only the region when its selected UI state changes. */
  private followSubscription(): boolean {
    const subscribeTo = this.handle.props.subscribeTo
    if (this.hasFollowedSubscription && subscribeTo === this.followedSubscription) return false
    this.stopSubscription?.()
    this.followedSubscription = subscribeTo
    this.hasFollowedSubscription = true
    this.stopSubscription = subscribeTo?.(() => this.draw()) ?? null
    return true
  }

  /** Draws the region from the current document and commits it at once. */
  private draw(): void {
    if (this.root === null) return
    this.root.render(this.handle.props.render())
    this.root.flush()
  }
}

/** Opens the drawing of a region for the component that owns `handle`. */
export function openIsolatedRegion(handle: Handle<IsolatedRegionProps>): IsolatedRegionDrawing {
  return new IsolatedRegionDrawing(handle)
}

/** Compares two signatures value by value. */
function sameValues(left: readonly unknown[], right: readonly unknown[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}
