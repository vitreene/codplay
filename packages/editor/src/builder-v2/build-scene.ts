import { resolveAutoCapsuleDefaults } from '@codplay/capsule-automation'
import type { CapsuleBoundsOutput } from '@codplay/capsule-automation'
import type { PersoDoc, SceneDoc } from 'codplay'
import { childrenOf, resolveSceneBounds, resolveStoryInstances, ROOT_CAPSULE_DEFAULT_KIND, syncLinkedBoundTimes, withAvailableKeyframes, type StoryResolution } from '../scene-bounds/scene-bounds'
import type { EditorScene, Item } from '../app/commands/types'
import { timingCapsuleType } from '../capsule-editor/capsule-kinds'
import { EDITOR_ITEM_STYLE_RULE } from '../app/config/item-box'
import { type MotionProjection } from './item-rotation/tangent-reference'
import { EDITOR_V2_ROOT_PERSO_ID, type BuilderDiagnostic, type BuildSceneV2Result, type StyleDefaultCapture, type StyleDefaultRequest, type ItemHold } from './types'
import { withAutoTextStyles } from './auto-text/with-auto-text-styles'
import type { AutoTextContext } from './auto-text/auto-text-style'
import { validateSceneInput, itemsForCompilation } from './scene-validation'
import { type V2Perso, buildRootPerso, buildItemState, buildCapsuleElement, buildVideoPlayback, buildLeafElement, stackClassName } from './item-persos'
import { type CapsuleResolution, placementTargetsForCapsule, targetPlacementsOf, PLACEMENT_TARGET_STYLE_SHEET, buildPlacementTargetPerso, resolveCapsule, resolveItemCapsule } from './capsule-resolution'
import { buildStoryBlockElement, buildStoryCanvasElement, buildStoryVeilElement, STORY_BLOCK_STYLE_RULE, STORY_FRAME_STYLE_RULE, STORY_VEIL_STYLE_RULE, storyCanvasId, storyVeilRules } from './story-blocks'
import { canvasFitOf } from '../story-model/story-frame'
import { asStoryInstance, instanceSuffix, storyDocId } from './story-docs'
import { error, failure } from './diagnostics'
import { buildMasterPersos } from './master-persos'

/**
 * One instance of a story in the build, with its single-root view: the layout (placed at the scene root), or the
 * story a block holds (placed in that block, its times shifted by the scene time of the block's intro). A story that
 * several blocks hold has a level for each; the first is the one the author edits, the others are its copies.
 */
type BuildLevel = Readonly<{
  storyId: string | null
  /** Rank of the instance among those of its story: 0 for the one the author edits, and for the layout. */
  instance: number
  view: EditorScene
  bounds: CapsuleBoundsOutput
  /** The perso that holds the first-level items of the level. */
  parentPersoId: string
  /** The block that holds the story of the level; null for the layout. */
  blockId: string | null
  /** The level whose block holds this one; null for the layout. */
  parent: BuildLevel | null
  /** Scene time of the zero of the level. */
  startMs: number
}>

