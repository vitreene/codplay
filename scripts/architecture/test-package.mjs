import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { analyzePackage } from './analyze.mjs'

/**
 * Aide des tests : fabrique un petit paquet dans un dossier temporaire, avec
 * sa configuration TypeScript, et l'analyse avec la configuration donnée.
 */

/** Configuration TypeScript minimale d'un paquet de test. */
const TSCONFIG = {
  compilerOptions: {
    target: 'es2022',
    module: 'esnext',
    moduleResolution: 'bundler',
    jsx: 'preserve',
    strict: true,
    noEmit: true,
  },
  include: ['src'],
}

/**
 * Écrit les fichiers donnés (chemin relatif à `src/` → contenu) dans un paquet
 * temporaire et retourne son dossier.
 */
export function makePackage(files) {
  const root = mkdtempSync(join(tmpdir(), 'architecture-test-'))
  writeFileSync(join(root, 'tsconfig.json'), JSON.stringify(TSCONFIG))
  for (const [path, content] of Object.entries(files)) {
    const absolute = join(root, 'src', path)
    mkdirSync(dirname(absolute), { recursive: true })
    writeFileSync(absolute, content)
  }
  return root
}

/**
 * Analyse un paquet de test avec une seule règle activée et retourne ses écarts.
 *
 * @param {Record<string, string>} files fichiers du paquet
 * @param {string} rule identifiant de la règle
 * @param {object} [options] options de la règle
 */
export function violationsOf(files, rule, options = {}) {
  const root = makePackage(files)
  return analyzePackage(root, { package: 'test', rules: { [rule]: options } }).violations
}
