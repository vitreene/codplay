import { join, resolve } from 'node:path'
import { analyzePackage } from './analyze.mjs'
import { compareToBaseline, createBaseline, readBaseline, shrinkBaseline } from './baseline.mjs'
import { BASELINE_FILE, findOwningPackage, listConfiguredPackages, loadConfig } from './packages.mjs'

/**
 * Contrôle d'architecture du dépôt.
 *
 *   node scripts/architecture/cli.mjs [--package <nom>]… [--file <chemin>]…
 *                                     [--write-baseline | --shrink-baseline]
 *
 * - sans option : tous les paquets configurés ;
 * - `--package <nom>` : le paquet nommé (son dossier sous `packages/`) ;
 * - `--file <chemin>` : seulement ce fichier (le paquet est déduit de son chemin) ;
 * - `--write-baseline` : écrit la première référence d'un paquet qui n'en a pas ;
 * - `--shrink-baseline` : enregistre les baisses d'écarts, jamais une hausse.
 *
 * Code de sortie : 1 si un fichier dépasse sa référence, 0 sinon. Les repères
 * `info` (taille) et les baisses non enregistrées n'échouent jamais.
 */

/** Lit les options de la ligne de commande. */
function parseArguments(argv) {
  const options = { packages: [], files: [], write: false, shrink: false }
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index]
    if (argument === '--package') options.packages.push(argv[++index])
    else if (argument === '--file') options.files.push(resolve(argv[++index]))
    else if (argument === '--write-baseline') options.write = true
    else if (argument === '--shrink-baseline') options.shrink = true
    else throw new Error(`Option inconnue : ${argument}`)
  }
  return options
}

/** Affiche les écarts d'un fichier pour une règle. */
function printRegression(regression) {
  console.error(`  ${regression.rule}  ${regression.file} : ${regression.count} écart(s), référence ${regression.allowed}`)
  for (const violation of regression.violations) console.error(`    ligne ${violation.line} — ${violation.message}`)
}

/** Traite un paquet et retourne le nombre de fichiers en régression. */
async function checkPackage({ name, root, config }, files, options) {
  const baselinePath = join(root, BASELINE_FILE)
  const { violations, fileCount } = analyzePackage(root, config, files === undefined ? {} : { files })
  const scope = files === undefined ? undefined : new Set(files)

  if (options.write) {
    createBaseline(baselinePath, violations)
    console.log(`${name} : référence écrite (${violations.filter((violation) => violation.severity === 'error').length} écarts).`)
    return 0
  }
  if (options.shrink) {
    shrinkBaseline(baselinePath, violations)
    console.log(`${name} : référence réduite.`)
    return 0
  }

  const { regressions, reducible } = compareToBaseline(violations, readBaseline(baselinePath), scope)
  const infos = violations.filter((violation) => violation.severity === 'info')
  if (regressions.length > 0) {
    console.error(`${name} : ${regressions.length} fichier(s) dépassent la référence.`)
    regressions.forEach(printRegression)
  } else {
    console.log(`${name} : aucun écart nouveau (${fileCount} fichiers de production).`)
  }
  if (reducible.length > 0) console.log(`${name} : ${reducible.length} écart(s) résolu(s), à enregistrer par --shrink-baseline.`)
  if (infos.length > 0 && scope === undefined) console.log(`${name} : ${infos.length} fichier(s) au-delà du repère de taille.`)
  return regressions.length
}

/** Point d'entrée : retourne le code de sortie. */
async function main() {
  const options = parseArguments(process.argv.slice(2))
  const targets = new Map()

  for (const file of options.files) {
    const owner = await findOwningPackage(file)
    if (owner === undefined) continue
    const entry = targets.get(owner.name) ?? { name: owner.name, root: owner.root, config: owner.config, files: [] }
    entry.files.push(owner.path)
    targets.set(owner.name, entry)
  }

  if (options.files.length === 0) {
    const configured = listConfiguredPackages().filter((pkg) => options.packages.length === 0 || options.packages.includes(pkg.name))
    if (options.packages.length > 0 && configured.length !== options.packages.length) {
      throw new Error(`Paquet non configuré parmi : ${options.packages.join(', ')}`)
    }
    for (const pkg of configured) targets.set(pkg.name, { ...pkg, config: await loadConfig(pkg.root), files: undefined })
  }

  let failures = 0
  for (const target of targets.values()) failures += await checkPackage(target, target.files, options)
  return failures > 0 ? 1 : 0
}

main().then((code) => { process.exitCode = code }, (error) => {
  console.error(error.message)
  process.exitCode = 2
})

