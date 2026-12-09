import { describe, expect, it } from 'vitest'
import type { EditorScene } from '../../src/app/commands/types'
import { canvasFitOf, containScale, frameOriginOf, frameSizeOf, keepStoriesInResizedFrames, previewedCanvasFit, STORY_CANVAS_HEIGHT_CQW } from '../../src/story-model/story-frame'
import { storyScene } from './story-scene-fixture'

describe('the scale of a story canvas in its frame', () => {
  it('fills a frame of the proportions of the canvas exactly, at its scale', () => {
    expect(containScale(100, STORY_CANVAS_HEIGHT_CQW)).toBe(1)
    expect(containScale(50, STORY_CANVAS_HEIGHT_CQW / 2)).toBeCloseTo(0.5)
  })

  it('keeps the proportions in a frame that is wider or taller, which leaves bars', () => {
    expect(containScale(100, STORY_CANVAS_HEIGHT_CQW / 2)).toBeCloseTo(0.5)
    expect(containScale(50, STORY_CANVAS_HEIGHT_CQW)).toBeCloseTo(0.5)
  })

  it('takes the size and the corner of a frame from the decor of its block, the whole scene without a geometry', () => {
    const decor = { id: 'd', offset: { translate: { x: 12, y: 7 }, width: 40, height: 20 } }
    expect(frameSizeOf(decor)).toEqual({ width: 40, height: 20 })
    expect(frameSizeOf(undefined)).toEqual({ width: 100, height: STORY_CANVAS_HEIGHT_CQW })
    expect(frameOriginOf(decor)).toEqual({ x: 12, y: 7 })
    expect(frameOriginOf({ id: 'd', offset: { x: 3, y: 4 } })).toEqual({ x: 3, y: 4 })
    expect(frameOriginOf(undefined)).toEqual({ x: 0, y: 0 })
  })
})

describe('the place of a story canvas in its frame', () => {
  const decor = { id: 'd', offset: { translate: { x: 12, y: 7 }, width: 40, height: 20 } }

  it('centers a story in its frame by default, at the scale of the scene when the scene sizes it', () => {
    expect(canvasFitOf('scene', decor)).toEqual({ scale: 1, x: 0, y: 0 })
    expect(canvasFitOf(undefined, { ...decor, contentOffset: { x: 3, y: -2 } })).toEqual({ scale: 1, x: 3, y: -2 })
  })

  it('scales a story that its frame sizes into the frame', () => {
    expect(canvasFitOf('frame', decor).scale).toBeCloseTo(containScale(40, 20))
  })
})

describe('a story stays where it is when its frame is resized', () => {
  /** The fixture, with the decor of its first block as a frame at (10, 10), 40 × 20. */
  function framed(): EditorScene {
    const scene = storyScene()
    return { ...scene, decors: { ...scene.decors, decor: { id: 'decor', offset: { translate: { x: 10, y: 10 }, width: 40, height: 20 } } } }
  }
  /** The same scene with the frame of `block-1` changed. */
  function withFrame(scene: EditorScene, offset: { translate: { x: number; y: number }; width: number; height: number }): EditorScene {
    return { ...scene, decors: { ...scene.decors, decor: { ...scene.decors.decor!, offset } } }
  }
  const contentOffset = (scene: EditorScene) => scene.decors.decor!.contentOffset

  it('makes up, in the offset of the story, the shift of the center of a frame that is resized from a side', () => {
    const before = framed()
    // The left side goes 10 cqw to the left: width 50, the center from 30 to 25 (-5): the story, which stays, is 5 to the right of it.
    const after = keepStoriesInResizedFrames(before, withFrame(before, { translate: { x: 0, y: 10 }, width: 50, height: 20 }))
    expect(contentOffset(after)).toEqual({ x: 5, y: 0 })
  })

  it('leaves the offset alone when the frame is only moved: the story goes with it', () => {
    const before = framed()
    const after = keepStoriesInResizedFrames(before, withFrame(before, { translate: { x: 25, y: 15 }, width: 40, height: 20 }))
    expect(contentOffset(after)).toBeUndefined()
  })

  it('needs no offset when the frame is resized about its center', () => {
    const before = framed()
    const after = keepStoriesInResizedFrames(before, withFrame(before, { translate: { x: 5, y: 5 }, width: 50, height: 30 }))
    expect(contentOffset(after)).toEqual({ x: 0, y: 0 })
  })

  it('adds to an offset the author already gave', () => {
    const before = framed()
    const placed: EditorScene = { ...before, decors: { ...before.decors, decor: { ...before.decors.decor!, contentOffset: { x: 2, y: 2 } } } }
    const after = keepStoriesInResizedFrames(placed, withFrame(placed, { translate: { x: 10, y: 10 }, width: 40, height: 40 }))
    expect(contentOffset(after)).toEqual({ x: 2, y: -8 })
  })
})

describe('the canvas of a story while its frame is edited', () => {
  const scene = (): EditorScene => {
    const base = storyScene()
    return { ...base, decors: { ...base.decors, decor: { id: 'decor', offset: { translate: { x: 10, y: 10 }, width: 40, height: 20 } } } }
  }

  it('shows the story where the commit will leave it: in place for a resize, with the frame for a move', () => {
    expect(previewedCanvasFit(scene(), 'block-1', { translate: { x: 0, y: 10 }, width: 50, height: 20 })).toEqual({ scale: 1, x: 5, y: 0 })
    expect(previewedCanvasFit(scene(), 'block-1', { translate: { x: 25, y: 15 }, width: 40, height: 20 })).toEqual({ scale: 1, x: 0, y: 0 })
  })

  it('is null for what is not a story block holding a story', () => {
    expect(previewedCanvasFit(scene(), 'text-1', { width: 10 })).toBeNull()
    expect(previewedCanvasFit(scene(), 'empty-block', { width: 10 })).toBeNull()
  })
})
