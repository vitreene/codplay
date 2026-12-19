import { CapsuleBounds } from '@codplay/capsule-automation'
import type { BoundInput, BoundTransitionInput, BoundsNodeInput, CapsuleBoundsOutput } from '@codplay/capsule-automation'
import { resolveKeyframeChannel } from '../app/commands/types'
import type { CapsuleDef, EditorScene, Item, Keyframe, Transition } from '../app/commands/types'
import { isSameAuthorTime } from '../app/config/author-time'
import { timingCapsuleType } from '../capsule-editor/capsule-kinds'
import { LAYOUT_STORY_ID } from '../story-model/constants'
import { storyBlocksOf, storyView } from '../story-model/story-view'

/** Root capsule kind when the scene does not author one: a full-surface card. */
export const ROOT_CAPSULE_DEFAULT_KIND = 'card'

/** Root distribution when the scene does not author one: every root child spans the scene. */
export const ROOT_CAPSULE_DEFAULT_DISTRIBUTION: NonNullable<CapsuleDef['distribution']> = { mode: 'stagger', staggerInMs: 0, staggerOutMs: 0 }

/**
 * Resolves every item's entry/exit bounds through Capsule Automation. The timeline preview and the
 * Builder both read this result, so a bound is placed at the same instant everywhere.
 */
export function resolveSceneBounds(scene: EditorScene): CapsuleBoundsOutput {
  const cached = resolvedBoundsByScene.get(scene)
  if (cached !== undefined) return cached
  const resolved = resolveBounds(scene)
  resolvedBoundsByScene.set(scene, resolved)
  return resolved
}

/** Documents are immutable: one resolution per scene object serves every reader of that revision. */
const resolvedBoundsByScene = new WeakMap<EditorScene, CapsuleBoundsOutput>()

/**
 * Reports whether an item's capsule controls its time: neither its intro nor its outro is locked.
 * One locked bound is enough for the author to own it. The implicit root is not such a capsule.
 */
export function isTimedByCapsule(scene: EditorScene, item: Item): boolean {
  if (item.parentId === null) return false
  const node = resolveSceneBounds(scene).nodes.get(item.id)
  return node !== undefined && node.intro.origin !== 'locked' && node.outro.origin !== 'locked'
}

/** Names the implicit (fully inherited) bound of `itemId` placed at `timeMs`, if any. */
export function inheritedBoundAt(scene: EditorScene, itemId: string, timeMs: number): 'intro' | 'outro' | undefined {
  const node = resolveSceneBounds(scene).nodes.get(itemId)
  if (node === undefined) return undefined
  if (node.intro.origin === 'implicit' && isSameAuthorTime(node.intro.timeMs, timeMs)) return 'intro'
  if (node.outro.origin === 'implicit' && isSameAuthorTime(node.outro.timeMs, timeMs)) return 'outro'
  return undefined
}

/**
 * One story of a document with stories, resolved alone: its view, its bounds, the block that holds
 * it and the scene time of its zero (its block's intro). A story that several blocks hold has one
 * instance per block: the first one (`instance` 0) is the one the author edits.
 */
export type StoryResolution = Readonly<{
  storyId: string
  view: EditorScene
  bounds: CapsuleBoundsOutput
  blockId: string | null
  parentStoryId: string | null
  /** The instance of the parent story whose block holds this one; null for the layout and unheld stories. */
  parent: StoryResolution | null
  /** Rank of this instance among those of its story, in tree order. */
  instance: number
  startMs: number
}>

/**
 * Walks the stories of the document from the layout, down the blocks that hold them, and resolves each one from the
 * bounds of its block (its intro is the zero of the story, its outro the end). With `allInstances`, a story held by
 * several blocks is resolved once for each; without, only for the first block. A story no block holds is resolved over
 * the scene duration (so that it can still be edited) unless only instances are wanted.
 */
function walkStories(scene: EditorScene, mode: 'edited' | 'built'): StoryResolution[] {
  const resolutions: StoryResolution[] = []
  const instances = new Map<string, number>()
  const visit = (storyId: string, durationMs: number, blockId: string | null, parent: StoryResolution | null, startMs: number, ancestry: readonly string[]): void => {
    const instance = instances.get(storyId) ?? 0
    instances.set(storyId, instance + 1)
    const view = storyView(scene, storyId, durationMs)
    const bounds = resolveSceneBounds(view)
    const resolution: StoryResolution = { storyId, view, bounds, blockId, parentStoryId: parent?.storyId ?? null, parent, instance, startMs }
    resolutions.push(resolution)
    const lineage = [...ancestry, storyId]
    for (const { block, storyId: attached } of storyBlocksOf(view.items)) {
      // A story never holds one of its ancestors, and is edited in the first block that holds it.
      if (attached === null || lineage.includes(attached)) continue
      if (mode === 'edited' && instances.has(attached)) continue
      const node = bounds.nodes.get(block.id)
      const introMs = node?.intro.timeMs ?? 0
      visit(attached, Math.max(0, (node?.outro.timeMs ?? durationMs) - introMs), block.id, resolution, startMs + introMs, lineage)
    }
  }
  visit(LAYOUT_STORY_ID, scene.meta.durationMs, null, null, 0, [])
  if (mode === 'built') return resolutions
  for (const storyId of Object.keys(scene.stories ?? {})) {
    if (!instances.has(storyId)) visit(storyId, scene.meta.durationMs, null, null, 0, [])
  }
  return resolutions
}

