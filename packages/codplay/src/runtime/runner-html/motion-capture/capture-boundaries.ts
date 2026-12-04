import type { RuntimePlayer, SolvedScene } from '../../player'
import { captureHtmlLayoutSnapshot } from '../layout-snapshot'
import type { HtmlOwnTransformSource } from '../../motion/html-pose'
import type { HtmlTransformWarning } from '../node-transform-writer'
import type {
  LayoutSnapshot,
  MotionBoundary,
  ScheduledMotionIntent,
} from '../../motion'
import {
  expandLateDestinationAncestorIntents,
  groupMotionIntents,
  resolveIntermediateKeyTimes,
  resolveMotionEndpointTime,
  toMotionIntent,
} from './capture-intents'
import {
  collectBoundarySelection,
  createMissingSourceCaptureScene,
  createMotionFirstSnapshotKey,
  mergeLayoutSnapshots,
  resolveMissingSourceItemIds,
} from './capture-snapshots'
import type {
  HtmlMotionContainerResolution,
  HtmlMotionContainerSceneInput,
} from '../motion-container'

/**
 * Presents each compiled boundary on one persistent visible host and retains
 * only its captured geometry. The player resolves the same scene at each
 * declared endpoint before the DOM pose is measured; no player, engine,
 * materializer or DOM tree is created by this operation.
 */
