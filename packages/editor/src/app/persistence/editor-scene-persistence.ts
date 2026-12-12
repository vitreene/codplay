import type { EditorScene } from '../commands/types'
import type { controllerMachine } from '../controller/controller-machine'
import type { SceneSwitch } from '../controller/types'
import { createActor } from 'xstate'
import type { Actor } from 'xstate'
import type { DeleteEditorSceneResult, EditorSceneSummary, SaveEditorSceneResult, StoredEditorScene } from './editor-scene-persistence-types'
import { withSceneDefaults } from '../commands/default-decor-presets'
import { stringifyJson } from './json-serialization'
import { outcomeOf, persistenceMachine, sceneWriterMachine, untilState } from './persistence-machine'
import type { PersistenceActor, SceneWriter } from './persistence-machine'

type SceneCatalogue = Readonly<{
  scenes: EditorSceneSummary[]
  activeSceneId: string | null
}>

export type EditorScenePersistenceStatus = Readonly<{
  kind: 'ready' | 'warning' | 'error'
  message: string
  ephemeralSourceCount: number
}>

/**
 * Persists EditorScene snapshots through the local SQLite API at existing commit boundaries. The
 * catalogue, the revisions and the document cache are kept here; the phases (a writer per scene, the
 * activation of the loaded scene, a deletion, the outcome shown) are states of `persistence-machine.ts`.
 */
export class EditorScenePersistence {
  private scenes: EditorSceneSummary[] = []
  private activeSceneId: string | null = null
  private readonly sceneCache = new Map<string, EditorScene>()
  private readonly revisions = new Map<string, number>()
  private readonly writers = new Map<string, SceneWriter>()
  private readonly phases: PersistenceActor
  private readonly stopSubscriptions: Array<() => void> = []

  /** Starts the phases of the persistence; the requests they run are this class's. */
  constructor() {
    this.phases = createActor(persistenceMachine, {
      input: {
        activate: (scene) => this.activate(scene),
        remove: (sceneId) => this.removeScene(sceneId),
      },
    })
    this.phases.start()
    this.stopSubscriptions.push(() => this.phases.stop())
  }

  /** Loads the active scene from the local API and caches its revision. */
  async open(): Promise<EditorScene | null> {
    try {
      const response = await fetch('/api/scenes')
      const catalogue = await responseValue<SceneCatalogue>(response)
      this.scenes = catalogue.scenes
      this.activeSceneId = catalogue.activeSceneId
      for (const scene of catalogue.scenes) this.revisions.set(scene.id, scene.revision)

      const chosenSceneId = catalogue.activeSceneId !== null
        && catalogue.scenes.some((scene) => scene.id === catalogue.activeSceneId)
        ? catalogue.activeSceneId
        : catalogue.scenes[0]?.id ?? null
      if (chosenSceneId === null) {
        this.publish({ kind: 'ready', message: 'Aucune scène SQLite enregistrée.', ephemeralSourceCount: 0 })
        return null
      }

      const scene = await this.loadScene(chosenSceneId)
      if (scene === null) return null
      if (catalogue.activeSceneId !== chosenSceneId) await this.activateStoredScene(chosenSceneId)
      this.publishSceneStatus(scene, 'Scène SQLite restaurée.')
      return scene
    } catch (error) {
      this.publish({ kind: 'error', message: persistenceErrorMessage(error), ephemeralSourceCount: 0 })
      return null
    }
  }

  /** Returns scene titles in a stable alphabetical order for the scene selector. */
  getScenes(): readonly EditorSceneSummary[] {
    return [...this.scenes].sort((left, right) => left.title.localeCompare(right.title))
  }

  /** Returns the current local database connection and save status. */
  getStatus(): EditorScenePersistenceStatus {
    return outcomeOf(this.phases.getSnapshot())
  }

  /** Reports whether a scene deletion is currently in flight. */
  isDeletingScene(sceneId: string): boolean {
    const snapshot = this.phases.getSnapshot()
    return snapshot.matches({ deletion: 'deleting' }) && snapshot.context.deletingSceneId === sceneId
  }

  /** Loads a scene on demand, reusing its cached author document when possible. */
  async loadScene(sceneId: string): Promise<EditorScene | null> {
    const cached = this.sceneCache.get(sceneId)
    if (cached !== undefined) return cached
    try {
      const response = await fetch(`/api/scenes/${encodeURIComponent(sceneId)}`)
      const stored = await responseValue<StoredEditorScene>(response)
      this.revisions.set(sceneId, stored.revision)
      this.cacheScene(stored.scene, stored.revision)
      return stored.scene
    } catch (error) {
      this.publish({ kind: 'error', message: persistenceErrorMessage(error), ephemeralSourceCount: 0 })
      return null
    }
  }

