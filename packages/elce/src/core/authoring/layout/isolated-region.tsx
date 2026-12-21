import { ref } from 'remix/component'
import type { Handle } from 'remix/component'
import { openIsolatedRegion } from './isolated-region-facade'
import type { IsolatedRegionProps } from './isolated-region-facade'

/**
 * A region of the editor drawn in its own virtual root. The parent's render never visits its content:
 * it only compares `signature`, and the region redraws itself when a commit touches a unit kind or
 * exact key it shows. A gesture on other units therefore costs the region nothing, however many rows it holds.
 */
export function IsolatedRegion(handle: Handle<IsolatedRegionProps>) {
  const drawing = openIsolatedRegion(handle)
  return () => {
    const { id, className } = handle.props
    drawing.redrawIfSignatureChanged()
    return <div id={id} className={className} mix={ref((node, lifetime) => drawing.mount(node, lifetime))} />
  }
}
