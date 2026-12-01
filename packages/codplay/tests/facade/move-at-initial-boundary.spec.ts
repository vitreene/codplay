/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay, type CodPlayFrameScheduler, type CodPlayInstance, type SceneDoc } from '../../src'

/** Creates a scheduler whose frame advancement stays under test control. */
function createManualScheduler(): CodPlayFrameScheduler {
  return {
    request: () => 1,
    cancel: () => undefined,
  }
}

/**
 * Two containers under the scene root, an item moved from the first to the second by a timed
 * `move` triggered at `startAt`, and a second perso whose style alone changes at 0.
 */
function createScene(startAt: number, path: boolean): SceneDoc {
  return {
    id: 'move-at-initial-boundary',
    name: 'move-at-initial-boundary',
    stories: {
      main: {
        id: 'main',
        name: 'main',
        persos: [
          { id: 'root', name: 'root', type: 'list', initial: { move: '@root', tag: 'div' }, actions: {} },
          { id: 'source', name: 'source', type: 'list', initial: { move: 'root', tag: 'div', attr: { 'data-test': 'source' } }, actions: {} },
          { id: 'destination', name: 'destination', type: 'list', initial: { move: 'root', tag: 'div', attr: { 'data-test': 'destination' } }, actions: {} },
          {
            id: 'item',
            name: 'item',
            type: 'tag',
            initial: { move: 'source', tag: 'div', attr: { 'data-test': 'item' } },
            actions: {
              transfer: {
                move: {
                  target: 'destination',
                  transition: { duration: 2_000, ...(path ? { path: 'M 0 0 A 0.5 0.5 0 0 1 1 0' } : {}) },
                },
              },
            },
          },
          {
            id: 'styled',
            name: 'styled',
            type: 'tag',
            initial: { move: 'root', tag: 'div', attr: { 'data-test': 'styled' }, style: { opacity: 1 } },
            actions: { tint: { style: { opacity: 0.5 } } },
          },
        ],
        eventimes: [{ name: 'transfer', startAt }, { name: 'tint', startAt: 0 }],
      },
    },
  } as unknown as SceneDoc
}

/**
 * What the instance shows: the item's container and applied style, its active motion segment and
 * progress, and the tinted style. An item at rest in the motion graph shows as one with no segment.
 */
function presentedFrame(instance: CodPlayInstance, root: HTMLElement) {
  const item = root.querySelector<HTMLElement>('[data-test="item"]')
  const motion = instance.presentation.get()?.items.find((entry) => entry.itemId.includes('item'))
  return {
    itemContainer: item?.parentElement?.closest('[data-test]')?.getAttribute('data-test') ?? null,
    itemInDocument: item !== null && root.contains(item),
    itemStyle: item?.style.cssText,
    activeMotion: motion?.activeSegmentId === undefined ? null : { progress: motion.progress, pose: motion.pose },
    styledOpacity: root.querySelector<HTMLElement>('[data-test="styled"]')?.style.opacity,
  }
}

describe('move occurrence at the initial boundary', () => {
  let codplay: CodPlay | undefined

  afterEach(() => {
    codplay?.destroy()
    codplay = undefined
    document.body.replaceChildren()
  })

  /** Builds one scene and creates its instance on a fresh root. */
  function create(startAt: number, path: boolean): { instance: CodPlayInstance; root: HTMLElement } {
    const root = document.createElement('main')
    document.body.append(root)
    codplay = new CodPlay({ frameScheduler: createManualScheduler(), pauseOnDocumentHidden: false })
    const build = codplay.build({ scene: createScene(startAt, path) })
    if (!build.ok) throw new Error(JSON.stringify(build.diagnostics))
    const instance = codplay.instances.create({
      instanceId: `move-at-${startAt}-${path ? 'path' : 'straight'}`,
      compiledScene: build.compiledScene,
      functions: build.functions,
      root,
    })
    return { instance, root }
  }

  it.each([
    { path: false },
    { path: true },
  ])('presents the instant 0 before Play when a move starts at 0 (path: $path), and seek(0) restores it', async ({ path }) => {
    const { instance, root } = create(0, path)
    const initial = presentedFrame(instance, root)

    expect(initial.itemInDocument).toBe(true)
    expect(initial.styledOpacity).toBe('0.5')
    expect(initial.activeMotion?.progress).toBe(0)

    // The first engine position sets the clock origin, as in the flip-stress facade test.
    codplay!.engine.advance(0)
    await instance.telco.play()
    codplay!.engine.advance(1_000)
    const playing = instance.presentation.get()?.items.find((entry) => entry.itemId.includes('item'))
    expect(playing?.progress).toBeGreaterThan(0)
    expect(playing?.progress).toBeLessThan(1)

    await instance.telco.seek(0)
    expect(presentedFrame(instance, root)).toEqual(initial)
    await instance.telco.seek(1_500)
    await instance.telco.seek(0)
    expect(presentedFrame(instance, root)).toEqual(initial)
  })

  it('presents the instant 0 before Play when the move starts at 1 ms, and seek(0) restores it', async () => {
    const { instance, root } = create(1, false)
    const initial = presentedFrame(instance, root)

    expect(initial.itemInDocument).toBe(true)
    expect(initial.itemContainer).toBe('source')
    expect(initial.styledOpacity).toBe('0.5')

    await instance.telco.seek(1_500)
    await instance.telco.seek(0)
    expect(presentedFrame(instance, root)).toEqual(initial)
  })
})