  /** Flushes the current document, deletes its matching SQLite revision, and returns the replacement scene. */
  async deleteScene(sceneId: string): Promise<EditorScene | null> {
    if (this.scenes.length <= 1) return null
    this.phases.send({ type: 'DELETE_REQUESTED', sceneId })
    // Refused while a deletion runs or the last save failed.
    if (!this.phases.getSnapshot().matches({ deletion: 'deleting' })) return null
    this.publish({ kind: 'ready', message: 'Suppression de la scène…', ephemeralSourceCount: 0 })
    const finished = await untilState(this.phases, (snapshot) => snapshot.matches({ deletion: 'idle' }))
    const replacement = finished.context.removed
    if (replacement !== null) this.publishSceneStatus(replacement, 'Scène supprimée.')
    return replacement
  }

  /** Attaches the SQLite writer to the central scene load and document commit events. */
  attach(controller: Actor<typeof controllerMachine>): void {
    let observedScene = controller.getSnapshot().context.scene
    /** Writes a document replacement once, including history restores without a normal commit. */
    const persistIfChanged = (scene: EditorScene): void => {
      if (scene === observedScene) return
      observedScene = scene
      void this.persist(scene)
    }
    const loaded = controller.on('sceneLoaded', ({ scene }) => {
      observedScene = scene
      this.phases.send({ type: 'ACTIVATION_REQUESTED', scene })
    })
    const committed = controller.on('documentCommitted', ({ afterScene }) => persistIfChanged(afterScene))
    const restored = controller.on('sceneCommitted', ({ scene }) => persistIfChanged(scene))
    const switching = controller.on('sceneSwitchRequested', ({ sceneSwitch }) => {
      void this.answerSceneSwitch(controller, sceneSwitch)
    })
    this.stopSubscriptions.push(
      () => loaded.unsubscribe(),
      () => committed.unsubscribe(),
      () => restored.unsubscribe(),
      () => switching.unsubscribe(),
    )
  }

  /** Notifies Remix views when the scene list or persistence status changes: the phases are what changes. */
  subscribe(listener: () => void): () => void {
    const subscription = this.phases.subscribe(() => listener())
    return () => subscription.unsubscribe()
  }

  /** Waits for the latest queued snapshots and the loaded scene's SQLite activation. */
  async flush(): Promise<void> {
    for (let busy = this.busyWriters(); busy.length > 0; busy = this.busyWriters()) {
      await Promise.all(busy.map((writer) => untilState(writer, (snapshot) => snapshot.matches('idle'))))
    }
    await untilState(this.phases, (snapshot) => snapshot.matches({ activation: 'idle' }))
  }

  /** Releases controller subscriptions and stops the phases when the Remix application is removed. */
  destroy(): void {
    this.stopSubscriptions.splice(0).forEach((stop) => stop())
    this.writers.forEach((writer) => writer.stop())
    this.writers.clear()
  }

  /** Hands the newest snapshot to the writer of its scene, which serializes the writes of that scene. */
  private async persist(scene: EditorScene): Promise<void> {
    this.publish({
      kind: 'ready',
      message: 'Enregistrement dans SQLite…',
      ephemeralSourceCount: countEphemeralMediaSources(scene),
    })
    const writer = this.writerOf(scene.id)
    writer.send({ type: 'SNAPSHOT', scene })
    await untilState(writer, (snapshot) => snapshot.matches('idle'))
  }

  /** The writer of one scene, started on its first snapshot; it reports each save and each failure. */
  private writerOf(sceneId: string): SceneWriter {
    const existing = this.writers.get(sceneId)
    if (existing !== undefined) return existing
    const writer = createActor(sceneWriterMachine, { input: { write: (scene) => this.saveSnapshot(scene) } })
    writer.on('written', ({ scene, superseded }) => {
      if (!superseded) {
        this.publishSceneStatus(scene, countEphemeralMediaSources(scene) === 0
          ? 'Modèle auteur sauvegardé dans SQLite.'
          : 'La scène est sauvegardée, mais ses URLs blob: ne survivront pas au rechargement.')
      }
    })
    writer.on('writeFailed', ({ scene, error }) => {
      this.publish({ kind: 'error', message: persistenceErrorMessage(error), ephemeralSourceCount: countEphemeralMediaSources(scene) })
    })
    writer.start()
    this.writers.set(sceneId, writer)
    return writer
  }

  /** The writers that are saving a snapshot or hold one to save. */
  private busyWriters(): SceneWriter[] {
    return [...this.writers.values()].filter((writer) => !writer.getSnapshot().matches('idle'))
  }

