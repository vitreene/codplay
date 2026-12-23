import type {
  SightySceneMutation,
  SightySceneSource,
  SightySceneSourceValue,
  SightyScenarioMutation,
} from './types'

/** Net effect of one mutation request on one scene of the catalog. */
export type SightySceneChange = 'added' | 'replaced' | 'removed'

/** The parts of a scenario that name its scenes and tell where each one comes from. */
export type SightySceneCatalogState<SceneKey extends string> = Readonly<{
  /** Scenes supplied as documents. */
  scenes: Partial<Readonly<Record<SceneKey, SightySceneSourceValue>>>
  /** Scenes supplied as deferred sources, resolved when a view first selects them. */
  sceneSources: Partial<Readonly<Record<SceneKey, SightySceneSource>>>
  /** Scenes that came from a loaded package; they have no catalog source. */
  packagedSceneKeys: ReadonlySet<SceneKey>
}>

/** A catalog after a mutation request, with what the request did to each scene. */
export type SightySceneCatalogResult<SceneKey extends string> = SightySceneCatalogState<SceneKey> & Readonly<{
  /** Net effect per scene key; a scene added then removed by the same request does not appear. */
  changes: ReadonlyMap<SceneKey, SightySceneChange>
}>

/**
 * Applies the scene operations of an ordered request to a private copy of the
 * scene catalog and returns the copy, or undefined when the request holds no
 * scene operation, so that a request about views copies nothing.
 *
 * Each operation sees the result of the previous ones, and the net effect on
 * each scene is kept: a scene added and then replaced is `added`; a scene
 * removed and added again is `replaced`.
 *
 * Whether a view still designates a removed scene is not checked here: the
 * scenario validation does it once, on the whole result.
 */
export function applySceneMutations<SceneKey extends string, SlotName extends string>(
  catalog: SightySceneCatalogState<SceneKey>,
  mutations: readonly SightyScenarioMutation<SceneKey, SlotName>[],
): SightySceneCatalogResult<SceneKey> | undefined {
  const sceneMutations = mutations.filter(isSceneMutation)
  if (sceneMutations.length === 0) return undefined

  const scenes: Partial<Record<SceneKey, SightySceneSourceValue>> = { ...catalog.scenes }
  const sceneSources: Partial<Record<SceneKey, SightySceneSource>> = { ...catalog.sceneSources }
  const packagedSceneKeys = new Set(catalog.packagedSceneKeys)
  const changes = new Map<SceneKey, SightySceneChange>()

  /** Tells whether the scene is known, whatever its origin. */
  const exists = (sceneKey: SceneKey): boolean =>
    scenes[sceneKey] !== undefined
    || sceneSources[sceneKey] !== undefined
    || packagedSceneKeys.has(sceneKey)
  /** Forgets the scene in every part of the catalog. */
  const forget = (sceneKey: SceneKey): void => {
    delete scenes[sceneKey]
    delete sceneSources[sceneKey]
    packagedSceneKeys.delete(sceneKey)
  }
  /** Stores a source where its form belongs: a function is deferred, a document is direct. */
  const store = (sceneKey: SceneKey, source: SightySceneSource): void => {
    if (typeof source === 'function') sceneSources[sceneKey] = source
    else scenes[sceneKey] = source
  }

  for (const mutation of sceneMutations) {
    const { sceneKey } = mutation
    if (mutation.kind === 'add-scene') {
      if (exists(sceneKey)) throw new Error(`La scène Sighty « ${sceneKey} » existe déjà.`)
      store(sceneKey, mutation.source)
      changes.set(sceneKey, changes.get(sceneKey) === 'removed' ? 'replaced' : 'added')
    } else if (mutation.kind === 'replace-scene') {
      if (!exists(sceneKey)) throw new Error(`La scène Sighty « ${sceneKey} » n’existe pas : elle ne peut être remplacée.`)
      forget(sceneKey)
      store(sceneKey, mutation.source)
      if (changes.get(sceneKey) !== 'added') changes.set(sceneKey, 'replaced')
    } else {
      if (!exists(sceneKey)) throw new Error(`La scène Sighty « ${sceneKey} » n’existe pas : elle ne peut être retirée.`)
      forget(sceneKey)
      if (changes.get(sceneKey) === 'added') changes.delete(sceneKey)
      else changes.set(sceneKey, 'removed')
    }
  }

  return { scenes, sceneSources, packagedSceneKeys, changes }
}

/** Tells whether a mutation acts on the scene catalog, as opposed to the view graph. */
function isSceneMutation<SceneKey extends string, SlotName extends string>(
  mutation: SightyScenarioMutation<SceneKey, SlotName>,
): mutation is SightySceneMutation<SceneKey> {
  return mutation.kind.endsWith('-scene')
}
