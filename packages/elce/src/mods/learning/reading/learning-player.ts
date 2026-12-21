import type {
  SightyMutationRequest,
  SightyScenarioDefinition,
  SightySceneMutation,
  SightyViewGraph,
  SightyViewMutation,
} from '@codplay/sighty'
import { RIVE_PRELOAD_STRATEGIES } from '@codplay/component-v2'
import { ELCE_EVENTS, ELCE_RUNTIME_DATA_CONTEXT_KEY, ELCE_SCENARIO } from './learning-reading-events'
import { ELCE_PRESENTATION_DISPATCHER_CONTEXT_KEY, LearningPresentationDispatcher } from './learning-presentation-dispatcher'
import { learningScenarioBuilder } from './learning-scenario-builder'
import { pageIdFromSceneKey } from './learning-scenario-paths'
import { BDC_TYPE } from '../learning-definition'
import { validateHtmlElementMethodActions } from '../../../core/reading/markup-validation/html-element-method-validation'
import type { ElceRuntimeData, ElceSceneKey, ElceSlotName } from './learning-scenario-types'
import { createLearningPlayerStyleSheet } from './learning-player-style'
import { LearningPageSceneCatalog } from './learning-page-scene-catalog'
import { createPlaybackBySceneKey, LearningSceneUpdatePlanner } from './learning-scene-update-planner'
import { ViewGraphDiff } from '../../../core/reading/view-graph-diff'
import type { UnitKey } from '../../../core/units/unit-types'
import type { LearningDocument } from '../document/learning-document'
import { createViewportExpansionStyleSheet } from '../../../resources/viewport-expansion/viewport-expansion-style'
import {
  appearanceThemeCssAssetPathsForDocument,
  createDocumentAppearanceStyleSheet,
} from '../../../player/appearance-scene-style-sheet'
import { loadAppearanceThemeCssLinks } from '../../../player/appearance/appearance-theme-css-links'
import type { AppearanceThemeCssLinks } from '../../../player/appearance/appearance-theme-css-links'
import type { LearningPlayerOptions } from './learning-player-types'
import { bindPageMediaPlayback } from '../../../core/reading/media-playback/page-media-playback'
import { ReadingRuntime } from '../../../core/reading/reading-runtime'
import { bindLearningMenuDrawer } from './learning-menu-drawer'
import { INITIAL_PROJECT_TEST_STATE } from './learning-test-state-types'
import { learningTestStateService } from './learning-test-state-service'
import { ELCE_SCORM_PROGRESS_SINK_CONTEXT_KEY } from '../../../scorm/scorm-types'
import { codplayOptions } from '../../../player/elce-player-engine'
import { LEARNING_ENGINE_CAPABILITIES, runtimeOptions } from './learning-player-engine'
import { ElceEditorSettingsResolver } from '../../../domain/editor-settings/editor-settings-resolver'
import { learningProfileService } from '../profile/domain/learning-profile-service'
import { learningReaderProjectionService } from '../profile/reading/learning-reader-projection-service'
import { bindLearningNavigationRemote, type LearningPagePlayback } from './navigation-remote/learning-navigation-remote'
import { bindCarouselRuntimeEvents } from '../../../resources/bdcs/carousel/reading/carousel-runtime-events'

const editorSettingsResolver = new ElceEditorSettingsResolver()
const ADMIN_STYLESHEET_SLOT = 'elce-admin-document'

/** Owns the real Sighty/CodPlay player used to preview the current document. */
export class LearningPlayer {
  /** The Sighty runtime that owns the scenes of this player. */
  private readonly runtime: ReadingRuntime<ElceSceneKey, ElceSlotName>
  /** The options of this player, with the document and media sources it currently shows. */
  private options: LearningPlayerOptions
  /** True once `destroy` ran; a destroyed player ignores every later call. */
  private destroyed = false
  /** Removes the menu drawer listeners. */
  private removeMenuDrawerListeners: (() => void) | undefined
  /** Stops the page media playback binding. */
  private removePageMediaPlayback: (() => void) | undefined
  /** Stops the Carousel event binding. */
  private removeCarouselRuntimeEvents: (() => void) | undefined
  /** Stops the page change subscription. */
  private removePageChangeSubscription: (() => void) | undefined
  /** Stops the navigation remote of narrated pages. */
  private removeNavigationRemote: (() => void) | undefined
  /** Narrated Carousel pages, bound once by the navigation remote when the player starts. */
  private readonly playbackBySceneKey: LearningPagePlayback
  /** The appearance theme stylesheets linked into the stage document. */
  private readonly appearanceThemeCssLinks: AppearanceThemeCssLinks
  /** The projected document the scenes were built from. */
  private document: LearningPlayerOptions['document']
  /** The view graph the runtime shows, compared with the next one to find the view operations. */
  private viewGraph: SightyViewGraph<ElceSceneKey, ElceSlotName>
  /** The runtime data held in the Sighty context, kept to derive its next value. */
  private runtimeData: ElceRuntimeData
  /** Decides which scenes a document change replaces. */
  private readonly updatePlanner = new LearningSceneUpdatePlanner()
  /** Remembers the presentation each summary scene shows, so a refresh sends only what changed. */
  private readonly presentationDispatcher = new LearningPresentationDispatcher()
  /** The page `showPage` is moving to: the reader did not choose it, so `onPageChange` does not report it. */
  private programmaticPageId: string | undefined

