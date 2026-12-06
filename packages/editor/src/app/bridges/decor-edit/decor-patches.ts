import type { CodPlaySnapshot } from 'codplay'
import type { DecorPatch, OffsetPatch } from '../../../decor-editor/types'
import { modificationsFromDecorPatch, modificationsToDecorPatch } from '../../../decor-editor/modified-properties'
import { resolveKeyframeChannel } from '../../commands/types'
import type { Content, Decor, EditorScene, Item } from '../../commands/types'
import { mergePatch } from '../../../decor-editor/merge'
import { OFFSET_STYLE_PROPERTIES } from '../../../decor-editor/units'
import { hasExplicitPlacementGeometry } from '../../commands/offset-placement'
import { DEFAULT_MEDIA_FIT } from '../../config/media-defaults'
import { isPlacementClass } from '../../config/item-box'
import { definedDecorationProperties, resolveDecorationRunningStyle, resolveDecorLayers, resolvePoseStyleAtTime } from '../../../builder-v2/decor-resolution'
import { resolveInitialPathRotation } from '../../../motion-editor/item-rotation/item-rotation'
import { formatLogicalValue, readLogicalLength, readLogicalNumber, readRotationOrigin, snapshotItemState, snapshotItemStyle } from '../presentation-reading'
import { resolveDecorationKeyframeAlignment, type Target } from './decor-target'
import { capsulePlacesItem, placementReferenceAt } from '../../../capsule-editor/capsule-placement'
import { definedPoseProperties, SegmentChain } from '../../../segment-model/segment-chain'

/** Decor patches read by the palette and the Selection Frame: authored cascade, presented snapshot and keyframe insertion. */

/**
 * Reports whether a pose keyframe is placed by its capsule rather than by direct geometry: always
 * for a child of a capsule whose grid defines implicit zones, else when it references a zone
 * without explicit x/y/width/height (a zone of the fine root grid).
 */
export function placedByCapsuleAtPoseKeyframe(scene: EditorScene, item: Item, keyframeId: string): boolean {
  if (capsulePlacesItem(scene, item)) return true
  const content = item.contentId === null ? undefined : scene.contents[item.contentId]
  const patch = resolveEffectivePosePatch(scene, item, keyframeId, content)
  return !hasExplicitPlacementGeometry(patch.offset) && placementReferenceAt(scene, item, keyframeId).kind === 'zone'
}

/** Identifies a pose time whose placement is owned by the item's capsule (`placedByCapsuleAtPoseKeyframe`). */
export function itemPlacedByCapsule(scene: EditorScene, item: Item, timelineMs: number, keyframeId?: string | null): boolean {
  if (capsulePlacesItem(scene, item)) return true
  const selectedKeyframe = keyframeId === undefined || keyframeId === null
    ? undefined
    : item.keyframes.find((keyframe) => keyframe.id === keyframeId && resolveKeyframeChannel(keyframe) === 'pose')
  if (selectedKeyframe !== undefined) return placedByCapsuleAtPoseKeyframe(scene, item, selectedKeyframe.id)
  const keyframe = SegmentChain.poseKeyframes(item).filter((candidate) => candidate.timeMs <= timelineMs).at(-1)
  if (keyframe !== undefined) return placedByCapsuleAtPoseKeyframe(scene, item, keyframe.id)
  const content = item.contentId === null ? undefined : scene.contents[item.contentId]
  const initialDecor = scene.decors[item.initialDecorId]
  const initialPatch = resolveCurrentPatch(initialDecor ?? { id: item.initialDecorId }, content)
  return !hasExplicitPlacementGeometry(initialPatch.offset) && placementReferenceAt(scene, item, null).kind === 'zone'
}

/**
 * Décor temporaire — lecture depuis le snapshot logique V2 présenté, jamais depuis `scene.decors`
 * ou le DOM. Les propriétés absentes du snapshot sont complétées par la cascade documentaire
 * précédente ; aucune valeur physique n'est réinterprétée comme une valeur logique. Le parcours
 * est ouvert : chaque propriété effectivement fournie par le snapshot est transportée, y compris
 * une future propriété que la palette actuelle ne connaît pas encore.
 */
