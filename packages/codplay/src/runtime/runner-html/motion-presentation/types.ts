import type { HtmlMatrix } from '../../motion/html-types'

/** Mutable DOM resources owned by one reparent presentation item. */
export type OverlayResource = {
  source: HTMLElement
  ghost: HTMLElement
  motionRoot: Element
  motionRootKey?: string
  revision?: string
  /** Tracks the exclusive source/projection visibility state between frames. */
  sourceHidden: boolean
  presentationHidden: boolean
  lastWidth?: number
  lastHeight?: number
  lastMatrix?: HtmlMatrix
  neutralizedTransformProperties: Set<GhostTransformProperty>
}

/** Resolves the author revision used to decide whether an overlay can be reused. */
export type OverlayRevisionResolver = (itemId: string) => string | undefined

/** CSS transform longhands that may compose with a host-owned pose matrix. */
export type GhostTransformProperty = 'translate' | 'rotate' | 'scale'

/** Cached local transform applied to one visible or cloned target. */
export type LocalTransformResource = Readonly<{
  target: HTMLElement
  matrix: HtmlMatrix
  /** Presented size, in px, handed with the matrix to the root geometry writer. */
  width?: number
  height?: number
}>