/** Builds the native V2 SceneDoc for the currently supported editor scene slice. */
export function buildSceneDocV2(
  scene: EditorScene,
  styleDefaultsByItem: ReadonlyMap<string, StyleDefaultCapture> = new Map(),
  projection?: MotionProjection,
  autoText?: AutoTextContext,
  hold?: ItemHold,
): BuildSceneV2Result {
  // Unavailable keyframes (outside their item's window, B-9) stay in the document, not in the build.
  // A linked bound takes its resolved instant, never the one a document may have stored (B-15).
  const authoredScene = withAvailableKeyframes(syncLinkedBoundTimes({ ...scene, items: itemsForCompilation(scene.items) }))
  const diagnostics = validateSceneInput(authoredScene)
  if (diagnostics.some((diagnostic) => diagnostic.level === 'error')) {
    return failure(diagnostics)
  }
  // The texts that ask for an automatic size get it in their decor states, for this compilation only.
  const sized = autoText === undefined ? undefined : withAutoTextStyles(authoredScene, autoText)
  const compilationScene = sized?.scene ?? authoredScene
  diagnostics.push(...(sized?.diagnostics ?? []))

  const bounds = resolveSceneBounds(compilationScene)
  diagnostics.push(...bounds.diagnostics.map((diagnostic) => error(
    'EDITOR_V2_CAPSULE_RESOLUTION_FAILED',
    diagnostic.message,
    { capsuleType: diagnostic.kind, itemCount: diagnostic.childCount, ...(diagnostic.capsuleId === null ? {} : { itemId: diagnostic.capsuleId }) },
  )))
  if (diagnostics.some((diagnostic) => diagnostic.level === 'error')) return failure(diagnostics)

  const levels = buildLevels(compilationScene, bounds)
  // The lead-in is the longest of the story instances: a copy of a story may lead in longer than the one edited.
  const preRollMs = Math.max(bounds.preRollMs, ...levels.map((level) => level.bounds.preRollMs))
  // The root resolution of every level is made first: a block takes the grid class of the story it holds.
  const rootResolutions = new Map<BuildLevel, CapsuleResolution>()
  for (const level of levels) {
    const resolution = resolveLevelRoot(level, preRollMs + level.startMs, diagnostics)
    if (resolution === undefined || diagnostics.some((diagnostic) => diagnostic.level === 'error')) return failure(diagnostics)
    rootResolutions.set(level, resolution)
  }
  const layout = levels[0]!
  const layoutResolution = rootResolutions.get(layout)!

  const styleDefaultRequests: StyleDefaultRequest[] = []
  const styleSheets: string[] = [layoutResolution.styleSheet, PLACEMENT_TARGET_STYLE_SHEET, EDITOR_ITEM_STYLE_RULE]
  const stackRules = new Set<string>()
  // The StoryDocs of the build, in order: the main one first (the layout, and the one story until there are several).
  const storyDocs = new Map<string, { id: string; name: string; persos: Array<V2Perso | PersoDoc<'sound'>>; eventimes: Array<{ name: string; startAt: number; events?: Array<{ name: string; startAt: number }> }> }>()
  let hasStoryBlock = false

  for (const level of levels) {
    type WorkItem = Readonly<{
      items: Item[]
      capsuleId: string | null
      parentPersoId: string
      resolution: CapsuleResolution
    }>
    // Times of the level are local to its zero; the runtime adds the lead-in and the scene time of that zero.
    const levelPreRollMs = preRollMs + level.startMs
    const { view } = level
    const rootResolution = rootResolutions.get(level)!
    // What this instance writes: its persos and times, which a copy of a story gives ids of its own.
    const persos: V2Perso[] = level === layout ? [buildRootPerso(layout.view, layoutResolution.rootArtifact.className)] : []
    const eventimes: Array<{ name: string; startAt: number }> = []
    // The sounds of the master track belong to the layout alone: no copy of a story carries them.
    const master = level === layout ? buildMasterPersos(layout.view, preRollMs) : undefined
    eventimes.push(...master?.eventimes ?? [])
    const requestsBefore = styleDefaultRequests.length
    if (level !== layout && level.instance === 0) styleSheets.push(rootResolution.styleSheet)
    const worklist: WorkItem[] = [{ items: childrenOf(view.items, null), capsuleId: null, parentPersoId: level.parentPersoId, resolution: rootResolution }]

    while (worklist.length > 0) {
      const current = worklist.shift()!
      persos.push(...placementTargetsForCapsule(view, current.capsuleId).flatMap((target) => {
        const childArtifact = current.resolution.childArtifactById.get(target.id)
        if (childArtifact === undefined) {
          diagnostics.push(error('EDITOR_V2_ZONE_TARGET_UNRESOLVED', `No capsule artifact was produced for target '${target.id}'.`, { targetId: target.id, capsuleId: current.capsuleId }))
          return []
        }
        return [buildPlacementTargetPerso(target, current.parentPersoId, childArtifact)]
      }))
      for (const [stackOrder, item] of current.items.entries()) {
        stackRules.add(`.editor-stack-${stackOrder}{z-index:${stackOrder}}`)
        const childArtifact = current.resolution.childArtifactById.get(item.id)
        if (childArtifact === undefined) {
          diagnostics.push(error('EDITOR_V2_CAPSULE_CHILD_UNRESOLVED', `No capsule artifact was produced for item '${item.id}'.`, { itemId: item.id }))
          continue
        }

        const requestsOfItem = styleDefaultRequests.length
        const state = buildItemState(
          view, item, current.parentPersoId, childArtifact, levelPreRollMs, diagnostics,
          styleDefaultsByItem.get(item.id), styleDefaultRequests, stackOrder, projection,
          level.instance === 0 && hold?.itemId === item.id ? hold.offset : undefined,
        )
        // The probe of the bridge seeks the instance: its times are scene times, the story's are local.
        for (let index = requestsOfItem; index < styleDefaultRequests.length; index += 1) {
          const request = styleDefaultRequests[index]!
          styleDefaultRequests[index] = { ...request, initialTimeMs: request.initialTimeMs + level.startMs }
        }
        eventimes.push(...state.eventimes)
        if (item.type === 'story') {
          const storyId = item.storyBlock?.storyId ?? null
          // The story this block holds is the level that names this level and this block as its holder.
          const held = levels.find((candidate) => candidate.parent === level && candidate.blockId === item.id)
          hasStoryBlock = true
          // The veil comes first, so that it lies just under its block and over what is below.
          persos.push(buildStoryVeilElement(item, state.initial, stackClassName(stackOrder)))
          const rootClassName = held === undefined ? '' : rootResolutions.get(held)!.rootArtifact.className
          // The block is the frame: a window on the canvas that carries the story, which sizing places in it.
          persos.push(buildStoryBlockElement(item, state.initial, state.actions, held !== undefined))
          if (held !== undefined && storyId !== null) {
            persos.push(buildStoryCanvasElement(item, rootClassName, canvasFitOf(compilationScene.stories?.[storyId]?.sizing, compilationScene.decors[item.initialDecorId])))
          }
          continue
        }
        if (item.type !== 'capsule') {
          const content = item.contentId === null ? undefined : view.contents[item.contentId]
          const playback = item.type === 'video' ? buildVideoPlayback(item, level.bounds, levelPreRollMs) : undefined
          eventimes.push(...playback?.eventimes ?? [])
          persos.push(buildLeafElement(view, item, content, state.initial, { ...state.actions, ...playback?.actions }))
          continue
        }
        const resolution = resolveItemCapsule(view, item, level.bounds, diagnostics, levelPreRollMs)
        if (resolution === undefined) continue
        persos.push(buildCapsuleElement(item, state.initial, state.actions, resolution.rootArtifact.className))
        if (level.instance === 0) styleSheets.push(resolution.styleSheet)
        worklist.push({
          items: childrenOf(view.items, item.id),
          capsuleId: item.id,
          parentPersoId: item.id,
          resolution,
        })
      }
    }

    // A copy of a story is not an item the author edits: the probe of the bridge measures the first instance only.
    if (level.instance > 0) styleDefaultRequests.length = requestsBefore
    const docId = storyDocId(compilationScene, level.storyId, level.instance)
    const doc = storyDocs.get(docId) ?? { id: docId, name: level.storyId === null ? 'main' : compilationScene.stories?.[level.storyId]?.label ?? docId, persos: [], eventimes: [] }
    doc.persos.push(...level.instance === 0 ? persos : asStoryInstance(persos, instanceSuffix(level.instance)), ...master?.persos ?? [])
    doc.eventimes.push(...(level.storyId === null ? eventimes : [instanceTree(level, levelPreRollMs, eventimes, diagnostics)]))
    storyDocs.set(docId, doc)
  }

  if (diagnostics.some((diagnostic) => diagnostic.level === 'error')) return failure(diagnostics)
  styleSheets.push([...stackRules].join('\n'))
  if (hasStoryBlock) {
    styleSheets.push(STORY_BLOCK_STYLE_RULE, STORY_FRAME_STYLE_RULE, STORY_VEIL_STYLE_RULE)
    styleSheets.push(storyVeilRules([...new Set(levels.flatMap((level) => level.storyId === null ? [] : [level.storyId]))]))
  }

  const sceneDoc: SceneDoc = {
    id: compilationScene.id,
    name: compilationScene.meta.title,
    stories: Object.fromEntries([...storyDocs.values()].map(({ id, name, persos, eventimes }) => [id, { id, name, persos, eventimes }])),
  }

  return {
    ok: true,
    sceneDoc,
    durationMs: scene.meta.durationMs,
    preRollMs,
    styleSheet: styleSheets.filter((styleSheet) => styleSheet.trim() !== '').join('\n'),
    rootGrid: layoutResolution.grid,
    styleDefaultRequests,
    // The browser bridge sends styleSheet to codplay.preload.css.set(). Content URLs are derived
    // by CodPlay.build(), so no URL is invented at this pure builder boundary.
    preloadManifest: { entries: [] },
    diagnostics,
  }
}

