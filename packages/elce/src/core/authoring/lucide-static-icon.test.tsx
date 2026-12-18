// @vitest-environment jsdom
import type { RemixElement, RemixNode } from 'remix/component'
import { describe, expect, it } from 'vitest'
import { renderLucideIcon } from './lucide-static-icon'

/** Reads the props of the element a render returned. */
function propsOf(node: RemixNode): Record<string, unknown> {
  return (node as RemixElement).props as Record<string, unknown>
}

const ASSET = '<svg xmlns="http://www.w3.org/2000/svg" class="lucide lucide-list" width="24" height="24" viewBox="0 0 24 24" stroke-width="2"><path d="M3 12h.01"/><g><path d="M8 6h13"/></g></svg>'

describe('renderLucideIcon', () => {
  it('draws the same asset several times with the identifier of each instance', () => {
    const first = propsOf(renderLucideIcon(ASSET, 'first'))
    const second = propsOf(renderLucideIcon(ASSET, 'second'))
    expect(first.id).toBe('first')
    expect(second.id).toBe('second')
    expect(first.className).toBe('lucide lucide-list elce-ui-icon')
    expect(second.strokeWidth).toBe('2')
    expect(second.width).toBeUndefined()
    expect(JSON.stringify(second.children)).toContain('second-1')
    expect(JSON.stringify(second.children)).not.toContain('first')
  })

  it('refuses an asset that is not an SVG element, whenever it is asked', () => {
    expect(() => renderLucideIcon('<div xmlns="http://www.w3.org/1999/xhtml"/>', 'a')).toThrow('not an SVG element')
    expect(() => renderLucideIcon('<div xmlns="http://www.w3.org/1999/xhtml"/>', 'b')).toThrow('not an SVG element')
  })
})
