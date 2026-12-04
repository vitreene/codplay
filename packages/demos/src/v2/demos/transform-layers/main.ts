import { prepareSvgPath, type Path } from 'ace'
import type { CompiledRecord, PersoDoc, SceneDoc, StoryDoc } from 'codplay'
import type { PlannedStrapHelpers, PlannedStrapOccurrence, StrapFunction, StrapStep } from 'codplay/runtime/player'
import type { V2DemoEventInjection } from '../../layout/types'

/**
 * Transform layers demo (plan `transform-layer-composition-plan.md`, action 9): validation fixture of
 * the runtime, independent of the other demos.
 *
 * - Item A goes round a circuit between the source and target outlets, reparented: the overlay
 *   presenter writes it.
 * - Item B goes round a circle inside its own frame, without changing parent: the local presenter
 *   hands its carrier to the item's transform writer.
 * - Both moves orient the item on the tangent of its trajectory (`orientToPath`).
 * - Item C stays in place: the reference the jumps of A and B are compared with.
 * - All three pulse continuously (`composition: 'add'` on `scale`), and jump on a click: « saut » adds a
 *   vertical jump in the parent axes, « saut orienté » the same jump in the axes of the trajectory
 *   (`orientToPath`), perpendicular to it; without trajectory (C) both jumps are the same.
 */

const SCENE_ID = 'transform-layers'
/** The single story of the demo: it owns the stage, both items and the jump buttons. */
export const TRANSFORM_LAYERS_STORY_ID = 'main'

/** Events of the demo. */
export const TRANSFORM_LAYERS_START_EVENT = 'transform-layers:start'
export const TRANSFORM_LAYERS_PULSE_EVENT = 'transform-layers:pulse'
export const TRANSFORM_LAYERS_JUMP_EVENT = 'transform-layers:jump'
export const TRANSFORM_LAYERS_ORIENTED_JUMP_EVENT = 'transform-layers:jump:oriented'
export const TRANSFORM_LAYERS_A_MOVE_EVENT = 'transform-layers:a:move'
export const TRANSFORM_LAYERS_B_MOVE_EVENT = 'transform-layers:b:move'
const START_STRAP = 'transform-layers:start'

/** Named mounting targets declared by the stage markup. */
const SOURCE_CONTAINER = 'transform-layers:source'
const TARGET_CONTAINER = 'transform-layers:target'
const LANE_CONTAINER = 'transform-layers:lane'
const REFERENCE_CONTAINER = 'transform-layers:reference'
const BUTTONS_TARGET = 'transform-layers:buttons'

/** Ids of the in-scene jump buttons. */
export const TRANSFORM_LAYERS_JUMP_BUTTON_ID = 'transform-layers-jump'
export const TRANSFORM_LAYERS_ORIENTED_JUMP_BUTTON_ID = 'transform-layers-oriented-jump'

/** Duration of one leg of A and B (half a turn), long enough to click a jump during a move. */
const LAYER_MOVE_DURATION_MS = 6_000
/** Number of legs planned at the start of the demo. */
const LAYER_MOVE_COUNT = 10
/** Rest before the first leg: the pulse is first seen alone, on items at rest. */
export const TRANSFORM_LAYERS_FIRST_LEG_MS = 1_000
/** A slows down into each outlet; B turns at constant speed. */
const A_MOVE_EASE = 'inOutCubic'
const B_MOVE_EASE = 'linear'

/** One pulse: scale 1 → 1.12 → 1, eased out and back so that the layer ends at identity. */
const PULSE_DURATION_MS = 800
const PULSE_SCALE = 1.12
/**
 * One jump: y 0 → −3 → 0, on the same out-and-back easing. Numbers are logical lengths, 1/100 of the
 * scene width: about 35 px for a 1170 px wide scene.
 */
const JUMP_DURATION_MS = 600
const JUMP_HEIGHT = -3
const OUT_AND_BACK_EASE = 'linear(0, .7 25%, 1 50%, .7 75%, 0)'

/** Pulses planned at the start: they cover every leg. */
const PULSE_COUNT = Math.ceil((TRANSFORM_LAYERS_FIRST_LEG_MS + LAYER_MOVE_COUNT * LAYER_MOVE_DURATION_MS) / PULSE_DURATION_MS)

/** Class that places item B on the right side of its frame. */
const LANE_END_CLASS = 'transform-layers-item--end'

/**
 * Half-ellipse trajectories. A normalized path is mapped by a similarity onto the vector from the
 * start to the end of the leg: the same path, used both ways, passes over the top on the way out and
 * under the bottom on the way back. Both halves meet with a vertical tangent, so the item goes round a
 * closed circuit without any break of its orientation. The half-height is relative to the leg: low for
 * A (a long leg between the outlets), a half circle for B (a short leg inside its frame).
 */
