import { isLoopHeader } from './composant-sans-let.mjs'
import { lineOf, ts } from '../program.mjs'

/**
 * Règle `etat-hors-fermeture` : un état n'est pas tenu par une fermeture
 * (_closure_). Une variable modifiable (`let`) qui est réaffectée et qu'une
 * fonction imbriquée lit ou écrit est un état tenu par une fermeture : il
 * appartient à une classe ou à une machine.
 *
 * Aucune option.
 *
 * Précisions :
 * - une variable jamais réaffectée n'est pas un état et n'est pas relevée ;
 * - une fonction passée directement à une méthode d'itération synchrone
 *   (`map`, `filter`, `forEach`…), ou comme exécuteur de `new Promise(…)`, ne
 *   survit pas à l'appel : elle n'est pas une fermeture au sens de la règle ;
 * - une fonction qui redéclare le même nom (paramètre ou variable) masque la
 *   variable : elle n'est pas examinée.
 */
export const id = 'etat-hors-fermeture'

/** Méthodes dont le rappel est exécuté avant le retour de l'appel. */
const SYNCHRONOUS_CALLBACK_METHODS = new Set([
  'map', 'filter', 'forEach', 'some', 'every', 'find', 'findIndex', 'findLast', 'findLastIndex',
  'flatMap', 'reduce', 'reduceRight', 'sort', 'toSorted', 'from',
])

/** Indique si le nœud est une fonction (déclaration, expression, flèche, méthode, accesseur). */
function isFunctionLike(node) {
  return ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node) || ts.isArrowFunction(node)
    || ts.isMethodDeclaration(node) || ts.isGetAccessor(node) || ts.isSetAccessor(node) || ts.isConstructorDeclaration(node)
}

/**
 * Indique si la fonction est exécutée avant le retour de l'appel qui la reçoit :
 * rappel d'une méthode d'itération synchrone, ou exécuteur de `new Promise(…)`
 * (qui s'exécute immédiatement, ce qui sert à garder la fonction de résolution).
 */
function isSynchronousCallback(node) {
  const call = node.parent
  if (ts.isNewExpression(call)) {
    return call.arguments?.includes(node) === true && ts.isIdentifier(call.expression) && call.expression.text === 'Promise'
  }
  if (!ts.isCallExpression(call) || !call.arguments.includes(node)) return false
  return ts.isPropertyAccessExpression(call.expression) && SYNCHRONOUS_CALLBACK_METHODS.has(call.expression.name.text)
}

/** Liste les noms liés par un motif de déclaration (identifiant ou déstructuration). */
function boundNames(name) {
  if (ts.isIdentifier(name)) return [name.text]
  return name.elements.flatMap((element) => (ts.isOmittedExpression(element) ? [] : boundNames(element.name)))
}

/** Indique si la fonction redéclare le nom, en paramètre ou en variable locale. */
function shadows(fn, name) {
  if (fn.parameters.some((parameter) => boundNames(parameter.name).includes(name))) return true
  let found = false
  const visit = (node) => {
    if (found || (node !== fn && isFunctionLike(node))) return
    if (ts.isVariableDeclaration(node) && boundNames(node.name).includes(name)) found = true
    ts.forEachChild(node, visit)
  }
  if (fn.body !== undefined) visit(fn.body)
  return found
}

/** Indique si l'identifiant est une référence à une variable et non un nom de propriété ou de type. */
function isVariableReference(identifier) {
  const parent = identifier.parent
  if (ts.isPropertyAccessExpression(parent) && parent.name === identifier) return false
  if ((ts.isPropertyAssignment(parent) || ts.isPropertyDeclaration(parent) || ts.isMethodDeclaration(parent)
    || ts.isPropertySignature(parent) || ts.isJsxAttribute(parent)) && parent.name === identifier) return false
  if (ts.isBindingElement(parent) && parent.propertyName === identifier) return false
  if (ts.isTypeReferenceNode(parent) || ts.isQualifiedName(parent)) return false
  return true
}

/** Indique si l'identifiant est la cible d'une affectation, d'un incrément ou d'un décrément. */
function isWrite(identifier) {
  const parent = identifier.parent
  if (ts.isBinaryExpression(parent) && parent.left === identifier) {
    return parent.operatorToken.kind >= ts.SyntaxKind.FirstAssignment && parent.operatorToken.kind <= ts.SyntaxKind.LastAssignment
  }
  if ((ts.isPrefixUnaryExpression(parent) || ts.isPostfixUnaryExpression(parent))
    && (parent.operator === ts.SyntaxKind.PlusPlusToken || parent.operator === ts.SyntaxKind.MinusMinusToken)) return true
  return false
}

/**
 * Parcourt la portée d'une variable et retourne ses références : si elle est
 * réaffectée, et la ligne de la première fonction imbriquée qui la capture.
 */
function inspectVariable(scope, declarationName, name) {
  let written = false
  let capturedAtLine
  const visit = (node, insideEscapingFunction, source) => {
    if (node === declarationName) return
    if (isFunctionLike(node) && node !== scope) {
      if (shadows(node, name)) return
      const escaping = insideEscapingFunction || !isSynchronousCallback(node)
      ts.forEachChild(node, (child) => visit(child, escaping, source))
      return
    }
    if (ts.isIdentifier(node) && node.text === name && isVariableReference(node)) {
      if (isWrite(node)) written = true
      if (insideEscapingFunction && capturedAtLine === undefined) capturedAtLine = lineOf(source, node)
    }
    ts.forEachChild(node, (child) => visit(child, insideEscapingFunction, source))
  }
  return { visit, result: () => ({ written, capturedAtLine }) }
}

/** Applique la règle à un paquet chargé. */
export function check(pkg) {
  const violations = []
  for (const entry of pkg.targets) {
    if (entry.isDeclaration) continue
    const source = pkg.sourceOf(entry)

    const examine = (node) => {
      if (ts.isVariableDeclarationList(node) && (node.flags & ts.NodeFlags.Let) !== 0 && !isLoopHeader(node)) {
        const scope = node.parent.parent
        for (const declaration of node.declarations) {
          for (const name of boundNames(declaration.name)) {
            const inspection = inspectVariable(scope, declaration.name, name)
            ts.forEachChild(scope, (child) => inspection.visit(child, false, source))
            const { written, capturedAtLine } = inspection.result()
            if (written && capturedAtLine !== undefined) {
              violations.push({
                rule: id,
                severity: 'error',
                file: entry.path,
                line: lineOf(source, declaration),
                message: `let ${name} : variable modifiée et lue par une fonction imbriquée (ligne ${capturedAtLine}) ; cet état est tenu par une fermeture.`,
              })
            }
          }
        }
      }
      ts.forEachChild(node, examine)
    }
    examine(source)
  }
  return violations
}