  /** Builds one player composition from the current métier document. */
  public constructor(options: LearningPlayerOptions) {
    const testState = options.testState ?? INITIAL_PROJECT_TEST_STATE
    const prepared = createLearningPlayerScenarioModel({ ...options, testState })
    this.options = {
      ...options,
      document: prepared.document,
      startPageId: prepared.startPageId,
    }
    this.document = prepared.document
    this.playbackBySceneKey = createPlaybackBySceneKey(prepared.document)
    this.appearanceThemeCssLinks = loadAppearanceThemeCssLinks(
      options.stage.ownerDocument,
      appearanceThemeCssAssetPathsForDocument(prepared.document),
    )
    const scenario = prepared.scenario
    // The scenario builder produced `data` as ElceRuntimeData; the player keeps it to derive the next one.
    this.runtimeData = scenario.data as ElceRuntimeData
    this.viewGraph = scenario.views
    for (const warning of validateHtmlElementMethodActions(scenario.scenes ?? {})) {
      options.onLog?.(warning, 'warn')
    }
    const instanceIds = createInstanceIds(scenario)
    this.runtime = new ReadingRuntime(scenario, {
        ...runtimeOptions,
        root: options.stage,
        context: {
          ...learningTestStateService.initialScenarioContext(scenario.data ?? {}, testState),
          [ELCE_PRESENTATION_DISPATCHER_CONTEXT_KEY]: this.presentationDispatcher,
          ...(options.scormSession === undefined
            ? {}
            : { [ELCE_SCORM_PROGRESS_SINK_CONTEXT_KEY]: options.scormSession }),
        },
        instanceIds,
        styles: options.adminStylesheet === undefined ? [] : [{ slot: ADMIN_STYLESHEET_SLOT, cssText: options.adminStylesheet }],
        codplay: {
          ...codplayOptions,
          engine: {
            ...LEARNING_ENGINE_CAPABILITIES,
            idle: false,
            diagnosticOutput: (diagnostic) => {
              options.onLog?.(diagnostic.message, diagnostic.severity === 'warning' ? 'warn' : 'error')
            },
          },
          preload: { strategies: RIVE_PRELOAD_STRATEGIES },
          ...(options.frameScheduler === undefined ? {} : { frameScheduler: options.frameScheduler }),
          pauseOnDocumentHidden: false,
        },
    })
  }

  /** Initializes Sighty and starts the persistent layout and current page. */
  public async initialize(): Promise<void> {
    await this.appearanceThemeCssLinks.loaded.catch((error: unknown) => {
      this.options.onLog?.(`Feuilles CSS d’apparence indisponibles : ${String(error)}`, 'error')
    })
    await this.runtime.initialize()
    this.removePageChangeSubscription = this.runtime.api.onSlotChange(ELCE_SCENARIO.CONTENT_SLOT, (sceneKey) => {
      const page = this.document.pages.find((candidate) => `scene-${candidate.id}` === sceneKey)
      if (page !== undefined && page.id !== this.programmaticPageId) this.options.onPageChange?.(page.id)
    })
    this.removePageMediaPlayback = bindPageMediaPlayback(
      this.runtime.api,
      ELCE_SCENARIO.CONTENT_SLOT,
      (error) => this.options.onLog?.(`Arrêt des médias de la page impossible : ${String(error)}`, 'error'),
    )
    this.removeCarouselRuntimeEvents = bindCarouselRuntimeEvents(
      this.runtime.api,
      this.options.stage,
      (error) => this.options.onLog?.('Événement Carousel impossible à traiter : ' + String(error), 'error'),
      (sourceSceneKey, cardBdcId) => this.options.onLog?.(
        'Lecture vidéo impossible pour la Carte ' + cardBdcId + ' (' + sourceSceneKey + ').',
        'error',
      ),
    )
    const hasNarration = Object.keys(this.playbackBySceneKey).length > 0
    if (hasNarration) {
      this.removeNavigationRemote = bindLearningNavigationRemote(
        this.options.stage,
        this.runtime.api,
        this.playbackBySceneKey,
        (message) => this.options.onLog?.(`Télécommande Elcé : ${message}`, 'error'),
      )
    }
    const automaticScenes = this.runtime.api.scenarioState.current
      .map(({ sceneKey }) => sceneKey)
      .filter((sceneKey) => this.playbackBySceneKey[sceneKey]?.autoStart !== false)
    await (hasNarration
      ? this.runtime.api.playAll(automaticScenes)
      : this.runtime.api.play(ELCE_SCENARIO.LAYOUT_SCENE))
    this.removeMenuDrawerListeners = bindLearningMenuDrawer(this.options.stage, this.runtime.api)
    const refreshed = await this.runtime.api.dispatch({ name: ELCE_EVENTS.PRESENTATION_REFRESH })
    if (!refreshed) this.options.onLog?.('La présentation Elcé n’a pas pu être actualisée.', 'warn')
    this.options.onLog?.('Prévisualisation Elcé initialisée.', 'info')
  }

