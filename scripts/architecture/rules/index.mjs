import * as composantRendu from './composant-rendu.mjs'
import * as composantSansLet from './composant-sans-let.mjs'
import * as etatHorsFermeture from './etat-hors-fermeture.mjs'
import * as frontieres from './frontieres.mjs'
import * as jsdoc from './jsdoc.mjs'
import * as taille from './taille.mjs'

/**
 * Registre des règles, indexé par identifiant. Chaque règle exporte `id` et
 * `check(pkg, options)` qui retourne la liste de ses écarts. Une règle s'ajoute
 * ici et dans la configuration des paquets qui l'activent, nulle part ailleurs.
 */
export const RULES = Object.fromEntries(
  [frontieres, composantRendu, composantSansLet, etatHorsFermeture, jsdoc, taille].map((rule) => [rule.id, rule]),
)
