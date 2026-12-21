/** Stable SVG symbol markup for the menu close control. */
export function summaryMenuCloseIcon(document: Document, documentId: string): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.id = `${documentId}-menu-close-icon`
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  svg.setAttribute('focusable', 'false')
  const symbol = document.createElementNS('http://www.w3.org/2000/svg', 'symbol')
  symbol.id = `${documentId}-menu-close-icon-symbol`
  symbol.setAttribute('viewBox', '0 0 24 24')
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
  path.id = `${documentId}-menu-close-icon-path`
  path.setAttribute('d', 'M6 6l12 12M18 6L6 18')
  symbol.append(path)
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use')
  use.setAttribute('href', `#${symbol.id}`)
  svg.append(symbol, use)
  return svg
}