  /** Reads the current page from Sighty before a preview composition is rebuilt. */
  public getCurrentPageId(): string | undefined {
    const sceneKey = this.runtime.api.scenarioState.active?.sceneKey
    return this.document.pages.find((page) => `scene-${page.id}` === sceneKey)?.id
  }

  /**
   * Moves the reader to a page of the scenario by the menu route, under the access rules of its reading
   * mode. Returns `false` when the page is not in the scenario or the rules refuse it, and leaves the reader where it was.
   */
  public async showPage(pageId: string): Promise<boolean> {
    if (this.destroyed || !this.runtimeData.pageIds.includes(pageId)) return false
    if (this.getCurrentPageId() === pageId) return true
    this.programmaticPageId = pageId
    try {
      await this.runtime.api.dispatch({ name: `${ELCE_EVENTS.MENU_PREFIX}${pageId}` })
    } finally {
      this.programmaticPageId = undefined
    }
    return this.getCurrentPageId() === pageId
  }

  /**
   * Applies a document change by replacing only the scenes and views the changed units feed,
   * then refreshes the runtime data held in the Sighty context. Returns `false`, having changed
   * nothing, when the change cannot be expressed that way (the caller rebuilds the player:
   * `temp` until every structural gesture is expressible as view operations).
   */
  public async applyDocumentChange(
    document: LearningDocument,
    unitKeys: readonly UnitKey[],
    mediaSources: LearningPlayerOptions['mediaSources'],
  ): Promise<boolean> {
    if (this.destroyed) return false
    const testState = this.options.testState ?? INITIAL_PROJECT_TEST_STATE
    const next = projectLearningPlayerDocument(document, testState).document
    const update = this.updatePlanner.plan(this.document, next, unitKeys)
    if (update === undefined) return false
    const shownSceneKeys = new Set<string>(this.runtime.api.scenarioState.current.map(({ sceneKey }) => sceneKey))
    const removedShownPageIds = update.removedPageIds.filter((pageId) => shownSceneKeys.has(`scene-${pageId}`))
    if (removedShownPageIds.length > 0) {
      // The page being read leaves the scenario: the reader first moves to its nearest remaining neighbor.
      const removed = new Set(update.removedPageIds)
      const order = this.document.scenarioPageIds
      const index = order.indexOf(this.getCurrentPageId() ?? '')
      const survivor = [...order.slice(index + 1), ...order.slice(0, Math.max(index, 0)).reverse()].find((pageId) => !removed.has(pageId))
      const onlyReadPageRemoved = removedShownPageIds.length === 1 && removedShownPageIds[0] === this.getCurrentPageId()
      if (!onlyReadPageRemoved || survivor === undefined || !await this.showPage(survivor)) return false
    }
    const nextViewGraph = update.structural
      ? learningScenarioBuilder.viewGraph(next, this.options.startPageId, {
        testState,
        previewAccessMode: this.options.previewAccessMode,
      })
      : this.viewGraph
    const viewMutations = update.structural ? ViewGraphDiff.between(this.viewGraph, nextViewGraph) : []
    if (viewMutations === undefined) return false

    const cache = this.options.sceneCache
    const added = new Set(update.addedPageIds)
    const installed = new Map(update.pageIds.map((pageId) => [pageId, cache?.get(pageId)?.source]))
    const pageScenes = new LearningPageSceneCatalog().buildPages(next, update.pageIds, mediaSources, cache).scenes
    const sceneMutations = update.pageIds.flatMap((pageId): SightySceneMutation<ElceSceneKey>[] => {
      const sceneKey = `scene-${pageId}` as ElceSceneKey
      const source = pageScenes[sceneKey]
      if (source === undefined) return []
      if (added.has(pageId)) return [{ kind: 'add-scene', sceneKey, source }]
      return source === installed.get(pageId) && cache !== undefined ? [] : [{ kind: 'replace-scene', sceneKey, source }]
    })
    const summaryMutations = update.summaryScenesChanged
      ? Object.entries(learningScenarioBuilder.summaryScenes(next, mediaSources)).map(([sceneKey, source]) => ({
        kind: 'replace-scene' as const,
        sceneKey: sceneKey as ElceSceneKey,
        source,
      }))
      : []
    for (const pageId of update.removedPageIds) cache?.delete(pageId)
    // Scenes are added before the views that show them, and removed after the views that showed them.
    const mutations: SightyMutationRequest<ElceSceneKey, ElceSlotName> = [
      ...sceneMutations.filter((mutation) => mutation.kind === 'add-scene'),
      ...(viewMutations as readonly SightyViewMutation<ElceSceneKey, ElceSlotName>[]),
      ...update.removedPageIds.map((pageId) => ({ kind: 'remove-scene' as const, sceneKey: `scene-${pageId}` as ElceSceneKey })),
      ...sceneMutations.filter((mutation) => mutation.kind === 'replace-scene'),
      ...summaryMutations,
    ]
    const previousRuntimeData = this.runtimeData
    this.document = next
    this.options = { ...this.options, document: next, mediaSources }
    this.viewGraph = nextViewGraph
    this.runtimeData = learningScenarioBuilder.runtimeData(next, previousRuntimeData.previewStartPageId)
    const runtimeDataChanged = JSON.stringify(this.runtimeData) !== JSON.stringify(previousRuntimeData)
    // A replaced scene shows its authored state again: the dispatcher must send it its presentation anew.
    for (const mutation of mutations) {
      if (mutation.kind === 'replace-scene') this.presentationDispatcher.forget(mutation.sceneKey)
    }
    if (mutations.length > 0) await this.runtime.api.mutate(mutations, 'preserve')
    if (runtimeDataChanged) await this.runtime.api.updateContext({ [ELCE_RUNTIME_DATA_CONTEXT_KEY]: this.runtimeData })
    // The refresh sends one event per menu entry: it runs only when what it shows can have changed
    // (runtime data) or when a replaced scene lost the dynamic state the refresh restores.
    const replacedKeys = new Set<string>(
      mutations.flatMap((mutation) => 'sceneKey' in mutation && mutation.kind === 'replace-scene' ? [mutation.sceneKey] : []),
    )
    const shownSceneReplaced = this.runtime.api.scenarioState.current.some(({ sceneKey }) => replacedKeys.has(sceneKey)
      && this.restoresPresentation(sceneKey))
    if (runtimeDataChanged || shownSceneReplaced) {
      const refreshed = await this.runtime.api.dispatch({ name: ELCE_EVENTS.PRESENTATION_REFRESH })
      if (!refreshed) this.options.onLog?.('La présentation Elcé n’a pas pu être actualisée.', 'warn')
    }
    return true
  }

