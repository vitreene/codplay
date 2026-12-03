import { formatColor, isColorValue, isLegacySrgbColorValue, toOklchColor } from 'ace'
import {
  applyHtmlTransformStyleProperty,
  commitHtmlTransformStyle,
  createHtmlTransformStyleState,
  hasHtmlTransformStyleOutput,
  removeHtmlTransformStyleProperty,
} from './html-transform-service'
import {
  isHtmlElementNode,
  projectHtmlLogicalLength,
  isServiceRecord,
  setHtmlStyleProperty,
  type HtmlElementNode,
  type HtmlMaterializerRuntimeContext,
} from '../html-materializer-service-types'
import type { ServiceRuntimeInstance } from '../service-runtime-types'

/** Creates the component-scoped HTML adapter for the style service. */
export function createHtmlStyleService(context: HtmlMaterializerRuntimeContext): ServiceRuntimeInstance {
  const stateByNode = new WeakMap<object, {
    managedProperties: Set<string>
    transformState: ReturnType<typeof createHtmlTransformStyleState>
  }>()
  return {
    apply: (node, rawValue) => {
      if (!isHtmlElementNode(node) || !isServiceRecord(rawValue)) return
      const value = routeRootGeometry(node, rawValue, context)
      const nodeKey = node as object
      const state = stateByNode.get(nodeKey) ?? {
        managedProperties: new Set<string>(),
        transformState: createHtmlTransformStyleState(),
      }
      const { managedProperties, transformState } = state
      const hadTransformOutput = hasHtmlTransformStyleOutput(transformState)

      for (const property of managedProperties) {
        if (property in value) continue
        if (removeHtmlTransformStyleProperty(transformState, node, property)) continue
        setHtmlStyleProperty(node, property, '')
      }

      managedProperties.clear()
      for (const [property, rawValue] of Object.entries(value)) {
        if (rawValue === null || rawValue === undefined) {
          if (!removeHtmlTransformStyleProperty(transformState, node, property)) {
            setHtmlStyleProperty(node, property, '')
          }
          managedProperties.add(property)
          continue
        }
        if (!applyHtmlTransformStyleProperty(transformState, node, property, rawValue, context)) {
          setHtmlStyleProperty(node, property, cssValue(rawValue, context))
        }
        managedProperties.add(property)
      }

      if (hadTransformOutput || hasHtmlTransformStyleOutput(transformState)) {
        commitHtmlTransformStyle(node, transformState)
      }
      stateByNode.set(nodeKey, state)
    },
  }
}

/**
 * Hands the geometry of a registered root node (`transform` channels, raw `transform`, `width`,
 * `height`, `transform-origin`) to its single writer, and returns the other properties. Any other node,
 * or a context without writer, keeps every property.
 */
function routeRootGeometry(
  node: HtmlElementNode,
  value: Record<string, unknown>,
  context: HtmlMaterializerRuntimeContext,
): Record<string, unknown> {
  const owner = context.rootGeometry
  if (owner === undefined || !owner.owns(node)) return value
  const geometry: Record<string, unknown> = {}
  const rest: Record<string, unknown> = {}
  for (const [property, propertyValue] of Object.entries(value)) {
    if (owner.isGeometryProperty(property)) geometry[property] = propertyValue
    else rest[property] = propertyValue
  }
  owner.stage(node, geometry)
  return rest
}

/** Converts normalized ACE colors and scalar values to CSS text. */
function cssValue(value: unknown, context: HtmlMaterializerRuntimeContext): string {
  const logicalLength = projectHtmlLogicalLength(value, context)
  if (logicalLength !== undefined) return logicalLength
  if (isColorValue(value)) return formatColor(value)
  if (isLegacySrgbColorValue(value)) return formatColor(toOklchColor(value))
  return String(value)
}
