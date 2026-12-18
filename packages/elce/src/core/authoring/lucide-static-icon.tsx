import type { RemixNode } from 'remix/component'

/** One SVG element of an asset, with attribute names already adapted for Remix. */
type IconTemplate = Readonly<{
  tag: string
  attributes: Readonly<Record<string, string>>
  children: readonly IconTemplate[]
}>

/** Templates by asset text: an asset is static, so it is parsed and adapted once however often it is drawn. */
const templates = new Map<string, IconTemplate>()

/** Returns the template of a trusted Lucide SVG asset, building it on first use only. */
function templateOf(svg: string): IconTemplate {
  const known = templates.get(svg)
  if (known !== undefined) return known
  const root = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
  if (root.localName !== 'svg') throw new Error('Lucide asset is not an SVG element.')
  const template = templateOfElement(root)
  templates.set(svg, template)
  return template
}

/** Converts a parsed SVG element and its descendants into templates. */
function templateOfElement(element: Element): IconTemplate {
  return {
    tag: element.localName,
    attributes: svgAttributes(element),
    children: [...element.children].map(templateOfElement),
  }
}

/** Converts a trusted Lucide SVG asset into native Remix elements. */
export function renderLucideIcon(svg: string, id: string): RemixNode {
  const { attributes, children } = templateOf(svg)
  const { class: assetClass, width: _width, height: _height, ...kept } = attributes

  return <svg
    {...kept}
    className={assetClass === undefined ? 'elce-ui-icon' : `${assetClass} elce-ui-icon`}
    id={id}
    aria-hidden={true}
  >
    {children.map((child, index) => renderSvgElement(child, `${id}-${index}`))}
  </svg>
}

/** Builds one SVG child as a Remix node and identifies nested parent elements. */
function renderSvgElement(template: IconTemplate, id: string): RemixNode {
  const children = template.children.map((child, index) => renderSvgElement(child, `${id}-${index}`))
  const Tag = template.tag as keyof JSX.IntrinsicSVGElements
  return <Tag
    {...template.attributes}
    id={children.length > 0 ? template.attributes.id ?? id : template.attributes.id}
  >
    {children}
  </Tag>
}

/** Adapts SVG attribute names for Remix while preserving their values. */
function svgAttributes(element: Element): Record<string, string> {
  return Object.fromEntries([...element.attributes].map(({ name, value }) => {
    const attributeName = name.startsWith('aria-') || name.startsWith('data-')
      ? name
      : name.replace(/-([a-z])/g, (_match, character: string) => character.toUpperCase())
    return [attributeName, value]
  }))
}
