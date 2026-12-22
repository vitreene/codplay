import { describe, expect, it } from 'vitest'
import { createEmptyEditorScene } from '../../src/app/scenes/editor-scene'
import { splitsStoryDocs, storyDocId, storyDocIdOfItem } from '../../src/builder-v2/story-docs'
import { emptyRootScene, storyOneId } from '../story-model/new-scene-fixture'
import { item, storyScene } from '../story-model/story-scene-fixture'

describe('the StoryDocs of the build', () => {
  it('keeps one StoryDoc for the layout and the one story of a scene, as a document without stories', () => {
    expect(splitsStoryDocs(emptyRootScene())).toBe(false)
    const scene = createEmptyEditorScene()
    expect(splitsStoryDocs(scene)).toBe(false)
    expect(storyDocId(scene, storyOneId(scene))).toBe('story-main')
    expect(storyDocId(scene, null)).toBe('story-main')
  })

  it('gives each story its StoryDoc as soon as the document has a second story, the layout keeping the main one', () => {
    const scene = storyScene()
    expect(splitsStoryDocs(scene)).toBe(true)
    expect(storyDocId(scene, null)).toBe('story-main')
    expect(storyDocId(scene, 'story-1')).toBe('story-1')
    expect(storyDocIdOfItem(scene, 'block-1')).toBe('story-main')
    expect(storyDocIdOfItem(scene, 'text-1')).toBe('story-1')
    expect(storyDocIdOfItem(scene, 'text-2')).toBe('story-2')
  })

  it('splits the StoryDocs for a story that two blocks hold, and names the StoryDoc of each copy', () => {
    const scene = createEmptyEditorScene()
    const storyId = storyOneId(scene)
    const again = { ...scene, items: [...scene.items, item({ id: 'again', type: 'story', storyId: 'scene-layout', order: 'z', storyBlock: { storyId } })] }
    expect(splitsStoryDocs(again)).toBe(true)
    expect(storyDocId(again, storyId, 0)).toBe(storyId)
    expect(storyDocId(again, storyId, 1)).toBe(`${storyId}--1`)
  })
})