  /** Writes one scene revision and refreshes its catalogue entry. */
  private async saveSnapshot(scene: EditorScene): Promise<void> {
    const response = await fetch(`/api/scenes/${encodeURIComponent(scene.id)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: stringifyJson({ scene, expectedRevision: this.revisions.get(scene.id) ?? null }),
    })
    const result = await responseValue<SaveEditorSceneResult>(response)
    if (result.kind === 'conflict') throw new Error('La scène a une révision plus récente en base. Recharge-la avant de poursuivre.')
    this.cacheScene(scene, result.revision)
    this.activeSceneId = scene.id
  }

  /** Deletes a saved scene once its writes reached the database; answers null, with an error status, when it cannot. */
  private async removeScene(sceneId: string): Promise<EditorScene | null> {
    try {
      await this.flush()
      if (this.getStatus().kind === 'error') {
        throw new Error('La scène ne peut pas être supprimée car des modifications ne sont pas enregistrées.')
      }
      const expectedRevision = this.revisions.get(sceneId)
      if (expectedRevision === undefined) throw new Error('La révision de la scène est inconnue ; recharge-la avant de la supprimer.')

      const response = await fetch(`/api/scenes/${encodeURIComponent(sceneId)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: stringifyJson({ expectedRevision }),
      })
      const result = await responseValue<DeleteEditorSceneResult>(response)
      if (result.kind !== 'deleted') throw new Error('La scène n’a pas été supprimée.')

      const { scene, revision } = result.activeScene
      this.scenes = this.scenes.filter((candidate) => candidate.id !== sceneId)
      this.sceneCache.delete(sceneId)
      this.revisions.delete(sceneId)
      this.writers.get(sceneId)?.stop()
      this.writers.delete(sceneId)
      this.activeSceneId = scene.id
      this.cacheScene(scene, revision)
      return scene
    } catch (error) {
      this.publish({ kind: 'error', message: persistenceErrorMessage(error), ephemeralSourceCount: 0 })
      return null
    }
  }

  /**
   * Answers one catalogue change the controller announced: saves the pending writes, loads the chosen scene (or
   * deletes the current one and loads its replacement), then says when the loaded scene is the active one.
   */
  private async answerSceneSwitch(controller: Actor<typeof controllerMachine>, sceneSwitch: SceneSwitch): Promise<void> {
    const scene = sceneSwitch.kind === 'delete' ? await this.deleteScene(sceneSwitch.sceneId) : await this.sceneToSelect(sceneSwitch.sceneId)
    if (scene === null) {
      controller.send({ type: 'SCENE_SWITCH_ABANDONED' })
      return
    }
    controller.send({ type: 'SCENE_LOADED', scene: withSceneDefaults(scene) })
    await this.flush()
    controller.send({ type: 'SCENE_SWITCH_ACTIVATED' })
  }

  /** Waits for the writes of the scene being left, then loads the chosen one; null when a save failed or the load did. */
  private async sceneToSelect(sceneId: string): Promise<EditorScene | null> {
    await this.flush()
    return this.getStatus().kind === 'error' ? null : this.loadScene(sceneId)
  }

  /** Selects a loaded document as active, creating a new scene row when it has no revision yet. */
  private async activate(scene: EditorScene): Promise<void> {
    try {
      if (!this.revisions.has(scene.id)) {
        await this.persist(scene)
        return
      }
      if (this.activeSceneId === scene.id) return
      await this.activateStoredScene(scene.id)
    } catch (error) {
      this.publish({ kind: 'error', message: persistenceErrorMessage(error), ephemeralSourceCount: countEphemeralMediaSources(scene) })
    }
  }

  /** Stores the active scene id through the API. */
  private async activateStoredScene(sceneId: string): Promise<void> {
    const response = await fetch('/api/active-scene', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: stringifyJson({ sceneId }),
    })
    await responseValue<void>(response)
    this.activeSceneId = sceneId
  }

  /** Updates the local scene list, revision cache, and document cache after a successful write. */
  private cacheScene(scene: EditorScene, revision: number): void {
    this.sceneCache.set(scene.id, scene)
    this.revisions.set(scene.id, revision)
    const summary = { id: scene.id, title: scene.meta.title, revision }
    this.scenes = [...this.scenes.filter((candidate) => candidate.id !== scene.id), summary]
  }

  /** Publishes a status message together with the current source-URL limitation. */
  private publishSceneStatus(scene: EditorScene, message: string): void {
    const ephemeralSourceCount = countEphemeralMediaSources(scene)
    this.publish(ephemeralSourceCount === 0
      ? { kind: 'ready', message, ephemeralSourceCount }
      : {
          kind: 'warning',
          message: 'La scène est sauvegardée, mais ses URLs blob: ne survivront pas au rechargement.',
          ephemeralSourceCount,
        })
  }

  /** Records the outcome shown to the author; the phases request the Remix render. */
  private publish(status: EditorScenePersistenceStatus): void {
    this.phases.send({ type: 'STATUS_SET', ...status })
  }
}

/** Parses a local API response and surfaces its JSON error message. */
async function responseValue<Value>(response: Response): Promise<Value> {
  if (response.status === 204) return undefined as Value
  const body: unknown = await response.json()
  if (!response.ok) {
    const message = isRecord(body) && typeof body.error === 'string' ? body.error : `Erreur API (${response.status}).`
    throw new Error(message)
  }
  return body as Value
}

/** Counts media blob URLs whose underlying bytes do not survive a browser reload. */
function countEphemeralMediaSources(scene: EditorScene): number {
  return Object.values(scene.contents)
    .filter((content) => content.mediaId === undefined && (content.source?.startsWith('blob:') ?? false))
    .length
}

/** Converts fetch and SQL errors into a concise app status. */
function persistenceErrorMessage(error: unknown): string {
  const reason = error instanceof Error ? error.message : 'erreur inconnue'
  return `La persistance SQLite locale a échoué : ${reason}`
}

/** Narrows response bodies to plain records. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
