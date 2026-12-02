# Transformations dans le Décor — plan

Statut : **Fixe** ; réalisé le 2 déc. sauf `turns` (à traiter après) ; revue manuelle à faire. Décisions de l'utilisateur du 2 déc. (ci-dessous) ; réalise
l'étape 4 du [catalogue des capacités du Décor](./2026-12-02-catalogue-capacites-decor-plan.md) et reçoit
`turns` du [plan de la boucle de tween](./2026-12-02-boucle-de-tween-plan.md) (L-11). Remplace les pistes « Retirer la
trajectoire » sur la scène ou dans un menu (rejetées : la scène porte déjà trop d'icônes).

Contrats : [modèle de document](../specs/editor-document-model-spec.md) (`Decor.offset`),
[intégration V2](../specs/editor-v2-integration-spec.md), [historique](../specs/editor-history-spec.md).

## Décisions (utilisateur)

- **X-1.** Les transformations s'éditent dans **Décor**, dans **un onglet à elles** : position (X, Y), taille
  (largeur, hauteur), rotation (angle et **tours**), échelle.
- **X-2. Édition numérique** : un **curseur avec pastille éditable** par valeur (le curseur règle, la pastille se tape),
  **en nombres entiers** (utilisateur, 2 déc. : « que des unités, pas de fraction ») : la valeur affichée est arrondie, la
  valeur tapée ou réglée est entière, l'échelle se lit en pourcentage (1,5 devient 150 %).
- **X-3. RAZ** : retire les valeurs posées au keyframe affiché, **par groupe** et **pour tout** ; l'item reprend ce que
  lui donnent sa zone, sa cellule ou son héritage (même principe que « hériter »).
- **X-5.** L'onglet s'appelle **« Pose »**. **Un seul curseur d'échelle** (il écrit `scale.x` et `scale.y` égaux).
  **`turns` : à traiter après** (le champ n'est pas affiché d'ici là).
- **X-4. Retirer la trajectoire** : dans le **même onglet**, **portée générale** (l'item, non un décor) : toutes les
  positions reprennent celle du premier keyframe de pose, les courbes de segment sont retirées. Grisée sans
  trajectoire. Aucune icône sur la scène, aucune entrée de menu.

## Circuit et propriétaire

Palette Décor (`decor-editor/`) → `applyPathPatch('offset.…')` → `DecorPatch.offset` → `patchToDecorArgs` →
`setDecor` par le pont (`decor-editor-bridge.ts`), qui possède la création de keyframe et la capture de pose. Rien de
parallèle : l'onglet est une entrée de palette de plus. La commande de X-4 est une **commande de la façade**
(couche document, `sequence-editor/commands.ts` et `EditorActionsFacade`), un état d'historique.

## Écart constaté (action 0) et décision

Un patch `offset` venu de la palette sur un **décor temporaire** (entre deux keyframes) devient un keyframe de
**décoration** que la résolution de pose ignore ; le cadre, lui, passe par le circuit de pose
(`resolvePoseInsertion`). **Décision (utilisateur, 2 déc.) : l'onglet ne s'édite que sur un keyframe de pose (ou
l'état initial d'un item sans keyframe) ; entre deux keyframes, ou sur un keyframe de décoration seul, ses champs
sont grisés avec la raison en `title`.** Aucun comportement existant ne change.

## Actions

0. Écart tranché (ci-dessus).
1. Config : onglet `pose` (libellé « Pose », picto), champs `offset.translate.x|y`, `offset.width|height`,
   `offset.rotate`, `offset.scale` (un curseur, x et y égaux), bornes et pas ; `panelsByItemType` : l'onglet pour
   tous les types.
2. Brique : pastille éditable (`src/ui/`) ; le curseur existant la pilote ; valeur sans unité, écrite telle quelle
   (le cqw reste le modèle, aucune conversion en px).
3. RAZ : `stripInherited` sur les chemins du groupe, puis sur tous ; un bouton par groupe et un général.
4. Commande `removeTrajectory(itemId)` : transaction (positions des keyframes de pose, `Decor.path` retiré, copy-on-write
   des décors partagés) ; l'action de l'onglet et son état grisé viennent d'une fonction pure du document.
5. `turns` : plus tard (X-5).
6. Specs mises à jour après validation (Safari, revue manuelle).

## Réalisé

- `Pose` : onglet de la palette (`default-palette.ts`, `palette-panel.ts`, `render.ts`) : curseur et pastille éditable
  (champ `plain`, valeur écrite telle quelle), RAZ (`stripInherited`), échelle uniforme (`mirrorPaths`), champs
  grisés par `ItemPoseState` (`bridges/decor-edit/pose-edit-state.ts`).
- Présentation compacte (utilisateur, 2 déc. : « tout l'onglet prend trop de place ») : **une ligne par valeur**
  (libellé, curseur, pastille, puis le RAZ de la ligne ou le contrôle « hériter »). Position et Taille gardent un titre
  avec leur RAZ ; Angle et Échelle, seuls dans leur groupe, n'ont pas de titre : leur RAZ est au bout de leur ligne
  (`rowReset`). « Tout remettre à zéro » et « Retirer la trajectoire » sont les `actions` du panneau : deux liens
  discrets sur une ligne, sous un filet (`renderPanelActions`).
- « Retirer la trajectoire » : `commands/item-trajectory.ts` (détection, commandes), `EditorActionsFacade.removeTrajectory`,
  demande de la palette par `controller.requestRemoveTrajectory` écoutée par le pont.
- Correction au passage : `patchToDecorArgs` (`decor-commands.ts`) écrit un groupe de décor présent avec `undefined`
  (le dernier champ d'un groupe retiré par « hériter » ne partait pas du décor).
- Preuves : `tests/commands/item-trajectory.spec.ts`, `tests/decor-editor-pose-tab.spec.ts` (par le vrai pont),
  `tests/app/decor-patch-args.spec.ts` ; Safari : onglet, sections, pastilles.

## Points ouverts

- `turns` (X-5) : plus tard.

## Acceptation

- Chaque valeur se règle au curseur et se tape ; l'item suit ; un Undo par geste ; rechargement.
- RAZ d'un groupe et de tout : les valeurs posées disparaissent, l'item reprend son placement.
- « Retirer la trajectoire » : l'item ne bouge plus, la timeline garde ses keyframes, un Undo rend l'état d'origine ;
  grisée sur un item immobile ou placé par une zone.
- Parcours Safari, puis revue manuelle.
