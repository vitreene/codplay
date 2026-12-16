import { lineOf, ts } from '../program.mjs'

/**
 * Règle `jsdoc` : le code est annoté. Une classe, chacun de ses membres
 * (constructeur, méthode, accesseur, champ) et une fonction exportée portent un
 * commentaire JSDoc non vide qui dit ce qu'ils tiennent ou font.
 *
 * Aucune option.
 *
 * Précisions :
 * - une surcharge sans corps n'est pas relevée : seule l'implémentation l'est ;
 * - un mutateur (`set`) dont l'accesseur (`get`) existe n'est pas relevé ;
 * - une fonction exportée peut être une déclaration ou une constante initialisée par une fonction.
 */
export const id = 'jsdoc'

/** Indique si le nœud porte au moins un commentaire JSDoc non vide. */
function hasDocumentation(node) {
  const docs = node.jsDoc ?? []
  return docs.some((doc) => (typeof doc.comment === 'string' ? doc.comment.trim() !== '' : doc.comment !== undefined)
    || (doc.tags?.length ?? 0) > 0)
}

/** Indique si le nœud porte le modificateur `export`. */
function isExported(node) {
  return (ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export) !== 0
}

/** Retourne le nom lisible d'un membre de classe. */
function memberName(member, source) {
  if (ts.isConstructorDeclaration(member)) return 'constructor'
  return member.name === undefined ? '(anonyme)' : member.name.getText(source)
}

/** Applique la règle à un paquet chargé. */
export function check(pkg) {
  const violations = []
  for (const entry of pkg.targets) {
    if (entry.isDeclaration) continue
    const source = pkg.sourceOf(entry)

    /** Enregistre un écart pour ce nœud, décrit par `what`. */
    const report = (node, what) => violations.push({
      rule: id,
      severity: 'error',
      file: entry.path,
      line: lineOf(source, node),
      message: `${what} sans commentaire JSDoc.`,
    })

    const visit = (node) => {
      if (ts.isClassDeclaration(node)) {
        if (!hasDocumentation(node)) report(node, `Classe ${node.name?.text ?? '(anonyme)'}`)
        for (const member of node.members) {
          const isCallable = ts.isMethodDeclaration(member) || ts.isConstructorDeclaration(member)
          if (isCallable && member.body === undefined) continue
          if (ts.isSetAccessor(member)) {
            const hasGetter = node.members.some((other) => ts.isGetAccessor(other) && other.name.getText(source) === member.name.getText(source))
            if (hasGetter) continue
          }
          const documented = ts.isMethodDeclaration(member) || ts.isConstructorDeclaration(member)
            || ts.isPropertyDeclaration(member) || ts.isGetAccessor(member) || ts.isSetAccessor(member)
          if (documented && !hasDocumentation(member)) report(member, `Membre ${node.name?.text ?? '(anonyme)'}.${memberName(member, source)}`)
        }
      } else if (ts.isFunctionDeclaration(node) && node.body !== undefined && isExported(node)) {
        if (!hasDocumentation(node)) report(node, `Fonction exportée ${node.name?.text ?? 'default'}`)
      } else if (ts.isVariableStatement(node) && isExported(node)) {
        for (const declaration of node.declarationList.declarations) {
          const initializer = declaration.initializer
          const isFunction = initializer !== undefined && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))
          if (isFunction && !hasDocumentation(node)) report(declaration, `Fonction exportée ${declaration.name.getText(source)}`)
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return violations
}
