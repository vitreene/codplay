import type { EditorScene } from '../../app/commands/types'
import { resolveDecorationStyleAtTime } from '../decor-resolution'
import { autoTextItems } from './with-auto-text-styles'

/**
 * The font faces the automatic sizes measure, as CSS font shorthands (`italic 700 16px "Inter"`).
 * The measure needs each of them loaded: otherwise it falls back, without a word, on another font.
 */
export function autoTextFontFaces(scene: EditorScene): string[] {
  const faces = autoTextItems(scene).flatMap(({ item, states }) => states.map((timeMs) => {
    const style = resolveDecorationStyleAtTime(scene, item, timeMs)
    const family = typeof style['font-family'] === 'string' ? style['font-family'].split(',')[0]?.trim().replace(/^['"]|['"]$/g, '') : undefined
    if (family === undefined || family === '') return null
    const weight = style['font-weight'] === 'bold' ? 700 : Number(style['font-weight']) || 400
    return `${style['font-style'] === 'italic' ? 'italic ' : ''}${weight} 16px "${family}"`
  }))
  return [...new Set(faces.filter((face): face is string => face !== null))]
}
