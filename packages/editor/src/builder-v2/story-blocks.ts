/** The persos of story blocks: the container of a nested story, as large as the place that holds it. */
import type { PersoDoc } from 'codplay'
import type { Item } from '../app/commands/types'
import { CONTEXT_VEIL_BACKGROUND } from '../app/config/context-veil'
import { STORY_CANVAS_HEIGHT_CQW, STORY_CANVAS_WIDTH_CQW, type StoryCanvasFit } from '../story-model/story-frame'
import type { ItemInitial, ItemActions } from './item-persos'

/** Class of the perso of a story block. */
export const STORY_BLOCK_CLASS = 'editor-story-block'

/** Class of a block that holds a story: the block is the frame, a window that clips the canvas which carries the story. */
export const STORY_FRAME_CLASS = 'editor-story-frame'

/** Class of the canvas of a story: the scene-sized surface the story is written on, placed in its frame. */
export const STORY_CANVAS_CLASS = 'editor-story-canvas'

/** Id of the canvas of a block, which is the parent of the items of its story. */
export function storyCanvasId(blockId: string): string {
  return `${blockId}-canvas`
}

/** Class of the veil that covers what lies under a story block. */
export const STORY_VEIL_CLASS = 'editor-story-veil'

/** Class of a block that holds a story: the veils of the blocks that lead to it are the ones that show. */
export function holdsStoryClass(storyId: string): string {
  return `editor-holds-${storyId}`
}

/** Class that the editor puts on the scene host while it edits a story: it shows the veils of its context. */
export function editedStoryClass(storyId: string): string {
  return `editor-edit-${storyId}`
}

/**
 * A story always occupies the whole space of its block. A block that its decor gives no geometry occupies the whole
 * space of its parent: the doubled class wins over the placement class that the capsule of the parent gives it, and
 * the geometry of the decor, written in the style of the block, wins over this class like over any item's.
 */
export const STORY_BLOCK_STYLE_RULE = `.${STORY_BLOCK_CLASS}.${STORY_BLOCK_CLASS}{position:relative;grid-area:1/1/-1/-1;width:100%;height:100%;box-sizing:border-box}`

/**
 * A frame clips what its canvas shows outside it. The canvas has the size of the scene and its corner at the center of
 * the frame, so that it follows the center of the frame when the engine moves or resizes it; the transform, computed
 * from the frame and the offset of the author, brings its own center back to where the story lies.
 */
export const STORY_FRAME_STYLE_RULE = `.${STORY_FRAME_CLASS}.${STORY_FRAME_CLASS}{overflow:hidden}.${STORY_CANVAS_CLASS}.${STORY_CANVAS_CLASS}{position:absolute;left:50%;top:50%;width:${STORY_CANVAS_WIDTH_CQW}cqw;height:${STORY_CANVAS_HEIGHT_CQW}cqw;transform-origin:0 0}`

/**
 * The veil is as large as the block, under it and above what lies below (same stack rank, earlier in the
 * list), and never takes the pointer. It stays clear until the editor edits a story the block leads to.
 */
export const STORY_VEIL_STYLE_RULE = `.${STORY_VEIL_CLASS}.${STORY_VEIL_CLASS}{position:relative;grid-area:1/1/-1/-1;width:100%;height:100%;pointer-events:none}`

/**
 * The rules that give the veils their surface while a story is edited: the veil of the block that holds that
 * story, and of each block that holds a block that leads to it, covers the context beneath them.
 */
export function storyVeilRules(storyIds: readonly string[]): string {
  return storyIds.map((storyId) => {
    const holds = `.${holdsStoryClass(storyId)}`
    // The scene stylesheet is scoped to the scene host, which carries the class: `:scope` is that host.
    const veil = `:scope.${editedStoryClass(storyId)} .${STORY_VEIL_CLASS}`
    return `${veil}:has(+ ${holds}),${veil}:has(+ * ${holds}){background:${CONTEXT_VEIL_BACKGROUND}}`
  }).join('\n')
}

/**
 * Builds the list of one story block from its item state, like any item: it is the frame of the story it holds, whose
 * root lies on its canvas, and its own box is its decor's, else its place.
 */
export function buildStoryBlockElement(
  item: Item,
  { className, ...initial }: ItemInitial,
  actions: ItemActions,
  holdsStory: boolean,
): PersoDoc<'list'> {
  return {
    id: item.id,
    name: item.id,
    type: 'list',
    initial: {
      ...initial,
      tag: 'div',
      className: [STORY_BLOCK_CLASS, ...(holdsStory ? [STORY_FRAME_CLASS] : []), ...(item.storyBlock?.storyId == null ? [] : [holdsStoryClass(item.storyBlock.storyId)]), className].filter(Boolean).join(' '),
    },
    actions,
  }
}

/** Builds the veil of one story block: a perso of the editor, placed like the block and just under it. */
export function buildStoryVeilElement(item: Item, { move }: ItemInitial, stackClassName: string): PersoDoc<'list'> {
  return {
    id: `${item.id}-veil`,
    name: `${item.id}-veil`,
    type: 'list',
    // No `attr`: the veil is not the item, and the attributes that name the item stay on the block.
    initial: { move, tag: 'div', className: `${STORY_VEIL_CLASS} ${stackClassName}` },
    actions: {},
  }
}

/** The transform that puts the center of the canvas, whose corner is at the center of the frame, where the fit says. */
export function canvasTransform({ scale, x, y }: StoryCanvasFit): string {
  const dx = x - (STORY_CANVAS_WIDTH_CQW / 2) * scale
  const dy = y - (STORY_CANVAS_HEIGHT_CQW / 2) * scale
  return `translate(${dx}cqw, ${dy}cqw) scale(${scale})`
}

/**
 * Builds the canvas of a story, inside its block: the root of the story, scaled and placed in the frame. The canvas
 * has no pose of its own, so that its transform is not the one the engine writes.
 */
export function buildStoryCanvasElement(item: Item, storyRootClassName: string, fit: StoryCanvasFit): PersoDoc<'list'> {
  return {
    id: storyCanvasId(item.id),
    name: storyCanvasId(item.id),
    type: 'list',
    initial: {
      move: { target: item.id },
      tag: 'div',
      className: `${STORY_CANVAS_CLASS} ${storyRootClassName}`.trim(),
      style: { transform: canvasTransform(fit) },
    },
    actions: {},
  }
}