/**
 * The stories the author edits, the layout first: each story once, in the first block that holds it, and the stories
 * no block holds.
 */
export function resolveStoryResolutions(scene: EditorScene): StoryResolution[] {
  return walkStories(scene, 'edited')
}

/** The stories the Builder shows, the layout first: one instance for each block that holds a story. */
export function resolveStoryInstances(scene: EditorScene): StoryResolution[] {
  return walkStories(scene, 'built')
}

/** A document with stories resolves each story on its own, and reads the union (item ids are unique). */
function resolveStoryBounds(scene: EditorScene): CapsuleBoundsOutput {
  const outputs = resolveStoryResolutions(scene).map((resolution) => resolution.bounds)
  return {
    preRollMs: Math.max(...outputs.map((output) => output.preRollMs)),
    root: outputs[0]?.root,
    nodes: new Map(outputs.flatMap((output) => [...output.nodes])),
    capsules: new Map(outputs.flatMap((output) => [...output.capsules])),
    diagnostics: outputs.flatMap((output) => output.diagnostics),
  }
}

/** Maps the scene to Capsule Automation inputs and resolves them. */
function resolveBounds(scene: EditorScene): CapsuleBoundsOutput {
  if (scene.stories !== undefined) return resolveStoryBounds(scene)
  const root = scene.rootCapsule
  return CapsuleBounds.resolve({
    durationMs: scene.meta.durationMs,
    order: scene.meta.capsuleOrder,
    root: {
      kind: timingCapsuleType(root?.kind ?? ROOT_CAPSULE_DEFAULT_KIND),
      distribution: root?.distribution ?? ROOT_CAPSULE_DEFAULT_DISTRIBUTION,
      defaultTransitionIn: root?.defaultTransitionIn,
      defaultTransitionOut: root?.defaultTransitionOut,
      children: boundsNodesOf(scene.items, null),
    },
  })
}

/** Returns one parent group's children in the editor's fractional order (id breaks ties). */
export function childrenOf(items: readonly Item[], parentId: string | null): Item[] {
  return items
    .filter((item) => item.parentId === parentId)
    .sort((left, right) => left.order < right.order ? -1 : left.order > right.order ? 1 : left.id.localeCompare(right.id))
}

/**
 * Rewrites the `timeMs` of every linked bound keyframe with its resolved instant: the projection in
 * milliseconds the Builder and the timeline read. Returns the same scene when nothing moved.
 */
export function syncLinkedBoundTimes(scene: EditorScene): EditorScene {
  if (!scene.items.some((item) => item.keyframes.some((keyframe) => keyframe.autoBound !== undefined))) return scene
  const bounds = resolveSceneBounds(scene)
  let changed = false
  const items = scene.items.map((item) => {
    const node = bounds.nodes.get(item.id)
    if (node === undefined || !item.keyframes.some((keyframe) => keyframe.autoBound !== undefined)) return item
    const keyframes = item.keyframes.map((keyframe) => {
      if (keyframe.autoBound === undefined) return keyframe
      const timeMs = node[keyframe.autoBound].timeMs
      if (timeMs === keyframe.timeMs) return keyframe
      changed = true
      return { ...keyframe, timeMs }
    })
    return { ...item, keyframes: keyframes.sort((left, right) => left.timeMs - right.timeMs) }
  })
  return changed ? { ...scene, items } : scene
}

/**
 * Follows the bounds resolved after one command (B-9, B-15). Writes the linked bounds' instants
 * (`syncLinkedBoundTimes`), then moves the other keyframes of every item whose window the
 * resolution recomputed (entry into a capsule, redistribution): each keeps its relative position in
 * the window, compressed or widened. A keyframe tied to a marker keeps its instant. A window changed
 * by the author moving a locked bound moves nothing else. `before` is the scene before the command.
 */
