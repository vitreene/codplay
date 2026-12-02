# Sélecteur de couleur : projets existants à réutiliser

Étude du 1er décembre 2026, à la demande de l'utilisateur : ne pas construire un sélecteur de
couleur, **trouver un projet git déjà construit, ou le dupliquer ici**. Alimente le plan
[refonte de l'interface](../2026-12-01-refonte-interface-plan.md) (action 7, décisions O-1 à O-3).

## Besoin

Plusieurs modes de couleur (au moins HEX, RGB, HSL, OKLCH), la transparence, et une ouverture aux
dégradés. Utilisable **sans React** : l'Editor est en DOM direct et en composants `remix`.
Licence permissive. Doit fonctionner dans Safari (validation de l'utilisateur). Doit se laisser
habiller par nos jetons de style.

## État actuel dans le projet

- Le Décor stocke une couleur en chaîne CSS `oklch(L C H [/ A])`, fabriquée par
  `src/decor-editor/color-adapter.ts` (bibliothèque npm `color`) depuis un `<input type="color">`
  natif, qui ne parle que hex.
- ACE interpole les couleurs (`codplay/src/ace/adapters/color-adapter.ts` : `parseColor`,
  `formatColor`, `toOklchColor`).
- **Aucun dégradé** dans ACE, les specs ou les plans (recherche de « gradient » : aucun résultat).
  Un dégradé stocké comme texte ne s'interpole pas : il changerait d'un coup entre deux keyframes.

## Candidats (vérifiés sur leurs pages GitHub le 1er déc. 2026)

| Projet | Licence | Maturité | Couleurs | Alpha | Dégradés | Cadre |
|---|---|---|---|---|---|---|
| [Colorshot](https://github.com/rishimohan/colorshot) | MIT | créé le 2 oct. 2026, dernier push le 1er nov., 16 étoiles, 28 commits, 6 tickets ouverts | hex, rgb, hsl, hsb, oklch, oklab, lch, lab, p3, cmyk | oui | linéaire, radial, conique, répétés ; arrêts, angle, centre | UI React ou Vue ; **cœur sans framework** |
| [oklch-picker](https://github.com/nord-forge/oklch-picker) | MIT | 0 étoile, 117 commits, aucune release | entrée oklch, rgb, hsl, hwb, hex ; sortie oklch ; P3 | oui | non | élément personnalisé, sans dépendance |
| [fr-colorpicker](https://github.com/Ferrik-CMS/fr-colorpicker) | MIT | 0 étoile, 14 commits | hex ou oklch ; P3 | oui | non | composant web, sans dépendance |
| [Coloris](https://github.com/mdbassit/Coloris) | MIT | 625 étoiles, mis à jour le 16 nov. 2026 | hex, rgb, hsl | oui | non | JS pur, accessible, thèmes fixes |

Écartés : Pickr (dernière publication npm ancienne selon un comparateur), iro.js (projet « en
pause », MPL-2.0), les générateurs de dégradés qui sont des applications et non des bibliothèques.

## Colorshot : ce qui le distingue

Seul candidat qui réunit modes de couleur (dont OKLCH), alpha et dégradés. Son paquet
`@orshot/colorshot` expose un **cœur sans framework**, sans dépendance, typé :

- `createPicker` (le magasin d'état que ses vues React et Vue utilisent) ;
- `parseColor`, `formatColor`, `convert`, `toGamut`, `inGamut` ;
- `parseGradient`, `serializeGradient`, `gradientHandles`, `moveGradientHandle` ;
- `contrastRatio`, `isSafeCssValue`.

Ses tests tournent sur Chromium, Firefox et **WebKit** (donc Safari), avec axe pour l'accessibilité.
Thème par variables `--cs-*`. Licence MIT.

**Risque principal** : projet jeune, un seul mainteneur. D'où l'option de le **dupliquer ici** (le
cœur seulement, MIT) plutôt que d'en dépendre.

## Conséquence pour l'Editor

On ne reprend **pas** son interface (React ou Vue) : on bâtit une vue en DOM direct sur son cœur,
avec nos propres briques (curseurs, onglets, tuiles). On garde ainsi notre apparence et on évite
d'écrire la conversion des couleurs et l'analyse des dégradés.

Points à prouver avant de s'engager (action 0 du plan) :

1. `formatColor(..., 'oklch')` produit des chaînes que **ACE relit sans écart** (`oklch(0.5726 0.2338 265.28)` et la forme avec alpha).
2. Aller-retour sans perte pour les couleurs déjà stockées.
3. `parseGradient` et `serializeGradient` : aller-retour des trois types avec arrêts et alpha.
4. Le cœur tourne sous jsdom (tests) et dans Safari.
5. Recouvrement avec `color-adapter.ts` (bibliothèque `color`) : un seul circuit de conversion à la fin.
