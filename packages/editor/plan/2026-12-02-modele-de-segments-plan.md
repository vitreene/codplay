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
