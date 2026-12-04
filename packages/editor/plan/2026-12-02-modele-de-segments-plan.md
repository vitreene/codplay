# Modèle de segments — plan

Statut : **Fixe** (accepté par l'utilisateur, 2 déc.). **Dernier chantier** (utilisateur, 2 déc. : « on
termine avec le modèle de segments ») : le code commence après le reste, la revue manuelle des lots en
cours et les tranches 4b et 4c de la revue (les mêmes fichiers). Prérequis du
[plan de la boucle de tween](./2026-12-02-boucle-de-tween-plan.md) : la coupe, la réunion et les
valeurs propres à un segment (chemin, easing, boucle, tours) deviennent des opérations normales d'un
propriétaire unique, au lieu d'exceptions réparties dans les ponts.

Contrats applicables : [modèle de document](../specs/editor-document-model-spec.md) (deux canaux,
`Decor.path` segment-local), [interpolation des styles de décor](../specs/decor-style-interpolation-spec.md),
[easing de mouvement](../specs/motion-easing-spec.md), [historique](../specs/editor-history-spec.md)
(une opération, un état d'historique), [intégration V2](../specs/editor-v2-integration-spec.md)
(résolution des bornes).

## Constat : où vivent aujourd'hui la coupe et la réunion

| Opération | Où | Défaut |
|---|---|---|
| Coupe par la timeline | `sequence-editor-bridge.ts:141-207` compose `createNamedKeyframe` et `setDecor` dans une transaction, après `resolvePoseInsertion` (`pose-insertion.ts`) | règle dans un pont |
| Coupe par le cadre | `decor-editor-bridge.ts:910-935` (`promotesDecorKeyframe`, `capturedPosePatch`, `splitCommands`) | seconde copie de la règle |
| Coupe du chemin | `resolveWaypointSplit` dans `motion-projection.ts:549` | projection d'overlay qui écrit le document |
| Réunion | `deleteKeyframe`, `commands.ts:131` : retire le KF et son décor orphelin | aucune règle : le KF cible « gagne » par accident |
| Découpe des segments | `poseSegments` et la boucle de décor de `build-scene.ts`, plus `keyframe-transition.ts` | par KF, non par propriété : un KF qui ne définit que `translate` recoupe l'échelle (1,062 / 1,2 / 1,338 devient 1,0 / 1,0 / 1,2 à 500 / 1000 / 1500 ms) |

Les couches de commandes (`sequence-editor/commands.ts`) ne portent aucune règle de segment ; les
ponts en portent, en double ; le Builder les redérive une troisième fois.

## Principe : un KF ne coupe que les propriétés qu'il définit

Chaque propriété tween entre les KF **qui la définissent** (`Decor.offset` ou `Decor.style`
explicite), en sautant les autres. Le cadre n'écrit que ce que son geste a touché : déplacer un item
écrit `translate` ; le cadre ne change pas l'échelle par défaut. Un point de passage coupe la
trajectoire et laisse une boucle d'échelle courir. Entre chaînes, ce passthrough existe déjà (KF de
pose inséré : opacité identique à tout instant, 0,844 / 0,5 / 0,156).

## Organisation

Dossier de fonctionnalité `src/segment-model/` (couche document, pur, sans DOM ni player) :

- **`SegmentChain`** (classe) : pour un item et une propriété, liste les KF qui la définissent, ses
  segments (`source`, `target`, horloge, valeurs propres) et la valeur à un instant par ACE
  (`prepareTween` / `resolveTween`) : un seul calcul pour le Builder, le cadre, les cadres fantômes
  et la palette. Absorbe `keyframe-transition.ts` et les deux boucles de `build-scene.ts`.
- **Registre des valeurs de segment** (partie `scope: segment` du [catalogue des capacités du
  Décor](./2026-12-02-catalogue-capacites-decor-plan.md) ; une entrée par valeur, portée par le décor
  du KF cible) : chemin, durée et easing (`transitionIn`), boucle, tours. Chaque entrée déclare
  `onCut`, `onMerge`, `onDefineInside`, `validate` et `toTweenOptions`. Ajouter une valeur, c'est
  ajouter une entrée, non une branche dans un pont.
