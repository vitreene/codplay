import { resolveAutoCapsuleDefaults } from '@codplay/capsule-automation'
import type { CapsuleBoundsOutput } from '@codplay/capsule-automation'
import type { PersoDoc, SceneDoc } from 'codplay'
import { childrenOf, resolveSceneBounds, resolveStoryResolutions, ROOT_CAPSULE_DEFAULT_KIND, syncLinkedBoundTimes, withAvailableKeyframes } from '../scene-bounds/scene-bounds'
import type { EditorScene, Item } from '../app/commands/types'
import { timingCapsuleType } from '../capsule-editor/capsule-kinds'
import { EDITOR_ITEM_STYLE_RULE } from '../app/config/item-box'
import { type MotionProjection } from './item-rotation/tangent-reference'
import { EDITOR_V2_ROOT_PERSO_ID, EDITOR_V2_STORY_ID, type BuilderDiagnostic, type BuildSceneV2Result, type StyleDefaultCapture, type StyleDefaultRequest, type ItemHold } from './types'
import { withAutoTextStyles } from './auto-text/with-auto-text-styles'
import type { AutoTextContext } from './auto-text/auto-text-style'
import { validateSceneInput, itemsForCompilation } from './scene-validation'
import { type V2Perso, buildRootPerso, buildItemState, buildCapsuleElement, buildVideoPlayback, buildLeafElement, stackClassName } from './item-persos'
import { type CapsuleResolution, placementTargetsForCapsule, targetPlacementsOf, PLACEMENT_TARGET_STYLE_SHEET, buildPlacementTargetPerso, resolveCapsule, resolveItemCapsule } from './capsule-resolution'
import { buildStoryBlockElement, buildStoryCanvasElement, buildStoryVeilElement, STORY_BLOCK_STYLE_RULE, STORY_FRAME_STYLE_RULE, STORY_VEIL_STYLE_RULE, storyCanvasId, storyVeilRules } from './story-blocks'
import { canvasFitOf } from '../story-model/story-frame'
import { error, failure, warning } from './diagnostics'

/**
 * One story of the build with its single-root view: the layout (placed at the scene root), or the story
 * a block holds (placed in that block, its times shifted by the scene time of the block's intro).
 */
type BuildLevel = Readonly<{
  storyId: string | null
  view: EditorScene
  bounds: CapsuleBoundsOutput
  /** The perso that holds the first-level items of the level. */
  parentPersoId: string
  /** The block that holds the story of the level; null for the layout. */
  blockId: string | null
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
  const preRollMs = bounds.preRollMs

  const levels = buildLevels(compilationScene, bounds)
  // The root resolution of every level is made first: a block takes the grid class of the story it holds.
  const rootResolutions = new Map<BuildLevel, CapsuleResolution>()
  for (const level of levels) {
    const resolution = resolveLevelRoot(level, preRollMs + level.startMs, diagnostics)
    if (resolution === undefined || diagnostics.some((diagnostic) => diagnostic.level === 'error')) return failure(diagnostics)
    rootResolutions.set(level, resolution)
  }
  const layout = levels[0]!
  const layoutResolution = rootResolutions.get(layout)!
  const resolutionByStory = new Map(levels.flatMap((level) => level.storyId === null ? [] : [[level.storyId, rootResolutions.get(level)!] as const]))

  const rootPerso: PersoDoc<'list'> = buildRootPerso(layout.view, layoutResolution.rootArtifact.className)
  const persos: Array<V2Perso> = [rootPerso]
  const eventimes: Array<{ name: string; startAt: number }> = []
  const styleDefaultRequests: StyleDefaultRequest[] = []
  const styleSheets: string[] = [layoutResolution.styleSheet, PLACEMENT_TARGET_STYLE_SHEET, EDITOR_ITEM_STYLE_RULE]
  const stackRules = new Set<string>()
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
    if (level !== layout) styleSheets.push(rootResolution.styleSheet)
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

        const requestsBefore = styleDefaultRequests.length
        const state = buildItemState(
          view, item, current.parentPersoId, childArtifact, levelPreRollMs, diagnostics,
          styleDefaultsByItem.get(item.id), styleDefaultRequests, stackOrder, projection,
          hold?.itemId === item.id ? hold.offset : undefined,
        )
        // The probe of the bridge seeks the instance: its times are scene times, the story's are local.
        for (let index = requestsBefore; index < styleDefaultRequests.length; index += 1) {
          const request = styleDefaultRequests[index]!
          styleDefaultRequests[index] = { ...request, initialTimeMs: request.initialTimeMs + level.startMs }
        }
        eventimes.push(...state.eventimes)
        if (item.type === 'story') {
          const storyId = item.storyBlock?.storyId ?? null
          // The story of a block is built once, in the first block that holds it (instances come later).
          const holdsLevel = storyId !== null && levels.some((candidate) => candidate.storyId === storyId && candidate.blockId === item.id)
          if (storyId !== null && !holdsLevel) {
            diagnostics.push(warning('EDITOR_V2_STORY_INSTANCE_UNSUPPORTED', `Story '${storyId}' is held by several blocks: only the first one shows it.`, { itemId: item.id, storyId }))
          }
          hasStoryBlock = true
          // The veil comes first, so that it lies just under its block and over what is below.
          persos.push(buildStoryVeilElement(item, state.initial, stackClassName(stackOrder)))
          const rootClassName = holdsLevel ? resolutionByStory.get(storyId)!.rootArtifact.className : ''
          // The block is the frame: a window on the canvas that carries the story, which sizing places in it.
          persos.push(buildStoryBlockElement(item, state.initial, state.actions, holdsLevel))
          if (holdsLevel) {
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
        styleSheets.push(resolution.styleSheet)
        worklist.push({
          items: childrenOf(view.items, item.id),
          capsuleId: item.id,
          parentPersoId: item.id,
          resolution,
        })
      }
    }
  }

  if (diagnostics.some((diagnostic) => diagnostic.level === 'error')) return failure(diagnostics)
  styleSheets.push([...stackRules].join('\n'))
  if (hasStoryBlock) {
    styleSheets.push(STORY_BLOCK_STYLE_RULE, STORY_FRAME_STYLE_RULE, STORY_VEIL_STYLE_RULE)
    styleSheets.push(storyVeilRules(levels.flatMap((level) => level.storyId === null ? [] : [level.storyId])))
  }

  const sceneDoc: SceneDoc = {
    id: compilationScene.id,
    name: compilationScene.meta.title,
    stories: {
      [EDITOR_V2_STORY_ID]: {
        id: EDITOR_V2_STORY_ID,
        name: 'main',
        persos,
        eventimes,
      },
    },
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
 * stories, a level is made for each story that a block holds, shifted by the intro of that block.
 */
function buildLevels(scene: EditorScene, bounds: CapsuleBoundsOutput): BuildLevel[] {
  const layout: BuildLevel = { storyId: null, view: scene, bounds, parentPersoId: EDITOR_V2_ROOT_PERSO_ID, blockId: null, startMs: 0 }
  if (scene.stories === undefined) return [layout]
  const [layoutResolution, ...stories] = resolveStoryResolutions(scene)
  return [
    { ...layout, view: layoutResolution!.view, bounds: layoutResolution!.bounds },
    ...stories.flatMap((resolution) => resolution.blockId === null ? [] : [{
      storyId: resolution.storyId,
      view: resolution.view,
      bounds: resolution.bounds,
      parentPersoId: storyCanvasId(resolution.blockId),
      blockId: resolution.blockId,
      startMs: resolution.startMs,
    }]),
  ]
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
