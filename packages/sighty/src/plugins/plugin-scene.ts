import type { SceneDoc } from 'codplay/scene/types'
import { isPluginSerializableValue } from './plugin-port'

/** Describes the direct scene data that carries one declared plugin. */
export type SightyPluginSceneInput = Readonly<{
  sceneId: string
  type: string
  initial: Readonly<Record<string, unknown>>
}>

/** Builds the minimal direct scene source used to place one plugin in Sighty's view graph. */
export function createPluginScene(input: SightyPluginSceneInput): SceneDoc<string> {
  if (typeof input.sceneId !== 'string' || input.sceneId.trim().length === 0) {
    throw new Error('Sighty plugin sceneId must be a non-empty string.')
  }
  if (typeof input.type !== 'string' || input.type.trim().length === 0) {
    throw new Error('Sighty plugin component type must be a non-empty string.')
  }
  if (typeof input.initial !== 'object' || input.initial === null || Array.isArray(input.initial)
    || !isPluginSerializableValue(input.initial)) {
    throw new Error(`Sighty plugin scene ${input.sceneId} initial options must contain only serializable plain values.`)
  }
  const scene: SceneDoc<string> = {
    id: input.sceneId,
    stories: {
      main: {
        id: 'main',
        initial: { move: '@root' },
        persos: [{
          id: derivePluginPersoId(input.sceneId),
          type: input.type,
          initial: { ...input.initial, move: '@root' },
        }],
      },
    },
    listen: [],
    eventimes: [],
    tracks: {},
  }
  return scene
}

/** Derives a stable CodPlay-safe perso id from every code point in the scene id. */
function derivePluginPersoId(sceneId: string): string {
  const encoded = Array.from(sceneId, (character) => character.codePointAt(0)!.toString(16)).join('-')
  return `sighty-plugin-${encoded}`
}