export function resolveTemporaryPatch(snapshot: CodPlaySnapshot | null, itemId: string): DecorPatch {
  const state = snapshotItemState(snapshot, itemId)
  if (!state) return {}
  const patch: DecorPatch = {}
  const stateRecord = state as Record<string, unknown>
  const styleState = stateRecord.style
  if (styleState && typeof styleState === 'object' && !Array.isArray(styleState)) {
    const style: Record<string, string> = {}
    for (const [property, raw] of Object.entries(styleState as Record<string, unknown>)) {
      if (OFFSET_STYLE_PROPERTIES.has(property)) continue
      style[property] = formatLogicalValue(raw)
    }
    if (Object.keys(style).length > 0) patch.style = style
  }
  // Future runtime modules may expose resolved Decor groups directly beside `style`. Keep them
  // intact; only the known style pose aliases are translated to the editor's structured offset.
  for (const [property, value] of Object.entries(stateRecord)) {
    if (property === 'style') continue
    // The item's root carries its placement classes beside the authored ones: only the latter are Decor.
    if (property === 'className' && typeof value === 'string') {
      const authored = value.split(/\s+/).filter((token) => token !== '' && !isPlacementClass(token)).join(' ')
      if (authored !== '') patch.className = authored
      continue
    }
    patch[property] = value
  }
  return patch
}

/**
 * Pose temporaire des champs structurés présents dans le snapshot V2. Un champ absent est complété
 * par `base`, jamais par un défaut arbitraire qui écraserait silencieusement l'héritage.
 */
export function resolveTemporaryOffset(
  snapshot: CodPlaySnapshot | null,
  itemId: string,
  base: DecorPatch,
): DecorPatch {
  const persoState = snapshotItemState(snapshot, itemId)?.style
  if (!persoState || typeof persoState !== 'object') return {}
  const style = snapshotItemStyle(snapshot, itemId)
  const x = readLogicalLength(style.x) ?? base.offset?.translate?.x
  const y = readLogicalLength(style.y) ?? base.offset?.translate?.y
  const width = readLogicalLength(style.width) ?? base.offset?.width
  const height = readLogicalLength(style.height) ?? base.offset?.height
  const rotate = readLogicalNumber(style.rotate) ?? base.offset?.rotate
  const scaleX = readLogicalNumber(style.scaleX) ?? base.offset?.scale?.x
  const scaleY = readLogicalNumber(style.scaleY) ?? base.offset?.scale?.y
  const rotationOrigin = readRotationOrigin(style['transform-origin']) ?? base.offset?.rotationOrigin

  const offset: OffsetPatch = {}
  if (x !== undefined || y !== undefined) offset.translate = { x: x ?? 0, y: y ?? 0 }
  if (width !== undefined) offset.width = width
  if (height !== undefined) offset.height = height
  if (rotate !== undefined) offset.rotate = rotate
  if (scaleX !== undefined || scaleY !== undefined) offset.scale = { x: scaleX ?? 1, y: scaleY ?? 1 }
  if (rotationOrigin !== undefined) offset.rotationOrigin = rotationOrigin
  return Object.keys(offset).length > 0 ? { offset } : {}
}

/**
 * `decor.zoneId` → `patch.zoneId` conserve l'identité stable de la zone dans tout le circuit.
 * `content.text`/`.textAutoSize` sont inclus ici (pas seulement le décor) : le panneau
 * « Contenu »/« Auto » de la palette doit refléter la valeur RÉELLEMENT posée à l'attache,
 * pas repartir vide alors que l'item porte déjà du texte.
 */
export function resolveCurrentPatch(decor: Decor, content: Content | undefined): DecorPatch {
  const patch: DecorPatch = {}
  if (decor.style !== undefined) patch.style = decor.style
  // Le modèle document accepte une chaîne ou un tableau ; le modèle décor accepte aussi
  // add/remove. Une valeur issue du document est déjà une valeur complète et reste donc une chaîne.
  if (decor.classes !== undefined) patch.classes = decor.classes as unknown as DecorPatch['classes']
  // Le document et le décor portent la même structure d'offset pour cette frontière.
  if (decor.offset !== undefined) patch.offset = decor.offset as unknown as OffsetPatch
  if (decor.custom !== undefined) patch.custom = decor.custom
  if (decor.zoneId !== undefined) patch.zoneId = decor.zoneId
  if (decor.path !== undefined) patch.path = decor.path
  if (content?.text !== undefined) patch.text = content.text
  if (content?.textAutoSize !== undefined) patch.textAutoSize = content.textAutoSize
  // An image or a video always has a framing: the palette shows the default one until it is chosen.
  if (content?.type === 'image' || content?.type === 'video') patch.mediaFit = content.mediaFit ?? DEFAULT_MEDIA_FIT

  // Keep future Decor modules at the bridge boundary. Known document-only fields are converted
  // above; every other own property is copied without a palette whitelist.
  const knownProperties = new Set(['id', 'style', 'classes', 'offset', 'custom', 'zoneId', 'path', 'orientToPath'])
  const patchRecord = patch as Record<string, unknown>
  for (const [property, value] of Object.entries(decor as unknown as Record<string, unknown>)) {
    if (!knownProperties.has(property)) patchRecord[property] = value
  }
  return patch
}

