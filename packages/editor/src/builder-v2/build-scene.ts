import {
  DEFAULT_AUTO_CAPSULE_CONFIG,
  AutoCapsule,
  DEFAULT_AUTO_CAPSULE_EVENT_DEFINITIONS,
  EVENT_ACTION,
  resolveAutoCapsuleDefaults,
} from '@codplay/capsule-automation'
import type {
  AutoCapsuleChildElementArtifact,
  AutoCapsuleChildInput,
  AutoCapsuleChildPlacementInput,
  AutoCapsuleEventInput,
} from '@codplay/capsule-automation'
import type { CapsuleBoundsOutput, ResolvedNodeBounds } from '@codplay/capsule-automation'
import type { Move, PersoDoc, SceneDoc } from 'codplay'
import { parseEase, prepareSvgPath } from 'ace'
import { resolveKeyframeChannel } from '../app/commands/types'
import { childrenOf, resolveSceneBounds, ROOT_CAPSULE_DEFAULT_KIND, syncLinkedBoundTimes, withAvailableKeyframes } from '../scene-bounds/scene-bounds'
import type { CapsuleDef, CapsuleKind, EditorScene, Item, Keyframe, Zone } from '../app/commands/types'
import { layoutCapsuleType, timingCapsuleType } from '../capsule-editor/capsule-kinds'
import { effectiveCapsuleGrid } from '../capsule-editor/capsule-grid'
import { capsulePlacesItem, automaticCell, clampCellToCapsuleGrid, placementReferenceAt } from '../capsule-editor/capsule-placement'
import { hasExplicitPlacementGeometry } from '../app/commands/offset-placement'
import { isItemVisible } from '../app/commands/item-visibility/item-visibility'
import { DEFAULT_MEDIA_FIT } from '../app/config/media-defaults'
import { resolveKeyframeTransition, resolveSegmentMotionPath, resolveSegmentTiming } from './keyframe-transition'
import { normalizeAngleDegrees } from '../motion-editor/geometry'
import { resolveInitialPathRotation } from '../motion-editor/item-rotation/item-rotation'
import { ITEM_MOTION_REFERENCE_ANGLE, ITEM_MOTION_ROTATION_BASELINE } from '../item-presentation/item-motion-reference'
import {
  resolveTangentJoinRotationOffset,
  resolveTangentReferenceAngle,
  resolveTangentSegmentAngle,
  type MotionProjection,
} from './item-rotation/tangent-reference'
import { OFFSET_STYLE_PROPERTIES } from '../decor-editor/units'
import {
  alignColorSpaces,
  computeStyleDiff,
  hasZoneAssignment,
  isInterpolableStylePair,
  resolveInitialClassName,
  resolveInitialOffset,
  resolveInitialStyle,
  resolveKeyframeDecorStyle,
  resolveStyleDefaultsForTarget,
  resolveKeyframeClassName,
  resolveKeyframePoseStyle,
  resolveKeyframeOffset,
  resolveKeyframeStyle,
  sortDecorationKeyframes,
  resolveRootClassName,
  resolveRootStyle,
} from './decor-resolution'
import {
  EDITOR_V2_ROOT_PERSO_ID,
  EDITOR_V2_STORY_ID,
  type BuildSceneV2Failure,
  type BuildSceneV2Result,
  type StyleDefaultCapture,
  type StyleDefaultRequest,
  type BuilderDiagnostic,
} from './types'
import { withAutoTextStyles } from './auto-text/with-auto-text-styles'
import type { AutoTextContext } from './auto-text/auto-text-style'

