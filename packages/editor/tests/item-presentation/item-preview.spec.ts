/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest'
import { CodPlay, type SceneDoc } from 'codplay'
import { EDITOR_ENGINE_OPTIONS } from '../../src/item-presentation/engine-options'
import { itemPreviewInverse } from '../../src/item-presentation/item-preview'

/** One item moved along a curve between 300 and 1300 ms, oriented on the path or not. */
function scene(orientToPath: boolean): SceneDoc {
  return {
    id: 'item-preview-test',
    stories: { main: {
      id: 'main',
      persos: [{
        id: 'item', type: 'tag',
        initial: {
          move: '@root', tag: 'div', content: 'Moved item',
          attr: { 'data-item-id': 'main:item' },
          style: { x: 10, y: 10, width: 20, height: 20, rotate: 30, 'transform-origin': '0% 0%' },
        },
        actions: {
          pose: {
            style: { x: { from: 10, to: 60, duration: 1000 }, y: { from: 10, to: 25, duration: 1000 } },
            move: { target: '@root', transition: { duration: 1000, path: 'M 0 0 A 0.7 0.7 0 0 1 1 0', orientToPath } },
          },
        },
      }],
      eventimes: [{ name: 'pose', startAt: 300 }],
    } },
  }
}

describe('Editor item preview inverse', () => {
  const owners: CodPlay[] = []
  afterEach(() => { owners.splice(0).forEach((owner) => owner.destroy()); document.body.replaceChildren() })

  /** Reads the published item and the inline transform of its frame at one time. */
  async function presentedAt(orientToPath: boolean, timeMs: number) {
    const owner = new CodPlay({ engine: EDITOR_ENGINE_OPTIONS })
    owners.push(owner)
    const built = owner.build({ scene: scene(orientToPath) })
    if (!built.ok) throw new Error('build')
    const root = document.createElement('div')
    document.body.append(root)
    const instance = owner.instances.create({ instanceId: `preview-${orientToPath}-${timeMs}`, ...built, root })
    await instance.telco.seek(timeMs)
    const item = instance.presentation.get()?.items.find((entry) => entry.itemId === 'main:item')
    const frame = root.querySelector<HTMLElement>('[data-item-id="main:item"]')!
    return { item, inlineTransform: frame.style.transform }
  }

  it('undoes the published pose while motion writes it on the frame', async () => {
    const during = await presentedAt(false, 800)
    expect(during.item?.representation).toBe('local')
    expect(during.inlineTransform).toMatch(/^matrix\(/)
    expect(itemPreviewInverse(during.item!)).toMatch(/^matrix\(/)
  })

  it('leaves the preview to the private rule once the frame shows its own geometry again', async () => {
    const after = await presentedAt(false, 1310)
    expect(after.item?.representation).toBe('source')
    expect(after.inlineTransform).toBe('')
    expect(itemPreviewInverse(after.item!)).toBeUndefined()
  })

  it('keeps undoing the oriented pose that stays written after its segment', async () => {
    const after = await presentedAt(true, 1310)
    expect(after.item?.representation).toBe('local')
    expect(after.inlineTransform).toMatch(/^matrix\(/)
    expect(itemPreviewInverse(after.item!)).toMatch(/^matrix\(/)
  })
})
