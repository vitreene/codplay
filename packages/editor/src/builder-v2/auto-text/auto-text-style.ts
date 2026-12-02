import { computeTextAutoSize, computeTextAutoSizeWithMeasurer, type MeasureLine } from '@codplay/text-auto-size'
import type { BlockSize } from './block-size'

/** What a compilation needs to size a text: the width of the render frame in px, and how to measure a line. */
export type AutoTextContext = Readonly<{
  /** Width of the scene frame at compilation: the reference of the readability floor (px) and of the cqw. */
  referenceWidthPx: number
  /** Measures a line; absent, the canvas of the page measures it. */
  measure?: MeasureLine
}>

/** The style properties the automatic size writes: size in cqw, the forced line height, the stretch. */
export type AutoTextStyle = Readonly<{ 'font-size': string; 'line-height': number; 'font-stretch': string }>

const DEFAULT_FAMILY = 'sans-serif'

/** Text size that fills a block, from the font its style resolves to. */
export function autoTextStyle(
  text: string,
  style: Readonly<Record<string, unknown>>,
  block: BlockSize,
  context: AutoTextContext,
): AutoTextStyle {
  const input = {
    text,
    font: { family: fontFamilyOf(style['font-family']), weight: fontWeightOf(style['font-weight']), style: style['font-style'] === 'italic' ? 'italic' as const : 'normal' as const },
    blockWidthCqw: block.widthCqw,
    blockHeightCqw: block.heightCqw,
    referenceWidthPx: context.referenceWidthPx,
  }
  const result = context.measure === undefined ? computeTextAutoSize(input) : computeTextAutoSizeWithMeasurer(input, context.measure)
  return { 'font-size': `${Number(result.fontSizeCqw.toFixed(4))}cqw`, 'line-height': result.lineHeight, 'font-stretch': result.fontStretch }
}

/** First family of a CSS font-family value, without its quotes. */
function fontFamilyOf(value: unknown): string {
  const first = typeof value === 'string' ? value.split(',')[0]?.trim().replace(/^['"]|['"]$/g, '') : undefined
  return first === undefined || first === '' ? DEFAULT_FAMILY : first
}

/** A CSS font-weight as the number the measure takes. */
function fontWeightOf(value: unknown): number {
  if (typeof value === 'number') return value
  if (value === 'bold') return 700
  const numeric = Number(value)
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 400
}