const A_PATH = prepareSvgPath('M 0 0 A 0.5 0.09 0 0 1 1 0', { precision: 2 })
const B_PATH = prepareSvgPath('M 0 0 A 0.5 0.5 0 0 1 1 0', { precision: 2 })

/** Side of item A: its outlet. */
type ItemASide = 'source' | 'target'
/** Side of item B: one side of its frame. */
type ItemBSide = 'start' | 'end'

/** Reads the outlet recorded for item A. */
function readItemASide(value: unknown): ItemASide {
  return value === 'target' ? 'target' : 'source'
}

/** Reads the side recorded for item B. */
function readItemBSide(value: unknown): ItemBSide {
  return value === 'end' ? 'end' : 'start'
}

/** Move of item A towards one outlet, reparented, oriented on its half of the circuit. */
function createItemAMoveData(destination: ItemASide): CompiledRecord {
  return {
    move: {
      target: destination === 'target' ? TARGET_CONTAINER : SOURCE_CONTAINER,
      reparent: true,
      transition: {
        duration: LAYER_MOVE_DURATION_MS,
        ease: A_MOVE_EASE,
        path: A_PATH,
        orientToPath: true,
      },
    },
  }
}

/**
 * Move of item B towards one side of its frame: the frame stays its parent, the class applied with the
 * `move` changes its place, and the move is presented locally, oriented on its half of the circle.
 */
function createItemBMoveData(destination: ItemBSide): CompiledRecord {
  const path: Path = B_PATH
  return {
    className: destination === 'end' ? { add: LANE_END_CLASS } : { remove: LANE_END_CLASS },
    move: {
      target: LANE_CONTAINER,
      transition: {
        duration: LAYER_MOVE_DURATION_MS,
        ease: B_MOVE_EASE,
        path,
        orientToPath: true,
      },
    },
  }
}

/**
 * Plans the pulses and the legs of A and B from the sides recorded in the story state: each leg leaves
 * from the side where the previous one ended.
 */
export function planTransformLayersAnimation(
  state: Readonly<Record<string, unknown>>,
  planned: Pick<PlannedStrapHelpers, 'repeat'>,
): readonly PlannedStrapOccurrence[] {
  const startA = readItemASide(state.layerASide)
  const startB = readItemBSide(state.layerBSide)
  const pulses = planned.repeat({ eachMs: PULSE_DURATION_MS, times: PULSE_COUNT }, {
    event: { name: TRANSFORM_LAYERS_PULSE_EVENT, visibility: 'story' },
  })
  const legs = planned.repeat({ eachMs: LAYER_MOVE_DURATION_MS, times: LAYER_MOVE_COUNT }, ({ index }) => {
    const away = index % 2 === 0
    const sideA: ItemASide = away === (startA === 'source') ? 'target' : 'source'
    const sideB: ItemBSide = away === (startB === 'start') ? 'end' : 'start'
    const steps: readonly StrapStep[] = [
      {
        event: { name: TRANSFORM_LAYERS_A_MOVE_EVENT, visibility: 'story', data: createItemAMoveData(sideA) },
        update: { layerASide: sideA },
      },
      {
        event: { name: TRANSFORM_LAYERS_B_MOVE_EVENT, visibility: 'story', data: createItemBMoveData(sideB) },
        update: { layerBSide: sideB },
      },
    ]
    return steps
  }).map((occurrence) => ({ ...occurrence, offsetMs: TRANSFORM_LAYERS_FIRST_LEG_MS + occurrence.offsetMs }))
  return [...pulses, ...legs]
}

/** Starts the animation of the demo. */
const startTransformLayers: StrapFunction = ({ state, context }) => planTransformLayersAnimation(state, context.planned)

/** Layer actions shared by both items: the pulse and the two jumps. */
const LAYER_ACTIONS = {
  [TRANSFORM_LAYERS_PULSE_EVENT]: {
    composition: 'add',
    style: { scale: { to: PULSE_SCALE, duration: PULSE_DURATION_MS, ease: OUT_AND_BACK_EASE } },
  },
  [TRANSFORM_LAYERS_JUMP_EVENT]: {
    composition: 'add',
    style: { y: { to: JUMP_HEIGHT, duration: JUMP_DURATION_MS, ease: OUT_AND_BACK_EASE } },
  },
  [TRANSFORM_LAYERS_ORIENTED_JUMP_EVENT]: {
    composition: 'add',
    orientToPath: true,
    style: { y: { to: JUMP_HEIGHT, duration: JUMP_DURATION_MS, ease: OUT_AND_BACK_EASE } },
  },
} as const