/** Reads the segment-local path from a keyframe's own decor without inheriting a previous segment. */
export function resolveMotionPath(scene: EditorScene, item: Item, keyframeId: string): string | undefined {
  const keyframe = item.keyframes.find((candidate) => candidate.id === keyframeId)
  return keyframe === undefined || resolveKeyframeChannel(keyframe) !== 'pose' ? undefined : scene.decors[keyframe.decorId]?.path
}

/**
 * Décor effectif d'un keyframe, tel que la palette et le cadre l'éditent — recalculé à chaque
 * lecture, jamais mémorisé (`specs/decor-style-interpolation-spec.md`). Les couches viennent de la
 * cascade unique du Builder (`resolveDecorLayers`) : l'habillage traverse toutes les couches, la
 * pose seulement les KF de pose. Les deux groupes de champs sont disjoints, d'où leur fusion finale.
 */
export function resolveEffectiveKeyframePatch(
  scene: EditorScene,
  item: Item,
  keyframeId: string,
  content: Content | undefined,
): DecorPatch {
  const keyframe = item.keyframes.find((candidate) => candidate.id === keyframeId)
  const initial = scene.decors[item.initialDecorId] ?? { id: item.initialDecorId }
  if (!keyframe) return resolveCurrentPatch(initial, content)
  const cascade = resolveDecorLayers(scene, item, keyframe, 'decoration')
    .map((decor) => withoutPosePatch(resolveCurrentPatch(decor ?? { id: '' }, content)))
    .reduce((acc, patch) => mergePatch(acc, patch), {} as DecorPatch)
  // A style property the keyframe does not define shows the value running at its time.
  const defined = definedDecorationProperties(scene.decors[keyframe.decorId])
  const running = Object.entries(resolveDecorationRunningStyle(scene, item, keyframe.timeMs))
    .filter(([property]) => !defined.has(property) && cascade.style?.[property] !== undefined)
  const decoration = running.length === 0
    ? cascade
    : mergePatch(cascade, { style: Object.fromEntries(running.map(([property, value]) => [property, formatLogicalValue(value)])) })
  // A loop and an animation belong to their keyframe: they never cascade.
  const { loop: _loop, animation: _animation, ...effective } = mergePatch(decoration, resolveEffectivePosePatch(scene, item, keyframeId, content))
  const own = scene.decors[keyframe.decorId]
  return {
    ...effective,
    ...(own?.loop === undefined ? {} : { loop: own.loop }),
    ...(own?.animation === undefined ? {} : { animation: own.animation }),
  }
}

/**
 * Resolves only the pose payload at a keyframe, excluding decoration-only timeline points: what the
 * keyframe defines, and for every other pose property the value running at its time on that
 * property's segment (decision of `plan/2026-12-02-modele-de-segments-plan.md`, step 2).
 */
export function resolveEffectivePosePatch(
  scene: EditorScene,
  item: Item,
  keyframeId: string,
  content?: Content,
): DecorPatch {
  const keyframe = item.keyframes.find((candidate) => candidate.id === keyframeId)
  const initial = scene.decors[item.initialDecorId] ?? { id: item.initialDecorId }
  if (keyframe === undefined) return withoutNonPosePatch(resolveCurrentPatch(initial, content))
  const cascade = resolveDecorLayers(scene, item, keyframe, 'pose')
    .map((decor) => withoutNonPosePatch(resolveCurrentPatch(decor ?? { id: '' }, content)))
    .reduce((acc, patch) => mergePatch(acc, patch), {} as DecorPatch)
  const defined = definedPoseProperties(scene.decors[keyframe.decorId])
  const running = Object.entries(resolvePoseStyleAtTime(scene, item, keyframe.timeMs))
    .filter(([property]) => !defined.has(property))
  const withRunning = running.length === 0 ? cascade : mergePatch(cascade, { offset: runningOffset(Object.fromEntries(running)) })
  // Turns and the tangent join belong to their keyframe's segments: they never cascade (L-11).
  const { turns: _turns, tangentJoin: _tangentJoin, ...offset } = withRunning.offset ?? {}
  const own = scene.decors[keyframe.decorId]?.offset
  const patch = withRunning.offset === undefined ? withRunning : {
    ...withRunning,
    offset: {
      ...offset,
      ...(own?.turns === undefined ? {} : { turns: own.turns }),
      ...(own?.tangentJoin === undefined ? {} : { tangentJoin: own.tangentJoin }),
    },
  }
  return item.rotationMode === 'tangent'
    ? mergePatch(patch, { offset: { rotate: resolveInitialPathRotation(scene, item) } })
    : patch
}

