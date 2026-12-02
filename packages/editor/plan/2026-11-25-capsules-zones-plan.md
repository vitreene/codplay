# Capsules et zones — plan

Statut : **En cours**. Regroupe tout ce qui concerne une capsule et ses zones (la
capsule est l’expression de ses zones) : décisions reprises du
[mémo Editor](./decisions-a-prendre.md) (§1 et §4) et du
[plan de revue](./2026-11-24-revue-interface-items-plan.md) (D-E2), actions capsule du
[plan des bornes](./2026-11-25-bornes-intro-outro-plan.md) (ex-action 3b), et la
recette complète capsule + zones. Contrats vérifiés : [intégration V2](../specs/editor-v2-integration-spec.md),
[blocs](../specs/block-creation-spec.md), [distribution des capsules](../../authoring/capsule-automation/specs/capsule-distribution-spec.md),
[Capsule Automation](../../authoring/capsule-automation/specs/capsule-automation-spec.md).

**Retour de l’utilisateur (1er déc.) :** « en l’état, tout se passe bien ». Des tests
répétés, dans des situations différentes, restent nécessaires au fil des travaux. Ce
retour est général : il ne remplace pas la vérification des points « Safari à faire »,
ni la recette de l’action 1.

## Actions (dans l’ordre)

1. **Recette complète capsule + zones.** À concevoir avec l’utilisateur : la liste des
   parcours et leurs critères. Elle clôt les acceptations « En cours » ci-dessous
   (CapsuleDef, création de capsule, tracé de bloc, outils Zone/Bloc, drop sur zone,
   décalage relatif, borne de capsule) : création et configuration (type, grille,
   gouttières, zones), dépôt d’un item, réassignation de zone au KF exact et entre
   deux KF, décalage, capsules imbriquées, distribution et bornes (fenêtre B-11,
   fusion B-7, bornes liées), Play/Seek, Undo/Redo, rechargement SQLite. Safari MCP
   sur une copie de scène, puis revue manuelle.