/**
 * The levels of the build, the layout first. A document without stories is its own single level; with
 * stories, a level is made for each block that holds a story, shifted by the intro of that block.
 */
function buildLevels(scene: EditorScene, bounds: CapsuleBoundsOutput): BuildLevel[] {
  const layout: BuildLevel = { storyId: null, instance: 0, view: scene, bounds, parentPersoId: EDITOR_V2_ROOT_PERSO_ID, blockId: null, parent: null, startMs: 0 }
  if (scene.stories === undefined) return [layout]
  const levels = new Map<StoryResolution, BuildLevel>()
  for (const resolution of resolveStoryInstances(scene)) {
    const parent = resolution.parent === null ? null : levels.get(resolution.parent)!
    levels.set(resolution, resolution.blockId === null
      ? { ...layout, view: resolution.view, bounds: resolution.bounds }
      : {
        storyId: resolution.storyId,
        instance: resolution.instance,
        view: resolution.view,
        bounds: resolution.bounds,
        // The canvas of the block is a perso of the story the block is in: a copy of that story renames it.
        parentPersoId: `${storyCanvasId(resolution.blockId)}${instanceSuffix(parent!.instance)}`,
        blockId: resolution.blockId,
        parent,
        startMs: resolution.startMs,
      })
  }
  return [...levels.values()]
}

