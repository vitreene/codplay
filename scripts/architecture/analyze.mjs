import { loadPackage } from './program.mjs'
import { RULES } from './rules/index.mjs'

/**
 * Analyse d'un paquet : charge ses sources, applique chacune des règles que sa
 * configuration active, et retourne les écarts relevés.
 *
 * Configuration d'un paquet (`architecture.config.mjs`, export par défaut) :
 * - `package` : nom du paquet ;
 * - `sourceRoot`, `tsconfig` : emplacements, relatifs au paquet (`src`, `tsconfig.json` par défaut) ;
 * - `rules` : une entrée par règle active, dont la valeur est les options de la règle.
 *   Une règle absente ou à `false` est désactivée.
 *
 * @param {string} packageRoot dossier du paquet
 * @param {object} config configuration du paquet
 * @param {{ files?: string[] }} [scope] fichiers à examiner, relatifs aux sources ; absent = tous
 * @returns {{ violations: object[], fileCount: number }}
 */
export function analyzePackage(packageRoot, config, scope = {}) {
  const pkg = loadPackage(packageRoot, config, scope.files)
  const violations = []
  for (const [ruleId, options] of Object.entries(config.rules ?? {})) {
    if (options === false) continue
    const rule = RULES[ruleId]
    if (rule === undefined) throw new Error(`Règle d'architecture inconnue : ${ruleId}`)
    violations.push(...rule.check(pkg, options === true ? {} : options))
  }
  return { violations, fileCount: pkg.files.length }
}
