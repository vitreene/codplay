import { describe, expect, it } from 'vitest'
import { buildSceneDocV2 } from '../../src/builder-v2'
import { autoTextFontFaces } from '../../src/builder-v2/auto-text/auto-text-fonts'
import { withAutoTextStyles } from '../../src/builder-v2/auto-text/with-auto-text-styles'
import { resolveBlockSizeAtTime } from '../../src/builder-v2/auto-text/block-size'
import { resolveDecorationStyleAtTime } from '../../src/builder-v2/decor-resolution'
import type { AutoTextContext } from '../../src/builder-v2'
import type { Decor, EditorScene, Item, Keyframe, Zone } from '../../src/app/commands/types'

/** A measure of its own: every glyph is half as wide as the font size. */
const CONTEXT: AutoTextContext = { referenceWidthPx: 1000, measure: ({ text, fontSizePx }) => ({ widthPx: text.length * fontSizePx * 0.5 }) }

type TextSceneOptions = Readonly<{
  text?: string
  enabled?: boolean
  decors?: Record<string, Decor>
  keyframes?: Keyframe[]
  initialDecorId?: string
  parentId?: string | null
  extraItems?: Item[]
  zones?: Record<string, Zone>
}>

/** One text item whose decors and keyframes the test gives. */
function textScene(options: TextSceneOptions = {}): EditorScene {
  const { text = 'Rapport', enabled = true, decors = {}, keyframes = [], initialDecorId = 'first', parentId = null, extraItems = [], zones = {} } = options
  return {
    id: 'auto-text',
    meta: { title: 'Auto text', durationMs: 4_000, durationSource: 'arbitrary', timeUnit: 'ms', capsuleOrder: 'forward' },
    rootDecorId: 'root',
    decors: { root: { id: 'root' }, first: { id: 'first', offset: { translate: { x: 10, y: 10 }, width: 40, height: 10 } }, ...decors },
    contents: { c1: { id: 'c1', type: 'text', text, ...(enabled ? { textAutoSize: { enabled: true } } : {}) } },
    items: [{ id: 'title', type: 'text', parentId, order: 'a', visible: true, contentId: 'c1', initialDecorId, keyframes }, ...extraItems],
    zones,
    markerTracks: {},
  }
}

const styleOf = (scene: EditorScene, timeMs: number) => resolveDecorationStyleAtTime(scene, scene.items.find((item) => item.id === 'title')!, timeMs)
const sizeOf = (style: Record<string, unknown>) => Number.parseFloat(String(style['font-size']))

describe('automatic text size in the compiled scene', () => {
  it('writes the size, the line height and the stretch of a text that asks for them', () => {
    const { scene } = withAutoTextStyles(textScene(), CONTEXT)
    const style = styleOf(scene, 0)
    expect(String(style['font-size'])).toMatch(/cqw$/)
    expect(style['line-height']).toBe(1.2)
    expect(style['font-stretch']).toBeDefined()
  })

  it('leaves untouched a text that does not ask for it, and the document itself', () => {
    const asked = textScene()
    withAutoTextStyles(asked, CONTEXT)
    expect(asked.decors.first).toEqual({ id: 'first', offset: { translate: { x: 10, y: 10 }, width: 40, height: 10 } })
    const notAsked = textScene({ enabled: false })
    expect(withAutoTextStyles(notAsked, CONTEXT).scene).toEqual(notAsked)
  })

  it('makes a bigger block give a bigger text', () => {
    const narrow = styleOf(withAutoTextStyles(textScene({ decors: { first: { id: 'first', offset: { width: 20, height: 5 } } } }), CONTEXT).scene, 0)
    const wide = styleOf(withAutoTextStyles(textScene({ decors: { first: { id: 'first', offset: { width: 80, height: 20 } } } }), CONTEXT).scene, 0)
    expect(sizeOf(wide)).toBeGreaterThan(sizeOf(narrow))
  })

  it('lets a custom rule that sets the size prevail over the computed one', () => {
    const { scene } = withAutoTextStyles(textScene({ decors: { first: { id: 'first', offset: { width: 40, height: 10 }, custom: 'font-size: 3cqw' } } }), CONTEXT)
    expect(styleOf(scene, 0)['font-size']).toBe('3cqw')
    expect(styleOf(scene, 0)['line-height']).toBe(1.2)
  })

  it('computes a state at each keyframe with the block in force, so that the size follows the block', () => {
    const decors = {
      small: { id: 'small', offset: { width: 20, height: 5 } },
      large: { id: 'large', offset: { width: 80, height: 20 } },
    }
    const keyframes: Keyframe[] = [{ id: 'k1', timeMs: 0, decorId: 'small' }, { id: 'k2', timeMs: 2_000, decorId: 'large' }]
    const { scene } = withAutoTextStyles(textScene({ decors, keyframes, initialDecorId: 'small' }), CONTEXT)
    expect(sizeOf(styleOf(scene, 2_000))).toBeGreaterThan(sizeOf(styleOf(scene, 0)))
  })

  it('warns, and keeps the author size, when the block has no known size', () => {
    const scene = textScene({ decors: { first: { id: 'first', offset: { width: 40 } } } })
    const result = withAutoTextStyles(scene, CONTEXT)
    expect(result.diagnostics.map((diagnostic) => [diagnostic.level, diagnostic.code])).toEqual([['warning', 'EDITOR_V2_AUTO_TEXT_BLOCK_UNKNOWN']])
    expect(result.scene).toEqual(scene)
  })

  it('reaches the built scene as the style of the item', () => {
    const result = buildSceneDocV2(textScene(), new Map(), undefined, CONTEXT)
    expect(result.ok).toBe(true)
    expect(JSON.stringify(result.ok ? result.sceneDoc : null)).toMatch(/"font-size":"[\d.]+cqw"/)
  })

  it('does not size anything when the compilation gives no context', () => {
    const result = buildSceneDocV2(textScene())
    expect(JSON.stringify(result.ok ? result.sceneDoc : null)).not.toMatch(/"font-size"/)
  })
})

