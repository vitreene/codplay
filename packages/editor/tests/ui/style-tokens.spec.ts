/** @vitest-environment node */

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

/** The stylesheets of the editor panels, whose colours come from the style tokens. */
const SHEETS = [
  'app/layout/app-layout.css',
  'decor-editor/decor-editor.css',
  'capsule-editor/capsule-editor.css',
  'app/media/media-bin.css',
  'ui/ui.css',
  'decor-editor/fonts/font-picker.css',
]
const TOKENS = 'ui/style-tokens.css'
const COLOR_LITERAL = /#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch)\(/

/** Reads one stylesheet of `src/` without its comments. */
function read(path: string): string {
  return readFileSync(new URL(`../../src/${path}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
}

describe('style tokens', () => {
  it.each(SHEETS)('keeps no colour literal in %s: colours are tokens', (sheet) => {
    expect(read(sheet).match(COLOR_LITERAL)).toBeNull()
  })

  it('defines every editor token the sheets use', () => {
    const defined = new Set([...read(TOKENS).matchAll(/(--editor-[\w-]+)\s*:/g)].map((match) => match[1]))
    const used = SHEETS.flatMap((sheet) => [...read(sheet).matchAll(/var\((--editor-[\w-]+)/g)].map((match) => match[1]!))
    expect(used.length).toBeGreaterThan(0)
    expect(used.filter((token) => !defined.has(token))).toEqual([])
  })

  it('writes colours only in the tokens file', () => {
    expect(read(TOKENS).match(COLOR_LITERAL)).not.toBeNull()
  })
})
