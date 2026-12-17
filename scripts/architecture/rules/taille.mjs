/**
 * Règle `taille` : un fichier de plus de `threshold` lignes est signalé comme
 * fichier à examiner. C'est un repère, jamais un échec : l'écart est
 * d'ordre `info` et n'entre pas dans la référence.
 *
 * Options :
 * - `threshold` : nombre de lignes au-delà duquel un fichier est signalé (400 par défaut).
 */
export const id = 'taille'

/** Seuil par défaut, en lignes. */
const DEFAULT_THRESHOLD = 400

/** Applique la règle à un paquet chargé. */
export function check(pkg, options = {}) {
  const threshold = options.threshold ?? DEFAULT_THRESHOLD
  const violations = []
  for (const entry of pkg.targets) {
    if (entry.isDeclaration) continue
    const source = pkg.sourceOf(entry)
    const lineCount = source.getLineAndCharacterOfPosition(source.end).line + 1
    if (lineCount > threshold) {
      violations.push({
        rule: id,
        severity: 'info',
        file: entry.path,
        line: 1,
        message: `${lineCount} lignes (repère : ${threshold}) : à examiner si le fichier réunit plusieurs responsabilités.`,
      })
    }
  }
  return violations
}
