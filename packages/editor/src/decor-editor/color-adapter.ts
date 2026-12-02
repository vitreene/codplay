import Color from 'color'

/**
 * Le picker natif du navigateur (<input type="color">) ne parle que hex/rgb. On
 * construit la chaîne CSS `oklch(L C H)` à partir du hex choisi, via `color` pour
 * la conversion — jamais pour reparser une chaîne oklch existante : celle-ci est
 * écrite telle quelle dans le décor et c'est le NAVIGATEUR qui l'interprète au
 * rendu (aucun moteur de vérité côté editeur pour le format de stockage).
 *
 * `color-convert` (dépendance de `color`) travaille en interne sur l/a/b et l/c/h
 * à l'échelle standard × 100 (vérifié sur le code source : oklab = [l*100, a*100,
 * b*100] où l,a,b sont les valeurs OKLab non mises à l'échelle) — d'où le simple
 * /100 uniforme sur L et C ; H (degrés) ne change pas d'échelle. Les méthodes
 * oklab/oklch existent au runtime (vérifié) mais manquent des types de `color`
 * @5.0.3 — d'où les casts ci-dessous, confinés à ce fichier.
 */
interface ColorInstanceWithOklch {
  oklch(): { color: [number, number, number] }
  alpha(): number
}

/** Converts the native picker's hex value to the stored CSS `oklch(L C H)` form. */
export function hexToCssOklch(hex: string): string {
  return cssColorToCssOklch(hex)
}

/**
 * Converts any CSS color `color` understands (hex, rgb, named, `transparent`) to CSS oklch; a
 * translucent color keeps its alpha as `oklch(L C H / A)`.
 */
export function cssColorToCssOklch(value: string): string {
  const instance = new Color(value) as unknown as ColorInstanceWithOklch
  const [l, c, h] = instance.oklch().color
  const alpha = instance.alpha()
  const channels = `${(l / 100).toFixed(4)} ${(c / 100).toFixed(4)} ${h.toFixed(1)}`
  return alpha < 1 ? `oklch(${channels} / ${Number(alpha.toFixed(4))})` : `oklch(${channels})`
}

/** Approximation hex pour l'affichage dans un <input type="color"> (aucune reparse du CSS oklch). */
export function cssOklchComponentsToHex(l: number, c: number, h: number): string {
  const ColorCtor = Color as unknown as (input: Record<string, number>, model: string) => { hex(): string }
  return ColorCtor({ okl: l * 100, okc: c * 100, okh: h }, 'oklch').hex()
}

/** The opacity of a stored CSS color, 0 to 1: the `/ A` of `oklch(L C H / A)`, or what `color` reads; 1 when none. */
export function cssColorAlpha(value: string): number {
  const oklch = value.match(/oklch\([^)]*\/\s*([\d.]+)\s*\)/i)
  if (oklch) return Number(oklch[1])
  try {
    return new Color(value).alpha()
  } catch {
    return 1
  }
}

/** Converts a displayed CSS color to the native color input format when the format is supported. */
export function cssColorToHex(value: string): string | null {
  const oklch = value.match(/oklch\(\s*([\d.+-]+)\s+([\d.+-]+)\s+([\d.+-]+)(?:\s*\/\s*[\d.+-]+)?\s*\)/i)
  if (oklch) {
    const [, lightness, chroma, hue] = oklch
    const result = cssOklchComponentsToHex(Number(lightness), Number(chroma), Number(hue))
    return result
  }
  try {
    return new Color(value).hex()
  } catch {
    return null
  }
}
