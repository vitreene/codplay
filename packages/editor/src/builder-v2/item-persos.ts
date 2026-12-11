/** The persos of the build: the scene root, and one element per item with its state and actions. */
import type { AutoCapsuleChildElementArtifact, CapsuleBoundsOutput } from '@codplay/capsule-automation'
import type { Move, PersoDoc } from 'codplay'
import type { EditorScene, Item, OffsetData } from '../app/commands/types'
import { DEFAULT_MEDIA_FIT } from '../app/config/media-defaults'
import { EDITOR_ITEM_CLASS } from '../app/config/item-box'
import { resolveInitialPathRotation } from '../motion-editor/item-rotation/item-rotation'
import type { MotionProjection } from './item-rotation/tangent-reference'
import { resolveInitialClassName, resolveInitialStyle, resolveKeyframeClassName, resolveKeyframePoseStyle, resolveKeyframeStyle, resolveRootClassName, resolveRootStyle, resolveOffsetAsStyle } from './decor-resolution'
import { EDITOR_V2_ROOT_PERSO_ID, EDITOR_V2_STORY_ID, type StyleDefaultCapture, type StyleDefaultRequest, type BuilderDiagnostic } from './types'
import { type ClassNameAction, buildInterpolationActions } from './interpolation-actions'
import { buildAnimationActions } from './animation-actions'
import { SegmentChain } from '../segment-model/segment-chain'
import { resolveInitialPlacementTarget, resolveMoveTarget, resolveTransitionActions } from './capsule-resolution'

/** Attribute that names the item a perso shows: the key the editing bridges read it by. */
export const ITEM_ATTRIBUTE = 'data-item-id'

/** Names the private frame class that maps sibling order to rendered stack order. */
export function stackClassName(stackOrder: number): string {
  return `editor-stack-${stackOrder}`
}

type V2LeafPerso = PersoDoc<'tag'> | PersoDoc<'img'> | PersoDoc<'media'>
export type V2Perso = PersoDoc<'list'> | V2LeafPerso
/** Builds the implicit scene-root list and keeps its authored decor separate from layout CSS. */
export function buildRootPerso(scene: EditorScene, generatedClassName: string): PersoDoc<'list'> {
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

type MediaBroadcast = Readonly<{ type: 'START' | 'STOP' }>
export type ItemActions = Record<string, { style?: Record<string, unknown>; className?: ClassNameAction; move?: Move; broadcast?: MediaBroadcast; composition?: 'add' }>

/** State every item shares, whatever its type: placement, identity, classes and style. */
export type ItemInitial = Readonly<{
  move: Move
  attr: Record<string, string>
  className: string
  style?: Record<string, unknown>
}>

/**
 * Builds the state, actions and triggers of one item from its keyframes and transitions. A capsule
 * is an item like any other (D-B2): its type only adds its grid and its children.
 */
export function buildItemState(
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
  heldOffset?: OffsetData,
): Readonly<{ initial: ItemInitial; actions: ItemActions; eventimes: Array<{ name: string; startAt: number }> }> {
  const poses = SegmentChain.poses(scene, item)
  const keyframes = poses.keyframes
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
    SegmentChain.decorations(scene, item),
    poses,
    preRollMs,
    diagnostics,
    initialClassName,
    styleDefaults,
    styleDefaultRequests,
    projection,
    rotationBaseline,
    heldOffset !== undefined,
  )
  // On the tangent, the path tween writes the heading (`orientToPath` + `rotateOffset`) in the state.
  // An item held by an editing gesture shows the held pose, without its pose segments.
  const style = { ...initialStyle, ...transition.introFrom, ...(heldOffset === undefined ? {} : resolveOffsetAsStyle(heldOffset)) }
  const actions: ItemActions = { ...transition.actions }
  for (const action of interpolation.actions) {
    actions[action.name] = {
      ...(action.style === undefined || Object.keys(action.style).length === 0 ? {} : { style: action.style }),
      ...(action.className === undefined ? {} : { className: action.className }),
      ...(action.move === undefined ? {} : { move: action.move }),
    }
  }
  // The pre-designed animations of its keyframes; an item held by a gesture shows its held pose only.
  const animations = heldOffset === undefined ? buildAnimationActions(scene, item, preRollMs, diagnostics) : []
  for (const animation of animations) {
    actions[animation.name] = { style: animation.style, ...(animation.composition === undefined ? {} : { composition: animation.composition }) }
  }
  const eventimes = [
    ...transition.eventimes,
    ...[...interpolation.actions, ...animations].map((action) => ({ name: action.name, startAt: action.startAt })),
  ]
  return {
    initial: {
      move: { target: resolveMoveTarget(parentPersoId, initialTargetId) },
      attr: { [ITEM_ATTRIBUTE]: `${EDITOR_V2_STORY_ID}:${item.id}` },
      // One element per item: placement classes (shared item class, grid, stacking order) and the
      // authored classes live on the same root. Class actions add and remove tokens, so they keep it.
      className: [EDITOR_ITEM_CLASS, childArtifact.className, stackClassName(stackOrder), initialClassName].filter(Boolean).join(' '),
      ...(Object.keys(style).length > 0 ? { style } : {}),
    },
    actions,
    eventimes,
  }
}

/**
 * Builds the list of one capsule from its item state, like any item (D-B2): its grid class, which
 * places its children, is its only own property.
 */
export function buildCapsuleElement(
  item: Item,
  { className, ...initial }: ItemInitial,
  actions: ItemActions,
  gridClassName: string,
): PersoDoc<'list'> {
  return {
    id: item.id,
    name: item.id,
    type: 'list',
    initial: {
      ...initial,
      tag: 'div',
      className: [gridClassName, className].filter(Boolean).join(' '),
    },
    actions,
  }
}

/**
 * Plays a video between the bounds of its item: it starts at its intro and stops at its outro, as
 * they resolve (a capsule distributes them). The transitions around the bounds never move them, and a
 * hidden item is not built, so it is silent. A shorter video stays on its last image.
 */
export function buildVideoPlayback(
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
export function buildLeafElement(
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
 * Style of the native image or video inside its item: it fills the item inside its border, whatever the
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
