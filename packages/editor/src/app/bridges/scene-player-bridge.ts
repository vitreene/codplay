import { createActor, fromPromise, type Actor } from 'xstate'
import { CodPlay } from 'codplay'
import type { CodPlayInstance } from 'codplay'
import { buildSceneDocV2 } from '../../builder-v2'
import { editedStoryClass } from '../../builder-v2/story-blocks'
import { autoTextFontFaces } from '../../builder-v2/auto-text/auto-text-fonts'
import { EDITOR_V2_STORY_ID, type ItemHold, type StyleDefaultCapture, type StyleDefaultRequest } from '../../builder-v2/types'
import { EDITOR_ENGINE_OPTIONS } from '../../item-presentation/engine-options'
import type { EditorScene } from '../commands/types'
import type { controllerMachine } from '../controller/controller-machine'
import type { BridgeHandle } from './types'
import type { EditorCoordinationBridge } from './editor-coordination-bridge'
import { isSameAuthorTime } from '../config/author-time'
import { SCENE_ASPECT } from '../config/scene-aspect-ratio'
import { scenePlayerMachine, type PublishedScene, type StagedScene } from './scene-player/scene-player-machine'
import { editedTimeBase } from '../../story-model/edited-story'

// The scene frame's ratio, shared with the Builder's block sizes, until it becomes a document setting.
const TEMP_SCENE_ASPECT_RATIO = `${SCENE_ASPECT.width} / ${SCENE_ASPECT.height}`

/** Seeks the staged native instance to each requested item pose and captures its CSS defaults. */
async function measureInitialStyleDefaults(
  instance: CodPlayInstance,
  root: HTMLElement,
  requests: readonly StyleDefaultRequest[],
  preRollMs: number,
  isCurrentRevision: () => boolean,
): Promise<Map<string, StyleDefaultCapture> | null> {
  const requestsByTime = new Map<number, StyleDefaultRequest[]>()
  for (const request of requests) {
    const atTime = requestsByTime.get(request.initialTimeMs) ?? []
    atTime.push(request)
    requestsByTime.set(request.initialTimeMs, atTime)
  }

  const defaultsByItem = new Map<string, StyleDefaultCapture>()
  for (const [timeMs, itemsAtTime] of requestsByTime) {
    await instance.telco.seek(timeMs + preRollMs)
    if (!isCurrentRevision()) return null

    for (const request of itemsAtTime) {
      const node = root.querySelector<HTMLElement>(`[data-item-id="${EDITOR_V2_STORY_ID}:${request.itemId}"]`)
      if (node === null) continue
      const cqwWidthPx = measureCqwWidthPx(node)
      const computed = node.ownerDocument.defaultView!.getComputedStyle(node)
      const values = Object.fromEntries(request.properties.flatMap((property) => {
        const value = computed.getPropertyValue(property).trim()
        return value === '' ? [] : [[property, value]]
      }))
      if (Object.keys(values).length > 0) defaultsByItem.set(request.itemId, { values, cqwWidthPx })
    }
  }
  return defaultsByItem
}

/** Measures one cqw in the item's computed container without changing the item cascade. */
function measureCqwWidthPx(item: HTMLElement): number | null {
  const parent = item.parentElement
  if (parent === null) return null
  const reference = item.ownerDocument.createElement('span')
  reference.style.cssText = 'all:initial;display:block;position:absolute;visibility:hidden;pointer-events:none;width:1cqw;height:0'
  parent.append(reference)
  const width = reference.getBoundingClientRect().width
  reference.remove()
  return Number.isFinite(width) && width > 0 ? width : null
}

/** What the scene player reports and accepts from its host. */
export type ScenePlayerOptions = Readonly<{
  /** Receives the URLs of the files the scene needs and could not be loaded, at each build of the scene. */
  onMissingResources?: (urls: readonly string[]) => void
}>