export function captureHtmlMotionBoundaries(input: Readonly<{
  player: RuntimePlayer
  root: Element
  nodes: ReadonlyMap<string, unknown>
  intents: readonly ScheduledMotionIntent[]
  includePersistOnly: boolean
  /** Preserves the visible pose when a new occurrence replaces stale plans. */
  firstSnapshots?: ReadonlyMap<string, LayoutSnapshot>
  /** Resolves the effective endpoint of a move replacing an active segment. */
  resolveActiveMotionEndAt?: (itemId: string, startAt: number, requestedEndAt: number) => number | undefined
  resolveMotionContainer?: (input: HtmlMotionContainerSceneInput) => HtmlMotionContainerResolution
  /** Written matrices of perso roots: bounds hold neither layers nor imposed channels. */
  ownTransforms?: HtmlOwnTransformSource
  /** Receives the cases the transform composition leaves open at a captured bound. */
  reportTransformWarning?: (warning: HtmlTransformWarning) => void
}>): readonly MotionBoundary[] {
  const currentScene = input.player.getSolvedScene()
  if (currentScene === undefined || input.intents.length === 0) return []

  const activeMotionEndCache = new Map<string, number | undefined>()
  const resolveActiveMotionEndAt = input.resolveActiveMotionEndAt === undefined
    ? undefined
    : (itemId: string, startAt: number, requestedEndAt: number): number | undefined => {
      const key = `${itemId}:${startAt}:${requestedEndAt}`
      if (activeMotionEndCache.has(key)) return activeMotionEndCache.get(key)
      const resolved = input.resolveActiveMotionEndAt!(itemId, startAt, requestedEndAt)
      activeMotionEndCache.set(key, resolved)
      return resolved
    }

  // A structural move can reach a destination whose ancestor is mounted by a
  // later move before this move's endpoint. Preserve the existing FIRST/LAST
  // contract by preparing that narrow ancestor closure in the same capture;
  // this replaces the old full-schedule preparation removed by occurrence
  // discovery, without reopening a journal-wide scan.
  const captureIntents = expandLateDestinationAncestorIntents({
    player: input.player,
    intents: input.intents,
    includePersistOnly: input.includePersistOnly,
    resolveActiveMotionEndAt,
  })
  const boundaries: MotionBoundary[] = []
  try {
    for (const group of groupMotionIntents(captureIntents, currentScene)) {
      // FIRST is the logical state immediately before the event. For a
      // structural move, the destination may be mounted only after that
      // boundary, so it is deliberately not required to exist here.
      const beforeScene = group.structural
        ? input.player.resolveSceneBeforeBoundary(group.startAt, input.includePersistOnly)
        : input.player.resolveSceneAt(group.startAt, input.includePersistOnly)
      const afterStartScene = group.structural
        ? input.player.resolveSceneAt(group.startAt, input.includePersistOnly)
        : undefined
      const endpointTime = resolveMotionEndpointTime(
        input.player,
        group.storyIds,
        group.startAt,
        group.endAt,
        input.includePersistOnly,
        group.intents,
        resolveActiveMotionEndAt,
      )
      // The logical move is committed at startAt, but its geometric LAST is
      // the transition endpoint. Resolve the left side of that endpoint so a
      // following event scheduled at the exact same time is not imported into
      // the preceding move. The current move is already included because its
      // startAt is earlier than endAt. The same boundary data is then consumed
      // by Play and Seek.
      const afterScene = input.player.resolveSceneBeforeBoundary(endpointTime, input.includePersistOnly)
      const keyTimes = resolveIntermediateKeyTimes(group.intents, group.startAt, endpointTime)
      const keyScenes = keyTimes.map((timeMs) => Object.freeze({
        timeMs,
        scene: input.player.resolveSceneBeforeBoundary(timeMs, input.includePersistOnly),
      }))
      const selection = mergeSelections(
        collectBoundarySelection(beforeScene, afterScene, group.intents, group.storyIds),
        afterStartScene === undefined
          ? []
          : collectBoundarySelection(beforeScene, afterStartScene, group.intents, group.storyIds),
        ...keyScenes.map(({ scene }) => collectBoundarySelection(beforeScene, scene, group.intents, group.storyIds)),
      )
      const motionContainer = input.resolveMotionContainer?.({
        root: input.root,
        scenes: [beforeScene, ...(afterStartScene === undefined ? [] : [afterStartScene]), afterScene],
        itemIds: [...new Set(group.intents.map((intent) => intent.itemId))],
        storyIds: group.storyIds,
      })
      const captureRoot = motionContainer?.element ?? input.root
      const rootKey = motionContainer?.key

      input.player.presentSceneForGeometryCapture(beforeScene)
      const visibleFirst = resolveFirstSnapshot(group, input.firstSnapshots)
      if (visibleFirst === undefined) {
        reportUnflaggedImposedChannels(
          beforeScene,
          afterScene,
          group.intents.map((intent) => intent.itemId),
          group.startAt,
          input.reportTransformWarning,
        )
      }
      let before = visibleFirst
        ?? captureHtmlLayoutSnapshot(captureRoot, input.nodes, beforeScene, selection, rootKey, input.ownTransforms)
      const afterStart = afterStartScene === undefined
        ? undefined
        : captureStartLayout(afterStartScene, selection, captureRoot, rootKey)
      const keyframes: LayoutSnapshot[] = []
      for (const { scene } of keyScenes) {
        input.player.presentSceneForGeometryCapture(scene)
        keyframes.push(captureHtmlLayoutSnapshot(captureRoot, input.nodes, scene, selection, rootKey, input.ownTransforms))
      }
      input.player.presentSceneForGeometryCapture(afterScene)
      const missingSourceItemIds = group.structural
        ? resolveMissingSourceItemIds(beforeScene, afterScene, group.intents)
        : []
      if (missingSourceItemIds.length > 0) {
        const sourceScene = createMissingSourceCaptureScene(beforeScene, afterScene, missingSourceItemIds)
        if (sourceScene !== undefined) {
          // This is a capture-only composition: it uses FIRST item state with
          // LAST-mounted ancestors on the same persistent author nodes. It
          // creates no analysis DOM and is restored before LAST is captured.
          input.player.presentSceneForGeometryCapture(sourceScene)
          const source = captureHtmlLayoutSnapshot(captureRoot, input.nodes, sourceScene, selection, rootKey, input.ownTransforms)
          before = mergeLayoutSnapshots(before, source, missingSourceItemIds)
          input.player.presentSceneForGeometryCapture(afterScene)
        }
      }
      const after = captureHtmlLayoutSnapshot(captureRoot, input.nodes, afterScene, selection, rootKey, input.ownTransforms)
      const intents = group.intents.map(toMotionIntent)
      boundaries.push(Object.freeze({
        id: `boundary:${group.startAt}:${group.endAt}:${intents.map((intent) => intent.id).join(',')}`,
        timeMs: group.startAt,
        storyIds: group.storyIds,
        before,
        ...(afterStart === undefined ? {} : { afterStart }),
        after,
        ...(keyframes.length === 0 ? {} : { keyframes: Object.freeze(keyframes) }),
        intents: Object.freeze(intents),
      }))
    }
  } finally {
    // The normal player presentation remains the authority for media/module
    // side effects. This final geometry-only restore prevents the capture pass
    // from leaving a historical boundary visible to the author.
    input.player.presentSceneForGeometryCapture(currentScene)
  }
  return Object.freeze(boundaries)

  /** Captures the post-boundary structural layout before endpoint-only events. */
  function captureStartLayout(
    scene: SolvedScene,
    selection: ReadonlySet<string>,
    root: Element,
    rootKey: string | undefined,
  ): LayoutSnapshot {
    input.player.presentSceneForGeometryCapture(scene)
    return captureHtmlLayoutSnapshot(root, input.nodes, scene, selection, rootKey, input.ownTransforms)
  }
}

/** Imposable transform channels and their neutral value. */
const NEUTRAL_TRANSFORM_CHANNELS: Readonly<Record<string, number>> = { rotate: 0, scale: 1, scaleX: 1, scaleY: 1 }

