import { SCENE_HEIGHT_CQW } from '../app/config/scene-aspect-ratio'
import type { Decor, EditorScene, OffsetData, StorySizing } from '../app/commands/types'

/** Width of the canvas of a story, in cqw: the story is written on a scene-sized canvas, whatever its frame. */
export const STORY_CANVAS_WIDTH_CQW = 100

/** Height of that canvas, in cqw. */
export const STORY_CANVAS_HEIGHT_CQW = SCENE_HEIGHT_CQW

/**
 * How the canvas of a story lies in its frame: its scale, and the offset in cqw of the center of the canvas from the
 * center of the frame.
 */
export type StoryCanvasFit = Readonly<{ scale: number; x: number; y: number }>

/**
 * The scale, with no deformation, of the canvas in a frame of the given size, in cqw: the largest one that keeps the
 * whole canvas inside the frame. A frame of the proportions of the canvas is filled exactly.
 */
export function containScale(frameWidthCqw: number, frameHeightCqw: number): number {
  return Math.min(frameWidthCqw / STORY_CANVAS_WIDTH_CQW, frameHeightCqw / STORY_CANVAS_HEIGHT_CQW)
}

/**
 * The size, in cqw, of the frame that a decor gives its block: its own width and height, else the whole scene (a
 * block that has no geometry fills the place of its parent).
 */
export function frameSizeOf(decor: Decor | undefined): Readonly<{ width: number; height: number }> {
  return { width: decor?.offset?.width ?? STORY_CANVAS_WIDTH_CQW, height: decor?.offset?.height ?? STORY_CANVAS_HEIGHT_CQW }
}

/** The corner of the frame that a decor gives its block, in cqw, from the corner of its parent. */
export function frameOriginOf(decor: Decor | undefined): Readonly<{ x: number; y: number }> {
  const offset = decor?.offset
  return { x: offset?.translate?.x ?? offset?.x ?? 0, y: offset?.translate?.y ?? offset?.y ?? 0 }
}

/** The center of the frame that a decor gives its block, in cqw, from the corner of its parent. */
function frameCenterOf(decor: Decor | undefined): Readonly<{ x: number; y: number }> {
  const origin = frameOriginOf(decor)
  const { width, height } = frameSizeOf(decor)
  return { x: origin.x + width / 2, y: origin.y + height / 2 }
}

/**
 * How the canvas of a story lies in its frame: centered in it, moved by the offset of the author. Sized by the scene
 * (`scene`), at the scale of the scene; sized by the frame (`frame`), scaled to fit the frame whole.
 */
export function canvasFitOf(sizing: StorySizing | undefined, decor: Decor | undefined): StoryCanvasFit {
  const { width, height } = frameSizeOf(decor)
  return { scale: sizing === 'frame' ? containScale(width, height) : 1, x: decor?.contentOffset?.x ?? 0, y: decor?.contentOffset?.y ?? 0 }
}

/**
 * Keeps a story where it is when its frame is resized. The story is carried by the center of its frame, so a resize
 * that shifts that center is made up for in the content offset of the decor. A frame that is only moved keeps its
 * offset: the story goes with it.
 */
export function keepStoriesInResizedFrames(before: EditorScene, after: EditorScene): EditorScene {
  const itemsBefore = new Map(before.items.map((item) => [item.id, item]))
  const decors = { ...after.decors }
  for (const item of after.items) {
    const previous = itemsBefore.get(item.id)
    if (item.storyBlock === undefined || previous === undefined) continue
    const was = before.decors[previous.initialDecorId]
    const is = after.decors[item.initialDecorId]
    if (is === undefined) continue
    const sizeWas = frameSizeOf(was)
    const sizeIs = frameSizeOf(is)
    if (sizeWas.width === sizeIs.width && sizeWas.height === sizeIs.height) continue
    const centerWas = frameCenterOf(was)
    const centerIs = frameCenterOf(is)
    const offset = is.contentOffset ?? { x: 0, y: 0 }
    decors[is.id] = { ...is, contentOffset: { x: offset.x - (centerIs.x - centerWas.x), y: offset.y - (centerIs.y - centerWas.y) } }
  }
  return Object.keys(decors).some((id) => decors[id] !== after.decors[id]) ? { ...after, decors } : after
}

/**
 * How the canvas of a block lies while its frame is edited with the given offset on its initial decor: what the
 * document would hold once the edit was committed, so that the story stays where it will be. Null for an item that is
 * no story block, or whose block holds no story.
 */
export function previewedCanvasFit(scene: EditorScene, blockId: string, offset: OffsetData): StoryCanvasFit | null {
  const block = scene.items.find((item) => item.id === blockId)
  const storyId = block?.storyBlock?.storyId
  if (block === undefined || storyId === null || storyId === undefined) return null
  const decor = scene.decors[block.initialDecorId]
  const edited: EditorScene = {
    ...scene,
    decors: {
      ...scene.decors,
      [block.initialDecorId]: { ...decor, id: block.initialDecorId, offset: { ...decor?.offset, ...offset, translate: { ...decor?.offset?.translate, ...offset.translate } } },
    },
  }
  const kept = keepStoriesInResizedFrames(scene, edited)
  return canvasFitOf(scene.stories?.[storyId]?.sizing, kept.decors[block.initialDecorId])
}
