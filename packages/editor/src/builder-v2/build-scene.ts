import { resolveAutoCapsuleDefaults } from '@codplay/capsule-automation'
import type { PersoDoc, SceneDoc } from 'codplay'
import { childrenOf, resolveSceneBounds, ROOT_CAPSULE_DEFAULT_KIND, syncLinkedBoundTimes, withAvailableKeyframes } from '../scene-bounds/scene-bounds'
import type { EditorScene, Item } from '../app/commands/types'
import { timingCapsuleType } from '../capsule-editor/capsule-kinds'
import { EDITOR_ITEM_STYLE_RULE } from '../app/config/item-box'
import { type MotionProjection } from './item-rotation/tangent-reference'
import { EDITOR_V2_ROOT_PERSO_ID, EDITOR_V2_STORY_ID, type BuildSceneV2Result, type StyleDefaultCapture, type StyleDefaultRequest, type ItemHold } from './types'
import { withAutoTextStyles } from './auto-text/with-auto-text-styles'
import type { AutoTextContext } from './auto-text/auto-text-style'
import { validateSceneInput, itemsForCompilation } from './scene-validation'
import { type V2Perso, buildRootPerso, buildItemState, buildCapsuleElement, buildVideoPlayback, buildLeafElement } from './item-persos'
import { type CapsuleResolution, placementTargetsForCapsule, targetPlacementsOf, PLACEMENT_TARGET_STYLE_SHEET, buildPlacementTargetPerso, resolveCapsule, resolveItemCapsule } from './capsule-resolution'
import { error, failure } from './diagnostics'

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

  const rootItems = childrenOf(compilationScene.items, null)
  const rootCapsule = compilationScene.rootCapsule
  const rootCapsuleType = rootCapsule?.kind ?? ROOT_CAPSULE_DEFAULT_KIND
  const bounds = resolveSceneBounds(compilationScene)
  diagnostics.push(...bounds.diagnostics.map((diagnostic) => error(
    'EDITOR_V2_CAPSULE_RESOLUTION_FAILED',
    diagnostic.message,
    { capsuleType: diagnostic.kind, itemCount: diagnostic.childCount, ...(diagnostic.capsuleId === null ? {} : { itemId: diagnostic.capsuleId }) },
  )))
  if (diagnostics.some((diagnostic) => diagnostic.level === 'error')) return failure(diagnostics)
  const preRollMs = bounds.preRollMs

  const rootResolution = resolveCapsule(rootItems, rootCapsuleType, bounds, diagnostics, {
    sceneRoot: true,
    grid: rootCapsule?.grid,
    targetPlacements: targetPlacementsOf(placementTargetsForCapsule(compilationScene, null)),
    transitionDefaults: resolveAutoCapsuleDefaults(timingCapsuleType(rootCapsuleType), {
      introTransitionRef: rootCapsule?.defaultTransitionIn,
      outroTransitionRef: rootCapsule?.defaultTransitionOut,
    }),
  })
  if (rootResolution === undefined || diagnostics.some((diagnostic) => diagnostic.level === 'error')) {
    return failure(diagnostics)
  }

  const rootPerso: PersoDoc<'list'> = buildRootPerso(compilationScene, rootResolution.rootArtifact.className)
  const persos: Array<V2Perso> = [rootPerso]
  const eventimes: Array<{ name: string; startAt: number }> = []
  const styleDefaultRequests: StyleDefaultRequest[] = []
  const styleSheets: string[] = [rootResolution.styleSheet, PLACEMENT_TARGET_STYLE_SHEET, EDITOR_ITEM_STYLE_RULE]
  const stackRules = new Set<string>()
  type WorkItem = Readonly<{
    items: Item[]
    capsuleId: string | null
    parentPersoId: string
    resolution: CapsuleResolution
  }>
  const worklist: WorkItem[] = [{ items: rootItems, capsuleId: null, parentPersoId: EDITOR_V2_ROOT_PERSO_ID, resolution: rootResolution }]

  while (worklist.length > 0) {
    const current = worklist.shift()!
    persos.push(...placementTargetsForCapsule(compilationScene, current.capsuleId).flatMap((target) => {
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

      const state = buildItemState(
        compilationScene, item, current.parentPersoId, childArtifact, preRollMs, diagnostics,
        styleDefaultsByItem.get(item.id), styleDefaultRequests, stackOrder, projection,
        hold?.itemId === item.id ? hold.offset : undefined,
      )
      eventimes.push(...state.eventimes)
      if (item.type !== 'capsule') {
        const content = item.contentId === null ? undefined : compilationScene.contents[item.contentId]
        const playback = item.type === 'video' ? buildVideoPlayback(item, bounds, preRollMs) : undefined
        eventimes.push(...playback?.eventimes ?? [])
        persos.push(buildLeafElement(compilationScene, item, content, state.initial, { ...state.actions, ...playback?.actions }))
        continue
      }
      const resolution = resolveItemCapsule(compilationScene, item, bounds, diagnostics)
      if (resolution === undefined) continue
      persos.push(buildCapsuleElement(item, state.initial, state.actions, resolution.rootArtifact.className))
      styleSheets.push(resolution.styleSheet)
      worklist.push({
        items: childrenOf(compilationScene.items, item.id),
        capsuleId: item.id,
        parentPersoId: item.id,
        resolution,
      })
    }
  }

  if (diagnostics.some((diagnostic) => diagnostic.level === 'error')) return failure(diagnostics)
  styleSheets.push([...stackRules].join('\n'))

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
    rootGrid: rootResolution.grid,
    styleDefaultRequests,
    // The browser bridge sends styleSheet to codplay.preload.css.set(). Content URLs are derived
    // by CodPlay.build(), so no URL is invented at this pure builder boundary.
    preloadManifest: { entries: [] },
    diagnostics,
  }
}
