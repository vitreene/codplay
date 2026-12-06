# Plan — un item, un élément

Statut : **Fixe** (décisions de l'utilisateur, 4 déc.) — D1 à D4, P1 à P3 retenues ; T1 et T2 retirés
(intervention CodPlay, [surfaces de lecture](../../codplay/plan/2026-12-04-editor-reader-surfaces-plan.md)). Prérequis CodPlay réalisé :
[composition des transformations en couches](../../codplay/plan/transform-layer-composition-plan.md).
Analyses : [empilement du DOM d'un item](./notes/2026-12-02-empilement-item-analyse.md),
[imbrication / couches](./notes/2026-12-03-item-nesting-vs-transform-layers-note.md),
[Editor après les couches](./notes/2026-12-03-editor-after-transform-layers-note.md).

## Objectif

Chaque item est rendu par **un seul élément**, la racine de son composant natif (`tag`, `img`, `media`,
`list` pour une capsule). Plus de cadre, de `<style>` privée, d'ancre `-transform` ni d'ancre `-visual`.
Tout calcul se fait en JS (ACE, builder) ; le DOM reçoit des résultats, écrits par l'écrivain unique de
CodPlay. Aucun calcul CSS : ni `calc`, `max`, `round`, ni variable CSS.

Raison : la règle privée pose `transform` et `transform-origin` sur la racine d'un perso ; c'est hors du
contrat CodPlay ([transformations](../../codplay/specs/transform-properties-v2-spec.md#composition-en-couches)).
Les corrections intérimaires reçues de la branche `codplay` (pivot sur le cadre, inverse absent en `source`)
visent cette chaîne et disparaissent avec elle.

## Décisions

- **D1 — Boîte bordée.** Tous les items, en zone ou non, ont la géométrie de la boîte bordée : une bordure
  croît vers l'intérieur ; plus de compensation `x`/`y` ni d'insets dans `width`/`height`.
- **D2 — Origine de `box-sizing: border-box`.** Une classe commune à tous les items, capsules comprises
  (`editor-item`), et une seule règle `.editor-item{box-sizing:border-box}` dans la feuille de scène que
  produit déjà le builder (à côté des règles `.editor-stack-N`). La règle est une constante de la
  configuration Editor (`src/app/config/`). Pas de déclaration à la racine : `box-sizing` n'est pas hérité,
  et l'idiome `* { box-sizing: inherit }` atteindrait l'intérieur des composants natifs et des capsules. La
  déclaration inline des capsules pleines (`build-scene.ts`, `buildCapsuleElement`) disparaît. CodPlay n'en
  suppose aucun. La même règle reçoit toute autre déclaration commune et constante des items (aujourd'hui
  `position: relative` de la règle privée, si elle reste utile sans ancres ; `overflow: visible` est la
  valeur initiale), jamais une propriété de transformation ni le pivot, propres à chaque item et réservés
  aux propriétés déclarées du perso par le contrat CodPlay.
- **D3 — Aucun calcul CSS.** Retrait des formules d'insets (`calc`, `max`, `round(down, …, 1/dpr px)`) et de
  la branche px de `border-insets.ts`. La bordure est déclarée en cqw ; son épaisseur n'entre plus dans la
  géométrie (D1), aucun arrondi physique n'est calculé.
  - **Exceptions** : exceptionnelles. Avant d'en garder une, sa raison est examinée et proposée à
    l'utilisateur. Cas admissible : une valeur multi-unités que JS ne peut pas résoudre sans mesurer la mise
    en page (`calc` mêlant cqw et %), éventuellement par variable CSS. Une exception est produite par Editor,
    jamais par un circuit CodPlay, et identifiée par son nom dans ce plan.
  - Recensement du circuit des items (4 déc.) : toutes les formules sont retirées, aucune exception
    nécessaire. `calc` cqw ± px et insets (`item-style-projection.ts`), `calc(100% - insets)` des axes pleins
    (couvert par la boîte bordée), `max`/`round` (`border-insets.ts`), variables
    `--editor-item-preview-*` et `--editor-item-motion-*` (retirées avec la chaîne), branche `isCssCalc` du
    builder (`build-scene.ts`, plus de `calc` à interpoler). `minmax(0,1fr)` des cibles de placement
    reste : déclaration de pistes de grille, pas un calcul.
  - Champ de D3 : le SceneDoc et ce que CodPlay rend. L'interface de l'Editor n'est pas concernée ; les
    variables CSS y sont bienvenues.
- **D4 — Segments sans changement de placement → tween `x` / `y` à `path`** (`path`, `orientToPath`,
  `rotateOffset`, même transition que `move` ; aucune capture, Seek = Play, pose lue dans l'état).
  `move` seulement pour un changement de zone, de cellule ou de parent. **Corrigée** (utilisateur,
  5 déc.) : le `move` géométrique est une erreur, ce mode ne doit pas exister quand un tween fait la même
  chose ; CodPlay le retire et aligne le tween à `path` (note d'analyse remise le 5 déc.). **Fait** (5 déc.) :
  `interpolation-actions.ts` (`segmentPathTween`), coupe d'une courbe lue dans l'état
  (`keyframe-insertion/pose-insertion.ts`), ancre au pivot (`motion-editor/geometry.ts`), cadre d'un item
  tangent sur la rotation orientée de l'état (`decor-editor-bridge.ts`). Suite verte (1 042), typecheck,
  build. Safari (copie « Vérif réparation (temp) ») : cadre confondu avec l'item le long des courbes
  (≤ 0,6 px, même angle) ; KF ajouté sur une courbe : un commit, aucun saut de position (0,18 px), Annuler
  exact.
  - Écart C1 (CodPlay, décision ouverte de la note) : quand la taille change sur une courbe, le pivot quitte
    l'arc tracé — 0,2 à 3 px (« Manuel »), jusqu'à 29 px (image `cb10d8b6`, largeur 14 → 60 cqw).
  - Coupe d'un segment tangent : **corrigé** (5 déc., décision utilisateur : entrée du décor).
    `offset.tangentJoin` (non cascadé, comme `turns`) garde sur le KF coupé ce qui reste du raccord ; le
    morceau qui y arrive finit à l'angle initial plus ce reste, le suivant en part (`interpolation-actions.ts`,
    entrée `tangentJoin` de `SEGMENT_VALUES`, capture `resolveCutTangentJoin` pour la timeline et le cadre ;
    fantômes d'extrémité relevés d'autant). Le cap tangent se calcule entre les translations, comme
    CodPlay oriente le tween à `path` (`tangent-reference.ts`), et non plus entre les pivots. Preuve :
    `pose-insertion.spec.ts` (angle conservé à la coupe, continu, rendu par la fusion ; taille fixe et
    variable). Safari (`d2c63bf7`, coupe à 3,2 s) : 82,29° avant et après, aucun déplacement, cadre au même
    angle, Annuler exact ; raccord continu au KF de 2,5 s.

## Décisions sur le geste et la trajectoire

- **P1 — Geste d'édition et lecture.** Base de l'Editor (utilisateur, 4 déc.) : pendant un geste
  d'édition, la scène n'est pas en lecture (les manipulations de la tête de lecture sont, elles, de la
  lecture) ; aucun mouvement n'a lieu pendant cet instant. Un geste, en particulier du cadre de sélection,
  modifie un item de la scène, qui est ensuite reconstruite. L'unique curseur protège en pratique, mais c'est
  fragile : l'exclusion est un état de la machine, d'où découle le rendu. CodPlay, lecteur de scène, ne
  reçoit aucune capacité d'édition.
  - Constat : le contrôleur (`idle`, `creating`, `playing`, `switchingScene`) ne connaît pas le geste du
    cadre de sélection, tenu seulement par la machine de session du pont décor (`gesture` :
    `idle`/`active`/`cancelled`). Il accepte donc `SEEK` (racine de `controller-machine.ts`), et le pont
    efface la preview sur seek au lieu que le seek soit impossible.
  - Constat (sonde, player réel) : sans neutralisation, un patch `x`/`y` est sans effet dès le départ d'un
    `move` de lecture (progress 0) et pendant celui-ci. Une courbe part au temps de son KF source
    (`resolveSegmentTiming`) : éditer ce KF tête posée dessus tombe dans le cas.
  - **Proposition** :
    - état `editing` du contrôleur, frère de `idle`, `creating` et `playing`, entré au début du geste et
      quitté au commit ou à l'annulation ; `SEEK` et Play n'y ont pas de transition (le `SEEK` racine passe
      dans les états où il est permis) ; la machine de session garde les données du geste, le contrôleur
      la phase — un seul propriétaire par information ;
    - entrée dans `editing` : neutralisation de la lecture de l'item édité au temps présenté `t`, par le pont
      joueur : si un `move` de lecture de l'item est actif à `t`, une variante de la scène est construite une
      fois, où l'item est immobile à `t` (segments couvrant `t` retirés, pose à `t` dans son état ; au milieu
      d'un segment, la pose de `resolveWaypointSplit`). La preview passe alors par l'état, comme au repos ;
    - sortie : commit puis reconstruction normale ; annulation : reconstruction d'origine.
    - Coût : une reconstruction à l'entrée, si un `move` est actif ; à mesurer. Masquage proposé :
      la variante ne dépend que du document, de l'item et de `t`, connus dès que l'item est sélectionné
      tête arrêtée ; elle est préparée hors écran (racine en attente, comme le rebuild actuel, seek à `t`
      compris), puis publiée à l'entrée dans `editing` sans changement visible (même pose). Préparation
      abandonnée sur seek, Play, changement de sélection ou de document. État de la machine, pas de promesse
      entre ponts.
  - Écart CodPlay à signaler : la [façade](../../codplay/specs/facade-v2-spec.md) promet des patches
    « visibles lorsque ce temps est présenté » ; pendant un `move`, ils ne le sont pas. Reporté avec
    l'intervention CodPlay.

- **P2 — Ancre de la trajectoire.** Deux modèles coexistent. CodPlay (`move` et `move` géométrique) place le
  **centre visuel** de l'item sur le chemin ; le pivot ne règle que la rotation
  ([move](../../codplay/specs/move-v2-spec.md#composition-avec-les-couches), `geometric-move.ts`). Editor
  ancre le chemin sur le **point `transform-origin`** transformé
  ([orientation tangente](../specs/path-tangent-orientation-spec.md), `motion-editor/geometry.ts`,
  `pathAnchor`) et décale le cadre motion pour y amener le centre CodPlay (`centersMotionOnAxis`,
  `item-style-projection.ts`), compensation qui disparaît avec la chaîne. Identiques pour un pivot centré ;
  différents pour un pivot excentré. **Révisé** (utilisateur, 5 déc.) : l'ancre n'est pas un
  automatisme comme dans `move`, c'est la position de `transform-origin`. Le tween à `path` y répond : le
  point `transform-origin` reste fixe sous rotation, échelle et inclinaison CSS, il est donc à
  `(x, y) + pivot · (w, h)` et suit le chemin. Le centre visuel s'obtient avec `transform-origin: 50% 50%`.
  T1 (centre visuel) est à inverser : retour à l'ancre au pivot.
- **P3 — Un seul calcul de pose sur chemin.** Les primitives de chemin sont déjà communes (ACE
  `prepareSvgPath` en `arc-length`, précision 2, et `resolvePathFrame`). Le placement autour d'elles est
  écrit deux fois : `geometric-move.ts` (centre, pivot, cap + `rotateOffset`, coin ; privé au runtime
  CodPlay) et `motion-editor/geometry.ts`. Pendant un geste, Editor calcule la pose candidate (tangente du
  chemin modifié) que CodPlay ne présente pas encore. Proposition : exposer ce calcul pur dans ACE, employé
  par `geometric-move.ts` et par Editor ; déplacement de code existant, sans changement de comportement ;
  modification du core soumise à autorisation. **Fait** (CodPlay, `resolvePathPose`) ; Editor coupe une
  courbe là où `presentation.get()` présente l'item (`keyframe-insertion/pose-insertion.ts`), sans
  calcul propre.

## Ponts temporaires

- **T1 — Ancre au centre visuel** : inversé (5 déc.), l'ancre est le point `transform-origin` (P2 révisé).
- T2 (pose sur chemin calculée par l'Editor pour couper une courbe) est retiré ; la coupe lira l'état
  logique quand D4 passera au tween à `path`.

## Ordre entre plans

0. Retrait de `tests/item-presentation/item-preview.spec.ts` (test d'une fonction absente).
1. Machines, sans changement de comportement : état `editing` du contrôleur (fait, 4 déc. : seek, Play,
   pause, rewind, changement de scène, création et historique sans transition ; signaux de la session
   relayés par la façade ; tests de machine), puis tranches 4b (M5) et 4c (M6) de la
   [revue](./2026-11-24-revue-interface-items-plan.md). Avec 4c (pont de la timeline), le glisser d'un KF
   entre aussi dans `editing` : tout geste d'édition, pas seulement ceux du cadre. Fait le 4 déc., sauf
   Safari et l'instrumentation de E15 ; M6b reporté à l'étape 3.
2. Actions 1 à 7 de ce plan, sans D4, avec T1 et T2. La neutralisation de P1 (scène de geste, préparée à
   l'avance) entre ici, sur la machine M5 : tant que la chaîne existe, sa preview par inverse défait déjà la
   pose de `move` ; la neutralisation n'est nécessaire qu'à son retrait.
3. Refonte unique du Builder : [modèle de segments](./2026-12-02-modele-de-segments-plan.md) étape 1 et
   tranche 5 de la revue. Faite le 4 déc., sauf Safari ; M6b reporté (voir le plan du modèle de segments).
4. Modèle de segments étapes 2 à 4, puis [boucle de tween](./2026-12-02-boucle-de-tween-plan.md).
5. Intervention CodPlay : P3, P2, écart de la façade, puis D4 ; retrait de T1 et T2. Fait (4 déc.).

## Cadre de sélection d'un item zoomé (4 déc.)

Règle (utilisateur) : le CS n'est jamais mis à l'échelle ; il prend les dimensions apparentes de
l'item. Fait dans `authoring/selection-frame/src/v2.ts` (`renderValue`) : la boîte du cadre porte les
échelles (largeur × échelle), sa transformation garde rotation, cisaillement et retournements ; la
valeur et les gestes restent en boîte locale. Tests : `selection-frame/tests/v2.spec.ts` (nouveau cas),
`tests/decor-editor-bridge-integration-v2.spec.ts` (attente alignée). Safari : « pulse » de la démo
Anime.js à 0,8 s (échelle 1,4), cadre de 30,1 px confondu avec l'item, poignées à 10 px. Après la revue
manuelle : `selection-frame-v2-spec.md` (Géométrie affine) et `item-presentation-spec.md` (« le contour
utilise la matrice affine complète ») à mettre à jour.

## Actions

0. **Machine** (`src/app/controller/controller-machine.ts`, `decor-edit-session-machine.ts`,
   `facades/editor-actions-facade.ts`) : état `editing` selon P1, sans `SEEK` ni Play (fait). Neutralisation
   à l'entrée de `editing`, par le pont joueur (machine M5), avec l'action 2.
1. **Configuration et builder** (`src/app/config/`, `src/builder-v2/build-scene.ts`, `decor-resolution.ts`) :
   classe `editor-item` et sa règle (D2) ; géométrie boîte bordée en cqw (D1) ; pivot (`rotationOrigin`)
   déclaré sur la racine native.
2. **Composant item** (`src/item-presentation/`) : le perso est le composant natif ; l'adaptation Editor se
   limite à l'état (classe de placement, `data-item-id`). Retrait de `item-component.ts` (cadre, règle,
   ancres), `item-style-projection.ts` (séparation cadre/visuel/motion, insets), `item-preview.ts`,
   `item-motion-reference.ts` (l'orientation vient de `orientToPath`). `engine-options.ts` garde la
   surcharge si l'adaptation d'état la demande, sinon les composants natifs sont utilisés tels quels.
3. **Bordure** (`src/motion-editor/border-insets.ts`, `content-box.ts`) : branche px et
   `contentBoxLayoutDisplacement` retirées de la présentation (D1, D3).
4. **Cadre de sélection et overlays** (`src/app/bridges/decor-editor-bridge.ts`, `src/motion-editor/`) :
   pose lue dans l'état logique et dans `presentation.get()` ; retrait de `presentedItemPose`,
   `readItemTransformProjection`, de la conversion contenu → cadre ; preview selon P1 (scène de geste :
   variante produite par le builder, item immobile à `t`).
5. **Mesure des défauts de style** (`src/app/bridges/scene-player-bridge.ts`) : sur la racine native.
6. **Scènes de test** : adaptées par l'API Editor (géométrie boîte bordée, D1).
7. **Specs** après validation : [présentation des items](../specs/item-presentation-spec.md),
   [orientation tangente](../specs/path-tangent-orientation-spec.md),
   [interpolation des styles](../specs/decor-style-interpolation-spec.md). Retrait des trois notes liées.

## Exécution de l'étape 2

- **2.1 — fait (4 déc.)** : classe `editor-item` sur tous les items, capsules comprises, règle unique dans la
  feuille de scène (`src/app/config/item-box.ts`) ; `box-sizing` en ligne des capsules pleines retiré.
- **2.2 — bascule faite (4 déc.), suites vertes, Safari à faire.**
  - Perso = racine native : composants natifs tels quels (`engine-options.ts` vide), `item-component.ts`,
    `item-style-projection.ts`, `item-preview.ts`, `item-motion-reference.ts` et `border-insets.ts` retirés ;
    classes de placement, `data-item-id` et `data-editor-visual-for` posés par le builder sur la racine ;
    capture du décor sans classes de placement (`isPlacementClass`, préfixes `editor-` et `ac-`).
  - Boîte bordée : insets nuls partout (pose libre en sortie de capsule, insertion de KF, tangente, cadre).
  - Tangente : l'état garde l'angle auteur ; `move` (`orientToPath`, `rotateOffset`) oriente seul — sa
    pose est active dès le départ d'un segment et reste écrite après un segment orienté, et sa capture
    lit l'état. Les références d'angle ne sont plus émises.
  - Cadre de sélection : pose publiée sans composition DOM ; pivot lu dans l'état logique
    (`transform-origin`), régression trouvée et corrigée par la bascule ; T1 posé (`geometry.ts`).
  - Preview par l'état ; neutralisation P1 : `AUTHOR_GESTURE_START` porte la pose tenue (cadre affiché,
    repère du parent) quand `move` place l'item ; M5 publie une variante (`buildSceneDocV2(…, hold)` : pose
    tenue dans l'état, segments de pose non construits) puis la scène normale à la fin du geste.
  - Nettoyage fait : plus d'insets ni de `content-box.ts` (géométrie, overlay, projection du cadre, pont
    décor) ; `data-editor-visual-for` retiré (doublon de `data-item-id` depuis l'élément unique).
  - **Reste** : préparation de la variante à l'avance (masquage du délai, à mesurer d'abord) ; specs après
    Safari ; mesure du style par `getComputedStyle` à examiner (règle : aucun contournement des
    surfaces publiques). `dataset` : reste `data-item-id` (accepté) ; la sortie de capsule
    (`capture-free-poses.ts`) mesure ses cibles par `presentation.get({ itemIds })` (D-D CodPlay).
  - **Constats** : CodPlay projette les longueurs logiques en px au rendu et reprojette au resize
    (`unit-values-v2-spec`) : le critère « aucun px inline au repos » devient « aucune valeur figée ». La
    `className` de l'état remplace la classe intrinsèque du composant natif (`codplay-image-root`) ; rien
    n'en dépend (intervention CodPlay reportée). jsdom ne calcule pas les transformations : la courbe
    présentée, la rotation rendue pendant la preview et la variante tenue se vérifient dans le navigateur.
  - **Safari (4 déc.), comparé à `56f41aad` (avant la bascule, données copiées)** — scène « Vérif réparation
    (temp) », gestes annulés par Échap (révision inchangée) :
    - conformes dans les deux : un élément par item, `border-box`, aucune formule ; items en zone
      (718 × 390, bordure comprise) ; courbes suivies, échelle 1 (E16 tenu) ; Play jusqu'à 5,0 s sans erreur ;
    - **corrigés (bascule)** : pause en tangente (segment sans chemin ni translation : plus de `move`, la
      pose orientée entrante reste affichée — Safari : 176,1° constant de 1,75 à 4,4 s, comme avant) ;
      premier aperçu perdu à la publication de la variante (dernier aperçu accepté gardé par la session,
      redonné à l'instance publiée sous geste — Safari : item et cadre confondus dès le premier mouvement).
      Le décalage de 26,9 px relevé avant venait de la pose de départ, pas de la variante : capture du premier
      chargement (ci-dessous). Délai de la variante < 113 ms : pas de préparation à l'avance ;
    - **antérieurs à la bascule** : poses de `move` mesurées, non justes après un changement de taille de la
      scène (sauts de 12 à 32 cqw aux frontières de segment ; saut du premier chargement, la mise en page
      bougeant après la capture). Les données Editor sont en cqw, donc stables : le défaut vient d'un `move`
      mesuré là où le cqw suffit — correctif : D4 (`move` géométrique), suspendu à P3 ;
    - **corrigé (antérieur)** : cassure de tangente au KF qui suit une pause — le raccord prend pour segment
      entrant le dernier qui se déplace (pauses transparentes) ; raccord progressif par l'angle le plus court
      (utilisateur, 4 déc.). Safari : 176,1° → 19,7° continûment sur le segment suivant, échelle 1 ;
    - effet de T1 : trajectoire d'un item à pivot excentré décalée (centre au lieu du pivot) ;
    - commit, persistance et Undo vérifiés (au repos : KF inséré au déplacement exact ; en segment : variante
      tenue, waypoint et coupe de la courbe, aucun saut après reconstruction ; Undo rétablit le document) ;
    - action 6 non faite (choix du 4 déc.) : scènes de test non adaptées à la boîte bordée ; neuf décors bordés
      (0,6 à 2,75 cqw) gardent leur taille, leur contenu rétrécit de deux fois la bordure ; documents valides.

## Invariants

- Données auteur, palette et sauvegarde en cqw.
- Le cadre de sélection ne lit jamais le DOM d'un item (canaux logiques et poses publiées seulement).
- Classes de placement (capsule, ordre) sur l'élément de l'item ; capsules sur leur composant `list`.
- Un item `width`/`height: 100%` remplit l'aire de sa zone par sa racine native.

## Acceptation

- Tests : chaque item de la scène construite est un seul élément ; aucun `<style>` par item ; aucune valeur
  CSS en `calc`/`max`/`round` ni variable ; aucun `!important` ; aucune valeur figée (CodPlay reprojette
  ses px au resize) ; racine native pendant
  un segment (matrice de l'écrivain, pivot auteur, centre = pose publiée) ; preview au repos, pendant un
  segment, après un segment orienté et non orienté.
- Les tests de l'ancienne chaîne (`item-preview.spec.ts`, ancre de `item-component.spec.ts`, rotation
  tangente de `decor-editor-bridge-integration-v2.spec.ts`) sont réécrits sur la racine native.
- Seek : remesure avec le script de scrub (référence : 120 à 150 ms par seek sans sélection, 9 items).
- Suites Editor et CodPlay, `tsc`, build ; aucun diagnostic `RUNTIME_*` des couches.
- Safari : déplacement droit et courbe, Play/Seek/reprise en segment, `orientToPath`, pivot excentré
  pendant un segment, preview (repos, segment, corps du cadre de sélection), bordure sur une horloge
  distincte, item en zone 100 %, capsules, resize, persistance ; revue manuelle.
