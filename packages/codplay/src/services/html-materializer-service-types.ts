import { isCompiledLengthValue } from '../scene/compiled'

/** Runtime values supplied by the HTML materializer and kept outside logical state. */
export type HtmlMaterializerRuntimeContext = {
  /** Pixel scale for unitless lengths and explicit cqw values at the HTML boundary. */
  numericLengthScale: number
  /** Prefix before `part` in comment-based author markers; defaults to `data-`. */
  partMarkerPrefix?: string
  /** Accessibility attributes queued until the HTML materializer completes one presentation. */
  deferredAccessibilityAttributes?: Map<HtmlElementNode, Map<string, string | undefined>>
  /**
   * Single writer of the geometry of the persos' root nodes (`transform`, `width`, `height`,
   * `transform-origin`), when the runner composes transform layers and `move` carriers. Absent: the
   * style service writes these properties itself.
   */
  rootGeometry?: HtmlRootGeometryOwner
}

/** Owner of the geometry of registered root nodes, fed by their component's style service. */
export type HtmlRootGeometryOwner = Readonly<{
  /** Reports whether the geometry of `node` is written by this owner. */
  owns: (node: unknown) => boolean
  /** Receives the complete geometry properties of the node's state, at each style application. */
  stage: (node: HtmlElementNode, geometry: Readonly<Record<string, unknown>>) => void
  /** Reports whether one style property belongs to the geometry routed to the owner. */
  isGeometryProperty: (property: string) => boolean
}>

/** Minimal element contract required by the HTML service adapters. */
export type HtmlElementNode = {
  className?: unknown
  namespaceURI?: string | null
  style: Record<string, string> & { setProperty: (property: string, value: string) => void }
  textContent: string | null
  childNodes?: ArrayLike<ChildNode>
  firstChild?: { nodeType?: number } | null
  setAttribute: (name: string, value: string) => void
  removeAttribute: (name: string) => void
  getAttribute?: (name: string) => string | null
  appendChild?: (child: unknown) => unknown
  replaceChildren?: (...children: unknown[]) => void
}

/** Narrows one value to the DOM surface used by HTML service adapters. */
export function isHtmlElementNode(value: unknown): value is HtmlElementNode {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<HtmlElementNode>
  return candidate.style !== undefined
    && typeof candidate.style.setProperty === 'function'
    && typeof candidate.setAttribute === 'function'
    && typeof candidate.removeAttribute === 'function'
}

/** Narrows a value to a non-array record accepted by service adapters. */
export function isServiceRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Projects one already-qualified logical cqw length at the HTML boundary. */
export function projectHtmlLogicalLength(
  value: unknown,
  context: HtmlMaterializerRuntimeContext,
): string | undefined {
  if (!isCompiledLengthValue(value)) return undefined
  const scale = Number.isFinite(context.numericLengthScale) ? context.numericLengthScale : 1
  return `${value.value * scale}px`
}

/** Writes one CSS declaration through the browser style declaration contract. */
export function setHtmlStyleProperty(node: HtmlElementNode, property: string, value: string): void {
  const style = node.style as Record<string, string>
  const getPropertyValue = (node.style as unknown as {
    getPropertyValue?: (property: string) => string
  }).getPropertyValue
  const current = property.startsWith('--') || property.includes('-')
    ? getPropertyValue?.call(node.style, property)
    : style[property]
  if (current === value) return
  if (property.startsWith('--') || property.includes('-')) node.style.setProperty(property, value)
  else style[property] = value
}
