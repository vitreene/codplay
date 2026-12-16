import { existsSync, readFileSync, writeFileSync } from 'node:fs'

/**
 * La référence des écarts d'un paquet : le nombre d'écarts connus, par règle et
 * par fichier. Elle ne peut que diminuer :
 * - un fichier qui dépasse son nombre connu d'écarts fait échouer le contrôle ;
 * - `shrink` enregistre une baisse, jamais une hausse ni un nouveau fichier ;
 * - `create` n'écrit une référence que si elle n'existe pas encore.
 *
 * Forme du fichier : `{ "<règle>": { "<fichier>": <nombre> } }`.
 */

/** Compte les écarts (hors repères `info`) par règle puis par fichier. */
export function countViolations(violations) {
  const counts = {}
  for (const violation of violations) {
    if (violation.severity !== 'error') continue
    counts[violation.rule] ??= {}
    counts[violation.rule][violation.file] = (counts[violation.rule][violation.file] ?? 0) + 1
  }
  return counts
}

/** Lit la référence d'un paquet ; un paquet sans fichier a une référence vide. */
export function readBaseline(path) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {}
}

/**
 * Compare les écarts relevés à la référence.
 *
 * @param {object[]} violations écarts relevés
 * @param {Record<string, Record<string, number>>} baseline référence du paquet
 * @param {Set<string> | undefined} scope fichiers examinés ; absent = tout le paquet
 * @returns {{ regressions: object[], reducible: object[] }} les fichiers qui dépassent leur référence,
 *   et ceux dont le nombre d'écarts est tombé sous la référence
 */
export function compareToBaseline(violations, baseline, scope) {
  const current = countViolations(violations)
  const regressions = []
  const reducible = []

  for (const [rule, files] of Object.entries(current)) {
    for (const [file, count] of Object.entries(files)) {
      const allowed = baseline[rule]?.[file] ?? 0
      if (count > allowed) {
        regressions.push({
          rule,
          file,
          count,
          allowed,
          violations: violations.filter((violation) => violation.severity === 'error' && violation.rule === rule && violation.file === file),
        })
      }
    }
  }

  for (const [rule, files] of Object.entries(baseline)) {
    for (const [file, allowed] of Object.entries(files)) {
      if (scope !== undefined && !scope.has(file)) continue
      const count = current[rule]?.[file] ?? 0
      if (count < allowed) reducible.push({ rule, file, count, allowed })
    }
  }
  return { regressions, reducible }
}

/** Retourne la référence triée, pour qu'un enregistrement donne toujours le même fichier. */
function sorted(counts) {
  return Object.fromEntries(Object.keys(counts).sort().map((rule) => [
    rule,
    Object.fromEntries(Object.keys(counts[rule]).sort().map((file) => [file, counts[rule][file]])),
  ]))
}

/** Écrit une référence sur disque. */
function write(path, counts) {
  writeFileSync(path, `${JSON.stringify(sorted(counts), null, 2)}\n`)
}

/**
 * Écrit la première référence d'un paquet. Refuse d'écraser une référence
 * existante : une référence ne se recrée pas pour faire passer un contrôle.
 */
export function createBaseline(path, violations) {
  if (existsSync(path)) throw new Error(`La référence ${path} existe déjà : elle ne peut que diminuer (--shrink-baseline).`)
  write(path, countViolations(violations))
}

/**
 * Enregistre les baisses : chaque nombre devient le plus petit de la référence
 * et du relevé actuel, et un fichier qui n'a plus d'écart sort de la référence.
 * Ne retourne rien si la référence est déjà exacte.
 */
export function shrinkBaseline(path, violations) {
  const baseline = readBaseline(path)
  const current = countViolations(violations)
  const next = {}
  for (const [rule, files] of Object.entries(baseline)) {
    for (const [file, allowed] of Object.entries(files)) {
      const count = Math.min(allowed, current[rule]?.[file] ?? 0)
      if (count === 0) continue
      next[rule] ??= {}
      next[rule][file] = count
    }
  }
  write(path, next)
}