/** Mounts the editor scene through one V2 CodPlay owner and one active instance (cycle: M5 machine). */
export function createScenePlayerBridge(
  mountTarget: HTMLElement,
  machine: Actor<typeof controllerMachine>,
  coordination: EditorCoordinationBridge,
  options: ScenePlayerOptions = {},
): BridgeHandle {
  const codplay = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS, pauseOnDocumentHidden: false })
  let buildCount = 0

  coordination.bindSceneHost(mountTarget)
  mountTarget.style.position = 'relative'

  /** Replaces the generated scene stylesheet in the stable V2 preload slot. */
  function setStyleSheet(cssText: string): void {
    codplay.preload.css.set({
      slot: 'editor-scene',
      cssText,
      container: mountTarget,
    })
  }

  /** Restores the stylesheet of the published document (none when nothing is published). */
  function restoreStyleSheet(cssText: string): void {
    if (cssText === '') {
      codplay.preload.css.clear('editor-scene')
      return
    }
    setStyleSheet(cssText)
  }

  /** Releases resources registered for a discarded staged scene. */
  function releaseResourceUrls(urls: readonly string[]): void {
    if (urls.length > 0) codplay.preload.release(urls)
  }

  /** Removes one staged instance and its host after a superseded or failed build. */
  function discardStagedInstance(instance: CodPlayInstance | null, root: HTMLElement): void {
    if (instance !== null) codplay.instances.destroy(instance.instanceId)
    root.remove()
  }

  /** Unbinds the published instance from the coordination, destroys it and empties the scene host. */
  function closePublished(published: PublishedScene | null): void {
    coordination.unbindPlayer()
    if (published !== null) {
      codplay.instances.destroy(published.instance.instanceId)
      published.root.remove()
      releaseResourceUrls(published.resourceUrls)
    }
    codplay.preload.css.clear('editor-scene')
  }

  /** Creates one instance root inside the scene host; a probe root stays invisible. */
  function createInstanceRoot(probe: boolean): HTMLElement {
    const root = document.createElement('div')
    root.className = 'editor-v2-instance-root'
    root.style.width = '100%'
    root.style.height = '100%'
    if (probe) {
      root.style.position = 'absolute'
      root.style.inset = '0'
      root.style.opacity = '0'
      root.style.pointerEvents = 'none'
      root.setAttribute('aria-hidden', 'true')
    }
    mountTarget.append(root)
    return root
  }

  /** The stylesheet of the published document, given back when a build fails. */
  function publishedStyleSheet(): string {
    return player.getSnapshot().context.published?.styleSheet ?? ''
  }

  /**
   * Builds, preloads, probes and stages one document's instance. The actor's abort signal replaces
   * revision counters: a newer request stops this build, which releases what it staged so far.
   */
  async function buildScene(scene: EditorScene, hold: ItemHold | null, signal: AbortSignal): Promise<StagedScene | null> {
    const buildId = ++buildCount
    const projection = {
      rootWidthPx: mountTarget.getBoundingClientRect().width,
      pixelRatio: mountTarget.ownerDocument.defaultView?.devicePixelRatio ?? 1,
    }
    // The automatic text sizes are measured at the width of the render frame, in fonts that must be loaded.
    const autoText = { referenceWidthPx: projection.rootWidthPx }
    await Promise.all(autoTextFontFaces(scene).map((face) => document.fonts.load(face)))
    if (signal.aborted) return null
    const initialResult = buildSceneDocV2(scene, new Map(), projection, autoText, hold ?? undefined)
    if (!initialResult.ok) {
      console.error('[scenePlayer bridge] V2 scene build failed', initialResult.diagnostics)
      return null
    }

    let result = initialResult
    let compiled = codplay.build({ scene: result.sceneDoc })
    if (!compiled.ok) {
      console.error('[scenePlayer bridge] V2 compilation failed', compiled.diagnostics)
      return null
    }

    const preloadResult = await codplay.preload.load({
      manifest: compiled.compiledScene.resources,
      options: { mode: 'author', container: mountTarget },
    })
    if (signal.aborted) return null
    // CodPlay needs every declared resource: a scene whose file is missing is not shown. The host
    // learns which files, so that the author can restore them or remove the items that use them.
    options.onMissingResources?.(preloadResult.ok ? [] : (preloadResult.error.details ?? []).map((warning) => warning.details.url))
    if (!preloadResult.ok) {
      console.error('[scenePlayer bridge] V2 preload failed', preloadResult.error)
      return null
    }
    codplay.resources.register(preloadResult.data)
    const stagedResourceUrls = [...compiled.compiledScene.resources.entries].map((entry) => entry.url)
    const previousStyleSheet = publishedStyleSheet()

    /** Single failure path once resources are registered: what this build staged is released. */
    function fail(message: string, cause: unknown, staged?: Readonly<{ instance: CodPlayInstance | null; root: HTMLElement }>): null {
      if (staged !== undefined) discardStagedInstance(staged.instance, staged.root)
      if (!signal.aborted) restoreStyleSheet(previousStyleSheet)
      releaseResourceUrls(stagedResourceUrls)
      if (message !== '') console.error(`[scenePlayer bridge] ${message}`, cause)
      return null
    }

    if (signal.aborted) return fail('', null)
    try {
      setStyleSheet(result.styleSheet)
    } catch (error) {
      return fail('V2 stylesheet installation failed', error)
    }

    let styleDefaultsByItem: ReadonlyMap<string, StyleDefaultCapture> = new Map()
    if (result.styleDefaultRequests.length > 0) {
      const probeRoot = createInstanceRoot(true)
      let probeInstance: CodPlayInstance | null = null
      try {
        probeInstance = codplay.instances.create({
          instanceId: `${scene.id}-${buildId}-style-default-probe`,
          compiledScene: compiled.compiledScene,
          functions: compiled.functions,
          root: probeRoot,
        })
      } catch (error) {
        return fail('V2 style-default probe creation failed', error, { instance: null, root: probeRoot })
      }

      let measuredDefaults: Map<string, StyleDefaultCapture> | null
      try {
        measuredDefaults = await measureInitialStyleDefaults(
          probeInstance,
          probeRoot,
          result.styleDefaultRequests,
          result.preRollMs,
          () => !signal.aborted,
        )
      } catch (error) {
        return fail('V2 style-default probe failed', error, { instance: probeInstance, root: probeRoot })
      }
      discardStagedInstance(probeInstance, probeRoot)
      if (measuredDefaults === null) return fail('', null)

      const measuredResult = buildSceneDocV2(scene, measuredDefaults, projection, autoText, hold ?? undefined)
      if (!measuredResult.ok) return fail('V2 scene build with measured defaults failed', measuredResult.diagnostics)
      const measuredCompiled = codplay.build({ scene: measuredResult.sceneDoc })
      if (!measuredCompiled.ok) return fail('V2 compilation with measured defaults failed', measuredCompiled.diagnostics)
      result = measuredResult
      compiled = measuredCompiled
      styleDefaultsByItem = measuredDefaults
      if (result.styleDefaultRequests.length > 0) {
        console.warn('[scenePlayer bridge] CSS defaults could not be measured for every tween endpoint', result.styleDefaultRequests)
      }
    }

    if (signal.aborted) return fail('', null)

    const stagedRoot = createInstanceRoot(false)
    let instance: CodPlayInstance
    try {
      instance = codplay.instances.create({
        instanceId: `${scene.id}-${buildId}`,
        compiledScene: compiled.compiledScene,
        functions: compiled.functions,
        root: stagedRoot,
      })
    } catch (error) {
      return fail('V2 instance creation failed', error, { instance: null, root: stagedRoot })
    }
    if (signal.aborted) return fail('', null, { instance, root: stagedRoot })

    return {
      scene,
      hold,
      instance,
      root: stagedRoot,
      resourceUrls: stagedResourceUrls,
      styleSheet: result.styleSheet,
      preRollMs: result.preRollMs,
      durationMs: result.durationMs,
      styleDefaultsByItem,
    }
  }

  /**
   * How author time maps to player time for the story being edited: the lead-in plus the scene time of the
   * story's zero, and the story's own duration. Without stories, author time is scene time.
   */
  function playerTimeBase(preRollMs: number, sceneDurationMs: number): Readonly<{ leadMs: number; durationMs: number }> {
    const { scene, editedStoryId } = machine.getSnapshot().context
    const base = scene === null ? null : editedTimeBase(scene, editedStoryId)
    return base === null ? { leadMs: preRollMs, durationMs: sceneDurationMs } : { leadMs: preRollMs + base.startMs, durationMs: base.durationMs }
  }

  /** True while the author's Play is still wanted: a pause or rewind underway withdraws it. */
  function playbackRequested(): boolean {
    return machine.getSnapshot().matches({ playing: 'running' })
  }

  /** Starts the published instance from the pose already presented at the author time. */
  async function startPlayback(published: PublishedScene, authorTimeMs: number, signal: AbortSignal): Promise<void> {
    const stillWanted = (): boolean => !signal.aborted
      && playbackRequested()
      && machine.getSnapshot().context.scene === published.scene
    if (!stillWanted()) return
    const currentProgress = coordination.transport.getProgress()
    // The editor exposes author time, while the runtime seek/play contract includes the hidden
    // transition pre-roll. A raw rewind reaches player time 0 (not `preRollMs`), so comparing only
    // adapted author time would falsely consider the instance aligned and start playback from the
    // pre-roll gap. Compare the runtime coordinate before deciding that no repair seek is needed.
    const expectedPlayerTimeMs = authorTimeMs + playerTimeBase(published.preRollMs, 0).leadMs
    if (currentProgress === null || !isSameAuthorTime(currentProgress.playerTimeMs, expectedPlayerTimeMs)) {
      const seekResult = await coordination.execute({ type: 'seek', timelineMs: authorTimeMs })
      if (!stillWanted() || !seekResult.ok) return
    }
    await coordination.execute({ type: 'play' })
  }

  const player = createActor(scenePlayerMachine.provide({
    actors: {
      buildScene: fromPromise(({ input, signal }) => buildScene(input.scene, input.hold, signal)),
      seekScene: fromPromise(async ({ input }) => {
        const result = await coordination.execute({ type: 'seek', timelineMs: input.timelineMs })
        return result.ok && isSameAuthorTime(result.progress.timelineMs, input.timelineMs)
      }),
      startPlayback: fromPromise(({ input, signal }) => startPlayback(input.published, input.authorTimeMs, signal)),
    },
    actions: {
      publish: (_, { staged, previous }) => {
        mountTarget.style.aspectRatio = TEMP_SCENE_ASPECT_RATIO
        coordination.bindStyleDefaults(staged.scene, staged.styleDefaultsByItem)
        const base = playerTimeBase(staged.preRollMs, staged.durationMs)
        coordination.bindPlayer(staged.instance, base.leadMs, base.durationMs)
        if (previous === null) return
        codplay.instances.destroy(previous.instance.instanceId)
        previous.root.remove()
        releaseResourceUrls(previous.resourceUrls)
      },
      close: (_, { published }) => closePublished(published),
      restoreStyleSheet: (_, { published }) => restoreStyleSheet(published?.styleSheet ?? ''),
      notifySeekApplied: () => machine.send({ type: 'SEEK_APPLIED' }),
      rebindTimeBase: (_, { published }) => {
        if (published === null) return
        const base = playerTimeBase(published.preRollMs, published.scene.meta.durationMs)
        coordination.bindPlayer(published.instance, base.leadMs, base.durationMs)
      },
    },
    guards: {
      playbackRequested,
    },
  })).start()

  /**
   * The class of the edited story on the scene host: the veils of the blocks that lead to that story take their
   * surface from it, so that its context shows covered. Nothing is rebuilt: the veils are in the scene already.
   */
  let editedClass: string | null = null
  function syncEditedStoryClass(): void {
    const { editedStoryId } = machine.getSnapshot().context
    const next = editedStoryId === null ? null : editedStoryClass(editedStoryId)
    if (next === editedClass) return
    if (editedClass !== null) mountTarget.classList.remove(editedClass)
    if (next !== null) mountTarget.classList.add(next)
    editedClass = next
  }
  syncEditedStoryClass()

  const unsubscribeSeek = machine.on('seek', ({ timelineMs }) => player.send({ type: 'SEEK', timelineMs }))
  /** Rebuilds the V2 instance after a committed document change. */
  let lastEditedStoryId = machine.getSnapshot().context.editedStoryId
  const unsubscribeCommitted = machine.on('sceneCommitted', ({ scene }) => {
    player.send({ type: 'SCENE_COMMITTED', scene })
    syncEditedStoryClass()
    // Another edited story is another zero of time: the instance stays, its time base changes, the head returns to 0.
    const { editedStoryId } = machine.getSnapshot().context
    if (editedStoryId === lastEditedStoryId) return
    lastEditedStoryId = editedStoryId
    player.send({ type: 'TIME_BASE_CHANGED' })
    coordination.requestAuthorSeek(0)
  })
  // A pending edit that the player cannot preview by style (a text) is presented by the document it would write.
  const unsubscribeSimulated = machine.on('sceneSimulated', ({ scene }) => player.send({ type: 'BUILD_REQUESTED', scene }))
  const unsubscribeLoaded = machine.on('sceneLoaded', ({ scene }) => {
    syncEditedStoryClass()
    player.send({ type: 'SCENE_LOADED', scene })
  })
  const unsubscribeReverted = machine.on('sceneReverted', ({ scene }) => player.send({ type: 'BUILD_REQUESTED', scene }))
  const unsubscribePlayback = machine.on('playbackActiveChanged', ({ active }) => {
    player.send(active
      ? { type: 'PLAY_REQUESTED', scene: machine.getSnapshot().context.scene }
      : { type: 'PLAY_WITHDRAWN' })
  })
  // An editing gesture on an item a `move` places neutralizes its reading (P1): a variant holds it
  // still at its displayed pose until the gesture ends.
  const unsubscribeAuthorGesture = machine.on('authorGestureChanged', ({ active, hold }) => {
    const scene = machine.getSnapshot().context.scene
    if (scene === null) return
    if (active && hold !== null) player.send({ type: 'HOLD_REQUESTED', scene, hold })
    if (!active) player.send({ type: 'HOLD_RELEASED', scene })
  })
  const unsubscribePlaybackReconciled = coordination.onPlaybackReconciled((timelineMs) => {
    player.send({ type: 'TIME_RECONCILED', timelineMs })
  })

  const initialScene = machine.getSnapshot().context.scene
  if (initialScene !== null) player.send({ type: 'BUILD_REQUESTED', scene: initialScene })

  return {
    /** Destroys the active V2 instance, preload slots, and bridge subscriptions. */
    destroy(): void {
      unsubscribeSeek.unsubscribe()
      unsubscribeCommitted.unsubscribe()
      unsubscribeLoaded.unsubscribe()
      unsubscribeSimulated.unsubscribe()
      unsubscribeReverted.unsubscribe()
      unsubscribePlayback.unsubscribe()
      unsubscribeAuthorGesture.unsubscribe()
      unsubscribePlaybackReconciled()
      if (editedClass !== null) mountTarget.classList.remove(editedClass)
      coordination.unbindSceneHost(mountTarget)
      const published = player.getSnapshot().context.published
      player.stop()
      closePublished(published)
      codplay.destroy()
    },
  }
}
