import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { relative, resolve, sep } from 'node:path'

/**
 * Chargement d'un paquet à analyser : liste des fichiers de production, arbres
 * syntaxiques à la demande et résolution des imports, avec le compilateur
 * TypeScript du dépôt. Aucune vérification de types n'est faite : seule la
 * syntaxe et la résolution des modules servent aux règles.
 */

const require = createRequire(import.meta.url)

/** Le compilateur TypeScript du dépôt, partagé par tous les paquets. */
export const ts = require('typescript')

/** Motifs des fichiers exclus de l'analyse : tests et spécifications exécutables. */
const EXCLUDED_FILES = ['**/*.test.*', '**/*.spec.*']

/**
 * Un fichier source de production.
 *
 * @typedef {object} SourceEntry
 * @property {string} path chemin relatif à la racine des sources, séparé par `/`
 * @property {string} absolutePath chemin absolu
 * @property {boolean} isDeclaration vrai pour un fichier `.d.ts`
 */

/**
 * Un paquet chargé, prêt à être analysé par les règles.
 *
 * @typedef {object} LoadedPackage
 * @property {string} packageRoot dossier du paquet
 * @property {string} sourceRoot dossier des sources analysées
 * @property {SourceEntry[]} files tous les fichiers de production du paquet
 * @property {SourceEntry[]} targets les fichiers à examiner (tous, ou ceux demandés)
 * @property {(entry: SourceEntry) => import('typescript').SourceFile} sourceOf arbre syntaxique d'un fichier, construit une fois
 * @property {(specifier: string, fromAbsolutePath: string) => string | undefined} resolveImport chemin relatif du module visé s'il est dans les sources
 * @property {(specifier: string, fromAbsolutePath: string) => boolean} canResolve vrai si le module existe, dans les sources ou ailleurs
 * @property {(path: string) => string} toRelative convertit un chemin absolu en chemin relatif aux sources
 */

/**
 * Charge un paquet : lit sa configuration TypeScript, liste ses fichiers de
 * production et prépare la résolution des imports.
 *
 * @param {string} packageRoot dossier du paquet
 * @param {{ sourceRoot?: string, tsconfig?: string }} config configuration du paquet
 * @param {string[] | undefined} requestedFiles chemins relatifs aux sources à examiner ; absent = tous
 * @returns {LoadedPackage}
 */
export function loadPackage(packageRoot, config, requestedFiles) {
  const sourceRoot = resolve(packageRoot, config.sourceRoot ?? 'src')
  const parsedConfig = ts.getParsedCommandLineOfConfigFile(
    resolve(packageRoot, config.tsconfig ?? 'tsconfig.json'),
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
      },
    },
  )
  if (parsedConfig === undefined) throw new Error(`Configuration TypeScript illisible dans ${packageRoot}.`)

  const toRelative = (absolutePath) => relative(sourceRoot, absolutePath).split(sep).join('/')
  const files = ts.sys.readDirectory(sourceRoot, ['.ts', '.tsx'], EXCLUDED_FILES)
    .map((file) => resolve(file))
    .sort()
    .map((absolutePath) => ({
      path: toRelative(absolutePath),
      absolutePath,
      isDeclaration: absolutePath.endsWith('.d.ts'),
    }))
  const knownFiles = new Map(files.map((entry) => [entry.absolutePath, entry]))

  const requested = requestedFiles === undefined ? undefined : new Set(requestedFiles)
  const targets = requested === undefined ? files : files.filter((entry) => requested.has(entry.path))

  /** Arbres syntaxiques déjà construits, indexés par chemin absolu. */
  const sources = new Map()
  const sourceOf = (entry) => {
    let source = sources.get(entry.absolutePath)
    if (source === undefined) {
      source = ts.createSourceFile(
        entry.absolutePath,
        readFileSync(entry.absolutePath, 'utf8'),
        ts.ScriptTarget.Latest,
        true,
        entry.absolutePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      )
      sources.set(entry.absolutePath, source)
    }
    return source
  }

  const resolutionCache = ts.createModuleResolutionCache(packageRoot, (name) => name, parsedConfig.options)
  const resolvedFileName = (specifier, fromAbsolutePath) => ts.resolveModuleName(
    specifier,
    fromAbsolutePath,
    parsedConfig.options,
    ts.sys,
    resolutionCache,
  ).resolvedModule?.resolvedFileName
  const resolveImport = (specifier, fromAbsolutePath) => {
    const resolved = resolvedFileName(specifier, fromAbsolutePath)
    return resolved === undefined ? undefined : knownFiles.get(resolve(resolved))?.path
  }
  const canResolve = (specifier, fromAbsolutePath) => resolvedFileName(specifier, fromAbsolutePath) !== undefined

  return { packageRoot, sourceRoot, files, targets, sourceOf, resolveImport, canResolve, toRelative }
}

/**
 * Indique si un import ne porte que des types : `import type …`, ou un import
 * nommé dont chaque élément est marqué `type`. Un import qui ne porte que des
 * types n'existe pas à l'exécution.
 */
export function isTypeOnlyImport(node) {
  if (ts.isImportTypeNode(node)) return true
  if (node.isTypeOnly === true) return true
  if (ts.isImportDeclaration(node)) {
    const clause = node.importClause
    if (clause === undefined) return false
    if (clause.isTypeOnly === true) return true
    return clause.name === undefined
      && clause.namedBindings !== undefined
      && ts.isNamedImports(clause.namedBindings)
      && clause.namedBindings.elements.length > 0
      && clause.namedBindings.elements.every((binding) => binding.isTypeOnly)
  }
  if (ts.isExportDeclaration(node)) {
    const bindings = node.exportClause !== undefined && ts.isNamedExports(node.exportClause)
      ? node.exportClause.elements
      : undefined
    return bindings !== undefined && bindings.length > 0 && bindings.every((binding) => binding.isTypeOnly)
  }
  return false
}

/** Numéro de ligne (à partir de 1) d'un nœud dans son fichier. */
export function lineOf(source, node) {
  return source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
}