/** The offset fields of running pose style values; the position and the scale need both of their axes. */
function runningOffset(style: Readonly<Record<string, unknown>>): OffsetPatch {
  const number = (property: string) => typeof style[property] === 'number' ? style[property] as number : undefined
  const [x, y, width, height, rotate, scaleX, scaleY] = ['x', 'y', 'width', 'height', 'rotate', 'scaleX', 'scaleY'].map(number)
  const rotationOrigin = readRotationOrigin(style['transform-origin'])
  return {
    ...(x === undefined || y === undefined ? {} : { translate: { x, y } }),
    ...(width === undefined ? {} : { width }),
    ...(height === undefined ? {} : { height }),
    ...(rotate === undefined ? {} : { rotate }),
    ...(scaleX === undefined || scaleY === undefined ? {} : { scale: { x: scaleX, y: scaleY } }),
    ...(rotationOrigin === undefined ? {} : { rotationOrigin }),
  }
}

/** Removes the structured pose group from a full decoration patch. */
export function withoutPosePatch(patch: DecorPatch): DecorPatch {
  const result = { ...patch }
  delete result.offset
  delete result.zoneId
  return result
}

/** Keeps explicit geometry and zone assignment in the keyframe's spatial pose cascade. */
export function withoutNonPosePatch(patch: DecorPatch): DecorPatch {
  return {
    ...(patch.offset === undefined ? {} : { offset: patch.offset }),
    ...(patch.zoneId === undefined ? {} : { zoneId: patch.zoneId }),
  }
}

/**
 * Décor à consigner pour un NOUVEAU keyframe inséré à `timelineMs` sur `item` — `null` si rien à
 * consigner (pas entre deux keyframes réels, ou état résolu identique à la cascade : le keyframe
 * peut alors partager le décor adjacent). Non-null lorsque l'état affiché diverge de la cascade.
 *
 * Le snapshot présente l'état courant mais ne devient jamais une écriture documentaire implicite :
 * seul le candidat sparse issu de la map des propriétés modifiées est persisté ; une valeur
 * interpolée non touchée reste absente du nouveau décor et continue à cascader.
 */
export function resolveKeyframeInsertionPatch(
  scene: EditorScene,
  item: Item,
  timelineMs: number,
  content: Content | undefined,
  /** Candidat accepté par la preview — `snapshot.get()` l'exclut, il n'est donc lu qu'ici. */
  livePatch?: DecorPatch,
): DecorPatch | null {
  const alignment = resolveDecorationKeyframeAlignment(item, timelineMs)
  if (alignment.kind !== 'between') return null
  const base = resolveEffectiveKeyframePatch(scene, item, alignment.prevKeyframeId, content)
  if (livePatch === undefined) return null
  const modifications = modificationsFromDecorPatch(base, livePatch)
  return modifications.size > 0 ? modificationsToDecorPatch(modifications) : null
}

/** Resolves only the persisted author cascade, excluding live snapshot geometry and preview CSS. */
export function resolveDocumentDecorBase(scene: EditorScene, target: Target, timeMs: number): DecorPatch {
  const item = scene.items.find((candidate) => candidate.id === target.itemId)
  if (item === undefined) return {}
  const content = target.contentId === null ? undefined : scene.contents[target.contentId]
  const keyframe = target.keyframeId === null
    ? undefined
    : item.keyframes.find((candidate) => candidate.id === target.keyframeId)
  if (keyframe !== undefined) return resolveEffectiveKeyframePatch(scene, item, keyframe.id, content)
  if (!target.isTemporary && target.keyframeId === null) {
    return resolveCurrentPatch(scene.decors[target.writeDecorId!] ?? { id: target.writeDecorId! }, content)
  }
  // Temporary targets: between two KFs, or on an inherited bound (after the last KF for an outro,
  // before the first one for an intro). The base is the cascade the item shows there; a loop of the
  // keyframe it comes from is not its own, nor its animation.
  const alignment = resolveDecorationKeyframeAlignment(item, timeMs)
  const { loop: _loop, animation: _animation, ...base } = alignment.kind === 'between'
    ? resolveEffectiveKeyframePatch(scene, item, alignment.prevKeyframeId, content)
    : alignment.kind === 'after-last'
      ? resolveEffectiveKeyframePatch(scene, item, alignment.keyframeId, content)
      : resolveCurrentPatch(scene.decors[item.initialDecorId] ?? { id: item.initialDecorId }, content)
  return base
}
