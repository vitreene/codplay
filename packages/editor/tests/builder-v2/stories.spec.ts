/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay } from 'codplay'
import { CompiledSceneCodec } from 'codplay/scene/compiled'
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

type Occurrence = { name: string; startAt: number; events?: Occurrence[] }

/** The occurrences of a tree with their dates, each the sum of the `startAt` on its path (the CodPlay contract). */
function absoluteOccurrences(eventimes: readonly unknown[] | undefined, parentMs = 0): Array<{ name: string; startAt: number }> {
  return ((eventimes ?? []) as Occurrence[]).flatMap((event) => [
    { name: event.name, startAt: parentMs + event.startAt },
    ...absoluteOccurrences(event.events, parentMs + event.startAt),
  ])
}

/** The persos of every StoryDoc of the build, the main one first. */
function persosOf(scene: EditorScene) {
  return Object.values(build(scene).sceneDoc.stories).flatMap((story) => story.persos)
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
      const story = Object.values(result.sceneDoc.stories).find((candidate) => candidate.persos.some((perso) => perso.id === 'text-1'))!
      const names = Object.keys(story.persos.find((perso) => perso.id === 'text-1')!.actions)
      return absoluteOccurrences(story.eventimes)
        .filter((event) => names.includes(event.name)).map((event) => event.startAt - result.preRollMs).sort((a, b) => a - b)
    }
    const flat = startAt(flatScene())
    expect(flat.length).toBeGreaterThan(0)
    expect(startAt(sceneWithStories())).toEqual(flat.map((time) => time + 2000))
  })

  it('writes each story instance as one tree: enter at its zero, its occurrences relative to it, end at its duration', () => {
    const result = build(sceneWithStories())
    const story = Object.values(result.sceneDoc.stories).find((candidate) => candidate.persos.some((perso) => perso.id === 'text-1'))!
    const [root, ...others] = (story.eventimes ?? []) as Occurrence[]
    expect(others).toEqual([])
    expect(root!.name).toBe('story-1:start')
    // The root is the player zero: the intro of the block (2 s), earlier by the lead-in of the instance.
    expect(root!.startAt).toBeLessThanOrEqual(2000 + result.preRollMs)
    const children = root!.events ?? []
    expect(children.every((child) => child.startAt >= 0)).toBe(true)
    const end = absoluteOccurrences([root]).find((event) => event.name === 'story-1:end')!
    expect(end.startAt - result.preRollMs).toBe(4000)
    // The CodPlay codec, which checks `startAt >= 0` at each node, accepts the compiled scene.
    owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS })
    const compiled = owner.build({ scene: result.sceneDoc })
    if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
    const codec = new CompiledSceneCodec()
    expect(codec.decode(codec.encode(compiled.compiledScene)).ok).toBe(true)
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
    const classOf = (id: string) => (persosOf(sceneWithStories()).find((perso) => perso.id === id)!.initial as { className: string }).className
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

  describe('a story held by two blocks', () => {
    /** Story 1 is shown by `block-1` (2 s to 4 s) and by `block-again` (6 s to 8 s) of a longer scene. */
    function heldTwice(): EditorScene {
      const scene = sceneWithStories()
      return {
        ...scene,
        meta: { ...scene.meta, durationMs: 10000 },
        items: [...scene.items, item({ id: 'block-again', type: 'story', storyId: 'scene-layout', order: 'b', storyBlock: { storyId: 'story-1' }, keyframes: bounds('block-again', 6000, 8000) })],
      }
    }

    it('builds the story for each block: the first keeps the ids of its items, the copy gets ids of its own', () => {
      const result = build(heldTwice())
      expect(result.diagnostics.filter((diagnostic) => diagnostic.level === 'error')).toEqual([])
      const docs = result.sceneDoc.stories
      const idsOf = (docId: string) => docs[docId]!.persos.map((perso) => perso.id)
      expect(idsOf('story-1')).toEqual(expect.arrayContaining(['text-1', 'block-2', 'block-2-canvas']))
      expect(idsOf('story-1--1')).toEqual(expect.arrayContaining(['text-1--1', 'block-2--1', 'block-2-canvas--1']))
      expect(idsOf('story-main')).toEqual(expect.arrayContaining(['block-1', 'block-1-canvas', 'block-again', 'block-again-canvas']))
      const all = Object.values(docs).flatMap((story) => story.persos.map((perso) => perso.id))
      expect(new Set(all).size).toBe(all.length)
      // Story 2 is held by the block of each instance of story 1: it has an instance for each.
      expect(idsOf('story-2--1')).toEqual(expect.arrayContaining(['text-2--1']))
    })

    it('places the copy on the canvas of its block, and lets the author edit the first instance only', () => {
      const persos = Object.fromEntries(Object.values(build(heldTwice()).sceneDoc.stories).flatMap((story) => story.persos.map((perso) => [perso.id, perso.initial as { move: { target: string }; attr?: Record<string, string> }])))
      expect(persos['text-1']!.move.target).toBe('block-1-canvas')
      expect(persos['text-1--1']!.move.target).toBe('block-again-canvas')
      // The second story of the copy sits on the canvas of the block of the copy of story 1.
      expect(persos['text-2--1']!.move.target).toBe('block-2-canvas--1')
      expect(persos['block-2-canvas--1']!.move.target).toBe('block-2--1')
      expect(persos['text-1']!.attr).toEqual({ 'data-item-id': 'story-main:text-1' })
      expect(persos['text-1--1']!.attr).toEqual({})
    })

    it('shows the copy while its own block is shown, from its own intro, in the real runtime', async () => {
      const scene = heldTwice()
      const result = build(scene)
      owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS })
      const compiled = owner.build({ scene: result.sceneDoc })
      if (!compiled.ok) throw new Error(JSON.stringify(compiled.diagnostics))
      const root = document.createElement('div')
      document.body.append(root)
      const instance = owner.instances.create({ instanceId: scene.id, ...compiled, root })
      const opacity = (node: Element | null | undefined) => node === null || node === undefined ? null : Number(getComputedStyle(node as HTMLElement).opacity || 1)
      const firstText = () => root.querySelector(`[data-item-id="${EDITOR_V2_STORY_ID}:text-1"]`)
      const copyText = () => root.querySelector(`[data-item-id="${EDITOR_V2_STORY_ID}:block-again"] .editor-story-canvas > *`)
      const at = async (sceneMs: number) => { await instance.telco.seek(sceneMs + result.preRollMs) }

      await at(3000)   // the text of the first instance shows (2.5 s to 3.5 s); the copy has not begun
      expect([opacity(firstText()), opacity(copyText())]).toEqual([1, 0])
      await at(7000)   // the copy shows (6.5 s to 7.5 s); the first instance is over
      expect([opacity(firstText()), opacity(copyText())]).toEqual([0, 1])
    })
  })

  it('refuses a document that breaks a story rule', () => {
    const scene = sceneWithStories()
    const orphan: EditorScene = { ...scene, items: scene.items.map((entry) => entry.id === 'text-1' ? { ...entry, storyId: 'nowhere' } : entry) }
    const result = buildSceneDocV2(orphan)
    expect(result.ok).toBe(false)
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toContain('EDITOR_V2_STORY_INVALID')
  })
})
