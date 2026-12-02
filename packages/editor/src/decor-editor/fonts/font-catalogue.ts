import { APPEARANCE_FONT_DEFINITIONS } from '../../../../elce/src/config/appearance/appearance-definitions'

/*
 * The fonts the Editor proposes: the list and the files of Elcé, for now. Every access goes through
 * this module, so that a shared resource can replace the source without touching the picker.
 */

/** Elcé's font files by path: `…/fonts/<directory>/<style>-<weight>.ttf`, as URLs Vite serves and builds. */
const FONT_FILES = import.meta.glob<string>('../../../../elce/src/assets/fonts/*/*.ttf', { query: '?url', import: 'default', eager: true })

const FONT_STYLES = ['normal', 'italic'] as const
const FONT_WEIGHTS = [400, 700] as const

/** The families of the catalogue, in the order proposed. */
export const FONT_FAMILIES: readonly string[] = APPEARANCE_FONT_DEFINITIONS.map(({ family }) => family)

/** One `@font-face` rule for each face (style and weight) of each family whose file exists. */
export function fontFaceCss(): string {
  return APPEARANCE_FONT_DEFINITIONS.flatMap(({ family, fontDirectory }) => FONT_STYLES.flatMap((style) => FONT_WEIGHTS.flatMap((weight) => {
    const url = FONT_FILES[`../../../../elce/src/assets/fonts/${fontDirectory}/${style}-${weight}.ttf`]
    return url === undefined
      ? []
      : [`@font-face { font-family: '${family}'; font-style: ${style}; font-weight: ${weight}; font-display: swap; src: url('${url}') format('truetype'); }`]
  }))).join('\n')
}

/** Declares the faces in the page, once: the scene and the picker share them. */
export function installFonts(): void {
  if (document.getElementById('editor-fonts') !== null) return
  const style = document.createElement('style')
  style.id = 'editor-fonts'
  style.textContent = fontFaceCss()
  document.head.appendChild(style)
}
