/**
 * Capsule levels of the build: grid and timing through Capsule Automation, the structural targets
 * of zones and cells, the placement target of each pose, and the transitions of the bounds.
 */
import { DEFAULT_AUTO_CAPSULE_CONFIG, AutoCapsule, EVENT_ACTION, resolveAutoCapsuleDefaults } from '@codplay/capsule-automation'
import type {
  AutoCapsuleChildElementArtifact,
  AutoCapsuleChildInput,
  AutoCapsuleChildPlacementInput,
  AutoCapsuleEventInput,
  CapsuleBoundsOutput,
  ResolvedNodeBounds,
} from '@codplay/capsule-automation'
import type { PersoDoc } from 'codplay'
import { childrenOf } from '../scene-bounds/scene-bounds'
import type { CapsuleDef, CapsuleKind, EditorScene, Item, Keyframe, Zone } from '../app/commands/types'
import { layoutCapsuleType, timingCapsuleType } from '../capsule-editor/capsule-kinds'
import { effectiveCapsuleGrid } from '../capsule-editor/capsule-grid'
import { automaticCell, clampCellToCapsuleGrid, placementReferenceAt } from '../capsule-editor/capsule-placement'
import { hasExplicitPlacementGeometry } from '../app/commands/offset-placement'
import { resolveInitialOffset, resolveKeyframeOffset } from './decor-resolution'
import type { BuilderDiagnostic } from './types'
import { error } from './diagnostics'

export type CapsuleResolution = Readonly<{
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
export function placementTargetsForCapsule(scene: EditorScene, capsuleId: string | null): PlacementTarget[] {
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
export function targetPlacementsOf(targets: readonly PlacementTarget[]): ReadonlyMap<string, AutoCapsuleChildPlacementInput> {
  return new Map(targets.map((target) => [target.id, target.placement]))
}

/** Gives each editor zone a stable V2 structural target without adding it to the authored item tree. */
export function zoneTargetPersoId(zoneId: string): string {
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
export function resolveInitialPlacementTarget(scene: EditorScene, item: Item, firstPoseKeyframe: Keyframe | undefined): string | null {
  if (firstPoseKeyframe !== undefined) return resolvePlacementTargetAtPoseKeyframe(scene, item, firstPoseKeyframe)
  return hasExplicitPlacementGeometry(resolveInitialOffset(scene, item)) ? null : placementTargetId(scene, item, null)
}

/** Lets explicit x/y/width/height geometry own placement while retaining the zone reference. */
export function resolvePlacementTargetAtPoseKeyframe(scene: EditorScene, item: Item, keyframe: Keyframe): string | null {
  if (hasExplicitPlacementGeometry(resolveKeyframeOffset(scene, item, keyframe))) return null
  return placementTargetId(scene, item, keyframe.id)
}

/** Keeps an item in its capsule unless its decor assigns it to a declared or implicit zone. */
export function resolveMoveTarget(parentPersoId: string, targetId: string | null): string {
  return targetId ?? parentPersoId
}

/** Class of the structural targets of cells and zones. */
const PLACEMENT_TARGET_CLASS = 'editor-placement-target'

/**
 * The items of one target share its whole area and overlap, instead of following one another. The
 * doubled class wins over the one placing an item in the grid of its capsule, which still applies
 * to it inside the target.
 */
export const PLACEMENT_TARGET_STYLE_SHEET = [
  `.${PLACEMENT_TARGET_CLASS}{display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr)}`,
  `.${PLACEMENT_TARGET_CLASS}.${PLACEMENT_TARGET_CLASS}>*{grid-area:1/1}`,
].join('\n')

/** Builds one invisible structural target whose grid area is owned by Capsule Automation. */
export function buildPlacementTargetPerso(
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
export function resolveCapsule(
  items: Item[],
  capsuleType: CapsuleKind,
  bounds: CapsuleBoundsOutput,
  diagnostics: BuilderDiagnostic[],
  options?: Readonly<{
    sceneRoot?: boolean
    /** Runtime time of the zero of the level: the lead-in, and the scene time of a story's zero. Default: the pre-roll of `bounds`. */
    leadMs?: number
    grid?: CapsuleDef['grid']
    transitionDefaults?: ReturnType<typeof resolveAutoCapsuleDefaults>
    targetPlacements?: ReadonlyMap<string, AutoCapsuleChildPlacementInput>
  }>,
): CapsuleResolution | undefined {
  try {
    const transitionDefaults = options?.transitionDefaults ?? resolveAutoCapsuleDefaults(timingCapsuleType(capsuleType))
    // A row or a column is laid out as a one-line grid of the author's cells (`capsule-kinds.ts`).
    const grid = effectiveCapsuleGrid(capsuleType, options?.grid)
    const leadMs = options?.leadMs ?? bounds.preRollMs
    const children: AutoCapsuleChildInput[] = items.map((item, index) => {
      const node = bounds.nodes.get(item.id)
      if (node === undefined) throw new Error(`No bounds were resolved for item '${item.id}'.`)
      return {
        id: item.id,
        order: index,
        // Render range: entry and exit transitions play outside the bounds; a fused exit leaves
        // with its capsule.
        timeRange: {
          startMs: node.presence.startMs + leadMs,
          endMs: node.presence.endMs - node.outro.transition.durationMs + leadMs,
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
export function resolveTransitionActions(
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

/** Resolves what a capsule adds to its item: its grid and the placement of its children. */
export function resolveItemCapsule(
  scene: EditorScene,
  item: Item,
  bounds: CapsuleBoundsOutput,
  diagnostics: BuilderDiagnostic[],
  leadMs?: number,
): CapsuleResolution | undefined {
  if (item.capsule === undefined) return undefined
  return resolveCapsule(childrenOf(scene.items, item.id), item.capsule.kind, bounds, diagnostics, {
    leadMs,
    grid: item.capsule.grid,
    targetPlacements: targetPlacementsOf(placementTargetsForCapsule(scene, item.id)),
    transitionDefaults: resolveAutoCapsuleDefaults(timingCapsuleType(item.capsule.kind), {
      introTransitionRef: item.capsule.defaultTransitionIn,
      outroTransitionRef: item.capsule.defaultTransitionOut,
    }),
  })
}