/** Creates the stage and its named mounting targets: one markup root, which takes the class. */
function createStage(): PersoDoc<'layout'> {
  return {
    id: 'transform-layers-stage',
    type: 'layout',
    initial: {
      move: '@root',
      className: 'transform-layers-stage',
      markup: `
        <main>
        <section class="transform-layers-board">
          <article class="transform-layers-node transform-layers-node--source">
            <strong>source</strong>
            <div class="transform-layers-outlet" data-part="${SOURCE_CONTAINER}"></div>
          </article>
          <article class="transform-layers-node transform-layers-node--target">
            <strong>cible</strong>
            <div class="transform-layers-outlet" data-part="${TARGET_CONTAINER}"></div>
          </article>
          <div class="transform-layers-lane" data-part="${LANE_CONTAINER}"></div>
          <div class="transform-layers-buttons" data-part="${BUTTONS_TARGET}" role="group" aria-label="Déclencher un saut"></div>
          <div class="transform-layers-reference" data-part="${REFERENCE_CONTAINER}"></div>
        </section>
        <p class="transform-layers-caption">A fait le tour de la source à la cible par reparenting, B tourne dans son cadre sans changer de parent : tous deux suivent la tangente de leur trajectoire. C reste en place. Les trois pulsent ; « saut » est vertical, « saut orienté » part perpendiculairement à la trajectoire — pour C, sans trajectoire, les deux sauts sont identiques.</p>
        </main>
      `,
    },
    actions: {},
  }
}

/**
 * Creates one square item, at rest in its first container, that takes the layers and, with
 * `moveEvent`, the moves carried by that event's data.
 */
function createItem(id: string, label: string, colorClass: string, target: string, moveEvent?: string): PersoDoc<'tag'> {
  return {
    id,
    type: 'tag',
    initial: {
      tag: 'span',
      content: label,
      className: `transform-layers-item ${colorClass}`,
      attr: { 'aria-label': `item ${label}` },
      move: { target },
    },
    actions: {
      ...(moveEvent === undefined ? {} : { [moveEvent]: true }),
      ...LAYER_ACTIONS,
    },
  }
}

/** Creates one in-scene button that emits a jump event. */
function createJumpButton(id: string, label: string, eventName: string): PersoDoc<'tag'> {
  return {
    id,
    type: 'tag',
    initial: {
      tag: 'button',
      content: label,
      className: 'transform-layers-button',
      attr: { id, type: 'button', 'aria-label': `Déclencher un ${label}` },
      move: { target: BUTTONS_TARGET },
    },
    emit: {
      click: { event: { name: eventName } },
    },
    actions: {},
  }
}

/**
 * The single story: pulse and jumps composed over an overlay move (A), a local move (B) and an item
 * at rest (C).
 */
const TRANSFORM_LAYERS_STORY: StoryDoc = {
  id: TRANSFORM_LAYERS_STORY_ID,
  initial: { move: '@root' },
  state: {
    layerASide: 'source',
    layerBSide: 'start',
  },
  straps: {
    [START_STRAP]: startTransformLayers,
  },
  listen: [
    { on: TRANSFORM_LAYERS_START_EVENT, straps: [START_STRAP] },
  ],
  persos: [
    createStage(),
    createItem('transform-layers-item-a', 'A', 'transform-layers-item--a', SOURCE_CONTAINER, TRANSFORM_LAYERS_A_MOVE_EVENT),
    createItem('transform-layers-item-b', 'B', 'transform-layers-item--b', LANE_CONTAINER, TRANSFORM_LAYERS_B_MOVE_EVENT),
    createItem('transform-layers-item-c', 'C', 'transform-layers-item--c', REFERENCE_CONTAINER),
    createJumpButton(TRANSFORM_LAYERS_JUMP_BUTTON_ID, 'saut', TRANSFORM_LAYERS_JUMP_EVENT),
    createJumpButton(TRANSFORM_LAYERS_ORIENTED_JUMP_BUTTON_ID, 'saut orienté', TRANSFORM_LAYERS_ORIENTED_JUMP_EVENT),
  ],
}

/** Starts the animation through the story listen rule, once the instance is ready. */
export const TRANSFORM_LAYERS_INITIAL_EVENTS: readonly V2DemoEventInjection[] = [{
  eventime: { name: TRANSFORM_LAYERS_START_EVENT, visibility: 'story' },
  target: { scope: 'story', storyId: TRANSFORM_LAYERS_STORY_ID },
}]

/** Builds the scene consumed by the shared V2 demo layout. */
export function createScene(): SceneDoc {
  return {
    id: SCENE_ID,
    stories: {
      [TRANSFORM_LAYERS_STORY_ID]: TRANSFORM_LAYERS_STORY,
    },
  }
}
