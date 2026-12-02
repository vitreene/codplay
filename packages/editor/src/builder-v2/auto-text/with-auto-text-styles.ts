import type { Decor, EditorScene, Item } from '../../app/commands/types'
import { resolveCustomStyle, resolveDecorationStyleAtTime } from '../decor-resolution'
import type { BuilderDiagnostic } from '../types'
import { autoTextStyle, type AutoTextContext, type AutoTextStyle } from './auto-text-style'
import { resolveBlockSizeAtTime } from './block-size'

/**
 * The scene as the Builder compiles it, with the size of every text that asks for an automatic
 * one written in its decor states (`Content.textAutoSize`). The document keeps only the intention:
 * the size is recomputed at each compilation, from the text, the font and the block it fills.
 *
 * One state is computed at each keyframe time of the item, with the block in force then, so that
 * the size follows a block that changes: it passes from one state to the next as any style value.
 * What a `custom` rule sets is left to it, which prevails over the computed size.
 */
export function withAutoTextStyles(scene: EditorScene, context: AutoTextContext): Readonly<{ scene: EditorScene; diagnostics: BuilderDiagnostic[] }> {
  const diagnostics: BuilderDiagnostic[] = []
  const decors: Record<string, Decor> = { ...scene.decors }
  const sized = new Map(autoTextItems(scene).map((entry) => [entry.item.id, entry]))
  const items = scene.items.map((item) => {
    const entry = sized.get(item.id)
    if (entry === undefined) return item
    const { text } = entry
    const states = entry.states.map((timeMs) => ({ timeMs, block: resolveBlockSizeAtTime(scene, item, timeMs) }))
    if (states.some((state) => state.block === null)) {
      diagnostics.push({
        level: 'warning',
        code: 'EDITOR_V2_AUTO_TEXT_BLOCK_UNKNOWN',
        message: `The block of the text '${item.id}' has no known size, its automatic text size is not applied.`,
        context: { itemId: item.id },
      })
      return item
    }
    const overrides = new Map(states.map(({ timeMs }) => {
      const computed: Record<string, unknown> = { ...autoTextStyleAt(scene, item, text, timeMs, context)! }
      for (const property of customPropertiesUpTo(scene, item, timeMs)) delete computed[property]
      return [timeMs, computed] as const
    }))
    const write = (decorId: string, timeMs: number, ownerId: string): string => {
      const decor = scene.decors[decorId]
      const id = `${decorId}@auto:${item.id}:${ownerId}`
      decors[id] = { ...decor, id, style: { ...decor?.style, ...overrides.get(timeMs) as Record<string, string> } }
      return id
    }
    if (item.keyframes.length === 0) return { ...item, initialDecorId: write(item.initialDecorId, 0, 'initial') }
    return { ...item, keyframes: item.keyframes.map((keyframe) => ({ ...keyframe, decorId: write(keyframe.decorId, keyframe.timeMs, keyframe.id) })) }
  })
  return { scene: { ...scene, items, decors }, diagnostics }
}

/** The automatic size of a text at one time, from its font and its block then; null when the block has no known size. */
export function autoTextStyleAt(scene: EditorScene, item: Item, text: string, timeMs: number, context: AutoTextContext): AutoTextStyle | null {
  const block = resolveBlockSizeAtTime(scene, item, timeMs)
  return block === null ? null : autoTextStyle(text, resolveDecorationStyleAtTime(scene, item, timeMs), block, context)
}

/** The texts that ask for an automatic size, with their text and the times of their states. */
export function autoTextItems(scene: EditorScene): Array<Readonly<{ item: Item; text: string; states: number[] }>> {
  return scene.items.flatMap((item) => {
    const content = scene.contents[item.contentId ?? '']
    const text = content?.textAutoSize?.enabled === true ? content.text : undefined
    return item.type !== 'text' || text === undefined || text === '' ? [] : [{ item, text, states: statesOf(item) }]
  })
}

/** The times where an item has a state: each of its keyframes, or its initial state alone. */
function statesOf(item: Item): number[] {
  return item.keyframes.length === 0 ? [0] : [...new Set(item.keyframes.map((keyframe) => keyframe.timeMs))].sort((left, right) => left - right)
}

/** The properties that `custom` rules set on an item up to one time: they stay as the author wrote them. */
function customPropertiesUpTo(scene: EditorScene, item: Item, timeMs: number): string[] {
  const decorIds = [item.initialDecorId, ...item.keyframes.filter((keyframe) => keyframe.timeMs <= timeMs).map((keyframe) => keyframe.decorId)]
  return decorIds.flatMap((decorId) => Object.keys(resolveCustomStyle(scene.decors[decorId]?.custom)))
}
