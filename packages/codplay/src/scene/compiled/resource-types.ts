import { isPlainRecord } from '../../shared'
import { SCENE_BUILD_CONFIG } from '../config/scene-build'
import type { SceneResourceFormat } from '../validation/validation-types'
import type { CompiledResource } from './types'

/** One `src` string found in an authored value, with its path from that value. */
export type ResourceSource = Readonly<{ url: string; path: readonly (string | number)[] }>

/** Extension of a URL with its dot, in lowercase, ignoring its query and fragment. */
export function resourceExtension(url: string): string {
  const path = url.split(/[?#]/, 1)[0] ?? url
  return path.slice(path.lastIndexOf('.')).toLowerCase()
}

/**
 * Gives a type and a policy to the resources a scene references: the native
 * table of extensions first, then the formats the engine declares.
 */
export class SceneResourceTypes {
  private readonly formats: readonly SceneResourceFormat[]

  /** Reads the formats of the engine, in registration order. */
  constructor(formats: readonly SceneResourceFormat[]) {
    this.formats = formats
  }

  /** The type of the resource behind `url`, or `undefined` when no table knows its extension. */
  infer(url: string): string | undefined {
    const extension = resourceExtension(url)
    if (Object.hasOwn(SCENE_BUILD_CONFIG.resourceTypeByExtension, extension)) {
      return SCENE_BUILD_CONFIG.resourceTypeByExtension[extension as keyof typeof SCENE_BUILD_CONFIG.resourceTypeByExtension]
    }
    return this.formats.find((format) => format.extensions.includes(extension))?.type
  }

  /** Whether the engine declares `type` as a format. */
  isFormat(type: string): boolean {
    return this.formats.some((format) => format.type === type)
  }

  /** The manifest entry of a resource: its policy carries the priority of its format. */
  entry(url: string, type: string): CompiledResource {
    const priority = this.formats.find((format) => format.type === type)?.priority ?? 'normal'
    return { url, type, policy: { cache: 'default', priority } }
  }
}

/** Every `src` string of an authored value, at any depth of its objects and arrays, with its path. */
export function collectSources(
  value: unknown,
  path: readonly (string | number)[] = [],
): ResourceSource[] {
  if (Array.isArray(value)) return value.flatMap((child, index) => collectSources(child, [...path, index]))
  if (!isPlainRecord(value)) return []
  return Object.entries(value).flatMap(([key, child]) => (
    key === 'src' && typeof child === 'string' ? [{ url: child, path: [...path, key] }] : collectSources(child, [...path, key])
  ))
}