- **`SegmentOperations`** (classe, trois opérations) :
  - `define(item, keyframe, patch)` : un KF reçoit les propriétés touchées ;
  - `cut(item, timeMs, captured)` : insertion d'un KF ; `captured` vient du pont (valeurs
    présentées à cet instant) ; l'opération décide quelles propriétés le nouveau KF définit ;
  - `merge(item, keyframeId)` : retrait d'un KF.
  Chaque opération rend un résultat typé, `ok` avec la scène, ou `refused` avec une raison
  (`defined-inside-loop`…), jamais une exception.
- **Façade** : `deleteKeyframe` et la création de KF passent par ces opérations ; nouvelles
  commandes `insertKeyframe`, `setSegmentValue` (boucle, tours, easing, durée, chemin).
  `EditorActionsFacade` les expose (`runCommand`, un état d'historique par opération). Un refus
  remonte au contrôleur, qui le présente.
- **Ponts** : ils ne portent plus de règle. Ils capturent le présenté (DOM, snapshot) et appellent
  la façade. Le cadre reste coordonné par le Décor (`DecorEditor`) : il appelle `define` et `cut` par
  les commandes, il n'est pas un pair.

## Table des valeurs de segment

| Valeur (KF cible) | Coupe | Réunion | Définir la propriété dans le segment | Vers CodPlay |
|---|---|---|---|---|
| Chemin (`path`) | coupé en deux sur la même courbe (`splitMotionPath`, existant) | celui du KF cible, étiré : à vérifier sur une courbe qui avait été coupée | une position définie dans le segment est une coupe | `move.transition.path` |
| Durée, easing (`transitionIn`) | le nouveau KF prend le défaut, le KF cible garde les siens (existant) | ceux du KF cible | — | `duration`, `ease` |
| Boucle (`loop`, `alternate`) | non coupable : définir la propriété dans le segment est refusé | le KF cible garde la sienne, celle de la source est perdue ; un KF qui ne la définit pas n'y touche pas | refus | `loop`, `alternate` sur le tween de la propriété |
| Tours (`turns`) | par morceau : (angle parcouru − arc le plus court) ÷ 360, entier | total parcouru conservé : somme des angles parcourus, puis même formule | un KF qui définit `rotate` coupe | cible du tween de `rotate` |

Cas chiffrés (échelle 1 → 1,4 sur 4000 ms, `loop: 4`, `alternate`, 5 passes de 800 ms) :
- coupe à 800 ms, valeur 1,4 : un morceau va de 1,4 à 1,4 ; à 1600 ms, de 1 à 1 : l'amplitude ne peut
  pas venir des seules valeurs source et cible, d'où le refus ; une valeur de crête serait hors v1 ;
- retrait du KF cible : la boucle disparaît avec lui, l'échelle rejoint la valeur du KF suivant qui la
  définit, ou reste à 1 ;
- retrait du KF source : 5 passes de 800 ms sur 4000 ms deviennent 5 passes de 1000 ms sur 5000 ms
  (cycle = durée ÷ passes, comme pour un KF déplacé) ; la parité reste valide ;
- retrait entre deux boucles (3 passes, puis 5) : 5 passes sur tout l'intervalle ;
- tours : 0° → 90° avec `turns` 1 (450°), puis 90° → 0° (−90°) : retirer le KF intermédiaire donne
  0° → 0° avec `turns` 1 (360°) ; couper puis réunir rend le `turns` d'origine.

## Dépendances et décision ouverte

- **Mêmes fichiers que la [revue](./2026-11-24-revue-interface-items-plan.md)** : l'étape 1 suit la
  tranche 4c (envois directs du pont de la timeline vers la façade) et fusionne avec la tranche 5
  (découpage de `build-scene.ts`) : une seule refonte du Builder.
- **Décision acceptée (utilisateur, 2 déc.), amendant celle du 1er déc. du [mémo](./decisions-a-prendre.md)**
  (« KF ajouté entre deux KF de pose ») : le KF créé ne définit que `translate`. Aujourd'hui le KF capture la pose complète aux valeurs en cours (`Decor.offset` :
  `translate`, `width`, `height`, `scale`, `rotate`, pivot). Cela évite le saut au KF mais
  **re-adoucit chaque moitié** : taille, rotation et échelle changent à tous les autres instants.
  Mesure sur CodPlay réel (largeur 20 → 40, rotation 0° → 90°, échelle 1 → 1,4 sur 2000 ms, KF à
  1000 ms) :

  | à 500 / 1500 ms | sans KF | KF complet |
  |---|---|---|
  | rotation | 14,04° / 75,96° | 22,50° / 67,50° |
  | largeur | 23,12 / 36,88 | 25,00 / 35,00 |
  | échelle | 1,062 / 1,338 | 1,100 / 1,300 |

  Le découpage par propriété laisse intactes les propriétés que le KF ne définit pas.