export function followResolvedBounds(before: EditorScene, after: EditorScene): EditorScene {
  const synced = syncLinkedBoundTimes(after)
  const previous = resolveSceneBounds(before).nodes
  const current = resolveSceneBounds(synced).nodes
  let changed = false
  const items = synced.items.map((item) => {
    const from = previous.get(item.id)
    const to = current.get(item.id)
    if (from === undefined || to === undefined) return item
    const introMoved = !isSameAuthorTime(from.intro.timeMs, to.intro.timeMs)
    const outroMoved = !isSameAuthorTime(from.outro.timeMs, to.outro.timeMs)
    if (!introMoved && !outroMoved) return item
    if ((introMoved && to.intro.origin === 'locked') || (outroMoved && to.outro.origin === 'locked')) return item
    const { intro, outro } = boundKeyframesOf(item)
    const fromSpan = from.outro.timeMs - from.intro.timeMs
    const scale = fromSpan > 0 ? (to.outro.timeMs - to.intro.timeMs) / fromSpan : 1
    const follows = (keyframe: Keyframe) => keyframe.id !== intro?.id && keyframe.id !== outro?.id && keyframe.referenceId === undefined
    if (!item.keyframes.some(follows)) return item
    changed = true
    const keyframes = item.keyframes
      .map((keyframe) => follows(keyframe) ? { ...keyframe, timeMs: to.intro.timeMs + (keyframe.timeMs - from.intro.timeMs) * scale } : keyframe)
      .sort((left, right) => left.timeMs - right.timeMs)
    return { ...item, keyframes }
  })
  return changed ? { ...synced, items } : synced
}

/**
 * Reports whether a keyframe lies inside its item's resolved window, bounds included. A keyframe
 * outside is unavailable (B-9): kept in the document, ignored by the Builder, flagged by the
 * timeline, available again once back inside. Bound keyframes always are.
 */
export function isKeyframeAvailable(scene: EditorScene, item: Item, keyframe: Keyframe): boolean {
  const node = resolveSceneBounds(scene).nodes.get(item.id)
  if (node === undefined) return true
  const { intro, outro } = boundKeyframesOf(item)
  if (keyframe.id === intro?.id || keyframe.id === outro?.id) return true
  return (keyframe.timeMs >= node.intro.timeMs || isSameAuthorTime(keyframe.timeMs, node.intro.timeMs))
    && (keyframe.timeMs <= node.outro.timeMs || isSameAuthorTime(keyframe.timeMs, node.outro.timeMs))
}

/** The scene whose items keep only their available keyframes: what the Builder compiles (B-9). */
export function withAvailableKeyframes(scene: EditorScene): EditorScene {
  const items = scene.items.map((item) => {
    const available = item.keyframes.filter((keyframe) => isKeyframeAvailable(scene, item, keyframe))
    return available.length === item.keyframes.length ? item : { ...item, keyframes: available }
  })
  return items.every((item, index) => item === scene.items[index]) ? scene : { ...scene, items }
}

/**
 * Bound keyframes of one item. The intro is the pose KF marked `autoBound: 'intro'`, else the first
 * pose KF not marked `'outro'`; the outro is the one marked `'outro'`, else the last pose KF not
 * marked `'intro'`, when distinct. A marked KF is a linked bound whatever the order of the `timeMs`
 * (only a projection), any other bound KF a locked one.
 */
export function boundKeyframesOf(item: Item): Readonly<{ intro?: Keyframe; outro?: Keyframe }> {
  const keyframes = item.keyframes
    .filter((keyframe) => resolveKeyframeChannel(keyframe) === 'pose')
    .sort((left, right) => left.timeMs - right.timeMs)
  const intro = keyframes.find((keyframe) => keyframe.autoBound === 'intro')
    ?? keyframes.find((keyframe) => keyframe.autoBound !== 'outro')
  const outro = keyframes.find((keyframe) => keyframe.autoBound === 'outro')
    ?? keyframes.filter((keyframe) => keyframe.autoBound !== 'intro').at(-1)
  return { intro, outro: outro === intro ? undefined : outro }
}

/** Maps one parent group to bound inputs (`boundKeyframesOf`). */
function boundsNodesOf(items: readonly Item[], parentId: string | null): BoundsNodeInput[] {
  return childrenOf(items, parentId).map((item) => {
    const { intro, outro } = boundKeyframesOf(item)
    return {
      id: item.id,
      intro: intro === undefined ? undefined : boundOf(intro, intro.transitionIn),
      outro: outro === undefined ? undefined : boundOf(outro, outro.transitionOut),
      capsule: item.type !== 'capsule' || item.capsule === undefined ? undefined : {
        kind: timingCapsuleType(item.capsule.kind),
        distribution: item.capsule.distribution,
        defaultTransitionIn: item.capsule.defaultTransitionIn,
        defaultTransitionOut: item.capsule.defaultTransitionOut,
        children: boundsNodesOf(items, item.id),
      },
    }
  })
}

/** A linked keyframe leaves its instant to the capsule; any other bound keyframe locks it. */
function boundOf(keyframe: Keyframe, transition: Transition | undefined): BoundInput {
  const explicit = explicitTransition(transition)
  const placement = keyframe.autoBound === undefined ? { timeMs: keyframe.timeMs } : { linked: true as const }
  return explicit === undefined ? placement : { ...placement, transition: explicit }
}

/** Maps a named transition to Capsule Automation's explicit transition; `cut`/`--` last 0 ms. */
function explicitTransition(transition: Transition | undefined): BoundTransitionInput | undefined {
  if (transition?.kind !== 'named') return undefined
  const instantaneous = transition.name === 'cut' || transition.name === '--'
  return { ref: transition.name, durationMs: instantaneous ? 0 : transition.durationMs }
}