  /**
   * Tells whether a scene holds state that the presentation refresh sends back: the answer of its Question or
   * the menu states of its Summary BDCs, or, for a scene that is not a page, its menu and Summary entries.
   * A page scene with neither keeps nothing the refresh would restore, whichever page it is.
   */
  private restoresPresentation(sceneKey: string): boolean {
    const pageId = pageIdFromSceneKey(sceneKey)
    if (pageId === undefined) return true
    const { questionBdcByPage, pages, bdcTypes } = this.runtimeData
    return questionBdcByPage[pageId] !== undefined
      || pages[pageId]?.bdcIds.some((bdcId) => bdcTypes[bdcId] === BDC_TYPE.SUMMARY) === true
  }

  /** Replaces the active document's admin CSS without rebuilding its scenes. */
  public setAdminStylesheet(cssText: string | null): void {
    this.runtime.api.setStyle(ADMIN_STYLESHEET_SLOT, cssText)
  }

  /** Destroys all player resources owned by this composition. */
  public destroy(): void {
    if (this.destroyed) return
    this.destroyed = true
    this.removeNavigationRemote?.()
    this.removeNavigationRemote = undefined
    this.removeMenuDrawerListeners?.()
    this.removeMenuDrawerListeners = undefined
    this.removePageMediaPlayback?.()
    this.removePageMediaPlayback = undefined
    this.removeCarouselRuntimeEvents?.()
    this.removeCarouselRuntimeEvents = undefined
    this.removePageChangeSubscription?.()
    this.removePageChangeSubscription = undefined
    this.runtime.destroy()
    this.appearanceThemeCssLinks.remove()
  }


}

