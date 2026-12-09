/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay } from 'codplay'
import type { EditorScene, Item } from '../../src/app/commands/types'
import { buildSceneDocV2, EDITOR_V2_STORY_ID } from '../../src/builder-v2'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'
import { item, storyScene } from '../story-model/story-scene-fixture'

/** The intro and the outro of an item, locked at the given times of its story. */
function bounds(id: string, introMs: number, outroMs: number): Item['keyframes'] {
  return [
    { id: `${id}-in`, timeMs: introMs, channel: 'pose', decorId: 'decor' },
    { id: `${id}-out`, timeMs: outroMs, channel: 'pose', decorId: 'decor' },
  ]
}

/**
 * Story 1 is held by a block that shows it from 2 s to 4 s; its text shows from 0.5 s to 1.5 s of the
 * story, that is from 2.5 s to 3.5 s of the scene. Story 2 sits in an empty-bounds block of story 1.
 */
function sceneWithStories(): EditorScene {
  const base = storyScene()
  return {
    ...base,
    items: base.items.map((entry) => entry.id === 'block-1'
      ? { ...entry, keyframes: bounds('block-1', 2000, 4000) }
      : entry.id === 'text-1' ? { ...entry, keyframes: bounds('text-1', 500, 1500) } : entry),
  }
}

/** The same text alone, with the same local bounds, on the scene root. */
function flatScene(): EditorScene {
  const { stories: _stories, ...base } = sceneWithStories()
  return { ...base, items: [item({ id: 'text-1', type: 'text', contentId: 'content', keyframes: bounds('text-1', 500, 1500) })] }
}

function build(scene: EditorScene) {
  const result = buildSceneDocV2(scene)
  if (!result.ok) throw new Error(JSON.stringify(result.diagnostics))
  return result
}

function persosOf(scene: EditorScene) {
  return build(scene).sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos
}

