import { isTypeOnlyImport, lineOf, ts } from '../program.mjs'

/**
 * Règle `frontieres` : une partie du paquet ne dépend pas d'une partie que la
 * configuration lui interdit, directement ou par un chemin d'imports.
 *
 * Options :
 * - `owner(path)` : propriétaire d'un fichier (chaîne), ou `null` s'il n'en a pas ;
 * - `forbidden(sourceOwner, targetOwner)` : vrai si une dépendance de l'un vers l'autre est interdite.
 *
 * Un écart est un chemin interdit complet : il est rapporté une fois par paire
 * de propriétaires, sur le premier fichier du chemin, avec chaque import qui le
 * compose.
 */
export const id = 'frontieres'

/**
 * Relève les imports de chaque fichier : ceux qui résolvent dans les sources
 * deviennent des arêtes du graphe, les autres sont des imports non résolus.
 */
function collectEdges(pkg) {
  const edges = []
  const unresolved = []

  /** Enregistre un import ou un ré-export dont le chemin est un texte littéral. */
  const record = (entry, source, node, specifier) => {
    const line = lineOf(source, node)
    const target = pkg.resolveImport(specifier, entry.absolutePath)
    if (target !== undefined) {
      edges.push({ from: entry.path, to: target, specifier, line, typeOnly: isTypeOnlyImport(node) })
      return
    }
    if (!specifier.startsWith('node:') && !pkg.canResolve(specifier, entry.absolutePath)) {
      unresolved.push({ file: entry.path, line, specifier })
    }
  }

  for (const entry of pkg.files) {
    const source = pkg.sourceOf(entry)
    const visit = (node) => {
      const isDeclaration = ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
      const isImportType = ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)
      const isDynamic = ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
      const literal = isDeclaration ? node.moduleSpecifier
        : isImportType ? node.argument.literal
          : isDynamic ? node.arguments[0]
            : undefined
      if (isDynamic && (literal === undefined || !ts.isStringLiteralLike(literal))) {
        unresolved.push({ file: entry.path, line: lineOf(source, node), specifier: 'import dynamique à chemin non littéral' })
      }
      if (literal !== undefined && ts.isStringLiteralLike(literal)) record(entry, source, node, literal.text)
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return { edges, unresolved }
}

/**
 * Pour chaque propriétaire, cherche par parcours en largeur le plus court
 * chemin vers un propriétaire interdit, une fois par propriétaire visé.
 */
function findForbiddenPaths(pkg, edges, options) {
  const adjacency = new Map(pkg.files.map((entry) => [entry.path, []]))
  for (const edge of edges) adjacency.get(edge.from)?.push(edge)

  const ownerOf = (path) => options.owner(path)
  const owners = [...new Set(pkg.files.map((entry) => ownerOf(entry.path)).filter((owner) => owner !== null))]

  return owners.flatMap((sourceOwner) => {
    const starts = pkg.files.filter((entry) => ownerOf(entry.path) === sourceOwner).map((entry) => entry.path)
    const previous = new Map(starts.map((file) => [file, null]))
    const queue = [...starts]
    const found = new Map()

    for (let index = 0; index < queue.length; index += 1) {
      const current = queue[index]
      for (const edge of adjacency.get(current) ?? []) {
        const targetOwner = ownerOf(edge.to)
        if (targetOwner !== null && options.forbidden(sourceOwner, targetOwner)) {
          if (found.has(targetOwner)) continue
          previous.set(edge.to, { from: current, edge })
          const pathEdges = []
          let cursor = edge.to
          while (previous.get(cursor) !== null) {
            const step = previous.get(cursor)
            pathEdges.unshift(step.edge)
            cursor = step.from
          }
          found.set(targetOwner, { sourceOwner, targetOwner, edges: pathEdges })
          continue
        }
        if (previous.has(edge.to)) continue
        previous.set(edge.to, { from: current, edge })
        queue.push(edge.to)
      }
    }
    return [...found.values()]
  })
}

/** Décrit un chemin interdit : une ligne par import, avec son fichier et sa ligne. */
function describePath(path) {
  const steps = path.edges.map((edge) => {
    const suffix = edge.typeOnly ? ' (type seulement)' : ''
    return `${edge.from}:${edge.line} --${edge.specifier}--> ${edge.to}${suffix}`
  })
  return `${path.sourceOwner} ne doit pas dépendre de ${path.targetOwner} :\n    ${steps.join('\n    ')}`
}

/** Applique la règle à un paquet chargé. */
export function check(pkg, options) {
  const { edges, unresolved } = collectEdges(pkg)
  const violations = findForbiddenPaths(pkg, edges, options).map((path) => ({
    rule: id,
    severity: 'error',
    file: path.edges[0].from,
    line: path.edges[0].line,
    message: describePath(path),
  }))
  for (const item of unresolved) {
    violations.push({
      rule: id,
      severity: 'error',
      file: item.file,
      line: item.line,
      message: `Import non résolu : ${item.specifier}`,
    })
  }
  const targets = new Set(pkg.targets.map((entry) => entry.path))
  return violations.filter((violation) => targets.has(violation.file))
}