/**
 * The occurrences of one story instance as one CodPlay tree (T-1, T-2): the root `<instance>:start` at the player
 * zero of the instance, its occurrences as children relative to it, and `<instance>:end` at its duration. The editor
 * zero (the intro of the block) is not the player one: the root comes earlier by the lead-in of the instance, which
 * keeps every child at or after its parent, as CodPlay requires (`startAt >= 0`, relative to the parent).
 */
function instanceTree(
  level: BuildLevel,
  levelPreRollMs: number,
  eventimes: ReadonlyArray<{ name: string; startAt: number }>,
  diagnostics: BuilderDiagnostic[],
): { name: string; startAt: number; events: Array<{ name: string; startAt: number }> } {
  const instanceName = `${level.storyId}${instanceSuffix(level.instance)}`
  const rootMs = levelPreRollMs - level.bounds.preRollMs
  const events = [
    ...eventimes.map((eventime) => ({ ...eventime, startAt: eventime.startAt - rootMs })),
    { name: `${instanceName}:end`, startAt: levelPreRollMs + level.view.meta.durationMs - rootMs },
  ]
  for (const event of events.filter((candidate) => candidate.startAt < 0)) {
    diagnostics.push(error('EDITOR_V2_STORY_TIME_BEFORE_ZERO', `Occurrence '${event.name}' starts before the zero of story instance '${instanceName}'.`, { storyId: level.storyId, eventName: event.name }))
  }
  return { name: `${instanceName}:start`, startAt: rootMs, events }
}

/** Resolves the root of one level: its grid and timing through Capsule Automation, as the scene root. */
function resolveLevelRoot(level: BuildLevel, leadMs: number, diagnostics: BuilderDiagnostic[]): CapsuleResolution | undefined {
  const { view } = level
  const root = view.rootCapsule
  const rootKind = root?.kind ?? ROOT_CAPSULE_DEFAULT_KIND
  return resolveCapsule(childrenOf(view.items, null), rootKind, level.bounds, diagnostics, {
    sceneRoot: true,
    leadMs,
    grid: root?.grid,
    targetPlacements: targetPlacementsOf(placementTargetsForCapsule(view, null)),
    transitionDefaults: resolveAutoCapsuleDefaults(timingCapsuleType(rootKind), {
      introTransitionRef: root?.defaultTransitionIn,
      outroTransitionRef: root?.defaultTransitionOut,
    }),
  })
}
