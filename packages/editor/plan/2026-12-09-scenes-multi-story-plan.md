# Scènes multi-story — plan

Statut : **Fixe** — décisions acceptées ; exécution prête à démarrer par l'action 1. Étude et raisonnement :
[note multi-story](./notes/finalisation/scenes-multi-story.md),
[liaisons événementielles](./notes/finalisation/liaisons-evenementielles.md).
Le graphe de stories reste suivi par le [plan Rete](./2026-12-07-editor-rete-poc-plan.md).

## Décisions acceptées (utilisateur, 9 déc.)

- **Story de layout** `scene-layout` : son root est la capsule racine, matérialisée
  par le perso `list` racine. Plusieurs stories de contenu peuvent avoir ce root ;
  elles vivent alors l'intervalle de la racine (`[0, max(durée, dernier KF)]`),
  leur zéro est celui de la scène.
- **Bloc story** : type d'item dédié, construit comme la capsule (`Item.<typeDef>`),
  conteneur d'une story imbriquée. Conteneur et root de la story sont le même
  élément : un item ordinaire (KFs, décors).
  - Espace : la story occupe toujours toute la surface du bloc. Ni grille, ni zones,
    ni distribution.
  - Temps : le bloc transmet à la story ses bornes de visibilité ; son intro est le
    zéro de la story.
- **Temps relatif** (contrat CodPlay : `startAt` relatif au zéro de la story ou au
  nœud parent, [v1-story-spec §10–11](../../../docs/formalisation/v1-story-spec.md)) :
  le Builder émet pour chaque story imbriquée un nœud d'eventime racine à l'intro
  du bloc, ses KFs en enfants en temps local. Déplacer l'intro déplace la story
  sans changer ses temps locaux. Premier état : départs déterministes (calculés
  au build) ; départ déclenché à la lecture renvoyé aux interactions.
- **Compilation** : une seule `StoryDoc` tant qu'il n'existe qu'une story de
  contenu ; stories distinctes dès la création de la deuxième.
- **Transfert d'items** vers un bloc story : par `attachItem`, sans circuit propre ;
  les instants de scène sont conservés et convertis en temps local ; un KF hors de
  la fenêtre du bloc devient indisponible (règle B-9 existante).
- **Édition d'une story fille** : une seule story éditable à la fois.
  - Scène : le contexte parent sur un calque inférieur, atténué, non éditable,
    masquable.
  - Timeline : le contexte réduit à une ligne de fond ; vue centrée sur la fenêtre
    du bloc avec une marge de part et d'autre ; bornes du bloc éditables.
  - Lecture : limitée par défaut aux bornes du bloc ; si la tête est placée
    volontairement avant l'intro, la lecture part de ce point.

- **Nouvelle scène** : `scene-layout` et Story 1 créées dès la création, Story 1
  sélectionnée.

- **Racine** : seuls des blocs story y sont admis ; exceptions : la vidéo master,
  rattachée à `scene-layout` par son son, et l'item sous-titres de chaque master,
  placé automatiquement au-dessus des stories. Un bloc story occupe par défaut la
  surface de la racine ; Story 1 est un bloc story qui dure la scène par défaut,
  réduite par un geste de l'auteur. Masters (vidéo ou son) jamais simultanés ; ils
  peuvent se suivre.
- **Forme documentaire** : la story existe indépendamment de ses conteneurs :
  collection des stories (identité, libellé), chacune avec son propre arbre
  d'items (les items de premier niveau portent leur story). Le conteneur (bloc
  story, identifiant unique) référence la story attachée, ou aucune. Une story
  parente n'emploie une story fille qu'après avoir ajouté un conteneur.
- **Graphe unique** pour la scène : il attache et détache les stories filles aux
  conteneurs. Une story détachée reste dans la scène, non montée.