export type LearningPlayerScenarioOptions = Omit<LearningPlayerOptions, 'stage' | 'onLog'>

/** Builds the shared, DOM-free Sighty definition used by preview and export. */
export function createElcePlayerScenario(
  options: LearningPlayerScenarioOptions,
  fontSourcePrefix: '/' | './' = '/',
): SightyScenarioDefinition<ElceSceneKey, ElceSlotName> {
  return createLearningPlayerScenarioModel(options, fontSourcePrefix).scenario
}

/** Projects the document for the current reader, unless the profile form still has to be shown. */
function projectLearningPlayerDocument(
  source: LearningDocument,
  testState: NonNullable<LearningPlayerOptions['testState']>,
): Readonly<{ collectsProfile: boolean; document: LearningDocument }> {
  const collectsProfile = learningProfileService.shouldCollectProfile(
    source.data.profile.fieldPropertyIds,
    testState,
  )
  const document = collectsProfile
    ? source
    : learningReaderProjectionService.projectReaderDocument(source, testState.profileValues, testState.profileEnabled)
  return { collectsProfile, document }
}

/** Prepares the same projected document, start page, and Sighty scenario for each reader. */
function createLearningPlayerScenarioModel(
  options: LearningPlayerScenarioOptions,
  fontSourcePrefix: '/' | './' = '/',
): Readonly<{
  document: LearningPlayerOptions['document']
  startPageId?: LearningPlayerOptions['startPageId']
  scenario: SightyScenarioDefinition<ElceSceneKey, ElceSlotName>
}> {
  const testState = options.testState ?? INITIAL_PROJECT_TEST_STATE
  const { collectsProfile, document } = projectLearningPlayerDocument(options.document, testState)
  const selectedPageId = !collectsProfile
    && options.startPageId !== undefined
    && document.pages.some((page) => page.id === options.startPageId)
    && !document.data.catalogPageIds.includes(options.startPageId)
    ? options.startPageId
    : undefined
  const pageSceneCatalog = new LearningPageSceneCatalog().build(
    document,
    options.mediaSources,
    options.sceneCache,
  )
  const scenario = learningScenarioBuilder.build(document, pageSceneCatalog.scenes, selectedPageId, {
    testState,
    mediaSources: options.mediaSources,
    onTestStateChange: options.onTestStateChange,
    previewAccessMode: options.previewAccessMode,
    previewEvaluationResultBranch: options.previewEvaluationResultBranch,
  })
  const layoutSource = scenario.scenes?.[ELCE_SCENARIO.LAYOUT_SCENE]
  if (layoutSource === undefined || typeof layoutSource === 'function') {
    throw new Error('La scène layout Elcé est absente du scénario construit.')
  }
  const layoutSceneDoc = 'sceneDoc' in layoutSource ? layoutSource.sceneDoc : layoutSource
  const playerSettings = editorSettingsResolver.resolvePlayer()
  const appearanceStyleSheet = createDocumentAppearanceStyleSheet(document, fontSourcePrefix)
  const layoutStyleSheet = [
    appearanceStyleSheet,
    '@layer elce.base, elce.defaults, elce.admin, elce.author;',
    `@layer elce.base {\n${createLearningPlayerStyleSheet()}\n${createViewportExpansionStyleSheet(playerSettings.interactions.viewportExpansion)}\n}`,
  ].join('\n')
  return {
    document,
    ...(selectedPageId === undefined ? {} : { startPageId: selectedPageId }),
    scenario: {
      ...scenario,
      scenes: {
        ...scenario.scenes,
        [ELCE_SCENARIO.LAYOUT_SCENE]: {
          sceneDoc: layoutSceneDoc,
          styleSheet: layoutStyleSheet,
        },
      },
    },
  }
}

/** Assigns one stable CodPlay instance identity to every authored scene. */
function createInstanceIds(
  scenario: SightyScenarioDefinition<ElceSceneKey, ElceSlotName>,
): Record<ElceSceneKey, string> {
  return Object.fromEntries(Object.keys(scenario.scenes ?? {}).map((sceneKey) => [
    sceneKey,
    `elce-${sceneKey}-instance`,
  ])) as Record<ElceSceneKey, string>
}
