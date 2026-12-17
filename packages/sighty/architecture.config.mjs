/**
 * Configuration du contrôle d'architecture de Sighty.
 * Outil et règles : `scripts/architecture/`. Les chemins sont relatifs à `src/`.
 *
 * Sighty n'a pas de composant : les deux règles de composant sont absentes. La
 * règle `frontieres` l'est aussi, tant que les propriétaires de dossiers du
 * paquet ne sont pas définis.
 */
export default {
  package: 'sighty',
  rules: {
    'etat-hors-fermeture': {},
    jsdoc: {},
    taille: { threshold: 400 },
  },
}
