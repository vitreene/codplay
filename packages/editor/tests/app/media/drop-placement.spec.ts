import { describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import type { EditorScene } from '../../../src/app/commands/types'
import { controllerMachine } from '../../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../../src/app/facades/editor-actions-facade'
import { mediaDropPlacement } from '../../../src/app/media/scene-drop/drop-placement'
import { createEmptyEditorScene } from '../../../src/app/scenes/editor-scene'

/** A 16:9 scene, 100 cqw wide and 56.25 cqw high. */
const SCENE_HEIGHT_CQW = 56.25
const LANDSCAPE = { width: 1600, height: 900 }
const PORTRAIT = { width: 900, height: 1600 }

/** The real scene of an editor with a free root (`transform`) or the fine root grid, holding a grid capsule and a list. */
function sceneWithCapsules(mode: 'transform' | 'fine-grid'): EditorScene {
  const controller = createActor(controllerMachine).start()
  const actions = new EditorActionsFacade(controller)
  actions.loadScene(createEmptyEditorScene('Drop'))
  actions.setRootPlacementMode(mode)
  const geometry = { translate: { x: 5, y: 5 }, width: 20, height: 20 }
  actions.runTransaction([
    { name: 'createCapsule', args: { itemId: 'grid', geometry, capsuleDef: { kind: 'grille', distribution: { mode: 'sequential' } }, introTimeMs: 0 } },
    { name: 'createCapsule', args: { itemId: 'list', geometry, capsuleDef: { kind: 'liste', distribution: { mode: 'sequential' } }, introTimeMs: 0 } },
    { name: 'createItem', args: { itemId: 'plain', geometry, introTimeMs: 0 } },
  ])
  const scene = controller.getSnapshot().context.scene!
  actions.destroy()
  controller.stop()
  return scene
}

describe('placement of a media dropped on the scene', () => {
  const at = (point: { x: number; y: number }, media: { width: number | null; height: number | null } = LANDSCAPE, selectedItemIds: string[] = [], scene = sceneWithCapsules('transform')) =>
    mediaDropPlacement({ scene, selectedItemIds, media, point, sceneHeightCqw: SCENE_HEIGHT_CQW })

  it('centers the media on the drop point at the root, in the proportions of the media and a bounded size', () => {
    expect(at({ x: 50, y: 28.125 })).toEqual({ geometry: { translate: { x: 30, y: 16.88 }, width: 40, height: 22.5 } })
    expect(at({ x: 50, y: 28.125 }, PORTRAIT)).toEqual({ geometry: { translate: { x: 41.56, y: 13.13 }, width: 16.88, height: 30 } })
  })

  it('keeps the media inside the scene', () => {
    expect(at({ x: 1, y: 1 }).geometry.translate).toEqual({ x: 0, y: 0 })
    expect(at({ x: 99, y: 55 }).geometry.translate).toEqual({ x: 60, y: 33.75 })
  })

  it('gives a media of unknown size a default size', () => {
    expect(at({ x: 50, y: 28.125 }, { width: null, height: null }).geometry).toMatchObject({ width: 30, height: 20 })
  })

  it('does not use the drop point when the selected capsule places the media', () => {
    expect(at({ x: 50, y: 28.125 }, LANDSCAPE, ['grid'])).toEqual({ geometry: {} })
  })

  it('gives the size, without a position, to a media that goes into a list', () => {
    expect(at({ x: 50, y: 28.125 }, LANDSCAPE, ['list'])).toEqual({ geometry: { width: 40, height: 22.5 } })
  })

  it('places a selected plain item the same way: the media goes beside it, at the root', () => {
    expect(at({ x: 50, y: 28.125 }, LANDSCAPE, ['plain']).geometry.translate).toEqual({ x: 30, y: 16.88 })
  })

  it('traces a zone around the drop point on the fine root grid, one cell being 0.625 cqw', () => {
    const fine = sceneWithCapsules('fine-grid')
    expect(at({ x: 50, y: 28.125 }, LANDSCAPE, [], fine)).toEqual({ geometry: {}, area: { row: 28, col: 49, rowSpan: 36, colSpan: 64 } })
    expect(at({ x: 0, y: 0 }, LANDSCAPE, [], fine).area).toMatchObject({ row: 1, col: 1 })
    expect(at({ x: 100, y: 56.25 }, LANDSCAPE, [], fine).area).toMatchObject({ row: 55, col: 97 })
    expect(at({ x: 50, y: 28.125 }, LANDSCAPE, ['grid'], fine)).toEqual({ geometry: {} })
  })
})