/**
 * Reports the imposed transform channels that the FIRST bound of a segment does not flag while its LAST
 * bound does (plan `transform-layer-composition-plan.md`, « Cas non tranchés »): FIRST of a structural
 * `move` or live FIRST, resolved before the segment start, or an action simultaneous to the segment that
 * starts after it. At `firstScene` the action is not active yet and the state holds a non-neutral value
 * that the bound keeps; the imposed channel then applies over it during the segment: a jump when the
 * action starts. Behaviour unchanged.
 */
export function reportUnflaggedImposedChannels(
  firstScene: SolvedScene,
  lastScene: SolvedScene,
  itemIds: readonly string[],
  startAt: number,
  report: ((warning: HtmlTransformWarning) => void) | undefined,
): void {
  if (report === undefined) return
  for (const itemId of new Set(itemIds)) {
    const flagged = new Set<string>(firstScene.persos[itemId]?.transform?.imposed ?? [])
    const style = firstScene.persos[itemId]?.state.style
    const values = typeof style === 'object' && style !== null ? style as Readonly<Record<string, unknown>> : {}
    const channels = (lastScene.persos[itemId]?.transform?.imposed ?? []).filter((channel) => (
      !flagged.has(channel) && isNonNeutralTransformValue(channel, values[channel])
    ))
    if (channels.length === 0) continue
    report({
      code: 'RUNTIME_MOVE_FIRST_IMPOSED_CHANNEL',
      message: `${channels.join(', ')} imposed by an action simultaneous to the move segment starting at ${startAt} ms`
        + ' holds a non-neutral state value at a FIRST bound that does not flag it: the bound keeps that value and'
        + ' the imposed channel applies over it during the segment.',
      persoKey: itemId,
      context: { channels, startAt },
    })
  }
}

/** Reports whether one state value of an imposable transform channel differs from its neutral value. */
function isNonNeutralTransformValue(channel: string, value: unknown): boolean {
  const neutral = NEUTRAL_TRANSFORM_CHANNELS[channel]
  if (neutral === undefined || value === undefined || value === null) return false
  const number = typeof value === 'number' ? value : Number.parseFloat(String(value))
  return Number.isFinite(number) && number !== neutral
}

/** Resolves the optional current-presentation snapshot for one motion group. */
function resolveFirstSnapshot(
  group: Readonly<{ intents: readonly ScheduledMotionIntent[] }>,
  firstSnapshots: ReadonlyMap<string, LayoutSnapshot> | undefined,
): LayoutSnapshot | undefined {
  if (firstSnapshots === undefined) return undefined
  for (const intent of group.intents) {
    const snapshot = firstSnapshots.get(createMotionFirstSnapshotKey(intent.itemId, intent.startAt))
    if (snapshot !== undefined) return snapshot
  }
  return undefined
}

/** Unions the selected branches required by two boundary layout states. */
function mergeSelections(
  ...selections: readonly (ReadonlySet<string> | readonly string[])[]
): ReadonlySet<string> {
  const merged = new Set<string>()
  for (const selection of selections) for (const itemId of selection) merged.add(itemId)
  return merged
}

/** Completes one live boundary from the visible FIRST and LAST layouts. */
export function captureHtmlLiveMotionBoundary(input: Readonly<{
  player: RuntimePlayer
  root: Element
  nodes: ReadonlyMap<string, unknown>
  first: LayoutSnapshot
  intents: readonly ScheduledMotionIntent[]
  resolveMotionContainer?: (input: HtmlMotionContainerSceneInput) => HtmlMotionContainerResolution
  /** Written matrices of perso roots: bounds hold neither layers nor imposed channels. */
  ownTransforms?: HtmlOwnTransformSource
}>): readonly MotionBoundary[] {
  const afterScene = input.player.getSolvedScene()
  if (afterScene === undefined || input.intents.length === 0) return []
  const boundaries: MotionBoundary[] = []
  for (const group of groupMotionIntents(input.intents, afterScene)) {
    const beforeScene = input.player.resolveSceneBeforeBoundary(group.startAt, false)
    const motionContainer = input.resolveMotionContainer?.({
      root: input.root,
      scenes: [beforeScene, afterScene],
      itemIds: [...new Set(group.intents.map((intent) => intent.itemId))],
      storyIds: group.storyIds,
    })
    const captureRoot = motionContainer?.element ?? input.root
    const rootKey = motionContainer?.key ?? input.first.rootKey
    const selection = collectBoundarySelection(
      beforeScene,
      afterScene,
      group.intents,
      group.storyIds,
    )
    const after = captureHtmlLayoutSnapshot(captureRoot, input.nodes, afterScene, selection, rootKey, input.ownTransforms)
    const intents = group.intents.map(toMotionIntent)
    boundaries.push(Object.freeze({
      id: `boundary:live:${group.startAt}:${group.endAt}:${intents.map((intent) => intent.id).join(',')}`,
      timeMs: group.startAt,
      storyIds: group.storyIds,
      before: input.first,
      after,
      intents: Object.freeze(intents),
    }))
  }
  return Object.freeze(boundaries)
}