describe('size of the block an item fills', () => {
  const capsule = (decorId: string, grid: NonNullable<Item['capsule']>['grid']): Item => ({
    id: 'caps', type: 'capsule', parentId: null, order: 'a', visible: true, contentId: null, initialDecorId: decorId, keyframes: [],
    capsule: { kind: 'grille', distribution: { mode: 'sequential' }, grid },
  })

  it('is the width and the height of its pose', () => {
    const scene = textScene()
    expect(resolveBlockSizeAtTime(scene, scene.items[0]!, 0)).toEqual({ widthCqw: 40, heightCqw: 10 })
  })

  it('is unknown when the pose sets only one of them', () => {
    const scene = textScene({ decors: { first: { id: 'first', offset: { width: 40 } } } })
    expect(resolveBlockSizeAtTime(scene, scene.items[0]!, 0)).toBeNull()
  })

  it('eases between two pose keyframes as the pose does', () => {
    const decors = { a: { id: 'a', offset: { width: 20, height: 10 } }, b: { id: 'b', offset: { width: 60, height: 10 } } }
    const keyframes: Keyframe[] = [{ id: 'k1', timeMs: 0, decorId: 'a' }, { id: 'k2', timeMs: 1_000, decorId: 'b', transitionIn: { kind: 'interpolated', durationMs: 1_000, easing: 'linear' } }]
    const scene = textScene({ decors, keyframes, initialDecorId: 'a' })
    expect(resolveBlockSizeAtTime(scene, scene.items[0]!, 500)?.widthCqw).toBeCloseTo(40, 6)
  })

  it('is the cell of its capsule: the capsule size shared among the tracks, less the gutters', () => {
    const decors = { box: { id: 'box', offset: { width: 60, height: 20 } }, cellPose: { id: 'cellPose', cell: { row: 1, col: 2 } } }
    const base = textScene({ decors: { ...decors, first: { id: 'first', cell: { row: 1, col: 2 } } }, parentId: 'caps', extraItems: [capsule('box', { rows: 2, cols: 3, gap: { row: 2, col: 3 } })] })
    // 60 cqw over three columns with two gutters of 3: (60 - 6) / 3 = 18; 20 cqw over two rows with one gutter of 2: (20 - 2) / 2 = 9.
    expect(resolveBlockSizeAtTime(base, base.items[0]!, 0)).toEqual({ widthCqw: 18, heightCqw: 9 })
  })

  it('is the whole scene frame less nothing for a zone of the root grid that spans it', () => {
    const zones: Record<string, Zone> = {
      z: { id: 'z', capsuleId: null, name: 'Z', surfaces: { portrait: { row: 1, col: 1, rowSpan: 1, colSpan: 1 }, landscape: { row: 1, col: 1, rowSpan: 1, colSpan: 1 } } },
    }
    const scene = { ...textScene({ decors: { first: { id: 'first', zoneId: 'z' } }, zones }), rootCapsule: { kind: 'grille', distribution: { mode: 'sequential' }, grid: { rows: 1, cols: 1 } } } as EditorScene
    expect(resolveBlockSizeAtTime(scene, scene.items[0]!, 0)).toEqual({ widthCqw: 100, heightCqw: 100 * 9 / 16 })
  })
})

describe('font faces to load before measuring', () => {
  it('lists the face of each text that asks for an automatic size, once', () => {
    const decors = { first: { id: 'first', offset: { width: 40, height: 10 }, style: { 'font-family': "'Merriweather', serif", 'font-weight': 'bold', 'font-style': 'italic' } } }
    expect(autoTextFontFaces(textScene({ decors }))).toEqual(['italic 700 16px "Merriweather"'])
  })

  it('lists nothing for a text without a font family, or that does not ask', () => {
    expect(autoTextFontFaces(textScene())).toEqual([])
    expect(autoTextFontFaces(textScene({ enabled: false, decors: { first: { id: 'first', style: { 'font-family': 'Inter' } } } }))).toEqual([])
  })
})