## Décisions de l'étape 2 (utilisateur, 4 déc.)

- Une propriété dont le segment saute des KF suit la transition (durée, easing, direction) du KF cible
  qui la définit ; les transitions des KF sautés ne s'appliquent pas à elle.
- Un KF qui ne définit pas la translation est traversé par la trajectoire : le chemin et le mouvement
  continuent jusqu'au prochain KF qui la définit, qui porte le chemin.
- Pour une propriété qu'un KF ne définit pas, la palette, le CS et les fantômes montrent la valeur
  interpolée à l'instant du KF, non la cascade du KF précédent.

## Étape 2 — exécution (4 déc.)

Fait, suite verte (1034), typecheck et build propres :
- `SegmentChain.propertySegments` (une propriété court entre les KF qui la définissent, transition
  du KF cible), `SegmentChain.positions` (la trajectoire), `definedPoseProperties` (un chemin ou une
  zone définit la position) ; Builder (`interpolation-actions.ts`) par propriété pour la pose et la
  décoration ; action nommée `…-kf-<cible>-from-<source>` quand des KF sont sautés.
- Valeur affichée d'une propriété non définie : interpolée (`resolvePoseStyleAtTime`,
  `resolveDecorationRunningStyle`, `resolveEffectivePosePatch` et la palette).
- Coupe : le KF ne définit que la position capturée, plus ce que le geste a touché (mesuré avant la
  pose sur le chemin) et les modifications en attente ; plus de pose figée de la cible. Un KF de pose
  qui ne définit pas la position, déplacé par le cadre, devient un point de passage (coupe).
- Le cadre n'écrit que les champs que son type de geste peut changer (`frameGesturePatch`) : un écart
  entre cadre affiché et cadre logique n'est pas une modification (pivot ou rotation parasites).
- Sortie de capsule : position et taille ; rotation, échelle et pivot seulement si la capsule en
  porte ; fusion avec l'offset du KF.
- Les insertions par dépôt en zone et par la palette n'ont pas à passer par `cut` : la palette
  n'écrit pas la position (la trajectoire traverse le KF), le dépôt en zone définit la position par
  la zone, sans chemin à couper.

Constat bloquant pour l'affichage (Safari, item `2d8aecd0`, KF de position ajouté à 3000 ms dans le
segment 2045 → 4000 qui tourne de 37° à −20°) : document et état logique conformes, mais la rotation
affichée change avant la coupe (2,4 s : 4,3° → 7,9° ; 2,8 s : −12,1° → −26,0°). Cause, contrat
CodPlay (`packages/codplay/specs/move-v2-spec.md`, « Canaux imposés ») : pendant un segment de
`move` capturé, le porteur interpole taille, rotation et échelle entre ses bornes ; une action
`rotate` n'y prime que si elle démarre pendant le segment. Le `move` géométrique (D4, reporté avec
l'intervention CodPlay) laisse ces canaux à l'état. Décision (utilisateur, 4 déc.) : terminer tout ce
qui est possible côté Editor avant de repasser sur CodPlay ; l'écart reste jusqu'à D4.

## Étapes 3 et 4 (tours) — exécution (4 déc.)