describe('Builder — scenes with stories', () => {
  let owner: CodPlay | undefined
  afterEach(() => { owner?.destroy(); document.body.replaceChildren() })

  it('builds the layout root, then the block of a story and the items of that story inside it', () => {
    const persos = persosOf(sceneWithStories())
    const ids = persos.map((perso) => perso.id)
    expect(ids).toEqual(expect.arrayContaining(['story-main__root', 'block-1', 'text-1', 'block-2', 'text-2', 'empty-block']))
    const moveTarget = (id: string) => (persos.find((perso) => perso.id === id)!.initial as { move: { target: string } }).move.target
    expect(moveTarget('block-1')).toBe('story-main__root')
    // The items of a story sit on the canvas of the block that holds it, which sits in the block.
    expect(moveTarget('block-1-canvas')).toBe('block-1')
    expect(moveTarget('text-1')).toBe('block-1-canvas')
    expect(moveTarget('block-2')).toBe('block-1-canvas')
    expect(moveTarget('text-2')).toBe('block-2-canvas')
  })

  it('gives a block the box of its decor like any item, and the whole place of its parent without one', () => {
    const scene = sceneWithStories()
    const withGeometry: EditorScene = { ...scene, decors: { ...scene.decors, decor: { id: 'decor', offset: { translate: { x: 10, y: 5 }, width: 20, height: 20 } } } }
    const styleOf = (built: EditorScene, id: string) => (persosOf(built).find((perso) => perso.id === id)!.initial as { className: string; style?: Record<string, unknown> })
    expect(styleOf(withGeometry, 'block-1').style).toMatchObject({ width: expect.anything(), height: expect.anything() })
    expect(styleOf(scene, 'block-1').style?.width).toBeUndefined()
    expect(styleOf(scene, 'block-1').className).toContain('editor-story-block')
    // Without a geometry of its own, the class gives the block the whole place of its parent.
    expect(build(scene).styleSheet).toContain('.editor-story-block.editor-story-block{position:relative;grid-area:1/1/-1/-1;width:100%;height:100%')
  })

  it('shifts the times of a story by the scene time of the intro of its block', () => {
    const startAt = (scene: EditorScene) => {
      const result = build(scene)
      const text = result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === 'text-1')!
      const names = Object.keys(text.actions)
      const times = (result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.eventimes ?? []) as Array<{ name: string; startAt: number }>
      return times.filter((event) => names.includes(event.name)).map((event) => event.startAt - result.preRollMs).sort((a, b) => a - b)
    }
    const flat = startAt(flatScene())
    expect(flat.length).toBeGreaterThan(0)
    expect(startAt(sceneWithStories())).toEqual(flat.map((time) => time + 2000))
  })

  it('shows the items of a story only while its block is shown, in the real runtime', async () => {
    const scene = sceneWithStories()
    const result = build(scene)
    owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS })
    const compiled = owner.build({ scene: result.sceneDoc })
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
    const root = document.createElement('div')
    document.body.append(root)
    const instance = owner.instances.create({ instanceId: scene.id, ...compiled, root })

    const opacityOf = (id: string) => {
      const node = root.querySelector<HTMLElement>(`[data-item-id="${EDITOR_V2_STORY_ID}:${id}"]`)
      return node === null ? null : Number(getComputedStyle(node).opacity || 1)
    }
    const at = async (sceneMs: number) => { await instance.telco.seek(sceneMs + result.preRollMs) }

    await at(1000)   // before the block
    expect(opacityOf('block-1')).toBe(0)
    await at(3000)   // block shown, text shown (2.5 s to 3.5 s)
    expect(opacityOf('block-1')).toBe(1)
    expect(opacityOf('text-1')).toBe(1)
    await at(2100)   // block shown, text not yet: it starts 0.5 s into the story, its fade-in 300 ms earlier
    expect(opacityOf('block-1')).toBe(1)
    expect(opacityOf('text-1')).toBe(0)
    await at(3900)   // text gone (its fade-out ended at 3.8 s), block still shown
    expect(opacityOf('block-1')).toBe(1)
    expect(opacityOf('text-1')).toBe(0)
    await at(4500)   // block gone
    expect(opacityOf('block-1')).toBe(0)
  })

  it('puts a veil under each story block, placed and ranked like the block, and carrying no action', () => {
    const persos = persosOf(sceneWithStories())
    const initialOf = (id: string) => persos.find((perso) => perso.id === id)!.initial as { className: string; move: { target: string } }
    const stackOf = (id: string) => initialOf(id).className.split(' ').find((name) => name.startsWith('editor-stack-'))
    for (const blockId of ['block-1', 'block-2', 'empty-block']) {
      const index = persos.findIndex((perso) => perso.id === blockId)
      expect(persos[index - 1]!.id).toBe(`${blockId}-veil`)
      expect(initialOf(`${blockId}-veil`).className).toContain('editor-story-veil')
      expect(stackOf(`${blockId}-veil`)).toBe(stackOf(blockId))
      expect(initialOf(`${blockId}-veil`).move).toEqual(initialOf(blockId).move)
      expect(persos[index - 1]!.actions).toEqual({})
    }
    expect(persos.filter((perso) => perso.id.endsWith('-veil'))).toHaveLength(3)
  })

  it('tells the block that holds a story, and covers with the veil only the blocks that lead to the edited one', () => {
    const result = build(sceneWithStories())
    const classOf = (id: string) => (result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.find((perso) => perso.id === id)!.initial as { className: string }).className
    expect(classOf('block-1')).toContain('editor-holds-story-1')
    expect(classOf('block-2')).toContain('editor-holds-story-2')
    expect(classOf('empty-block')).not.toContain('editor-holds-')
    expect(result.styleSheet).toContain(':scope.editor-edit-story-1 .editor-story-veil:has(+ .editor-holds-story-1)')
    expect(result.styleSheet).toContain(':scope.editor-edit-story-2 .editor-story-veil:has(+ * .editor-holds-story-2)')
    expect(result.styleSheet).not.toContain('editor-edit-scene-layout')
  })

  it('lays each veil right before its block in the rendered scene', () => {
    const scene = sceneWithStories()
    const result = build(scene)
    owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS })
    const compiled = owner.build({ scene: result.sceneDoc })
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
    const root = document.createElement('div')
    document.body.append(root)
    owner.instances.create({ instanceId: scene.id, ...compiled, root })
    const veils = [...root.querySelectorAll('.editor-story-veil')]
    expect(veils).toHaveLength(3)
    expect(veils.every((veil) => veil.nextElementSibling?.classList.contains('editor-story-block'))).toBe(true)
    // The veil is not an item: only the block answers to the item id.
    expect(veils.some((veil) => veil.hasAttribute('data-item-id'))).toBe(false)
  })

  it('puts every story on a canvas inside its block, which is its frame: centered in it, at the scene scale or scaled into it', () => {
    const scene = sceneWithStories()
    const frame = { translate: { x: 10, y: 5 }, width: 50, height: 28.125 }
    const placed: EditorScene = {
      ...scene,
      // Each block has its own decor: the first one carries an offset of the story.
      decors: { ...scene.decors, decor: { id: 'decor', offset: frame, contentOffset: { x: 4, y: -3 } }, 'decor-2': { id: 'decor-2', offset: frame } },
      stories: { ...scene.stories!, 'story-2': { ...scene.stories!['story-2']!, sizing: 'frame' } },
      items: scene.items.map((item) => item.id === 'block-2' ? { ...item, initialDecorId: 'decor-2' } : item),
    }
    const persos = persosOf(placed)
    const initialOf = (id: string) => persos.find((perso) => perso.id === id)!.initial as { className: string; style?: Record<string, string>; move: { target: string } }
    // The block is the frame and no longer carries the root of its story: the canvas does.
    expect(initialOf('block-2').className).toContain('editor-story-frame')
    expect(initialOf('block-2').className).not.toContain('ac-scene-root')
    expect(initialOf('block-2-canvas').className).toContain('editor-story-canvas')
    expect(initialOf('block-2-canvas').className).toContain('ac-scene-root')
    // Sized by the scene (story 1): at the scale of the scene, its center moved by the offset of the author.
    expect(initialOf('block-1-canvas').style).toEqual({ transform: 'translate(-46cqw, -31.125cqw) scale(1)' })
    // Sized by the frame (story 2): scaled into the frame, centered (computed here, not by the engine).
    expect(initialOf('block-2-canvas').style).toEqual({ transform: 'translate(-25cqw, -14.0625cqw) scale(0.5)' })
    expect(build(placed).styleSheet).toContain('.editor-story-frame.editor-story-frame{overflow:hidden}')
    expect(build(placed).styleSheet).toContain('position:absolute;left:50%;top:50%')
    // A block that holds no story has no canvas.
    expect(persos.some((perso) => perso.id === 'empty-block-canvas')).toBe(false)
  })

  it('builds the block of a story that holds nothing, and not the items of a detached story', () => {
    const scene = sceneWithStories()
    const detached: EditorScene = { ...scene, items: scene.items.map((entry) => entry.id === 'block-1' ? { ...entry, storyBlock: { storyId: null } } : entry) }
    const ids = persosOf(detached).map((perso) => perso.id)
    expect(ids).toContain('block-1')
    expect(ids).not.toContain('text-1')
    expect(ids).not.toContain('block-2')
  })

  it('leaves out the story of a hidden block, with its items', () => {
    const scene = sceneWithStories()
    const hidden: EditorScene = { ...scene, items: scene.items.map((entry) => entry.id === 'block-1' ? { ...entry, visible: false } : entry) }
    const ids = persosOf(hidden).map((perso) => perso.id)
    expect(ids).not.toContain('block-1')
    expect(ids).not.toContain('text-1')
  })

  it('warns when a second block holds the same story, and builds that story once', () => {
    const scene = sceneWithStories()
    const twice: EditorScene = { ...scene, items: [...scene.items, item({ id: 'block-again', type: 'story', storyId: 'scene-layout', order: 'b', storyBlock: { storyId: 'story-1' } })] }
    const result = build(twice)
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain('EDITOR_V2_STORY_INSTANCE_UNSUPPORTED')
    expect(result.sceneDoc.stories[EDITOR_V2_STORY_ID]!.persos.filter((perso) => perso.id === 'text-1')).toHaveLength(1)
  })

  it('refuses a document that breaks a story rule', () => {
    const scene = sceneWithStories()
    const orphan: EditorScene = { ...scene, items: scene.items.map((entry) => entry.id === 'text-1' ? { ...entry, storyId: 'nowhere' } : entry) }
    const result = buildSceneDocV2(orphan)
    expect(result.ok).toBe(false)
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain('EDITOR_V2_STORY_INVALID')
  })
})
