import { existsSync, readdirSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/**
 * Découverte des paquets configurés : un paquet est configuré s'il porte un
 * fichier `architecture.config.mjs` à sa racine.
 */

/** Racine du dépôt, deux dossiers au-dessus de `scripts/architecture`. */
export const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

/** Nom du fichier de configuration d'un paquet. */
export const CONFIG_FILE = 'architecture.config.mjs'

/** Nom du fichier de référence d'un paquet. */
export const BASELINE_FILE = 'architecture.baseline.json'

/** Dossiers qui contiennent des paquets, directement ou par un niveau de regroupement. */
function packageFolders() {
  const packagesRoot = join(REPOSITORY_ROOT, 'packages')
  const folders = []
  for (const entry of readdirSync(packagesRoot, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const folder = join(packagesRoot, entry.name)
    folders.push(folder)
    if (entry.name === 'authoring') {
      for (const child of readdirSync(folder, { withFileTypes: true })) {
        if (child.isDirectory()) folders.push(join(folder, child.name))
      }
    }
  }
  return folders
}

/**
 * Liste les paquets configurés du dépôt.
 *
 * @returns {{ name: string, root: string }[]} le nom d'un paquet est son dossier relatif à `packages/`
 */
export function listConfiguredPackages() {
  return packageFolders()
    .filter((folder) => existsSync(join(folder, CONFIG_FILE)))
    .map((root) => ({ name: relative(join(REPOSITORY_ROOT, 'packages'), root), root }))
}

/** Charge la configuration d'un paquet. */
export async function loadConfig(packageRoot) {
  const module = await import(pathToFileURL(join(packageRoot, CONFIG_FILE)).href)
  return module.default
}

/**
 * Retrouve le paquet configuré qui contient un fichier, avec le chemin du
 * fichier relatif à ses sources, ou `undefined` si le fichier n'est dans les
 * sources d'aucun paquet configuré.
 */
export async function findOwningPackage(absoluteFile) {
  for (const pkg of listConfiguredPackages()) {
    const config = await loadConfig(pkg.root)
    const sourceRoot = resolve(pkg.root, config.sourceRoot ?? 'src')
    const path = relative(sourceRoot, absoluteFile)
    if (!path.startsWith('..') && !path.startsWith('/')) return { ...pkg, config, path: path.split('\\').join('/') }
  }
  return undefined
}
