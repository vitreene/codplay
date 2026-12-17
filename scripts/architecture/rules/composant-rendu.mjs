import { matchesAny } from '../glob.mjs'
import { isTypeOnlyImport, lineOf, ts } from '../program.mjs'

/**
 * Règle `composant-rendu` : un composant ne fait que le rendu. Il n'importe, à
 * l'exécution, que ce que la configuration autorise (façades, autres
 * composants, lectures), et il ne crée par `new` aucune classe du paquet hors
 * de la liste autorisée.
 *
 * Options :
 * - `components` : motifs des fichiers qui sont des composants ;
 * - `allowedImports` : motifs des modules du paquet qu'un composant peut importer à l'exécution ;
 * - `allowedClasses` : noms des classes qu'un composant peut créer par `new`.
 *
 * Les imports de types ne sont jamais contrôlés : ils n'existent pas à l'exécution.
 * Les modules extérieurs au paquet ne sont pas contrôlés.
 */
export const id = 'composant-rendu'

/** Applique la règle à un paquet chargé. */
export function check(pkg, options) {
  const violations = []
  const components = pkg.targets.filter((entry) => !entry.isDeclaration && matchesAny(options.components, entry.path))

  for (const entry of components) {
    const source = pkg.sourceOf(entry)
    /** Noms locaux des classes importées depuis le paquet : `new` de l'une d'elles est contrôlé. */
    const importedClasses = new Map()
    /** Noms des classes déclarées dans le fichier lui-même. */
    const declaredClasses = new Set()

    for (const statement of source.statements) {
      if (ts.isClassDeclaration(statement) && statement.name !== undefined) declaredClasses.add(statement.name.text)
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue
      if (isTypeOnlyImport(statement)) continue
      const target = pkg.resolveImport(statement.moduleSpecifier.text, entry.absolutePath)
      if (target === undefined) continue

      if (!matchesAny(options.allowedImports, target)) {
        violations.push({
          rule: id,
          severity: 'error',
          file: entry.path,
          line: lineOf(source, statement),
          message: `Import de ${target} : un composant n'importe que ce que la configuration autorise (façade, composant, lecture).`,
        })
      }

      const clause = statement.importClause
      if (clause?.name !== undefined) importedClasses.set(clause.name.text, target)
      if (clause?.namedBindings !== undefined && ts.isNamedImports(clause.namedBindings)) {
        for (const binding of clause.namedBindings.elements) importedClasses.set(binding.name.text, target)
      }
    }

    const visit = (node) => {
      if (ts.isNewExpression(node) && ts.isIdentifier(node.expression)) {
        const name = node.expression.text
        const fromPackage = declaredClasses.has(name) || importedClasses.has(name)
        if (fromPackage && !options.allowedClasses.includes(name)) {
          violations.push({
            rule: id,
            severity: 'error',
            file: entry.path,
            line: lineOf(source, node),
            message: `new ${name}() : un composant ne crée pas de classe métier ; il appelle une façade.`,
          })
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return violations
}