- **Instances** : une story attachée à plusieurs conteneurs a une seule édition ;
  le Builder en émet une instance cachée par conteneur (état propre, identifiants
  distincts, temps ancré sur l'intro de chaque conteneur). Le graphe offre aussi
  « Dupliquer » : une copie qui devient une story distincte.
- **Cloisonnement** : au niveau parent, on manipule le bloc story, pas son contenu.
  Une story suit ses propres tracks en temps local ; un KF interne ne se lie pas à
  un repère de scène. Les marqueurs et sources de scène calent les conteneurs.
- **Événements extérieurs** : un changement d'état global survient à un instant
  unique de la scène, quelle que soit la vie de la story ; chaque instance le
  reçoit et y réagit quel que soit son état (ex. feu rouge : « passe au rouge »
  émis par le master).

## Reporté

- Réception d'un événement extérieur par une story (port d'entrée → changement
  d'état). Suppose des **définitions d'actions** dans Editor : des animations
  rattachées à une action et non à la timeline générale. Enrichissement majeur de
  l'éditeur, à concevoir séparément.

## Exécution

Lire d'abord : ce plan (décisions ci-dessus), [modèle de document](../specs/editor-document-model-spec.md),
[intégration V2](../specs/editor-v2-integration-spec.md) (résolution des bornes, sélection et
lecture, autorité temporelle), [persistance SQLite](../specs/editor-sqlite-persistence-spec.md),
[cues et marqueurs](../specs/sequence-editor-v2-cues-markers-spec.md), côté CodPlay
[scène et stories](../../codplay/specs/scene-authoring-spec.md#stories-et-parenté-visuelle),
[move](../../codplay/specs/move-v2-spec.md), [pipeline événementiel](../../codplay/specs/event-pipeline-v2-spec.md).
Règles : aucun changement de `packages/codplay` ; commandes documentaires par la façade
(`app/commands/facade.ts`) et `EditorActionsFacade`, jamais `machine.send` brut entre modules ;
coordination par états XState ; longueurs en cqw ; pas de `getBoundingClientRect` ; tests
depuis `packages/editor` ; specs mises à jour après validation Safari et revue de l'utilisateur.
Chaque action se clôt par : tests ciblés, suite Editor, `tsc`, build, Safari MCP sur une copie
de scène (vérifier la scène active), revue manuelle.

### Action 1 — Lecture d'un fragment de séquence (préalable, indépendante)

Existant : `playRange` vit dans la machine de `sequence-editor` (`machine.ts`, events
`PLAYRANGE.SET/CLEAR`, contexte local jamais émis) ; tracé sur la règle (`mount.ts`, mode plage),
dessin (`render/time-ruler.ts`), `zoomToRange()` et `clearPlayRange()` (`controller.ts`). Le Play
suit : bouton (`mount.ts` `onPlayClick`) → `SequenceEditorTransport.play()` →
`EditorCoordinationBridge.requestPlay()` → `TELCO_ACTION_REQUEST` (machine centrale
`app/controller/controller-machine.ts`, état `playing`) → `EditorPlayerCommandFacade.execute({ type: 'play' })`.
La pause passe par `TELCO_PAUSE_REQUEST` → `handOffPlayback` (bridge), qui borne déjà l'instant
final par `clampPauseTimeline` (fin de scène). Aucun code hors de la timeline ne lit `playRange`.

À faire, sans second circuit :
1. `SequenceEditorTransport.play` reçoit la plage courante : `play(range: PlayRange | null)` ;
   `onPlayClick` passe `ctx.playRange`.
2. Tant qu'une plage est active, Play et Stop utilisent ses bornes.
   `EditorCoordinationBridge.requestPlay(range)` : départ à la tête si elle est avant `inMs`
   (placée volontairement), sinon à `inMs` ; seek par `requestSeek` si nécessaire, puis
   `TELCO_ACTION_REQUEST`. Stop (`onStopClick`, `mount.ts`) ramène la tête à `inMs` au lieu de 0. La plage
   active est gardée par le bridge pour la durée de la lecture (pas dans le document, pas dans
   l'historique).
3. Fin de plage : l'abonnement de progression existant du bridge (`player.onProgress`) envoie
   `TELCO_PAUSE_REQUEST` quand `timelineMs ≥ outMs` ; `clampPauseTimeline` borne à `outMs` quand
   une plage est active, à la durée de scène sinon. Sans plage : comportement actuel.
Acceptation : test sur la vraie façade player et le contrôleur (départ à `inMs`, départ avant la
plage, arrêt et tête posée à `outMs`, Stop à `inMs`, sans plage = scène entière, Seek pendant
la lecture sort de `playing`) ; Safari : tracer une plage, Play, arrêt en fin de plage.

### Action 2 — Modèle multi-story

Fichiers : `app/commands/types.ts`, `app/scenes/editor-scene.ts`, persistance
`server/projects/sqlite/` (+ migration), validation de chargement/sauvegarde.
1. Types : `ItemType` reçoit `'story'` (bloc story). `EditorScene.stories: Record<string, StoryDef>`
   avec `StoryDef { id, label, rootCapsule? }` : le réglage de placement de la racine (mode libre
   ou grille fine, `CapsuleDef`) est propre à chaque story et remplace `EditorScene.rootCapsule` ;
   les lecteurs actuels (`rootPlacementModeForScene`, Builder, création de bloc, pont Décor)
   lisent celui de la story éditée ; identifiant réservé `scene-layout` pour la story de layout.
   `Item.storyId?: string` sur les items de premier niveau (`parentId === null`) ; obligatoire pour
   eux, absent ailleurs (l'appartenance des descendants se déduit de l'arbre). Bloc story :
   `Item.storyBlock?: { storyId: string | null }` (story attachée ou aucune), présent ssi
   `type === 'story'`, comme `Item.capsule`.
2. Zones de racine (`Zone.capsuleId === null`) : elles appartiennent désormais à la racine d'une
   story ; ajouter `Zone.storyId` pour ces zones.
3. Invariants validés au chargement et à la sauvegarde : premier niveau de `scene-layout` = blocs
   story, plus la vidéo master et les items sous-titres (exceptions) ; un bloc story référence une
   story existante ou `null` ; une story n'est pas attachée à un bloc de sa propre descendance
   (pas de cycle) ; `scene-layout` n'est attachée à aucun bloc.
4. `createEmptyEditorScene` crée `scene-layout`, la story « Story 1 » et son bloc story au premier
   niveau de `scene-layout` : surface pleine de la racine, intro à 0, outro à la durée de scène ;
   Story 1 sélectionnée pour l'édition.
5. SQLite : migration additive (table `stories` : id, scène, libellé, ordre ; table `story_blocks` :
   item, story attachée nullable ; colonnes `items.story_id` et `zones.story_id` nullables).
   Round-trip complet dans `sqlite-editor-scene-persistence.spec.ts`.
6. Scènes de test : adapter toutes les scènes de la base locale et les fixtures du dépôt par l'API
   Editor (jamais `.editor-data`) : leurs items de premier niveau passent dans Story 1. Aucun code
   de compatibilité.
Acceptation : tests de types/validation, round-trip SQLite, création d'une scène neuve.

### Action 3 — Opérations de façade

Dans `app/commands/` (une opération = une commande de la façade centrale, historique et
persistance existants) et `EditorActionsFacade` pour les séquences d'interface :
1. `createStory({ label })` → nouvelle story vide, détachée.
2. `createStoryBlock(place)` → bloc story dans la story éditée (mêmes règles de création que
   `createItem` : naissance à la tête, place selon la sélection), sans story attachée.
3. `attachStory({ blockId, storyId })` / `detachStory({ blockId })` ; refuse un cycle.
4. `duplicateStory({ storyId })` → copie profonde (items, contenus, décors, zones), nouveaux
   identifiants, story distincte.
5. « Ajouter une story à partir d'items existants » : séquence `EditorActionsFacade` en une
   transaction (un Undo) : `createStory` + `createStoryBlock` + transfert des items. Le transfert
   réutilise `attachItem` (règles B-8/B-9) ; les instants de scène des KFs deviennent locaux
   (instant − intro du bloc) ; un KF hors fenêtre devient indisponible.
6. Cloisonnement : sélection, gestes et commandes ne visent que les items de la story éditée et
   les blocs story de son niveau ; le contenu d'une story fille n'est pas éditable depuis la
   parente. Exception : `moveMarker` agit sur tous les KFs rattachés ; il ne doit plus y en avoir
   à l'intérieur d'une story fille (aucun lien KF interne → repère de scène), seules les bornes
   des blocs s'y rattachent.
Acceptation : tests de commandes et d'historique (un Undo par opération et par séquence),
SQLite, sélection cloisonnée.

### Action 4 — Builder

Fichiers : `builder-v2/build-scene.ts`, `item-persos.ts`, `types.ts`, `scene-bounds/scene-bounds.ts`.
1. Résolution des bornes par story : la racine de chaque story a pour fenêtre `[0, durée du bloc]`
   (Story 1 : la scène) ; `scene-layout` garde `[0, max(durée, dernier KF)]`.
2. Bloc story : perso `list` plein cadre de son conteneur, sans grille ni distribution ; ses KFs
   (intro, outro, décors) sont compilés comme ceux d'un item ordinaire, dans la story parente.
3. Une seule story de contenu : une seule `StoryDoc` (chemin actuel `story-main`), temps de
   scène. Dès deux stories : une `StoryDoc` par instance de story attachée. Instance : id
   `${storyId}@${blockId}`, persos `${blockId}__${itemId}` ; ses persos de premier niveau ciblent
   le perso du bloc par `move` ; ses eventimes forment un arbre dont le nœud racine est à l'intro
   du bloc (`+ preRollMs`) et les enfants en temps local. Story détachée : non émise.
4. Correspondance perso → item : la pose publiée et le hit-test portent l'id d'instance ; le pont
   ramène à l'id d'item et ne retient que l'instance du bloc ouvert.
Acceptation : instance CodPlay réelle ; Play/Seek ; déplacer l'intro du bloc ne change pas les
temps locaux ; deux blocs attachés à la même story jouent chacun leur instance ; story détachée
absente ; régression de la scène à une story (tests Builder existants inchangés).

### Action 5 — Vue d'édition d'une story fille

1. Story éditée : état du contrôleur central (pas du document) ; ouverture par double-clic sur un
   bloc story (le graphe s'y raccordera ensuite) ; retour au niveau parent.
2. Timeline : lignes des items de la story éditée ; une ligne de fond pour le contexte (bloc et
   master du parent) ; bornes du bloc éditables (commandes existantes de KF sur le bloc) ; vue
   centrée sur la fenêtre du bloc avec une marge (constante de config) ; pose la plage de
   l'action 1 sur cette fenêtre.
3. Scène : le contexte parent atténué par une div masquante de l'hôte Editor (hors scène
   compilée), non éditable, masquable : atténué ou opaque. C'est un réglage d'affichage d'édition, de
   même nature que l'affichage du CS ou des zones (« Afficher les zones ») : même
   emplacement, même circuit, hors document et hors historique.
   Les persos d'un parent transformé forment des contextes d'empilement : la story éditée ne
   peut pas passer au-dessus d'une div intercalée. La div couvre donc toute la scène, avec une
   découpe à la pose du bloc ouvert (composée par `captureHtmlPose`, mise à jour après seek,
   rebuild et resize).
Acceptation : Safari — ouvrir une story fille, voir le contexte atténué, le masquer, éditer un
item, déplacer une borne du bloc, Play limité aux bornes, retour au parent.

## Invariants

- Aucun changement de `packages/codplay`.
- Le bloc story est un item : mêmes circuits que tout item (sélection, KFs,
  décors, historique, persistance).
- Le son n'est pas un item ; il reste hors de cette tranche.