Fait, suite verte (1041), typecheck et build propres :
- Registre : chaque entrée reçoit le contexte de l'opération et rend ses écritures (`SegmentWrite`)
  sur n'importe quel KF ; copies de décor aux identifiants déduits de l'opération (commande pure).
- Réunion du chemin : le pont de la timeline capture l'arc passant par les trois ancrages
  (`keyframe-insertion/path-merge.ts`) ; couper puis réunir rend l'arc (exact sur un demi-cercle ; à
  0,4 % près sur un autre arc, précision du point de passage de la coupe, géométrie T2). L'easing :
  la cible garde le sien.
- Valeur affichée d'un KF : le pivot interpolé en fait partie (cause d'un écart Safari de la réunion).
- Tours (L-11) : `offset.turns`, hors cascade ; Builder (cible du tween de `rotate`, forcée à angles
  égaux ; non réalisés sur la tangente, avertissement `EDITOR_V2_TURNS_ON_TANGENT`) ; même calcul pour
  la valeur à un instant ; entrée `turns` du registre (coupe : (angle parcouru − arc le plus court)
  ÷ 360 par morceau ; réunion : angles parcourus additionnés) ; champ « Tours » de la palette, masqué
  sur la tangente.
- Safari : réglage des tours (un commit, état logique 269° à mi-segment), champ masqué sur la
  tangente, réunion par la timeline ; écritures annulées. Sur un segment à chemin, l'affichage ne
  montre pas les tours : le `move` capturé interpole la matrice (même cause que l'étape 2, D4).

Reste : la boucle (`loop`, `alternate`) attend la vérification CodPlay de son plan (garde de la
[boucle de tween](./2026-12-02-boucle-de-tween-plan.md)) ; revue manuelle, puis specs. KF de décoration
promu, Safari (4 déc.) : il ne définit que la position, garde son opacité, coupe l'arc ; le cadre ne
retient plus une rotation affichée qui diffère de la rotation logique (`frameGesturePatch` par type de
geste).

## Ordre d'exécution

1. **Refonte sans changement de comportement** : `SegmentChain`, registre, `SegmentOperations` ;
   chemin, durée et easing y sont reportés tels quels ; la coupe et la réunion des ponts, de
   `resolveWaypointSplit`, de `resolvePoseInsertion` et de `deleteKeyframe` sont **remplacées**, non
   doublées. Les lecteurs de la progression de segment (`motion-projection.ts` lignes 359, 478 et
   538, `pose-insertion.ts`, `decor-resolution.ts:101`) passent par `SegmentChain`. Garde : toute la
   suite existante (insertion, suppression, bornes liées, tangente, gestes, historique) passe sans
   modification.
2. **Découpage par propriété** dans `SegmentChain` ; le cadre n'écrit que le touché ; un KF créé au
   milieu ne capture plus la pose complète ; scènes de test adaptées par l'API (règle générale d'`AGENTS.md`).
   `capture-free-poses.ts` (sortie de capsule), examiné le 2 déc. : c'est un changement de repère,
   non l'insertion d'un KF ; il réécrit une pose complète pour l'état initial et pour chaque KF de
   pose existant. Position et taille doivent l'être (la taille venait de la case) ; rotation et
   échelle seulement si la capsule en porte. Il s'exprime en `define` sur chaque KF existant,
   restreint à ces propriétés, pour ne pas couper les chaînes des autres (une boucle d'échelle, par
   exemple).
3. **Réunion** : règles du registre pour le chemin et l'easing ; vérifier la courbe recoupée.
4. **Boucle et tours** : deux entrées de registre, puis leurs commandes et la palette (plan de la
   boucle de tween).

## Étape 1 — exécution (4 déc.)

Fait, suite verte inchangée (1030), typecheck et build propres :
- `src/segment-model/segment-chain.ts` : `SegmentChain` (chaîne de pose, chaîne de décoration ;
  `transition`, `path`, `clock` par segment ; `around`, `endingAt`) et `segmentProgress`. Remplace
  `keyframe-transition.ts`, `poseKeyframesAround` et les trois `sortPoseKeyframes`. Lecteurs : Builder
  (`interpolation-actions.ts`, `item-persos.ts`), `decor-resolution.ts`, `block-size.ts`,
  `motion-projection.ts`, `pose-insertion.ts`, `track-row.ts`.