2. **Entrée dans une capsule et sortie (B-8, B-9 du plan des bornes).** Commande
   `attachItem` (et création dans une capsule) : bornes verrouillées converties en
   bornes liées ; placement spatial dans la zone par défaut ; sortie vers un
   placement libre : bornes liées figées puis verrouillées. KF intermédiaires recalés
   à proportion de la nouvelle fenêtre, sauf ceux rattachés à un marqueur. Builder :
   un KF hors de la fenêtre de son item est ignoré (indisponible) ; timeline :
   signalé (`seq-kf--out-of-bounds`). Tout lecteur prend l’instant d’une borne dans
   la résolution (B-15).
   - **B-8 — fait (30 nov.), revue manuelle à faire.** Au changement de parent
     seulement (un réordonnancement ne change rien), `enterParent`
     (`commands/capsule-entry/capsule-entry.ts`, appelé par `attachItem`) : entrée dans
     une capsule → intro et outro liées (décors gardés) ; sortie vers la racine →
     bornes liées figées à l’instant résolu avant le dépôt, puis verrouillées. Les
     cases de l’ancien parent sont retirées. Dans une capsule qui place ses enfants :
     tout le Décalage est retiré de tous les décors, rotation, échelle et pivot compris
     (utilisateur, 1er déc. : une sortie écrit aussi ceux de la capsule, un retour les
     ajouterait de nouveau) ; aucune case n’est enregistrée (point « Cases et
     bordures ») ; le décor initial reçoit les dimensions qui la remplissent. Une liste garde la position directe. Réécriture
     des décors en copy-on-write partagée avec la libération des zones
     (`item-decor/rewrite-item-decors.ts`) ; désignation des KF de bornes partagée avec
     la résolution (`boundKeyframesOf`, `scene-bounds.ts`). Corrigé au passage : la
     validation du Builder refusait l’instant négatif d’une borne liée fusionnée au
     début d’une capsule née à 0 s (fenêtre dans le pré-roll) ; elle ne contrôle plus
     que les instants saisis (B-15). Preuves : `commands/capsule-entry.spec.ts`
     (bornes, cases par rang, Builder, SQLite, réordonnancement, sortie, liste) ;
     Safari (copie de test) : bloc racine déposé sur la ligne d’une grille 2 × 3 →
     case 1:2 (rang 2), intro liée, rendu dans la case.
   - **B-9 — fait (30 nov.), revue manuelle à faire.** Après chaque commande, la
     façade suit les bornes résolues (`followResolvedBounds`, `scene-bounds.ts`) :
     projection des bornes liées, puis, pour chaque item dont la résolution a déplacé
     une borne non verrouillée (entrée dans une capsule, redistribution), les autres
     KF gardent leur position relative dans la fenêtre ; un KF lié à un marqueur
     (`markerId`, seul lien durable, B-10) garde son instant. Un déplacement par
     l’auteur d’une borne verrouillée ne recale rien. Un KF hors de la fenêtre résolue
     de son item est indisponible (`isKeyframeAvailable`) : gardé dans le document,
     retiré de la scène compilée (`withAvailableKeyframes`, Builder), signalé dans la
     timeline (`seq-kf--out-of-bounds`), de nouveau disponible quand la fenêtre le
     couvre. Preuves : `scene-bounds/window-keyframes.spec.ts` (entrée, marqueur
     gardé puis indisponible puis rendu disponible, redistribution, borne verrouillée
     déplacée) ; Safari (copie de test) : « Tangente » (0 / 1,9 / 5 s) déposée dans
     une grille de fenêtre [−0,3 ; 5,3 s] → KF intermédiaire à 1 828 ms, case 1:3.
   - **`move` à l’instant 0 du runtime — corrigé dans CodPlay, revue manuelle à faire.** Un
     enfant de capsule né avec elle à 0 s est fusionné dans le pré-roll : son premier
     `move` part à l’instant 0, et la création de l’instance échouait. Correction et
     liste de validation : [plan motion CodPlay](../../codplay/plan/motion-live-discovery-invalidation-plan.md).
     Preuve Editor : `capsule-editor/child-born-with-capsule.spec.ts` (dépôt par
     `attachItem`, Builder, instance réelle ; autre case, ou même case avec
     trajectoire ; instant 0, lecture, retour par `seek(0)`) ; échoue avec l’erreur
     d’origine sur les sources CodPlay antérieures. Safari, sans écriture (« Test
     swatch couleur (copie) », « Tangente » en case 1:3 avec trajectoires) : la scène
     se lance et montre l’instant 0 avant Play ; après Seek (0,05 à 1,9 s), Play puis
     Stop, le retour à 0 redonne les mêmes poses pour tous les items ; console sans
     avertissement ni erreur. Même parcours conforme avec un changement de case
     (1:3 → 2:1 sur l’arc, copie supprimée). Reste : revue manuelle.
   - **Trajectoire hors `move`** : la propriété existe dans CodPlay, mais Editor ne
     s’en sert pas ; ses trajectoires restent portées par `move` (utilisateur,
     30 nov. ; [plan CodPlay](../../codplay/plan/evolutions/transform-path-tween-plan.md)).
   - **Trajectoires au dépôt — fait, revue manuelle à faire** (utilisateur, 1er déc.).
     Un dépôt dans une capsule qui place ses enfants retire les trajectoires (`path`
     de tous les décors, copy-on-write) et la rotation sur la tangente
     (`rotationMode`) ; le Décalage aussi (B-8, 1er déc.). Liste, réordonnancement et
     sortie vers la racine : inchangés. Un item déposé avant cette règle garde ses
     trajectoires et son saut d’angle au KF (« Tangente » de la copie de test, 45,4°
     puis 96,8°) ; aucune migration : le sortir puis le redéposer applique la règle.
     Preuves : `commands/capsule-entry.spec.ts` ; Safari (copie supprimée) : dépôt sur
     la ligne de la grille → case 1:3, angle constant de 45,4° (avant le retrait du Décalage) ; Seek, Play, Stop,
     Annuler, Rétablir et rechargement conformes. Le centre glisse si les décors ont
     des pivots de Décalage différents. À porter dans les specs après revue.
   - **Intro et outro, seuls repères de l’auteur — corrigé, revue manuelle à faire**
     (utilisateur, 1er déc. ; remplace B-11 pour la distribution). Intro et outro sont
     les bornes de visibilité ; les transitions s’ajoutent avant et après, au rendu
     seulement. `CapsuleBounds` distribue l’intervalle intro–outro de la capsule
     (racine : 0 à la fin de scène) et rend la présence à part (`presence`), lue par
     le seul Builder ; une borne fusionnée apparaît ou part avec sa capsule. Le
     pré-roll couvre aussi les entrées héritées. Le Builder et le chargement
     recalculent les instants liés enregistrés ; le Builder refuse de nouveau tout
     instant négatif. Contournement de la sortie retiré.
     Preuves : `capsule-bounds.spec.ts` (Capsule Automation),
     `scene-bounds/author-bounds.spec.ts` (partage, KF à 100 ms, aller-retour, anciens
     instants), `capsule-editor/child-born-with-capsule.spec.ts` (instance et lecture
     réelles ; les variantes sans pré-roll échouent sur CodPlay d’avant) ; Safari
     (copies supprimées) : anciens −300 et 5 300 ms affichés à 0 et 5 000 ms, Play ;
     distribution séquentielle à 2 500 ms. Les KF déjà recalés, et les bornes déjà
     verrouillées à un mauvais instant (« Tangente » à 5 300 ms), restent à corriger à
     la main. Specs après revue : distribution (§1, 2, 5 à 8), intégration V2.
   - **Options de temps d’une capsule dans le Décor — fait, Safari et revue à faire** (utilisateur,
     1er déc.). L’onglet Capsule présente les options de Capsule Automation, selon le
     type. Répartition : l’un après l’autre (`sequential`) ou décalé (`stagger`,
     décalages d’entrée et de sortie) ; `carousel` (une case) : l’un après l’autre
     seulement. L’un après l’autre : durée de chaque élément automatique (parts
     égales) ou fixe. La durée fixe reprend le mode `fixed` d’avant le 8 juillet
     (2 000 ms par défaut, bornée à la capsule), dans `CapsuleDistribution`, seul
     calcul. Transitions par défaut des éléments : entrée pour tous ; sortie seulement
     pour les types qui en génèrent une (pas rangée, colonne, liste). Non présentés :
     `order` (réglage de scène) et `behavior` (lu par aucun calcul). Une nouvelle
     capsule partage son temps en parts égales, défaut d’origine de tous les types ;
     les capsules existantes sont inchangées ; une borne verrouillée reste prioritaire.
     Acceptation : calcul dans les deux ordres, règles par type, commande, SQLite,
     onglet, Builder ; puis Safari et revue manuelle. Specs après revue.
     Règles lues dans Capsule Automation (`capsule-editor/capsule-timing-rules.ts`),
     libellés (`capsule-timing-labels.ts`), affichage (`timing-section.ts`). Preuves :
     `capsule-distribution.spec.ts`, `capsule-preset.spec.ts` (Capsule Automation),
     `capsule-editor/capsule-timing-editor.spec.ts`,
     `capsule-editor/capsule-timing-persistence.spec.ts`,
     `commands/base-commands.spec.ts`, `block-creation-v2.spec.ts`.
   - **Ligne d’un item contrôlé par sa capsule — fait, Safari et revue à faire**
     (utilisateur, 1er déc.). Dans la timeline, la ligne entre les KF d’un enfant de
     capsule dont ni l’intro ni l’outro n’est verrouillée (`isTimedByCapsule`,
     `scene-bounds.ts`) prend le vert de la capsule ; avec deux pistes, la ligne de
     pose seulement. Une borne verrouillée suffit à rendre la couleur normale. La
     racine implicite ne compte pas. Un enfant sans KF n’a pas de ligne, donc pas de
     signal. Preuve : `sequence-editor/capsule-timed-line.spec.ts`.
   - **Cases et bordures — fait, Safari et revue à faire** (utilisateur, 1er déc.).
     (1) Un item qui remplit sa case ou sa zone y tient avec sa bordure et son
     padding, axe par axe (`projectItemStyle`) ; la sortie vers la racine utilise la
     même règle (`poseFrameToContentBoxFrame`). Une capsule, tant qu’elle n’a pas le
     cadre commun, le fait seulement quand elle remplit les deux axes
     (`buildCapsuleElement`, temp). (2) La case automatique vient de l’ordre des enfants
     et n’est jamais enregistrée (remplace la case « écrite et acquise » du 30 nov.) :
     entrée, sortie, suppression et réordonnancement la recalculent (règle de Capsule
     Automation ; `automaticCell` côté éditeur). Seule une case choisie par l’auteur
     est enregistrée ; le placement automatique ne l’évite pas. Onglet Capsule,
     « Replacer automatiquement » (`placeChildrenAutomatically`) : retire ces cases,
     celles que l’ancienne règle avait figées comprises ; les zones sont gardées.
     Dans une `card`, un enfant sans zone garde la zone fantôme. (3) Les items d’une même case ou zone se superposent au lieu de se
     suivre (`PLACEMENT_TARGET_STYLE_SHEET`) ; c’est ce flux qui montrait le second
     sous sa case. Les cases déjà enregistrées ne changent pas. Preuves :
     `commands/capsule-entry.spec.ts`, `capsule-editor/capsule-grid-placement.spec.ts`,
     `item-presentation/item-component.spec.ts`, `app/capsule-exit-capture.spec.ts`.
     Safari à refaire aussi pour la sortie d’un item à bordure, mesurée avant ce
     changement.
   - **Gouttières — fait, Safari et revue à faire** (utilisateur, 1er déc.). Lu dans
     Safari : l’unité `cqw` est bien appliquée (2 → 16 px, 0,2 → 1,6 px pour une scène
     de 802 px) ; le pas de 0,1 et des grilles dessinées sans gouttières cachaient
     l’effet. (1) Pas de 1 (`CAPSULE_GUTTER_STEP`) ; une décimale peut encore être
     saisie. (2) La grille sur la capsule sélectionnée (onglet Capsule, mode Zone,
     zones affichées) et l’aperçu de l’onglet Capsule montrent les gouttières à
     l’échelle, par le même dessin (`gridBackgroundImage`, `selection-frame`) ;
     l’aperçu prend les proportions de la capsule affichée (`capsuleGridPreview`).
     (3) L’éditeur convertit une gouttière d’après la largeur de la scène, seul
     conteneur `cqw`, et non de la capsule : la case visée au dépôt pouvait être
     fausse. (4) Deux capsules de même type et de même taille partageaient une classe
     de grille, donc la gouttière de la dernière ; la classe nomme maintenant la
     gouttière (`gutterClassSuffix`). Preuves : `capsule-editor/capsule-gutters.spec.ts`,
     `grid-geometry.spec.ts` (`selection-frame`).
   - **Signalé, reporté par l’utilisateur (1er déc.) : CS absent.** Un item à la racine
     sans x, y, largeur et hauteur numériques (« Tangente », révision 25 de « Test
     swatch couleur (copie) ») n’a pas de CS. Lecture du code : `readLogicalFrame` rend
     `null` et le repli ne vaut que pour un item placé par sa capsule. Non reproduit
     dans Safari ; garder cette révision pour le reproduire.
   - **Sortie vers la racine — géométrie faite, revue manuelle à faire** (utilisateur,
     30 nov., rappelée le 1er déc.). L’item garde son aspect visuel : x, y, largeur,
     hauteur, rotation et échelle affichées, celles de la capsule comprises. Le pont de
     la timeline complète `attachItem` (`freePoses`) avec un cadre en cqw par pose,
     depuis l’emprise capturée de sa case ou zone et son Décalage
     (`bridges/capsule-exit/capture-free-poses.ts`) ; la commande l’écrit en
     copy-on-write (`capsule-entry/free-poses.ts`), dans la même transaction. Dans une
     case, l’item tient avec sa bordure (voir « Cases et bordures ») ; à la racine, le
     cadre est celui du contenu.
     Preuves : `app/capsule-exit-capture.spec.ts`, `commands/capsule-entry.spec.ts` ;
     Safari (copies supprimées), coins de l’item visible avant et après : une case,
     moins de 0,9 px ; capsule à −20° et 80 %, bordure, pivot décentré, moins de
     0,8 px. Annuler, Rétablir et Play (copie à deux cases), rechargement (copie à
     bordure).
     Limites : l’écart de 16 à 26 px pendant un déplacement entre deux cases, mesuré avant la
     correction des bornes, reste à remesurer ; capsule en mouvement capturée à l’instant
     courant ; zones, item placé par rang, taille propre autre que 100 % et item en
     rotation sur la tangente non vérifiés dans Safari. Un item déjà sorti n’est pas
     corrigé : le redéposer puis le ressortir.
   - **Place d’un nouvel item selon la sélection — fait, Safari et revue à faire**
     (utilisateur, 1er déc.). Règle unique (`creationPlace`) pour un bloc, un texte ou
     une capsule, tracé ou créé directement par `EditorActionsFacade` :
     une capsule seule sélectionnée, vide ou non, reçoit l’item au-dessus de ses
     enfants (remplace « au-dessus de la capsule ») ; un autre item seul sélectionné :
     juste au-dessus de lui, dans le même parent ; sinon, au-dessus de tout, à la
     racine. Le nouvel item est sélectionné : le suivant se place au-dessus de lui ou,
     si c’est une capsule, dedans. `attachItem`, dans la même transaction, lui donne
     dans une capsule le temps et la place d’un item déposé. Sur la grille racine
     fine, aucune zone racine n’est créée ni demandée pour un item créé dans une
     capsule. Preuves : `app/editor-actions-creation.spec.ts`,
     `block-creation-v2.spec.ts`, et, jusqu’à Play depuis une capsule vide,
     `capsule-editor/child-born-with-capsule.spec.ts`. Remarques de retour B-8/B-9 :
     [note des bornes](./notes/2026-11-25-bornes-intro-outro-note.md#7-retour-dimplémentation-de-b-8-et-b-9-30-nov), §7.
3. **Bornes parentes de la timeline.** `findParentClipBounds` et
   `getParentClipMarkers` (`sequence-editor/utils.ts`) lisent les KF de la capsule
   parente, pas sa fenêtre résolue (B-11) ; une capsule sans KF borne ses enfants à
   `[0, durée]`. Les brancher sur `resolveSceneBounds` (bridage du glisser,
   matérialisation, diamant « hors bornes »).
4. **D-E2 — placement dans la grille de la capsule** (repris du plan de revue ;
   précisé par l’utilisateur le 29 nov.). Statut : **En cours** — exécution acceptée
   (29 nov.) et faite, vérifiée par tests et dans Safari ; reste la revue manuelle
   et les points ouverts ci-dessous.

   **Décision (utilisateur).** Hors placement libre (les deux modes de la racine,
   B-8), un item contenu est toujours placé par la capsule. Sa grille définit des
   zones implicites : chaque cellule, y compris celles d’une rangée ou d’une colonne
   (une capsule liste n’en définit pas).
   Les zones déclarées sont des zones explicites. Le Décalage (translate, rotate,
   scale, pivot) s’applique ensuite à la zone ; ce n’est pas une position directe.
   L’outil principal du CS est le repositionnement de l’item dans la grille. Toute
   capsule a sa définition dès sa création ; c’est elle qui s’applique à l’item, pas
   le mode d’édition (utilisateur, 30 nov.) : hors du mode Zone, qui édite les zones,
   un item placé par sa capsule reçoit le repositionnement et le Décalage, mode Bloc
   ou non (`editsItems`, `controller/authoring-mode.ts`).
   Acquis repris : `zoneId` est une référence d’usage, libérée au changement de
   parent (fait) ; un item sans référence suit le placement automatique (rang) ;
   `card` garde sa zone fantôme ; le repli de `setCapsuleDef` cesse d’écrire des
   `zoneId`.

   **Exécution** (faite sauf mention contraire).
   - **Modèle.** `Decor.cell?: { row, col } | null` désigne une zone implicite (base
     1, dans la grille effective de la capsule) ; elle exclut `zoneId` (poser l’une
     écrit l’autre à `null`). Les deux se replient sur les KF de pose comme `zoneId`
     aujourd’hui. Aucune référence : placement automatique. JSON du décor : pas de
     migration ; le contrôle d’intégrité de la persistance borne `cell` à la grille.
     Écarté : coder la cellule dans `zoneId` (ids magiques, contrôle d’intégrité
     des zones) ; matérialiser une `Zone` par cellule (contredit « implicite »).
   - **Résolution unique** du placement d’un item à un KF de pose : zone explicite,
     zone implicite ou automatique. Builder et pont Décor l’appellent ; elle remplace
     `resolveZoneIdAtPoseKeyframe` et `itemUsesZonePlacement` (un enfant de capsule
     est toujours « placé par la capsule »).
   - **Rangée et colonne : nombre de cases fixé par l’auteur** (utilisateur, 29 nov. :
     plusieurs items peuvent occuper une même zone ; calage automatique par cycle,
     retour à la première case après la dernière ; repositionnement manuel).
     Capsule Automation donne aux types `rangee` et `liste` une case par enfant
     visible : il remplace les lignes et colonnes reçues
     (`build-grid.ts`, `GRID_MODE.derived` et `list`), donc le cycle n’a jamais lieu.
     Son type `grille` prend les valeurs reçues et cycle déjà ; les transitions par
     défaut sont aussi des valeurs reçues ; sa distribution temporelle ne dépend pas
     du type (sauf `carousel`). Retenu (voie A, sans changer Capsule Automation) :
     l’éditeur a ses propres types **rangée** (une ligne) et **colonne** (une colonne),
     transmis à Capsule Automation comme une `grille` 1 × n ou n × 1, avec les
     transitions de la rangée (entrée `fade`, pas de sortie générée). Une seule
     fonction de correspondance, appelée par le Builder et par l’entrée de
     `CapsuleBounds`. La colonne remplace la rangée verticale. Défaut proposé :
     3 cases, réglables dans l’onglet Capsule. Aucune capsule enregistrée n’est de
     type `rangee` ni `liste`.
   - **Liste** (utilisateur, 29 nov.) : « liste » désignera une énumération de
     paragraphes ou une liste à puces ; par cohérence d’interface, la capsule en
     sera aussi le conteneur, sans zone implicite. Le type `liste` de Capsule
     Automation est gardé pour ce futur conteneur ; ses enfants restent hors de ce
     chantier (pas de repositionnement).
   - **Grille effective** (`capsuleGridForScene`) : celle que Capsule Automation
     construit pour le type, partagée par l’overlay, la résolution et le Builder.
   - **Builder.** Une cible structurelle par zone implicite référencée, posée par
     `placement { row, col }` (même circuit que `buildZoneTargetPerso`). Le passage
     d’une zone à l’autre entre deux KF reste le `move` existant.
   - **CS.** Pour tout item contenu : CS de repositionnement sans poignées, et
     Décalage. Au relâchement, la cible est la zone explicite sous le centre du cadre
     (règle actuelle), sinon la cellule sous ce centre. Écriture par
     `commitPlacementAssignment` (ex-`commitZoneAssignment`), patch de placement
     (`zoneId` ou `cell`) ; une position directe (translate et taille) est retirée
     (`clearOffsetPlacementGeometry`), un Décalage existant est gardé. Pendant le
     geste, la grille de la capsule est affichée comme cible. Le chemin « item
     contenu en position directe » (`containedIn`) est gardé : il sert encore aux
     enfants d’une capsule liste. Corrigé au passage : depuis le 18 nov.
     (« fixes trajectoires »), la commande de déplacement du mode Bloc recevait le
     cadre du CS général, nul dans ce mode, et ne s’affichait plus.
   - **Repérage de la cellule** : `getZoneIdsAtPoint` de l’éditeur de zones calcule
     déjà la cellule (`cellAtLocalPoint`). Ajouter `getCellAtPoint` à son API
     (paquet partagé `selection-frame`, ajout seul) plutôt que recalculer les pistes
     dans Editor.
   - **Acceptation.** Tests : correspondance rangée et colonne → `grille` (nombre
     de cases, transitions, cycle au-delà de la dernière case) ;
     résolution (zone, cellule, automatique, repli sur les KF), Builder (cible de
     cellule, `move` cellule ↔ zone ↔ automatique, rangée et colonne), commande (exclusivité `cell`/`zoneId`, géométrie retirée), pont (cible
     sous le centre, CS sans poignées pour un enfant automatique). Safari sur une
     copie : grille, rangée et colonne ; repositionner au KF exact et entre deux KF ;
     Décalage ensuite ; Play/Seek, Undo/Redo, rechargement ; capsule tournée. Puis
     revue manuelle ; recette R5, R6.
   - Non traité ici : les items déjà placés en position directe dans une capsule,
     qui la perdent au premier repositionnement (chaque KF séparément) ; l’entrée
     dans une capsule relève de l’action 2.
   - **Preuves.** Tests : `capsule-editor/capsule-grid-placement.spec.ts`,
     `capsule-editor/cell-persistence.spec.ts`, `commands/base-commands.spec.ts`
     (changement de grille), `decor-editor-bridge-integration-v2.spec.ts` (commande
     de repositionnement en mode Bloc), `selection-frame/tests/zone-editor-v2-cell.spec.ts`.
     Safari (copie supprimée, capsule tournée de −28°) : grille 2 × 3, bloc déposé
     en case 1:1 (une révision, position directe retirée, CS sur l’emprise de la
     case) ; Annuler, Rétablir ; rangée de 4 cases : case 1:3, puis Décalage
     (translate relatif, case gardée) ; rechargement conforme.
   - Sans mode actif : vérifié dans Safari (copie supprimée) — CS de
     repositionnement et Décalage proposés, CS libre masqué, dépôt en case 1:2.
   - Safari (copie supprimée), sans mode : onglet Capsule, Grille → Colonne (grille
     rendue 3 × 1 après « + ») ; repositionnement entre deux KF (2,9 et 3,4 s) → KF
     de pose créé à la tête de lecture, case 3:1, position directe retirée, une
     révision ; Annuler le retire. Le mode Zone fige la sélection d’item par
     conception (`selectItem`).
   - **Décidé (utilisateur, 2 déc.)** : au passage d’une grille à une rangée ou une colonne,
     le nombre de cases reprend les colonnes ou lignes de la grille (2 pour une
     grille 2 × 3), le défaut de 3 ne s’appliquant qu’à une capsule sans grille.
5. **Points issus de l’ancienne spec de distribution** (jamais implémentés ; pas un contrat), tranchés
   le 2 déc. : bridage du glisser de l’outro à `minDurationMs` **abandonné** (déjà rendu par la
   résolution) ; `KEYFRAME.CLEAR_CAPSULE` : effet vérifié le 2 déc. (vide les KF de la capsule et de tous ses descendants, puis les décors orphelins ; commande et machine testées, bouton « Vider la capsule » ; parcours Safari à faire avec la recette) ; snap 2D sensible à la ligne,
   avec les bornes virtuelles : **reporté** après la timeline adaptée aux boucles.
6. **Modèle ZoneDef** (§ ci-dessous) : **après le modèle de segments** (décidé le 2 déc.).

## Recette de l’action 1 — validée (utilisateur, 2 déc.)

Chaque parcours se juge aussi en Seek et en Play, après Undo/Redo et après
rechargement. « — » : parcours pas encore exécuté.

| #   | Geste de l’auteur                                                                                    | Attendu                                                                                                           | État vérifié                                                                                                         |
| --- | ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| R1  | Tracer une capsule, en grille fine puis en placement libre                                           | Capsule sélectionnée, onglet Capsule disponible ; en grille fine, zone racine créée avec elle ; un seul Undo      | —                                                                                                                    |
| R2  | Changer le type, puis lignes, colonnes et gouttières (Grille, Carte)                                 | La scène suit ; zones gardées et bornées à la grille ; enfants répartis un par zone dans l’ordre (repli accepté)   | L’onglet règle le type, la grille et les gouttières                                                                   |
| R3  | Mode Zone : tracer, déplacer, redimensionner, supprimer une zone de la capsule                       | Les zones suivent la grille de la capsule ; une zone utilisée ne se supprime pas                                   | —                                                                                                                    |
| R4  | Déposer un item au centre de la ligne d’une capsule (timeline)                                       | L’item devient enfant, prend le placement automatique, ses bornes deviennent liées ; la sauvegarde réussit          | Sauvegarde et cadre de sélection corrigés ; placement automatique et bornes liées à faire (actions 2 et 4)            |
| R5  | Mode Bloc : déposer un enfant sur une autre zone, sur un KF puis entre deux KF                       | Le KF visé porte la nouvelle zone ; trajectoire en Play et Seek ; un dépôt sans cible n’écrit rien                 | —                                                                                                                    |
| R6  | Décaler un enfant par rapport à sa zone (déplacement, rotation, échelle)                              | La zone reste la référence ; l’affectation ne change pas                                                           | —                                                                                                                    |
| R7  | Placer une capsule dans une capsule, puis refaire R3 à R5                                             | Chaque capsule garde sa grille et ses zones                                                                        | —                                                                                                                    |
| R8  | Déplacer les bornes de la capsule ; glisser ou double-cliquer une borne d’enfant                      | Les enfants suivent la fenêtre de la capsule (B-11, B-7) ; la borne saisie est verrouillée                          | La timeline borne encore les enfants sur les KF de la capsule, pas sur sa fenêtre (action 3)                          |
| R9  | Sortir un item de la capsule vers la racine                                                           | Bornes liées figées puis verrouillées ; l’item ne bouge pas dans le temps                                           | Le déplacement ne change que le parent et l’ordre (action 2)                                                          |

**R10 (ajouté, 2 déc.)** : sélectionner une capsule vide, y créer un item, puis un
second (action 2, place d’un nouvel item selon la sélection).

## Corrections tirées de la recette

- **R4, zones — fait, revue manuelle à faire.** `attachItem` libère les références
  aux zones que le nouveau parent ne possède pas (première partie de D-E2 ;
  copy-on-write si le décor sert ailleurs). Preuve :
  `commands/release-foreign-zones.spec.ts` (commande et sauvegarde SQLite) ; pas
  encore parcouru à l’écran.
- **Cadre d’un item contenu dans une capsule — fait, revue manuelle à faire.** Le
  player ne publie la pose que des items qu’il déplace. Pour un item contenu non
  publié, le pont compose la pose depuis son cadre rendu (`captureHtmlPose`), en
  représentation `source` : le geste écrit des coordonnées relatives au parent.
  Preuves : `app/composed-item-pose.spec.ts` ; Safari sur une copie (déplacement,
  redimensionnement, Undo : cadre et item alignés, valeurs enregistrées exactes ;
  cadre de la capsule inchangé). Après validation, amender la spec de
  présentation et la phrase de la spec d’intégration selon laquelle l’éditeur ne
  lit pas les nœuds du player.
- **Repères et trajectoire d’un item contenu — fait, revue manuelle à faire.**
  La projection place les segments et les repères par rapport au parent
  (`parentOffset`) ; la découpe d’une trajectoire reste écrite en coordonnées
  auteur. Preuves : `app/contained-motion-overlay.spec.ts` ; Safari sur une copie
  (repères aux positions des keyframes, bloc sur le tracé, déplacement entre deux
  keyframes : valeurs enregistrées exactes).
- **Capsule tournée ou mise à l’échelle — fait, revue manuelle à faire.** Le
  cadre, les gestes et la projection de trajectoire passent par la transformation
  affine du parent (`captureParentTransform`, `decor-edit/parent-transform.ts`) ;
  un item que le player déplace dans sa capsule est édité depuis la pose affichée.
  Preuves : `app/contained-item-gesture.spec.ts`,
  `app/contained-motion-overlay.spec.ts`, `app/composed-item-pose.spec.ts` ;
  Safari sur des copies (capsule à 25° et 85 % : cadre, repères, grille,
  déplacement, redimensionnement, rotation, trajectoire courbe et déplacement sur
  la courbe, valeurs enregistrées exactes ; capsule tournée et étirée
  inégalement : cadre et repères alignés). Limite : tourner un item sous un
  étirement inégal reste approché, l’offset ne portant pas de cisaillement.
  Non couvert : item contenu orienté sur la tangente ; gestes d’un item placé
  par zone dans une capsule tournée (raccordés, pas parcourus).
- **Grille de la capsule (R3) — fait, revue manuelle à faire.** Le raccord de
  zone compose la pose d’une capsule que le player ne publie pas. Vérifié dans
  Safari : grille 2 × 3 affichée sur la capsule. Les gestes sur ses zones (R3)
  restent à parcourir.
- **Type d’une capsule créée — fait, revue manuelle à faire.** Décision de
  l’utilisateur (29 nov.) : une capsule naît « grille »
  (`NEW_CAPSULE_DEFAULT_KIND`, `app/config/capsule-defaults.ts`), et non du type
  de la racine (`card`) ; elle garde la distribution de la racine et aucune grille
  propre. Une grille sans dimensions propres compte 2 lignes × 3 colonnes
  (`GRID_CAPSULE_DEFAULT_SIZE`, transmis à Capsule Automation par
  `effectiveCapsuleGrid`, dont le défaut 9 × 16 reste inchangé). Les gouttières de
  l’onglet Capsule s’affichent sans unité (stockées en cqw). Preuves :
  `block-creation-v2.spec.ts`, `capsule-editor/capsule-grid-placement.spec.ts`. À porter après revue : la phrase
  « La capsule créée reprend le type et la distribution de `rootCapsule` » de la
  [spec d’intégration](../specs/editor-v2-integration-spec.md).

## Zones, blocs et capsules — décisions et acceptations (reprises du mémo)

**Décision acceptée.** La capsule porte sa grille. La grille racine fine
(`90 × 160`) rend le placement responsive et proche du libre. Une zone est une
entité distincte d’un bloc ; sa géométrie est une aire CSS Grid (`row`, `col`,
`rowSpan`, `colSpan`). L’éditeur Zone déclare et modifie ces zones sans les
confondre avec les blocs. Un item placé dans une zone déjà existante référence
son `Zone.id` par `Decor.zoneId` ; l’emprise de la zone devient sa base de
position et de taille. Le mode spécial de décalage relatif à la zone est distinct.

Dans une même capsule, déposer un item dans une autre zone change
`Decor.zoneId` au KF pose ; le Builder émet le `move` existant et le player
calcule la trajectoire. Le drop ambigu ou sans cible n’écrit pas de géométrie.

**Décision acceptée — configuration de capsule dans Décor :** sélectionner une
capsule expose un onglet `CapsuleDef` qui choisit parmi les types
`Capsule Automation`. Pour les types à grille manuelle (`grille`, `card`), un
éditeur visuel règle lignes, colonnes et gouttières. Les zones personnalisées
se créent et se modifient dans l’éditeur Zone sur cette même grille ; leur
emprise reste distincte des blocs. Le Builder continue de confier la projection
de grille et de placement à Capsule Automation.

**Repli provisoire accepté — changement de grille :** préserver les `Zone.id`,
borner leurs emprises à la nouvelle grille et répartir les enfants directs dans
leur ordre Editor, un par zone dans l’ordre affiché ; les enfants excédentaires
vont sur la dernière zone. La répartition écrit le décor initial seulement ;
les affectations explicites des KF pose restent intactes. Un changement de type
préserve la grille et les zones. Ce repli ne tente pas de conserver la position
visuelle et pourra être révisé à partir de l’usage.

L’acceptation couvre le choix du type, l’édition visuelle de la grille, la
création de zones, leur utilisation pour créer des blocs, la redistribution et
la persistance/historique Editor.

**Décision acceptée — retour du parcours de création :** l’entrée en tracé doit
donner un curseur en croix ; la création, la sélection du nouvel item et la
sortie du mode de tracé passent par `EditorActionsFacade`. Le rendu Decor du
nouvel item doit correspondre au fond présenté dans la scène.

**En cours — raccord du tracé et de Décor :** le curseur en croix apparaît sur
la surface active ; `EditorMenuRegion` ouvre le geste, `EditorActionsFacade`
regroupe la transaction, la sélection et la fin du geste. Les tests du tracé
vérifient le fond transparent initial et la valeur native après commit/seek.
Safari confirme le curseur en croix et la synchronisation du panneau Décor avec
l’item sélectionné dans la timeline, y compris l’affichage en damier d’un fond
absent. Il reste à accepter visuellement le tracé complet et la sélection du
nouveau bloc après commit.

**Décision acceptée — création sur la grille racine fine :** en mode racine
`fine-grid`, l’auteur trace directement le bloc sur les pistes ; ses limites
s’accrochent aux cellules et déterminent `row`, `col`, `rowSpan` et `colSpan`.
La transaction crée la zone racine correspondant à cette aire puis le bloc qui
la référence par `Decor.zoneId`. Aucune sélection de zone préalable n’est
requise. Le même chemin de tracé accepte le mode `transform` avec une géométrie
libre en `cqw`.

**En cours — validation du flux de création :** `EditorMenuRegion` ouvre le
tracé, le Selection Frame choisit l’accrochage selon le mode racine, et
`EditorActionsFacade` committe la zone et le bloc ensemble puis sélectionne le
bloc et ferme le mode. `block-creation-v2.spec.ts` couvre les deux modes,
l’emprise, le décor, Undo et Redo ; l’acceptation visuelle dans l’application
Editor reste à faire.

**En cours — CapsuleDef :** l’onglet Capsule, les commandes centralisées, la
surface de zones imbriquées et la projection des gouttières sont raccordés ;
build et typecheck passent. Le parcours navigateur, Undo/Redo et la restauration
SQLite restent à accepter avant de déplacer le comportement vérifié dans une
spec.

**Décision acceptée — création d’une capsule dans l’interface :** le bouton
ouvre le tracé sur la scène via le flux de création Selection Frame existant.
En mode `fine-grid`, la transaction crée la zone racine et la capsule qui la
référence ; en mode `transform`, elle passe le rectangle converti en `cqw`.
La capsule reprend le type et la distribution de `rootCapsule`, sans recopier
sa grille racine ; Capsule Automation fournit les dimensions initiales de la
grille selon le type. La création sélectionne la capsule. Déposer au centre de
sa ligne un item existant le rattache comme enfant via `TRACK.MOVE` →
`attachItem`.

**En cours :** le bouton et le tracé réutilisent le flux Selection Frame et la
façade centrale ; `createCapsule` transmet maintenant `zoneId` au décor initial.
Les tests couvrent les modes `transform` et `fine-grid`, la sélection,
Undo/Redo et le dépôt enfant vers `attachItem` ; le build Editor passe. Il reste
à valider visuellement le tracé, le dépôt enfant et la restauration SQLite dans
Safari. Après rechargement, l’onglet MCP expose le nouveau bouton mais
`document.visibilityState` vaut `hidden` et `document.hasFocus()` `false` ; la
capture Safari est noire. Aucune action sur le document n’a été faite dans cet
état.

**Décision acceptée — cible et déplacement dans le test Zone :** sélection
implicite et active par défaut ; Zone/Bloc choisit exclusivement le type de
cible. Entrer en mode Bloc efface la sélection visuelle et l’état de zone, puis
permet de sélectionner un bloc. Le mode Zone permet de sélectionner/éditer les
zones. Pour un item en zone, le déplacement vers une autre zone est le geste
par défaut en mode Bloc et ne demande pas d’icône dédiée ; le CS de déplacement
sans poignées réassigne le bloc via le `move` V2. L’icône Décalage active le
Selection Frame existant pour éditer les transforms relatifs à cette zone ; il
ne remplace ni l’affectation `zoneId` ni sa géométrie. Un item en placement libre
garde le Selection Frame et son circuit d’écriture existants. Dans une capsule
« zone libre » à grille fine, le CS alternatif place et dimensionne le bloc par
emprise de pistes, avec des poignées calées sur la grille ; il ne passe pas par
le Selection Frame ni par le positionnement absolu. Au pointerdown du geste de
déplacement, Editor révèle temporairement les zones de dépôt ; si la grille
active est la fine grille `90 × 160`, il révèle la grille et masque les zones.
Le réglage de masquage ne s’applique qu’au repos ; le pointerup ou l’annulation
restaure la visibilité précédente. Cet aperçu ne change pas le contrat de drop.

**Décision acceptée — décalage relatif à la zone :** la zone reste la géométrie
de référence ; l’outil Décalage applique `Decor.offset.translate`, `rotate`,
`scale` et `rotationOrigin` à cette emprise, sans écrire `offset.x/y/width/height`.
Le déplacement de zone reste le geste par défaut ; Décalage est l’option
exclusive qui transforme l’item sans le réassigner. Le Builder conserve la cible
de zone et le circuit V2 existant produit le transform CSS et interpole ses
composantes par ACE. Le Selection Frame compose les transformations dans le
bridge Editor et persiste les valeurs structurées via le contrôleur central.

**À préciser avant implémentation :** comment le mode « zone libre » est
identifié dans `CapsuleDef` et où son emprise de pistes est persistée pour
l’item (le modèle courant expose `zoneId` et `offset`, mais pas de placement de
grille direct). Capsule Automation accepte déjà `placement` par enfant ; Editor
doit l’alimenter par son contrôleur, sa persistance et le Builder existants.
Le CS position/taille en grille de la capsule zone libre reste à intégrer.
Reste aussi à définir la création d’un bloc après effacement de la sélection de
zone.

**En cours — outils Zone/Bloc :** le contrôleur efface maintenant la zone
sélectionnée à l’entrée du mode Bloc. Le clic scène et le nom de timeline
passent par la même sélection centrale ; l’écoute `pointerdown` en capture
survit à l’overlay Zone et résout l’item depuis la pose publiée quand le DOM
player ne porte pas directement son identité. En mode Bloc, l’overlay Zone
reste visuel mais inerte ; un item dont le placement effectif suit une zone
reçoit par défaut le CS de réassignation sans poignées. L’icône Décalage active
le Selection Frame pour éditer translate/rotate/scale/pivot relativement à la
zone, tandis que le Selection Frame général reste disponible pour un item en
placement libre. Le code raccorde maintenant ce geste au contrôleur et garde
`zoneId` comme cible lorsque seuls les transforms changent ; la bascule
Déplacement a été retirée. Au début du drag, les zones apparaissent comme cible
de drop ; sur la grille fine `90 × 160`, la surface affiche plutôt les pistes.
La barre d’icônes Zone/Bloc et le réglage d’affichage des zones restent au-dessus
des panneaux Décor. Il reste à valider en Editor la présentation et restauration
de cet overlay, le drag de zone et de décalage, l’écriture `Decor.zoneId` et des
transforms, Undo/Redo, Play/Seek et persistance. Conserver ce module `En cours`
jusque-là.

**À accepter dans Editor :** drop sur une autre zone au KF exact puis entre
deux KFs ; la zone reste la référence dans le parcours Zone ; présentation par
Play/Seek ; Undo/Redo et rechargement SQLite ; aucun changement de capsule. Voir
la [spec des blocs](../specs/block-creation-spec.md)
et le [contrat d’intégration](../specs/editor-v2-integration-spec.md). Le drop,
Play/Seek, Undo/Redo et le rechargement SQLite restent à accepter directement
dans l’application Editor principale, sur son layout courant. La page autonome
`zone-movement.html` et sa scène fixture sont retirées ; aucun nouveau layout de
démonstration ne sera créé pour ce parcours.

## Borne de capsule (reprise du mémo)

**Décision acceptée — déplacement d’une borne de capsule :** le drag d’un
losange de borne déplace uniquement le KF ciblé ; il conserve l’autre borne et
ne crée pas de KF supplémentaire. Le tracé d’une plage reste réservé au fond
de ligne de capsule, hors des poignées de KF.

**En cours — validation dans Editor :** le routage protège les poignées de KF
du tracé de plage ; le test DOM et le test machine vérifient le KF ciblé et
l’unique commande de déplacement. Il reste à accepter le drag natif dans
l’application Editor sur une capsule de test. Contrat et preuves automatisées :
[intégration V2](../specs/editor-v2-integration-spec.md#interaction-des-bornes-de-capsule).

## Modèle ZoneDef (repris du mémo)

**Décision d’usage acceptée :** l’identité persistée est `Zone.id` via
`Decor.zoneId` ; le nom reste un libellé. La capsule est l’unique propriétaire
de la grille et ses zones utilisent des aires de pistes. Le Selection Frame
déclare, sélectionne et cible ces zones.

**Après le modèle de segments (décidé le 2 déc.) :** aligner `ZoneDef`/`ZoneCard` et le Builder Editor sur
ce contrat, en préservant le circuit de placement de Capsule Automation. Le
raccord au panneau zone complet et aux capsules imbriquées reste hors de cette
tranche. Le [plan d’intégration zone-editor](../../authoring/selection-frame/plan/zone-editor-plan.md)
reste la référence hors du périmètre Editor.
