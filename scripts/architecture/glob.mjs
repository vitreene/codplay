/**
 * Motifs de chemins (globs) minimaux, sans dépendance : `**` couvre n'importe
 * quelle profondeur, `*` couvre un segment de chemin. Les chemins comparés sont
 * toujours relatifs à la racine des sources du paquet, séparés par `/`.
 */

/** Motifs déjà compilés, indexés par leur texte, pour ne compiler chaque motif qu'une fois. */
const compiledPatterns = new Map()

/**
 * Transforme un motif en expression régulière ancrée aux deux bouts.
 * `**` + `/` vaut « zéro ou plusieurs dossiers » ; `**` seul vaut « tout » ;
 * `*` vaut « tout sauf un séparateur ».
 */
export function globToRegExp(pattern) {
  const cached = compiledPatterns.get(pattern)
  if (cached !== undefined) return cached

  let source = ''
  for (let index = 0; index < pattern.length; index += 1) {
    const char = pattern[index]
    if (char === '*') {
      if (pattern[index + 1] === '*') {
        if (pattern[index + 2] === '/') {
          source += '(?:.*/)?'
          index += 2
        } else {
          source += '.*'
          index += 1
        }
      } else {
        source += '[^/]*'
      }
    } else if ('\\^$+?.()|{}[]'.includes(char)) {
      source += `\\${char}`
    } else {
      source += char
    }
  }

  const compiled = new RegExp(`^${source}$`)
  compiledPatterns.set(pattern, compiled)
  return compiled
}

/** Indique si le chemin correspond à au moins un des motifs. */
export function matchesAny(patterns, path) {
  return patterns.some((pattern) => globToRegExp(pattern).test(path))
}