/** Builds the native V2 SceneDoc for the currently supported editor scene slice. */
export function buildSceneDocV2(
  scene: EditorScene,
  styleDefaultsByItem: ReadonlyMap<string, StyleDefaultCapture> = new Map(),
  projection?: MotionProjection,
  autoText?: AutoTextContext,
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
  const styleSheets: string[] = [rootResolution.styleSheet, PLACEMENT_TARGET_STYLE_SHEET]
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

/** Validates the supported scene graph without returning a partial SceneDoc. */
function validateSceneInput(scene: EditorScene): BuilderDiagnostic[] {
  const diagnostics: BuilderDiagnostic[] = []
  if (scene.id.trim() === '') diagnostics.push(error('EDITOR_V2_SCENE_ID_INVALID', 'scene.id must not be empty.'))
  if (!Number.isFinite(scene.meta.durationMs) || scene.meta.durationMs < 0) {
    diagnostics.push(error('EDITOR_V2_DURATION_INVALID', 'scene.meta.durationMs must be a finite non-negative number.'))
  }

  const itemById = new Map<string, Item>()
  for (const item of scene.items) {
    if (item.id.trim() === '') {
      diagnostics.push(error('EDITOR_V2_ITEM_ID_INVALID', 'The mapped item id must not be empty.', { itemId: item.id }))
    } else if (itemById.has(item.id)) {
      diagnostics.push(error('EDITOR_V2_ITEM_ID_DUPLICATED', `Item id '${item.id}' is duplicated.`, { itemId: item.id }))
    } else {
      itemById.set(item.id, item)
    }
  }

  for (const zone of Object.values(scene.zones)) {
    if (itemById.has(zoneTargetPersoId(zone.id))) {
      diagnostics.push(error('EDITOR_V2_ZONE_TARGET_ID_COLLISION', `Zone '${zone.id}' resolves to an existing item id.`, { zoneId: zone.id, targetId: zoneTargetPersoId(zone.id) }))
    }
  }

  for (const item of scene.items) {
    validateItemInput(scene, item, itemById, diagnostics)
  }
  validateRootDecor(scene, diagnostics)
  validateParentGraph(scene.items, itemById, diagnostics)
  return diagnostics
}

/** Removes hidden items and descendants before Editor projects the document into V2. */
function itemsForCompilation(items: readonly Item[]): Item[] {
  const itemById = new Map(items.map((item) => [item.id, item]))
  return items.filter((item) => isItemVisible(item, itemById))
}

/** Validates the implicit scene-root decor with the same zone rules as item decors. */
function validateRootDecor(scene: EditorScene, diagnostics: BuilderDiagnostic[]): void {
  if (scene.rootDecorId === undefined) return
  const decor = scene.decors[scene.rootDecorId]
  if (decor === undefined) {
    diagnostics.push(error('EDITOR_V2_DECOR_NOT_FOUND', `Decor '${scene.rootDecorId}' is not present.`, { decorId: scene.rootDecorId, target: 'scene-root' }))
    return
  }
  if (hasZoneAssignment(decor)) diagnostics.push({
    level: 'warning',
    code: 'EDITOR_V2_ZONE_DEFERRED',
    message: 'The root Decor.zoneId is preserved in the editor model but zone materialization is deferred to the post-V2 zones tranche.',
    context: { decorId: decor.id, zoneId: decor.zoneId, target: 'scene-root' },
  })
}

/** Validates one item and the decor/content references consumed by its V2 mapping. */
function validateItemInput(
  scene: EditorScene,
  item: Item,
  itemById: ReadonlyMap<string, Item>,
  diagnostics: BuilderDiagnostic[],
): void {
  if (!['bloc', 'text', 'image', 'video', 'media', 'capsule'].includes(item.type)) {
    diagnostics.push(error('EDITOR_V2_ITEM_TYPE_UNSUPPORTED', `Item type '${item.type}' is not part of the V2 editor mapping.`, { itemId: item.id }))
  }
  if (item.parentId !== null && !itemById.has(item.parentId)) {
    diagnostics.push(error('EDITOR_V2_PARENT_NOT_FOUND', `Parent item '${item.parentId}' is not present.`, { itemId: item.id, parentId: item.parentId }))
  } else if (item.parentId !== null && itemById.get(item.parentId)?.type !== 'capsule') {
    diagnostics.push(error('EDITOR_V2_PARENT_NOT_CAPSULE', `Item '${item.id}' cannot be placed under non-capsule parent '${item.parentId}'.`, { itemId: item.id, parentId: item.parentId }))
  }

  const keyframes = sortKeyframes(item)
  if (keyframes.some((keyframe) => !Number.isFinite(keyframe.timeMs) || keyframe.timeMs < 0)) {
    diagnostics.push(error('EDITOR_V2_KEYFRAME_TIME_INVALID', 'Keyframe times must be finite non-negative numbers.', { itemId: item.id }))
  }
  for (const keyframe of keyframes) {
    if (keyframe.id.trim() === '') {
      diagnostics.push(error('EDITOR_V2_KEYFRAME_ID_INVALID', 'Keyframe ids must not be empty.', { itemId: item.id }))
    }
    if (keyframe.channel !== undefined && keyframe.channel !== 'pose' && keyframe.channel !== 'decor') {
      diagnostics.push(error('EDITOR_V2_KEYFRAME_CHANNEL_INVALID', `Keyframe channel '${String(keyframe.channel)}' is unsupported.`, { itemId: item.id, keyframeId: keyframe.id }))
    }
    for (const transition of [keyframe.transitionIn, keyframe.transitionOut]) {
      if (transition !== undefined && (!Number.isFinite(transition.durationMs) || transition.durationMs < 0)) {
        diagnostics.push(error('EDITOR_V2_TRANSITION_DURATION_INVALID', 'Transition durations must be finite non-negative numbers.', { itemId: item.id, keyframeId: keyframe.id }))
      }
      if (transition?.kind === 'named' && transition.name !== '--' && DEFAULT_AUTO_CAPSULE_EVENT_DEFINITIONS[transition.name] === undefined) {
        diagnostics.push(error('EDITOR_V2_TRANSITION_NOT_FOUND', `Named transition '${transition.name}' is not in the capsule-automation catalog.`, { itemId: item.id, keyframeId: keyframe.id, transition: transition.name }))
      }
      if (transition?.kind === 'interpolated') {
        const ease = transition.easing
        try {
          parseEase(ease)
        } catch (cause) {
          diagnostics.push(error(
            'EDITOR_V2_EASING_UNSUPPORTED',
            cause instanceof Error ? cause.message : `Easing '${ease}' is not supported by ACE.`,
            { itemId: item.id, keyframeId: keyframe.id, ease },
          ))
        }
      }
    }
  }

  const content = item.contentId === null ? undefined : scene.contents[item.contentId]
  if (item.contentId !== null && content === undefined) {
    diagnostics.push(error('EDITOR_V2_CONTENT_NOT_FOUND', `Content '${item.contentId}' is not present.`, { itemId: item.id, contentId: item.contentId }))
  }
  if (item.type === 'capsule') {
    if (item.contentId !== null) {
      diagnostics.push(error('EDITOR_V2_CAPSULE_CONTENT_UNSUPPORTED', 'A capsule item does not map a Content record.', { itemId: item.id, contentId: item.contentId }))
    }
    if (item.capsule === undefined) {
      diagnostics.push(error('EDITOR_V2_CAPSULE_DEFINITION_MISSING', `Capsule item '${item.id}' requires Item.capsule.`, { itemId: item.id }))
    } else if (item.capsule.kind !== 'carousel' && item.capsule.distribution === undefined) {
      diagnostics.push(error('EDITOR_V2_CAPSULE_DISTRIBUTION_MISSING', `Capsule '${item.id}' requires an explicit distribution for type '${item.capsule.kind}'.`, { itemId: item.id, capsuleType: item.capsule.kind }))
    }
  }

  const expectedContentTypes: Partial<Record<Exclude<Item['type'], 'capsule'>, Item['type']>> = {
    text: 'text',
    bloc: 'bloc',
    image: 'image',
    video: 'video',
    media: 'media',
  }
  if (content !== undefined && item.type !== 'capsule' && expectedContentTypes[item.type] !== content.type) {
    diagnostics.push(error('EDITOR_V2_CONTENT_TYPE_UNSUPPORTED', `Content type '${content.type}' does not match item type '${item.type}'.`, { itemId: item.id, contentId: content.id }))
  }
  if ((item.type === 'video' || item.type === 'media') && content?.source === undefined) {
    diagnostics.push(error('EDITOR_V2_MEDIA_SOURCE_MISSING', `Media item '${item.id}' requires Content.source.`, { itemId: item.id, contentId: item.contentId }))
  }

  const decorIds = [item.initialDecorId, ...keyframes.map((keyframe) => keyframe.decorId)]
  for (const decorId of [...new Set(decorIds)]) {
    if (scene.decors[decorId] === undefined) {
      diagnostics.push(error('EDITOR_V2_DECOR_NOT_FOUND', `Decor '${decorId}' is not present.`, { itemId: item.id, decorId }))
    }
  }
  for (const decor of [...new Set(decorIds)].map((decorId) => scene.decors[decorId])) {
    if (decor?.zoneId == null) continue
    const zone = scene.zones[decor.zoneId]
    if (zone === undefined) {
      diagnostics.push(error('EDITOR_V2_ZONE_NOT_FOUND', `Zone '${decor.zoneId}' is not present.`, { itemId: item.id, decorId: decor.id, zoneId: decor.zoneId }))
      continue
    }
    if (zone.capsuleId !== item.parentId) {
      diagnostics.push(error('EDITOR_V2_ZONE_PARENT_MISMATCH', `Zone '${zone.id}' does not belong to the capsule that contains item '${item.id}'.`, { itemId: item.id, zoneId: zone.id, parentId: item.parentId, zoneParentId: zone.capsuleId }))
    }
  }
  for (const decor of [...new Set(decorIds)].map((decorId) => scene.decors[decorId])) {
    if (decor?.cell == null || capsulePlacesItem(scene, item)) continue
    diagnostics.push(error(
      'EDITOR_V2_CELL_PARENT_INVALID',
      `Item '${item.id}' references a grid cell, but its parent does not define implicit zones.`,
      { itemId: item.id, decorId: decor.id, parentId: item.parentId },
    ))
  }
  for (const keyframe of item.keyframes) {
    const decor = scene.decors[keyframe.decorId]
    if (resolveKeyframeChannel(keyframe) === 'decor'
      && decor !== undefined
      && (Object.hasOwn(decor, 'zoneId') || Object.hasOwn(decor, 'cell'))) {
      diagnostics.push(error(
        'EDITOR_V2_ZONE_KEYFRAME_CHANNEL_INVALID',
        `Zone assignment for item '${item.id}' must be placed on a pose keyframe.`,
        { itemId: item.id, keyframeId: keyframe.id, decorId: decor.id },
      ))
    }
  }
  if (keyframes[0]?.transitionIn?.kind === 'interpolated') {
    diagnostics.push(error('EDITOR_V2_FIRST_INTRO_UNSUPPORTED', 'The first keyframe intro must use a named transition in this increment.', { itemId: item.id }))
  }
}

/** Verifies that the flat parent links form a rooted acyclic editor tree. */
function validateParentGraph(
  items: readonly Item[],
  itemById: ReadonlyMap<string, Item>,
  diagnostics: BuilderDiagnostic[],
): void {
  for (const item of items) {
    const visited = new Set<string>()
    let current: Item | undefined = item
    while (current?.parentId !== null && current?.parentId !== undefined) {
      if (visited.has(current.id)) {
        diagnostics.push(error('EDITOR_V2_PARENT_CYCLE', `Parent cycle detected from item '${item.id}'.`, { itemId: item.id }))
        break
      }
      visited.add(current.id)
      current = itemById.get(current.parentId)
      if (current === undefined) break
    }
  }
}

/** Names the private frame class that maps sibling order to rendered stack order. */
function stackClassName(stackOrder: number): string {
  return `editor-stack-${stackOrder}`
}

type V2LeafPerso = PersoDoc<'tag'> | PersoDoc<'img'> | PersoDoc<'media'>
type V2Perso = PersoDoc<'list'> | V2LeafPerso
type ClassNameAction = Readonly<{ add?: string; remove?: string }>
type DecorAction = Readonly<{
  name: string
  style?: Record<string, unknown>
  className?: ClassNameAction
  startAt: number
  move?: Move
}>

type CapsuleResolution = Readonly<{
  rootArtifact: Readonly<{ className: string }>
  childArtifactById: ReadonlyMap<string, AutoCapsuleChildElementArtifact>
  styleSheet: string
  grid: Readonly<{ rows: number; cols: number }>
}>

/** Returns zones declared on one capsule so their targets share that capsule's grid. */
function zonesForCapsule(scene: EditorScene, capsuleId: string | null): Zone[] {
  return Object.values(scene.zones).filter((zone) => zone.capsuleId === capsuleId)
}

/** Invisible structural target of a declared zone or of an implicit zone (one cell) of a capsule. */
type PlacementTarget = Readonly<{
  id: string
  name: string
  placement: AutoCapsuleChildPlacementInput
  attr: Record<string, string>
}>

/**
 * Placement targets of one capsule level: its declared zones, then the cells (implicit zones) its
 * children reference, kept inside the current grid. A child that references one may also return to
 * its automatic place: that cell gets a target too, so its area can be measured at any time.
 */
function placementTargetsForCapsule(scene: EditorScene, capsuleId: string | null): PlacementTarget[] {
  const zones = zonesForCapsule(scene, capsuleId).map((zone): PlacementTarget => {
    const { row, col, rowSpan, colSpan } = zone.surfaces.landscape
    return { id: zoneTargetPersoId(zone.id), name: zone.name, placement: { row, col, rowSpan, colSpan }, attr: { 'data-editor-zone-target': zone.id } }
  })
  if (capsuleId === null) return zones
  const cells = new Map(childrenOf(scene.items, capsuleId)
    .flatMap((child) => {
      const decors = [child.initialDecorId, ...child.keyframes.map((keyframe) => keyframe.decorId)].map((decorId) => scene.decors[decorId])
      const chosen = decors.flatMap((decor) => decor?.cell ?? [])
      const automatic = chosen.length > 0 || decors.some((decor) => decor?.zoneId != null) ? automaticCell(scene, child) : null
      return automatic === null ? chosen : [...chosen, automatic]
    })
    .map((cell) => {
      const { row, col } = clampCellToCapsuleGrid(scene, capsuleId, cell)
      const id = cellTargetPersoId(capsuleId, row, col)
      const target: PlacementTarget = { id, name: `${row}:${col}`, placement: { row, col, rowSpan: 1, colSpan: 1 }, attr: { 'data-editor-cell-target': `${row}:${col}` } }
      return [id, target] as const
    }))
  return [...zones, ...cells.values()]
}

/** Grid placements of one level's targets, handed to Capsule Automation with the level's items. */
function targetPlacementsOf(targets: readonly PlacementTarget[]): ReadonlyMap<string, AutoCapsuleChildPlacementInput> {
  return new Map(targets.map((target) => [target.id, target.placement]))
}

/** Gives each editor zone a stable V2 structural target without adding it to the authored item tree. */
function zoneTargetPersoId(zoneId: string): string {
  return `editor-zone-target:${zoneId}`
}

/** Stable V2 structural target of one cell of a capsule's grid. */
function cellTargetPersoId(capsuleId: string, row: number, col: number): string {
  return `editor-cell-target:${capsuleId}:${row}:${col}`
}

/** Target perso placing an item at one pose (`null`: its capsule itself, which places it by rank). */
function placementTargetId(scene: EditorScene, item: Item, keyframeId: string | null): string | null {
  const reference = placementReferenceAt(scene, item, keyframeId)
  if (reference.kind === 'zone') return zoneTargetPersoId(reference.zoneId)
  if (reference.kind === 'cell' && item.parentId !== null) return cellTargetPersoId(item.parentId, reference.row, reference.col)
  return null
}

/** Resolves the target represented by the item's initial pose in the Builder projection. */
function resolveInitialPlacementTarget(scene: EditorScene, item: Item, firstPoseKeyframe: Keyframe | undefined): string | null {
  if (firstPoseKeyframe !== undefined) return resolvePlacementTargetAtPoseKeyframe(scene, item, firstPoseKeyframe)
  return hasExplicitPlacementGeometry(resolveInitialOffset(scene, item)) ? null : placementTargetId(scene, item, null)
}

/** Lets explicit x/y/width/height geometry own placement while retaining the zone reference. */
function resolvePlacementTargetAtPoseKeyframe(scene: EditorScene, item: Item, keyframe: Keyframe): string | null {
  if (hasExplicitPlacementGeometry(resolveKeyframeOffset(scene, item, keyframe))) return null
  return placementTargetId(scene, item, keyframe.id)
}

/** Keeps an item in its capsule unless its decor assigns it to a declared or implicit zone. */
function resolveMoveTarget(parentPersoId: string, targetId: string | null): string {
  return targetId ?? parentPersoId
}

/** Builds the implicit scene-root list and keeps its authored decor separate from layout CSS. */
function buildRootPerso(scene: EditorScene, generatedClassName: string): PersoDoc<'list'> {
  const rootClassName = resolveRootClassName(scene)
  const className = [rootClassName, generatedClassName].filter(Boolean).join(' ') || undefined
  const rootStyle = resolveRootStyle(scene)
  return {
    id: EDITOR_V2_ROOT_PERSO_ID,
    name: 'root',
    type: 'list',
    initial: {
      move: '@root',
      tag: 'div',
      ...(className === undefined ? {} : { className }),
      ...(Object.keys(rootStyle).length > 0 ? { style: rootStyle } : {}),
    },
    actions: {},
  }
}

/** Class of the structural targets of cells and zones. */
const PLACEMENT_TARGET_CLASS = 'editor-placement-target'

/**
 * The items of one target share its whole area and overlap, instead of following one another. The
 * doubled class wins over the one placing an item in the grid of its capsule, which still applies
 * to it inside the target.
 */
const PLACEMENT_TARGET_STYLE_SHEET = [
  `.${PLACEMENT_TARGET_CLASS}{display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr)}`,
  `.${PLACEMENT_TARGET_CLASS}.${PLACEMENT_TARGET_CLASS}>*{grid-area:1/1}`,
].join('\n')

/** Builds one invisible structural target whose grid area is owned by Capsule Automation. */
function buildPlacementTargetPerso(
  target: PlacementTarget,
  parentPersoId: string,
  childArtifact: AutoCapsuleChildElementArtifact,
): PersoDoc<'list'> {
  return {
    id: target.id,
    name: target.name,
    type: 'list',
    initial: {
      move: { target: parentPersoId },
      tag: 'div',
      className: [childArtifact.className, PLACEMENT_TARGET_CLASS].filter(Boolean).join(' '),
      attr: target.attr,
    },
    actions: {},
  }
}

/**
 * Names the gutters of a grid in its class. Capsule Automation names a grid by its type and size only:
 * without this, the capsules of one size would all take the gutters of the last one.
 */
function gutterClassSuffix(gap: NonNullable<CapsuleDef['grid']>['gap']): string {
  return gap === undefined ? '' : `-gap-${[gap.row, gap.col].map((value) => String(value).replace('.', '_')).join('-')}`
}

/** Builds one capsule level from the existing timing, placement and CSS domain services. */
function resolveCapsule(
  items: Item[],
  capsuleType: CapsuleKind,
  bounds: CapsuleBoundsOutput,
  diagnostics: BuilderDiagnostic[],
  options?: Readonly<{
    sceneRoot?: boolean
    grid?: CapsuleDef['grid']
    transitionDefaults?: ReturnType<typeof resolveAutoCapsuleDefaults>
    targetPlacements?: ReadonlyMap<string, AutoCapsuleChildPlacementInput>
  }>,
): CapsuleResolution | undefined {
  try {
    const transitionDefaults = options?.transitionDefaults ?? resolveAutoCapsuleDefaults(timingCapsuleType(capsuleType))
    // A row or a column is laid out as a one-line grid of the author's cells (`capsule-kinds.ts`).
    const grid = effectiveCapsuleGrid(capsuleType, options?.grid)
    const children: AutoCapsuleChildInput[] = items.map((item, index) => {
      const node = bounds.nodes.get(item.id)
      if (node === undefined) throw new Error(`No bounds were resolved for item '${item.id}'.`)
      return {
        id: item.id,
        order: index,
        // Render range: entry and exit transitions play outside the bounds; a fused exit leaves
        // with its capsule.
        timeRange: {
          startMs: node.presence.startMs + bounds.preRollMs,
          endMs: node.presence.endMs - node.outro.transition.durationMs + bounds.preRollMs,
        },
        events: buildBoundEvents(node),
      }
    })
    children.push(...[...(options?.targetPlacements ?? [])].map(([id, placement], index) => ({
      id,
      order: items.length + index,
      timeRange: { startMs: 0, endMs: 0 },
      placement,
      events: {},
    })))
    const autoCapsule = new AutoCapsule({
      capsule: {
        id: 'editor-v2-capsule',
        type: layoutCapsuleType(capsuleType),
        grid: {
          rows: grid.rows,
          cols: grid.cols,
          ...(grid.gap?.row === undefined ? {} : { rowGap: `${grid.gap.row}cqw` }),
          ...(grid.gap?.col === undefined ? {} : { columnGap: `${grid.gap.col}cqw` }),
        },
        sceneRoot: options?.sceneRoot,
        defaults: transitionDefaults,
      },
      children,
      config: {
        naming: {
          ...DEFAULT_AUTO_CAPSULE_CONFIG.naming,
          buildGridClassName: (input) => `${DEFAULT_AUTO_CAPSULE_CONFIG.naming.buildGridClassName(input)}${gutterClassSuffix(grid.gap)}`,
        },
      },
    }, { autoResolveOnWrite: false })
    const result = autoCapsule.resolve()
    for (const diagnostic of result.diagnostics) {
      diagnostics.push({
        level: diagnostic.level === 'error' ? 'error' : 'warning',
        code: `EDITOR_V2_CAPSULE_${diagnostic.code.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`,
        message: diagnostic.message,
        ...(diagnostic.childId === undefined ? {} : { context: { itemId: diagnostic.childId } }),
      })
    }
    return {
      rootArtifact: { className: result.capsule.className },
      childArtifactById: new Map(result.children.map((child) => [child.id, child])),
      styleSheet: result.styleSheet,
      grid: { rows: result.grid.context.rows, cols: result.grid.context.cols },
    }
  } catch (cause) {
    diagnostics.push(error(
      'EDITOR_V2_CAPSULE_RESOLUTION_FAILED',
      cause instanceof Error ? cause.message : String(cause),
      { capsuleType, itemCount: items.length },
    ))
    return undefined
  }
}

/**
 * Builds the child's appearance events from its resolved bounds: an explicit transition is a named
 * event, a fused bound an explicit `cut`; a default transition is left to `AutoCapsule`'s synthesis.
 */
function buildBoundEvents(node: ResolvedNodeBounds): Partial<Record<string, AutoCapsuleEventInput>> {
  const events: Partial<Record<string, AutoCapsuleEventInput>> = {}
  for (const [action, bound] of [[EVENT_ACTION.intro, node.intro], [EVENT_ACTION.outro, node.outro]] as const) {
    if (bound.transition.source === 'default') continue
    events[action] = {
      action,
      ...(bound.transition.source === 'explicit' ? { name: `${node.id}-${action}` } : {}),
      ref: bound.transition.ref,
      durationMs: bound.transition.durationMs,
    }
  }
  return events
}

/** Properties that both a transition and a decor set: the entry ends on the value of the decor. */
const TRANSITION_RESTING_PROPERTIES = ['opacity'] as const

/** The numeric value a decor sets for a property its entry transition animates, if it sets one. */
function restingNumber(property: string, value: unknown): number | undefined {
  if (!(TRANSITION_RESTING_PROPERTIES as readonly string[]).includes(property) || value === undefined) return undefined
  const number = Number(value)
  return Number.isFinite(number) ? number : undefined
}

/** Converts one resolved capsule child event set into V2 actions and pure eventime triggers. */
function resolveTransitionActions(
  childArtifact: AutoCapsuleChildElementArtifact,
  resting: Readonly<Record<string, unknown>>,
): { actions: Record<string, { style: Record<string, unknown> }>; eventimes: Array<{ name: string; startAt: number }>; introFrom: Record<string, unknown> } {
  const actions: Record<string, { style: Record<string, unknown> }> = {}
  const eventimes: Array<{ name: string; startAt: number }> = []
  const introStyleDiff = childArtifact.events[EVENT_ACTION.intro]?.definition?.style?.[EVENT_ACTION.intro] ?? {}
  for (const event of Object.values(childArtifact.events)) {
    const styleDiff = event.definition?.style?.[event.action]
    if (styleDiff === undefined || Object.keys(styleDiff).length === 0) continue
    const style: Record<string, unknown> = {}
    for (const [property, transition] of Object.entries(styleDiff)) {
      // The entry ends on the value the decor sets at the intro, not on the default of its definition.
      const restingTarget = event.action === EVENT_ACTION.intro ? restingNumber(property, resting[property]) : undefined
      // An exit tween starts from the value materialized by the entry. When the entry does not
      // animate this property (a `cut` entry, fused or explicit), it starts from the resting value
      // of its own transition: the `to` of that definition's entry style.
      const restingValue = event.action === EVENT_ACTION.outro && transition.from === undefined && !(property in introStyleDiff)
        ? event.definition?.style?.[EVENT_ACTION.intro]?.[property]?.to
        : undefined
      style[property] = {
        ...transition,
        ...(restingTarget === undefined ? {} : { to: restingTarget }),
        ...(restingValue === undefined ? {} : { from: restingValue }),
        duration: event.durationMs,
      }
    }
    actions[event.name] = { style }
    eventimes.push({ name: event.name, startAt: event.triggerMs })
  }
  const introFrom: Record<string, unknown> = {}
  const introStyle = childArtifact.events[EVENT_ACTION.intro]?.definition?.style?.intro
  if (introStyle !== undefined) {
    for (const [property, transition] of Object.entries(introStyle)) {
      if (transition.from !== undefined) introFrom[property] = transition.from
    }
  }
  return { actions, eventimes, introFrom }
}

type MediaBroadcast = Readonly<{ type: 'START' | 'STOP' }>
type ItemActions = Record<string, { style?: Record<string, unknown>; className?: ClassNameAction; move?: Move; broadcast?: MediaBroadcast }>

/** State every item shares, whatever its type: placement, identity, classes and style. */
type ItemInitial = Readonly<{
  move: Move
  attr: Record<string, string>
  className?: string
  style?: Record<string, unknown>
  editorFrameClassName: string
}>

/**
 * Builds the state, actions and triggers of one item from its keyframes and transitions. A capsule
 * is an item like any other (D-B2): its type only adds its grid and its children.
 */
function buildItemState(
  scene: EditorScene,
  item: Item,
  parentPersoId: string,
  childArtifact: AutoCapsuleChildElementArtifact,
  preRollMs: number,
  diagnostics: BuilderDiagnostic[],
  styleDefaults: StyleDefaultCapture | undefined,
  styleDefaultRequests: StyleDefaultRequest[],
  stackOrder: number,
  projection: MotionProjection | undefined,
): Readonly<{ initial: ItemInitial; actions: ItemActions; eventimes: Array<{ name: string; startAt: number }> }> {
  const keyframes = sortPoseKeyframes(item)
  const decorationKeyframes = sortDecorationKeyframes(scene, item)
  const firstKeyframe = keyframes[0]
  const hasMotionTrajectory = item.rotationMode === 'tangent'
    || keyframes.some(keyframe => typeof resolveKeyframePoseStyle(scene, item, keyframe).rotate === 'number')
    || keyframes.slice(1).some((keyframe) => {
    const path = scene.decors[keyframe.decorId]?.path
    return typeof path === 'string' && path.trim() !== ''
  })
  const rotationBaseline = hasMotionTrajectory ? resolveInitialPathRotation(scene, item) : undefined
  const initialTargetId = resolveInitialPlacementTarget(scene, item, firstKeyframe)
  const initialClassName = firstKeyframe === undefined
    ? resolveInitialClassName(scene, item)
    : resolveKeyframeClassName(scene, item, firstKeyframe)
  const initialStyle = firstKeyframe === undefined
    ? resolveInitialStyle(scene, item)
    : resolveKeyframeStyle(scene, item, firstKeyframe)
  const transition = resolveTransitionActions(childArtifact, initialStyle)
  const interpolation = buildInterpolationActions(
    scene,
    item,
    parentPersoId,
    decorationKeyframes,
    keyframes,
    preRollMs,
    diagnostics,
    initialClassName,
    styleDefaults,
    styleDefaultRequests,
    projection,
    rotationBaseline,
  )
  const initialReferenceAngle = interpolation.initialReferenceAngle ?? rotationBaseline
  const style = {
    ...initialStyle,
    ...transition.introFrom,
    ...(rotationBaseline === undefined ? {} : {
      [ITEM_MOTION_REFERENCE_ANGLE]: initialReferenceAngle,
      [ITEM_MOTION_ROTATION_BASELINE]: rotationBaseline,
    }),
  }
  const actions: ItemActions = { ...transition.actions }
  for (const action of interpolation.actions) {
    actions[action.name] = {
      ...(action.style === undefined || Object.keys(action.style).length === 0 ? {} : { style: action.style }),
      ...(action.className === undefined ? {} : { className: action.className }),
      ...(action.move === undefined ? {} : { move: action.move }),
    }
  }
  const eventimes = [...transition.eventimes, ...interpolation.actions.map((action) => ({ name: action.name, startAt: action.startAt }))]
  return {
    initial: {
      move: { target: resolveMoveTarget(parentPersoId, initialTargetId) },
      attr: { 'data-item-id': `${EDITOR_V2_STORY_ID}:${item.id}` },
      editorFrameClassName: [childArtifact.className, stackClassName(stackOrder)].filter(Boolean).join(' '),
      ...(initialClassName === undefined ? {} : { className: initialClassName }),
      ...(Object.keys(style).length > 0 ? { style } : {}),
    },
    actions,
    eventimes,
  }
}

/** Resolves what a capsule adds to its item: its grid and the placement of its children. */
function resolveItemCapsule(
  scene: EditorScene,
  item: Item,
  bounds: CapsuleBoundsOutput,
  diagnostics: BuilderDiagnostic[],
): CapsuleResolution | undefined {
  if (item.capsule === undefined) return undefined
  return resolveCapsule(childrenOf(scene.items, item.id), item.capsule.kind, bounds, diagnostics, {
    grid: item.capsule.grid,
    targetPlacements: targetPlacementsOf(placementTargetsForCapsule(scene, item.id)),
    transitionDefaults: resolveAutoCapsuleDefaults(timingCapsuleType(item.capsule.kind), {
      introTransitionRef: item.capsule.defaultTransitionIn,
      outroTransitionRef: item.capsule.defaultTransitionOut,
    }),
  })
}

/**
 * Builds the list of one capsule from its item state; its grid class is its only own property.
 *
 * temp: a list is still rendered natively, without the private frame of the other items. Its
 * placement classes therefore join its own, its node is the one whose CSS defaults are measured,
 * a capsule filling its area holds its own border, and the properties of that frame are left out. Remove this adaptation once the capsule is
 * presented by `createItemComponent` (D-B2).
 */
function buildCapsuleElement(
  item: Item,
  { editorFrameClassName, className, style, ...initial }: ItemInitial,
  actions: ItemActions,
  gridClassName: string,
): PersoDoc<'list'> {
  const withoutFrameProperties = (values: Record<string, unknown> = {}) => {
    const { [ITEM_MOTION_REFERENCE_ANGLE]: _angle, [ITEM_MOTION_ROTATION_BASELINE]: _baseline, ...native } = values
    return Object.keys(native).length === 0 ? {} : { style: native }
  }
  const filled = style?.width === '100%' && style.height === '100%' ? { ...style, 'box-sizing': 'border-box' } : style
  return {
    id: item.id,
    name: item.id,
    type: 'list',
    initial: {
      ...initial,
      tag: 'div',
      attr: { ...initial.attr, 'data-editor-visual-for': item.id },
      className: [gridClassName, editorFrameClassName, className].filter(Boolean).join(' '),
      ...withoutFrameProperties(filled),
    },
    actions: Object.fromEntries(Object.entries(actions).map(([name, { style: actionStyle, ...action }]) => (
      [name, { ...action, ...withoutFrameProperties(actionStyle) }]
    ))),
  }
}

/**
 * Plays a video between the bounds of its item: it starts at its intro and stops at its outro, as
 * they resolve (a capsule distributes them). The transitions around the bounds never move them, and a
 * hidden item is not built, so it is silent. A shorter video stays on its last image.
 */
function buildVideoPlayback(
  item: Item,
  bounds: CapsuleBoundsOutput,
  preRollMs: number,
): Readonly<{ actions: ItemActions; eventimes: Array<{ name: string; startAt: number }> }> {
  const node = bounds.nodes.get(item.id)
  if (node === undefined) return { actions: {}, eventimes: [] }
  const start = `${item.id}-media-start`
  const stop = `${item.id}-media-stop`
  return {
    actions: { [start]: { broadcast: { type: 'START' } }, [stop]: { broadcast: { type: 'STOP' } } },
    eventimes: [{ name: start, startAt: node.intro.timeMs + preRollMs }, { name: stop, startAt: node.outro.timeMs + preRollMs }],
  }
}

/** Builds one native leaf profile with its complete state and stable runtime identity. */
function buildLeafElement(
  scene: EditorScene,
  item: Item,
  content: EditorScene['contents'][string] | undefined,
  common: ItemInitial,
  actions: ItemActions,
  persoId = item.id,
): V2LeafPerso {
  const text = item.type === 'text' ? content?.text : undefined
  if (item.type === 'image') {
    return {
      id: persoId, name: item.id, type: 'img',
      initial: { ...clipToFrame(common), ...(content?.source === undefined ? {} : { src: content.source }), img: { style: { ...mediaPartStyle(content), ...IMAGE_FRAMING_STYLE } } },
      actions,
    }
  }

  if (item.type === 'video' || item.type === 'media') {
    const isVideo = item.type === 'video'
    return {
      id: persoId, name: item.id, type: 'media',
      initial: {
        ...(isVideo ? clipToFrame(common) : common),
        tag: isVideo ? 'video' : 'audio',
        src: content?.source as string,
        sync: item.id === scene.masterItemId ? 'master' : 'auto',
        ...(isVideo ? { video: { style: mediaPartStyle(content) } } : {}),
      },
      actions,
    }
  }

  return { id: persoId, name: item.id, type: 'tag', initial: { ...common, tag: 'div', ...(text === undefined ? {} : { content: text }) }, actions }
}

/**
 * Lets an image take the `object-position` of its item: the decor animates that property on the
 * item's visual root, from keyframe to keyframe, and the image follows it (the property is not
 * inherited by default). Without a decor value the image is centered, as with the initial value.
 */
const IMAGE_FRAMING_STYLE = { 'object-position': 'inherit' } as const

/**
 * Style of the native image or video inside its item: it fills the item's content box, whatever the
 * size the decor gives the item, and its content is framed by `Content.mediaFit`. The framing is a
 * property of the part, not of the decor: it cannot be interpolated, so it holds for the whole item.
 */
function mediaPartStyle(content: EditorScene['contents'][string] | undefined): Record<string, string> {
  return { display: 'block', width: '100%', height: '100%', 'object-fit': content?.mediaFit ?? DEFAULT_MEDIA_FIT }
}

/** Clips an image or a video to the rounded border of its item; the decor of the item may still override it. */
function clipToFrame(common: ItemInitial): ItemInitial {
  return { ...common, style: { overflow: 'hidden', ...common.style } }
}

/** Builds decor actions between every adjacent keyframe pair through the single ACE style action. */
function buildInterpolationActions(
  scene: EditorScene,
  item: Item,
  parentPersoId: string,
  decorationKeyframes: Keyframe[],
  poseKeyframes: Keyframe[],
  preRollMs: number,
  diagnostics: BuilderDiagnostic[],
  initialClassName: string | undefined,
  styleDefaults: StyleDefaultCapture | undefined,
  styleDefaultRequests: StyleDefaultRequest[],
  projection: MotionProjection | undefined,
  rotationBaseline: number | undefined,
): Readonly<{ actions: DecorAction[]; initialReferenceAngle: number | undefined }> {
  const actions: DecorAction[] = []
  const missingStyleDefaultProperties = new Set<string>()
  const invalidPathKeyframeIds = new Set<string>()
  const poseSegments = poseKeyframes.slice(1).map((destination, index) => {
    const source = poseKeyframes[index]!
    const fromStyle = resolvePlacementPoseStyle(scene, item, source, resolveKeyframePoseStyle(scene, item, source))
    const toStyle = resolveKeyframePoseStyle(scene, item, destination)
    const targetStyle = resolvePlacementPoseStyle(scene, item, destination, toStyle)
    const path = resolveSegmentMotionPath(scene, item, destination)
    const hasMotionPath = path !== undefined
    let validMotionPath = true
    if (hasMotionPath && path !== undefined) {
      try {
        prepareSvgPath(path, { traversal: 'arc-length', precision: 2 })
      } catch (cause) {
        diagnostics.push(error(
          'EDITOR_V2_MOTION_PATH_INVALID',
          cause instanceof Error ? cause.message : 'The authored motion path is invalid.',
          { itemId: item.id, keyframeId: destination.id, decorId: destination.decorId },
        ))
        invalidPathKeyframeIds.add(destination.id)
        validMotionPath = false
      }
    }
    const previous = poseKeyframes[index - 1]
    const canResolveTangentSegment = validMotionPath && !invalidPathKeyframeIds.has(source.id)
      && projection !== undefined
      && [source, destination].every(keyframe => resolvePlacementTargetAtPoseKeyframe(scene, item, keyframe) === null)
    const tangentReferenceAngle = item.rotationMode === 'tangent' && previous !== undefined && canResolveTangentSegment
      && [previous, source, destination].every(keyframe => resolvePlacementTargetAtPoseKeyframe(scene, item, keyframe) === null)
      ? resolveTangentReferenceAngle(scene, item, previous, source, projection, styleDefaults)
      : undefined
    const initialTangentAngle = item.rotationMode === 'tangent' && index === 0 && canResolveTangentSegment
      ? resolveTangentSegmentAngle(scene, item, source, destination, 0, projection, styleDefaults)
      : undefined
    const tangentJoinRotationOffset = item.rotationMode === 'tangent' && previous !== undefined && canResolveTangentSegment
      && [previous, source, destination].every(keyframe => resolvePlacementTargetAtPoseKeyframe(scene, item, keyframe) === null)
      ? resolveTangentJoinRotationOffset(scene, item, previous, source, destination, projection, styleDefaults)
      : undefined
    return {
      source,
      destination,
      sourceTargetId: resolvePlacementTargetAtPoseKeyframe(scene, item, source),
      destinationTargetId: resolvePlacementTargetAtPoseKeyframe(scene, item, destination),
      fromStyle,
      diff: computeStyleDiff(fromStyle, targetStyle),
      path,
      hasMotionPath,
      validMotionPath,
      followsMotionPath: poseKeyframes.slice(1, index + 1).some(keyframe => {
        const previousPath = scene.decors[keyframe.decorId]?.path
        return typeof previousPath === 'string' && previousPath.trim() !== ''
      }),
      previous,
      tangentReferenceAngle,
      initialTangentAngle,
      tangentJoinRotationOffset,
    }
  })
  const firstTangentAngle = poseSegments[0]?.initialTangentAngle
  const initialReferenceAngle = firstTangentAngle === undefined || rotationBaseline === undefined
    ? rotationBaseline
    : firstTangentAngle + rotationBaseline

  for (let index = 1; index < decorationKeyframes.length; index += 1) {
    const source = decorationKeyframes[index - 1]!
    const destination = decorationKeyframes[index]!
    const sourceDecorStyle = resolveKeyframeDecorStyle(scene, item, source)
    const targetDecorStyle = resolveKeyframeDecorStyle(scene, item, destination)
    const fromStyle = resolveStyleDefaultsForTarget(sourceDecorStyle, targetDecorStyle, styleDefaults)
    const missingDefaults = Object.keys(targetDecorStyle).filter((property) => fromStyle[property] === undefined)
    missingDefaults.forEach((property) => missingStyleDefaultProperties.add(property))
    const diff = computeStyleDiff(fromStyle, targetDecorStyle)
    const { durationMs, ease, startAtMs } = resolveKeyframeTransition(source, destination)
    const startAt = startAtMs + preRollMs
    const style = buildStyleTransition(fromStyle, diff, durationMs, ease)
    const actionName = `${item.id}-decor-kf-${destination.id}`
    if (Object.keys(style.interpolated).length > 0) {
      actions.push({ name: actionName, style: style.interpolated, startAt })
    }
    if (Object.keys(style.discrete).length > 0) {
      actions.push({ name: `${actionName}-discrete`, style: style.discrete, startAt: destination.timeMs + preRollMs })
    }
    const className = buildClassNameTransition(
      index === 1 ? initialClassName : resolveKeyframeClassName(scene, item, source),
      resolveKeyframeClassName(scene, item, destination),
    )
    if (className !== undefined) {
      actions.push({ name: `${actionName}-classes`, className, startAt: destination.timeMs + preRollMs })
    }
  }

  if (missingStyleDefaultProperties.size > 0) {
    styleDefaultRequests.push({
      itemId: item.id,
      initialTimeMs: poseKeyframes[0]?.timeMs ?? 0,
      properties: [...missingStyleDefaultProperties].sort(),
    })
  }

  for (const {
    source,
    destination,
    previous,
    sourceTargetId,
    destinationTargetId,
    fromStyle,
    diff,
    path,
    hasMotionPath,
    validMotionPath,
    followsMotionPath,
    tangentReferenceAngle,
    tangentJoinRotationOffset,
  } of poseSegments) {
    if (!validMotionPath) continue
    const referenceAngle = item.rotationMode === 'tangent'
      ? tangentReferenceAngle ?? (previous === undefined ? initialReferenceAngle : rotationBaseline)
      : rotationBaseline
    const orientToPath = hasMotionPath && item.rotationMode === 'tangent'
    const placementChanged = sourceTargetId !== destinationTargetId
    if (Object.keys(diff).length === 0 && !hasMotionPath && !placementChanged) continue

    const { durationMs, ease, startAtMs } = resolveKeyframeTransition(source, destination)
    // Pose clock of the segment: a timed path moves over its whole interval from the source KF.
    const poseTiming = resolveSegmentTiming(scene, item, source, destination)
    const hasTimedMotionPath = hasMotionPath && destination.timeMs > source.timeMs
    const startAt = startAtMs + preRollMs
    const style = buildStyleTransition(fromStyle, diff, durationMs, ease, true, hasTimedMotionPath)
    if (hasMotionPath && referenceAngle !== undefined) {
      style.interpolated[ITEM_MOTION_REFERENCE_ANGLE] = referenceAngle
    }
    const actionName = `${item.id}-kf-${destination.id}`
    const move = hasTimedMotionPath || placementChanged
      ? {
        target: resolveMoveTarget(parentPersoId, destinationTargetId),
        transition: hasTimedMotionPath
          ? {
            duration: poseTiming.durationMs,
            ease: poseTiming.ease,
            ...(path === undefined ? {} : { path }),
            ...(hasTimedMotionPath ? { orientToPath } : {}),
            ...(orientToPath ? {
              rotateOffset: {
                from: tangentJoinRotationOffset ?? rotationBaseline ?? 0,
                to: rotationBaseline ?? 0,
              },
            } : {}),
          }
          : { duration: durationMs, ease },
      }
      : followsMotionPath ? { target: resolveMoveTarget(parentPersoId, destinationTargetId) } : undefined
    if (Object.keys(style.interpolated).length > 0 || move !== undefined) {
      actions.push({
        name: actionName,
        ...(Object.keys(style.interpolated).length === 0 ? {} : { style: style.interpolated }),
        ...(move === undefined ? {} : { move }),
        startAt: hasTimedMotionPath ? poseTiming.startAtMs + preRollMs : startAt,
      })
    }
    if (Object.keys(style.discrete).length > 0) {
      actions.push({
        name: `${actionName}-discrete`,
        style: style.discrete,
        startAt: destination.timeMs + preRollMs,
      })
    }
  }
  return { actions, initialReferenceAngle }
}

/** Clears inherited x/y runtime offsets when a pose returns to its structural zone target. */
function resolvePlacementPoseStyle(
  scene: EditorScene,
  item: Item,
  keyframe: Keyframe,
  style: Record<string, unknown>,
): Record<string, unknown> {
  return resolvePlacementTargetAtPoseKeyframe(scene, item, keyframe) === null
    ? style
    : { x: 0, y: 0, ...style }
}

/** Builds the visual class delta independently of the frame placement classes. */
function buildClassNameTransition(
  fromDecorClassName: string | undefined,
  toDecorClassName: string | undefined,
): ClassNameAction | undefined {
  const from = classTokens(fromDecorClassName)
  const to = classTokens(toDecorClassName)
  const remove = [...from].filter((token) => !to.has(token)).join(' ')
  const add = [...to].filter((token) => !from.has(token)).join(' ')
  if (remove === '' && add === '') return undefined
  return {
    ...(add === '' ? {} : { add }),
    ...(remove === '' ? {} : { remove }),
  }
}

/** Splits one complete class string into stable tokens for a discrete delta. */
function classTokens(value: string | undefined): Set<string> {
  return new Set(value?.split(/\s+/).filter((token) => token !== '') ?? [])
}

/** Converts a destination diff into tween and discrete channels. */
function buildStyleTransition(
  fromStyle: Record<string, unknown>,
  diff: Record<string, unknown>,
  durationMs: number,
  ease: string,
  poseRotationIdentity = false,
  capturesMotionGeometry = false,
): { interpolated: Record<string, unknown>; discrete: Record<string, unknown> } {
  const interpolated: Record<string, unknown> = {}
  const discrete: Record<string, unknown> = {}
  for (const [property, value] of Object.entries(diff)) {
    // Missing pose transforms use their CSS defaults without densifying source decor.
    const from = fromStyle[property]
      ?? (poseRotationIdentity && property === 'rotate' && typeof value === 'number' ? 0 : undefined)
      ?? (poseRotationIdentity && (property === 'scaleX' || property === 'scaleY')
        && typeof value === 'number' ? 1 : undefined)
      ?? (poseRotationIdentity && property === 'transform-origin' ? '50% 50%' : undefined)
    // FIRST precedes this action; LAST includes its resolved pose. Geometry-only assignments
    // therefore belong here even when the style resolver cannot tween the authored pair.
    if (capturesMotionGeometry && OFFSET_STYLE_PROPERTIES.has(property)
      && (from === undefined || !isInterpolableStylePair(from, value) || isCssCalc(from) || isCssCalc(value))) {
      if (value !== undefined) interpolated[property] = value
      continue
    }
    // Structured x/y channels are qualified as logical lengths by CodPlay. A CSS `calc()` that
    // mixes cqw with px cannot be represented by that channel's tween resolver, even though it is
    // valid CSS. Keep the authored endpoint as a discrete value; this preserves the open Decor
    // property and avoids teaching the core runtime about an editor-only border projection.
    if ((property === 'x' || property === 'y') && (isCssCalc(from) || isCssCalc(value))) {
      if (value !== undefined) discrete[property] = value
      continue
    }
    if (from === undefined) {
      // The destination property is authored, but the source has no authored value. Applying it
      // at the destination preserves the keyframe state without inventing a CSS endpoint.
      if (value !== undefined) discrete[property] = value
      continue
    }
    if (!isInterpolableStylePair(from, value)) {
      // A property with two authored endpoints still has a real destination value even when
      // ACE cannot interpolate it (font family, text alignment, object-fit, ...). Keep it in the
      // open discrete channel instead of dropping it behind a property whitelist.
      if (value !== undefined) discrete[property] = value
      continue
    }
    // Authored angles are stored normalized in [−180°, 180°). Between two pose keyframes the
    // rotation takes the shortest arc: only the tween target is unwrapped, never the Decor.
    const [colorFrom, colorTo] = alignColorSpaces(from, value)
    const to = property === 'rotate' && typeof from === 'number' && typeof value === 'number'
      ? from + normalizeAngleDegrees(value - from)
      : colorTo
    interpolated[property] = { from: colorFrom, to, duration: durationMs, ease }
  }
  return { interpolated, discrete }
}

/** Identifies a raw CSS calculation that cannot be encoded as a structured logical length tween. */
function isCssCalc(value: unknown): boolean {
  return typeof value === 'string' && /^\s*calc\(/i.test(value)
}

/** Returns keyframes in the timeline order required by the pure resolver. */
function sortKeyframes(item: Item): Keyframe[] {
  return [...item.keyframes].sort((left, right) => left.timeMs - right.timeMs)
}

/** Returns only the keyframes that define the item's spatial/visibility timeline. */
function sortPoseKeyframes(item: Item): Keyframe[] {
  return sortKeyframes(item).filter((keyframe) => resolveKeyframeChannel(keyframe) === 'pose')
}

/** Creates one blocking diagnostic. */
function error(code: string, message: string, context?: Readonly<Record<string, unknown>>): BuilderDiagnostic {
  return { level: 'error', code, message, ...(context === undefined ? {} : { context }) }
}

/** Keeps the failure branch explicit and guarantees that no partial scene escapes. */
function failure(diagnostics: readonly BuilderDiagnostic[]): BuildSceneV2Failure {
  return { ok: false, diagnostics }
}