- `segment-values.ts` : registre (`path`, `transitionIn`) avec `onCut` et `onMerge`.
- `segment-operations.ts` : `cut` (commande `insertKeyframe`, KF neuf ou KF de décoration promu) et
  `merge` (commande `deleteKeyframe`). Les ponts capturent : `resolvePoseInsertion` et
  `resolveWaypointSplit` rendent un `CutCapture` (pose, arcs, pose de la cible) ; la timeline et le
  cadre envoient `insertKeyframe`. `patchToDecorArgs` va dans `decor-editor/`.
- Seuls les imports de deux tests changent (`segment-timing`, `pose-insertion`), et l'appel de
  `deleteKeyframe` dans `sequence-editor/commands.spec.ts`.

Reste :
- Safari (4 déc., copie de test, sur le nouveau code après rechargement) : KF ajouté par la timeline
  sur une courbe (un commit, KF, arcs et pose figée de la cible écrits, Undo exact), KF créé par le
  dépôt du cadre sur une courbe tangente (un commit, item au centre du cadre à 0,1 px) : conformes.
  Suppression d'un KF (le KF et son décor orphelin retirés, la cible garde son arc) : conforme.
  KF de décoration promu : repassé le 4 déc. (voir plus bas).
  Constat à examiner (item tangent `d2c63bf7`, coupe à 4200 ms du segment 2500 → 5000) : l'orientation
  à 1,7 s, dans le segment 800 → 2500, passe de 39,4° à 49,6° ; la position est inchangée. Le SceneDoc
  de l'item est identique jusqu'à cet instant (état initial et action 800 → 2500 identiques) ; seules
  les actions des segments suivants diffèrent, sans interpolation de `rotate`. Origine non établie ;
  à reproduire hors de l'Editor avant toute conclusion (intervention CodPlay reportée).
  Puis revue manuelle, puis spec (`decor-style-interpolation-spec.md` cite
  encore `build-scene.ts` pour la boucle de décor, désormais dans `interpolation-actions.ts`).
- Étape 2 : `define` arrive avec le découpage par propriété. Trois insertions d'un KF de pose
  restent hors de `cut`, car elles n'écrivent que le touché, sans figer ni couper le chemin : dépôt en
  zone sur une cible temporaire, commit de palette sur une cible temporaire, promotion d'un KF de
  décoration par un dépôt en zone (`decor-editor-bridge.ts`). Elles passent par `cut` quand il
  n'écrit plus que le touché ; sur un segment courbe, le chemin n'y est pas coupé aujourd'hui.
- Le résultat typé (`ok` / `refused`) arrive avec le premier refus (étape 4) ; `cut` et `merge`
  rendent aujourd'hui la scène.
- M6b : fait (4 déc., voir la revue, tranche 4c).
- Chaîne de décoration : une seule définition (`carriesDecoration`, `SegmentChain.decorations`),
  partagée par le Builder et la voie de décoration de la timeline (4 déc.).

## Acceptation

- Étape 1 : suite existante inchangée et verte ; plus aucune règle de coupe ni de réunion hors de
  `src/segment-model/` (recherche dans les ponts et `commands.ts`).
- Étape 2 : un KF qui ne définit que `translate`, inséré dans un segment qui tween l'échelle, laisse
  l'échelle identique à tout instant (Seek et Play), pour les propriétés de pose et de style.
- Chaque cas chiffré ci-dessus, au Seek et pendant Play ; un Undo rend l'état d'origine ; couper puis
  réunir rend le même document pour le chemin, l'easing et `turns`.
- Un refus est un résultat typé, présenté à l'auteur, qui ne modifie pas le document ni l'historique.
- Chaque opération (définir, couper, réunir) est réalisée par le Builder **et** atteignable par
  l'interface existante (cadre, timeline, palette) : un parcours Safari par opération.
- Safari, puis revue manuelle, avant mise à jour des specs.
