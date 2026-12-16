import { matchesAny } from '../glob.mjs'
import { lineOf, ts } from '../program.mjs'

/**
 * Règle `composant-sans-let` : un composant ne déclare aucune variable
 * modifiable. Son état d'interface est tenu par un `Store`, dont le type est
 * déclaré à part.
 *
 * Options :
 * - `components` : motifs des fichiers qui sont des composants.
 *
 * Un `let` d'en-tête de boucle (`for (let i = …)`) n'est pas un état et n'est pas relevé.
 */
export const id = 'composant-sans-let'

/** Indique si la liste de déclarations est l'en-tête d'une boucle `for`, `for…in` ou `for…of`. */
export function isLoopHeader(list) {
  const parent = list.parent
  return (ts.isForStatement(parent) && parent.initializer === list)
    || ((ts.isForInStatement(parent) || ts.isForOfStatement(parent)) && parent.initializer === list)
}

/** Applique la règle à un paquet chargé. */
export function check(pkg, options) {
  const violations = []
  const components = pkg.targets.filter((entry) => !entry.isDeclaration && matchesAny(options.components, entry.path))

  for (const entry of components) {
    const source = pkg.sourceOf(entry)
    const visit = (node) => {
      if (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.Let) !== 0 && !isLoopHeader(node)) {
        for (const declaration of node.declarations) {
          violations.push({
            rule: id,
            severity: 'error',
            file: entry.path,
            line: lineOf(source, declaration),
            message: `let ${declaration.name.getText(source)} : un composant ne tient pas de variable modifiable ; son état passe par un Store.`,
          })
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return violations
}
