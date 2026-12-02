# Plan — un item, un élément

Statut : **A relire** (proposition du 2 déc.). Dépend du [plan de correction de `move`](../../codplay/plan/move-drift-correction-plan.md),
mené dans la branche `codplay`. Analyse : [empilement du DOM d'un item](./notes/2026-12-02-empilement-item-analyse.md).

## Objectif

Chaque item est rendu par **un seul élément**, la racine de son composant natif (`tag`, `img`, `media`,
`list` pour une capsule). Plus de cadre, de `<style>` privée, d'ancre `-transform` ni d'ancre `-visual`.
Toute valeur est calculée (ACE, builder) et arrive au DOM comme résultat : pas de `calc` de géométrie, pas de
variables CSS, pas de px inline au repos.

## Décision ouverte

- **E1 — Repère de la géométrie auteur.** (a) Boîte bordure comprise : les compensations d'insets
  disparaissent. (b) Contenu (actuel) : le builder calcule la position du cadre avec l'épaisseur auteur, en
  cqw, sans arrondi physique. Proposition : (a).

## Actions (après le plan 1)

1. **Builder** (`src/builder-v2/build-scene.ts`, `decor-resolution.ts`) : un segment courbe ou droit sans
   changement de placement devient la forme décidée en M1 ; `move` seulement pour un changement de zone, de
   cellule ou de parent. Géométrie selon E1, en cqw, sans `calc`.
2. **Composant item** (`src/item-presentation/`) : le perso est le composant natif lui-même ; retrait de
   `item-component.ts` (cadre, règle, ancres), de la séparation `projectItemStyle` cadre/visuel/motion, de
   `item-motion-reference.ts` (l'orientation est écrite dans `rotate` par CodPlay).
3. **Cadre de sélection et overlays** (`src/app/bridges/decor-editor-bridge.ts`, `motion-editor/`) : pose
   lue dans l'état logique du perso ; retrait de `presentedItemPose`, `readItemTransformProjection`, de la
   preview par inverse affine ; la preview passe par `snapshot.set` en valeurs logiques.
4. **Mesure des défauts de style** (`src/app/bridges/scene-player-bridge.ts`) : sur l'élément de l'item.
5. **Scènes de test** : adaptées par l'API Editor si la forme du document change (E1).
6. **Specs** après validation : [présentation des items](../specs/item-presentation-spec.md),
   [orientation tangente](../specs/path-tangent-orientation-spec.md),
   [interpolation des styles](../specs/decor-style-interpolation-spec.md).

## Invariants

- Données auteur, palette et sauvegarde en cqw.
- Le cadre de sélection ne lit jamais le DOM d'un item (canaux logiques seulement).
- Classes de placement (capsule, ordre) sur l'élément de l'item.

## Acceptation

- Test : chaque item de la scène construite est un seul élément ; aucun `<style>` par item ; aucune valeur
  de géométrie en `calc` ; aucun `!important` ni px inline au repos.
- Cadre de sélection aligné sur l'item (rotation, échelle, bordure, trajectoire courbe et tangente),
  gestes, Undo, capsules, reparent.
- Seek : remesure avec le script de scrub (référence : 120 à 150 ms par seek sans sélection, 9 items).
- Suite Editor, `tsc`, build ; Safari : Play, Seek, resize, persistance ; revue manuelle.
