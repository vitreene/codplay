import { appearanceThemeCssAssetUrl } from './appearance-theme-styles'

export interface AppearanceThemeCssLinks {
  readonly loaded: Promise<void>
  readonly remove: () => void
}

/** Loads authored appearance CSS assets into the player document before scene initialization. */
export function loadAppearanceThemeCssLinks(
  ownerDocument: Document,
  assetPaths: readonly string[],
): AppearanceThemeCssLinks {
  if (ownerDocument.head === null) throw new Error('Le document lecteur ne possède pas de head.')
  const style = ownerDocument.createElement('style')
  style.dataset.elceAppearanceCss = 'document'
  const loaded = Promise.all(assetPaths.map(async (assetPath) => {
    const response = await fetch(appearanceThemeCssAssetUrl(assetPath))
    if (!response.ok) throw new Error(`La feuille CSS d’apparence ne peut pas être chargée : ${assetPath}`)
    return response.text()
  })).then((sources) => {
    style.textContent = `@layer elce.base, elce.defaults, elce.admin, elce.author;\n@layer elce.defaults {\n${sources.join('\n')}\n}`
    ownerDocument.head?.append(style)
  })
  return {
    loaded,
    remove: () => {
      style.remove()
    },
  }
}
