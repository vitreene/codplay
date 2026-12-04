# Plan — surfaces de lecture demandées par l'Editor

Statut : **Fixe** — décisions D-A à D-D prises par l'utilisateur (4 déc.), qui autorise les actions
ci-dessous. Branche `codplay`.

Origine : intervention CodPlay reportée du plan Editor
[un item, un élément](../../editor/plan/2026-12-02-item-un-seul-element-plan.md) (branche `editor` :
P2, P3, D4, écart de la façade) et lacunes relevées le 4 déc. Chaque point montre d'abord qu'aucune
solution n'existe côté appelant ; CodPlay reste un lecteur : aucune capacité d'édition.

## Fait (sans modification du cœur)

- Vérification `loop` / `alternate` à travers ACE, la résolution logique et le runner HTML, Seek et
  Play (item du [plan transform](./transform-properties-plan.md)) :
  [`style-loop-alternate.spec.ts`](../tests/facade/style-loop-alternate.spec.ts). Aucun défaut.

## Constats

- **C1 — `move` capturé et canaux imposés.** Pendant un segment de `move` à cible, le porteur
  interpole taille, rotation et échelle entre ses bornes ; une autre action n'y prime que si elle
  démarre pendant le segment ([move](../specs/move-v2-spec.md#composition-avec-les-couches)). Effet
  Editor mesuré (Safari, 4 déc.) : une rotation qui court sur plusieurs segments de position est
  remplacée par celle du porteur (2,8 s : −12° attendu, −26° affiché) ; des tours (`turns`) ne se
  voient pas. Conforme au contrat : la sortie est le `move` géométrique (D4), qui laisse ces canaux à
  l'état.
- **C2 — Pose présentée d'un `move` géométrique.** Le porteur (`ResolvedTransformCarrier`,
  `pipeline/types.ts`) n'est lu que par l'écrivain de transformation du runner ;
  `presentation.get()` est nul pendant le segment (exigé par
  [`geometric-move.spec.ts`](../tests/facade/geometric-move.spec.ts)), `snapshot.get()` donne l'état de
  départ. Le cadre de sélection et les fantômes de l'Editor n'ont donc aucune surface pour la pose
  affichée.
- **C3 — Calcul de pose sur chemin écrit deux fois.** `geometric-move.ts` (centre, pivot, cap +
  `rotateOffset`, coin) et `editor/src/motion-editor/geometry.ts` (pont T2). Dans CodPlay même,
  `resolveGeometricMove` et `resolveGeometricMoveCarrier` répètent le centre, le chemin et le cap.
- **C4 — Ancre de la trajectoire.** CodPlay place le centre visuel sur le chemin ; l'Editor ancrait le
  point `transform-origin` (pont T1 : centre visuel, comme CodPlay).
- **C5 — Écart de la façade.** La [façade](../specs/facade-v2-spec.md#lecture-et-projection-détat)
  promet des patches « visibles lorsque ce temps est présenté » ; pendant un `move`, un patch `x` / `y`
  est sans effet (sonde Editor, 4 déc.). L'Editor n'en dépend plus (geste = scène tenue, P1).
- **C6 — Géométrie d'une cible de placement.** La sortie de capsule de l'Editor mesure l'aire d'une
  zone ou d'une cellule en retrouvant son nœud par `data-editor-zone-target` / `data-editor-cell-target`.
  `presentation.get()` ne publie que les items que motion présente ; aucune surface ne donne la pose
  d'un perso statique.

## Démonstration de nécessité

| Point | Solution côté Editor examinée | Pourquoi elle ne suffit pas |
|---|---|---|
| C2 | Recalculer la pose à partir du document | doublon de `geometric-move.ts` (interdit), sauf par un calcul commun (C3) |
| C3 | Garder `geometry.ts` | deux calculs qui divergent déjà (ancre, C4) |
| C6 | `data-item-id` sur les cibles | change le clic de sélection (une cellule vide ne sélectionne plus la capsule) |
| C6 | Mesurer par l'Editor sans DOM | l'aire vient de la grille rendue, connue du seul runner |

## Décisions (utilisateur, 4 déc.)

- **D-A (C4) — Ancre : centre visuel**, contrat actuel ; l'Editor retire T1 en l'adoptant.
- **D-B (C2) — `presentation.get()` publie l'item pendant un `move` géométrique**
  (`representation: 'local'`, pose du porteur composée).
- **D-C (C5) — La spec de la façade dit la limite** : un patch d'un canal porté par un `move` actif
  n'est pas visible ; aucun changement de runtime.
- **D-D (C6) — `presentation.get({ persoIds })`** publie, sur demande, la pose d'un perso statique
  (`representation: 'source'`).

## Actions (après décision et autorisation)

1. **C3 — `resolvePathPose` dans ACE** (`src/ace/path-pose.ts`) : fonction pure (géométries de départ et
   d'arrivée, chemin, progression, pivot, angle de base, `orientToPath`, `rotateOffset`) → centre,
   coin, taille, angle, cap. `geometric-move.ts` l'emploie pour l'état et le porteur ; déplacement sans
   changement de comportement. Garde : suites `geometric-move`, `move`, `transform-layers`.
2. **D-B** selon la décision ; garde : `geometric-move.spec.ts` (l'assertion `presentation.get()` nul
   devient la pose publiée), Seek = Play.
3. **D-C** : spec façade.
4. **D-D** selon la décision ; garde : test de façade sur une cible de grille.
5. Côté Editor (branche `editor`) : D4 (`move` géométrique pour les segments sans changement de
   placement), retrait de T1 et T2, sortie de capsule sans `dataset`.

## Exécution (4 déc.)

Fait, suite CodPlay verte (1120), typecheck, `build:player`, démos (typecheck, build) :
1. `resolvePathPose` (`src/ace/path-pose.ts`, exporté par ACE) ; `geometric-move.ts` l'emploie pour
   l'état et le porteur, sans changement de comportement ;
   [`path-pose.spec.ts`](../tests/ace/path-pose.spec.ts).
2. D-B : le porteur géométrique porte son segment (`segmentId`, nom de l'action) et sa progression ;
   l'écrivain liste les racines portées (`geometricCarriers`) ; le runner capture leur pose
   (`capturePresentedPoses`, `captureHtmlPose` borné à la racine de la scène) ; la façade les publie
   (`local`). [`geometric-move.spec.ts`](../tests/facade/geometric-move.spec.ts) : publiée au Seek et en
   Play, identique ; rien après le segment.
3. D-C : [spec façade](../specs/facade-v2-spec.md#lecture-et-projection-détat), limite d'un patch
   pendant un `move`, prouvée pour le `move` géométrique (même suite).
4. D-D : `presentation.get({ itemIds })` publie en `source` les items demandés que rien ne présente ;
   un identifiant inconnu ne publie rien (même suite).

Reste :
- Côté Editor (action 5), après intégration de cette branche dans `develop` puis `editor` : D4, retrait
  de T1 et T2 (`resolvePathPose`), sortie de capsule par `presentation.get({ itemIds })`.
- Specs à mettre à jour après la validation navigateur de l'Editor : [calculs ACE](../specs/ace-calculation-v2-spec.md)
  (`resolvePathPose`), [façade](../specs/facade-v2-spec.md) (`presentation.get` : `move` géométrique,
  `itemIds`), [move](../specs/move-v2-spec.md) (pose publiée du `move` géométrique).

## Acceptation

- Suites CodPlay vertes, typecheck et build ; démos `flip-list`, `flip-nested`, transform-layers
  inchangées.
- Editor : rotation et tours qui courent sur plusieurs segments de position, affichés comme l'état
  logique (Seek et Play, Safari) ; cadre et fantômes sur la pose présentée pendant un `move`
  géométrique.
