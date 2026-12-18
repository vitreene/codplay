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
    const changes = new RelevantUnitChanges(this.handle.props.controller, this.handle.props.kinds, () => this.draw())
    lifetime.addEventListener('abort', () => {
      changes.stop()
      this.root?.dispose()
      this.root = null
    }, { once: true })
  }

  /** Redraws, once the parent's render is committed, when the parent passed another signature. */
  public redrawIfSignatureChanged(): void {
    const { signature } = this.handle.props
    if (this.root === null || sameValues(this.drawn, signature)) return
    this.drawn = signature
    this.handle.queueTask(() => this.draw())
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
