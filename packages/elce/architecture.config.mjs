/**
 * Configuration du contrôle d'architecture d'Elcé.
 * Outil et règles : `scripts/architecture/`. Les chemins sont relatifs à `src/`.
 */

/** Les fichiers qui sont des composants : tout fichier `.tsx`. */
const COMPONENTS = ['**/*.tsx']

/**
 * Propriétaire d'un fichier pour la règle `frontieres` : le noyau (`core`), les
 * ressources (`resources`), ou un mod (`mod:<nom>`). Un fichier hors de ces
 * dossiers n'a pas de propriétaire.
 */
function owner(path) {
  const [root, mod] = path.split('/')
  if (root === 'core' || root === 'resources') return root
  if (root === 'mods' && mod !== undefined) return `mod:${mod}`
  return null
}

/**
 * Dépendances interdites : le noyau et les ressources ne dépendent d'aucun
 * mod ; un mod ne dépend pas d'un autre mod.
 */
function forbidden(sourceOwner, targetOwner) {
  if (!targetOwner.startsWith('mod:')) return false
  return sourceOwner === 'core' || sourceOwner === 'resources' || targetOwner !== sourceOwner
}

export default {
  package: 'elce',
  rules: {
    frontieres: { owner, forbidden },
    'composant-rendu': {
      components: COMPONENTS,
      /**
       * Ce qu'un composant importe à l'exécution : d'autres composants, les
       * façades, les types et les fichiers de configuration en lecture. Tout
       * autre module du paquet qu'un composant importe est un écart, classé
       * au bilan des diagnostics (présentation, ou métier à déplacer).
       */
      allowedImports: ['**/*.tsx', '**/*-facade.ts', '**/*-types.ts', '**/*-config.ts'],
      allowedClasses: ['Store', 'Emitter'],
    },
    'composant-sans-let': { components: COMPONENTS },
    'etat-hors-fermeture': {},
    jsdoc: {},
    taille: { threshold: 400 },
  },
}
