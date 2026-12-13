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
- **Compilation** : une seule `StoryDoc` tant que le document n'a qu'une story de
  contenu et qu'un seul bloc la tient ; une `StoryDoc` par instance de story dès qu'il a une
  deuxième story ou qu'un bloc de plus tient la même.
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
- **Navigation (utilisateur, 9 déc.)** : un onglet « Scène » du menu gauche, distinct de l'onglet « Scènes »
  actuel (qui doit rejoindre Fichier), liste les stories de la scène et permet d'en créer, d'en dupliquer, etc. :
  c'est l'accès direct, complémentaire de la vue graphe. Ouvrir une story (changer la story éditée) et rattacher le temps de la story
  à celui du player (départ de la story ajouté au pré-roll, refait au changement de story) relèvent de ce
  parcours, pas d'un contrôle improvisé dans la timeline.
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
4. Barre de lecture, à droite de Stop : icônes « début » et « fin » de plage (posent la borne à
   la tête ; visibles à l'arrêt, seulement si la borne serait acceptée) et icône de boucle
   (toggle, visible avec une plage) ; à la fin de la plage, la façade fait seek puis play à
   `inMs` sans quitter `playing`. Les extrémités de la plage sont déplaçables sur la règle.
   L'`infobar` reste une ligne d'information : aucun contrôle de plage n'y est ajouté. La plage
   se trace aussi par Maj+glisser sur la règle.
Acceptation : test sur la vraie façade player et le contrôleur (départ à `inMs`, départ avant la
plage, arrêt et tête posée à `outMs`, Stop à `inMs`, sans plage = scène entière, Seek pendant
la lecture sort de `playing`) ; Safari : tracer une plage, Play, arrêt en fin de plage.

### Action 2 — Modèle multi-story

Fichiers : `app/commands/types.ts`, `story-model/`, persistance `server/projects/sqlite/` (+ migration).

**Fait** (tests : `tests/story-model/`, `tests/app/persistence/`) :
- Types : `ItemType` reçoit `'story'` ; `EditorScene.stories?: Record<string, StoryDef>` (optionnel : une vue de
  story est un `EditorScene` sans `stories`, que lisent les circuits à racine unique ; un document stocké en a) ; `Item.storyId` (premier niveau seulement) ;
  `Item.storyBlock?: { storyId: string | null }` (présent ssi `type === 'story'`) ; `Zone.storyId`
  (zones de racine). `scene-layout` est implicite (`story-model/constants.ts`), jamais dans `stories`.
- `story-model/story-validation.ts` : `validateStories` (appartenance, racine du layout limitée aux
  blocs story et à la vidéo master, forme des blocs, pas de cycle d'attache, zones de racine) et
  `storyOfItem`, appelés par `assertSceneRelations` au chargement et à la sauvegarde.
- SQLite, migration `20261209090000_add_stories` : `editor_scenes.stories_json`,
  `capsule_items.story_id` (l'appartenance fait partie de la place d'un item de premier niveau ; l'unicité
  des clés d'ordre de premier niveau devient propre à chaque story), `items.attached_story_id`,
  `zones.story_id`. Le serveur de dev charge son code au démarrage : la migration s'applique à son
  prochain démarrage.
- Palette, en-tête et cible Décor : le bloc story est un item ordinaire (mêmes panneaux qu'un bloc).

Les lecteurs de `rootCapsule` (mode de placement, création de bloc, pont Décor, Builder) et de `childrenOf(items, null)`
(timeline, commandes, Builder) lisent la vue de la story éditée (`editedSceneOf`, `storyView`) : son premier niveau et sa
racine sont ceux de la story, aucun site n'est à migrer.

Scène neuve (fait, `tests/story-model/new-scene.spec.ts`) : `createEmptyEditorScene` crée le layout, Story 1 et son
bloc de layout (surface de la racine, intro à 0, outro lié donc à la durée de la scène), par les commandes de création
de l'auteur ; Story 1 est la story éditée. Les tests des circuits à racine unique (création, sélection, dépôt de média,
placement racine) ont leur propre document sans stories (`tests/story-model/new-scene-fixture.ts`).

**Reste** :
- adaptation des scènes de la base locale par l'API Editor (jamais `.editor-data`) : leurs items de premier niveau
  passent dans Story 1, qui garde la racine de la scène, sous un layout et un bloc ; sans code de compatibilité.
  Adaptateur jetable essayé sur une copie de la base : les dix scènes se valident et se compilent avec le vrai
  `CodPlay.build()`. À lancer sur la vraie base, serveur de dev démarré (puis rendre la scène active d'origine).
- À trancher : l'enregistrement d'un document sans `stories` n'est pas refusé (le refuser casse une trentaine de tests
  qui enregistrent des documents à racine unique).

**Ordre d'exécution décidé** : 2, 4, 3, 5 (la façade ne se vérifie qu'avec un Builder qui compile).

### Édition à travers la vue (fait ; recouvre une partie des actions 3 et 5)

`story-model/edited-story.ts` : `editedScene` (la vue de la story éditée, une par document et story),
`mergeEditedScene` (ce que la commande a fait à la story rejoint le document : premiers niveaux et zones de
racine créés donnés à la story, `storyId` retiré d'un item qui entre dans une capsule, réglages de racine de la
story, décors et contenus encore utilisés ailleurs conservés, durée de scène préservée), `defaultEditedStoryId`.
Contrôleur central : `editedStoryId` (première story de contenu par défaut, `null` sans stories), événement
`EDITED_STORY_SET` (sélection vidée, annoncé comme un commit), `RUN_COMMAND` et `RUN_TRANSACTION` s'appliquent à
la vue puis se refondent (un commit, un Undo), sélection limitée aux items de la story éditée. La timeline, le
pont Décor, la sélection, la façade de création, le menu et le panneau lisent `editedSceneOf(context)` ; le
player, l'historique et la persistance lisent le document entier.
Preuves : `tests/story-model/edited-story*.spec.ts`, `tests/controller/edited-story.spec.ts` (commandes réelles
sur une vue, vraie timeline et vraie façade).
Onglet « Scène » (fait, validé Safari sur la démo) : `app/layout/story-tab/` — liste (layout, stories, « non utilisée »),
ouvrir, créer, dupliquer ; tuile « Story » de l'onglet « Créer » (désactivée sans `stories`) ; verrou pendant Play, tracé et
changement de scène. Rattacher/détacher les stories aux blocs reste au graphe (un select dans l'onglet a été écarté : incompréhensible).
`creationDisabledReason` lit la story éditée.
Preuve : `tests/app/story-tab.spec.ts`, `tests/app/menu-tabs.spec.ts`, `tests/guards/story-block-class.spec.ts` (le CSS de
l'interface ne cible pas la classe du bloc story de la scène : elle décalait tous les items de la story).
**Reste de l'action 5** : vue graphe (premier état en lecture seule fait, voir le [plan du graphe](./2026-12-07-editor-rete-poc-plan.md) ; reste l'attache et la détache), réglage atténué/masqué du voile de contexte, ligne de contexte, centrage de la timeline sur la fenêtre du bloc.
Boîte du bloc (fait, validé Safari) : le bloc est un item ordinaire, il a la géométrie de son décor (`STORY_BLOCK_GEOMETRY` à la création : toute la surface, que l'auteur réduit ou déplace) et le Builder ne la force plus ; sans géométrie, la classe lui donne toute la place de son parent. Son cadre de sélection est celui de tout item. Non vérifié : un bloc dans une racine en grille fine.
Sélection au pointeur (fait, validé Safari) : un clic simple ne prend jamais un bloc story (sa boîte couvre toute la scène et masquerait le contenu) ; l'Alt-clic parcourt en cycle les items empilés sous le pointeur, blocs compris (Alt+Maj dans l'autre sens), y compris depuis le corps du cadre de sélection. Preuve : `tests/story-model/scene-selection-stories.spec.ts`.

### Action 3 — Opérations de façade

Dans `app/commands/` (une opération = une commande de la façade centrale, historique et
persistance existants) et `EditorActionsFacade` pour les séquences d'interface :
1. `createStory({ label, rootCapsule? })` → nouvelle story vide, détachée (fait).
2. `createStoryBlock(place)` → bloc story dans la story éditée (fait : tuile « Story » de l'onglet « Créer »,
   `createItem` puis `assignType`, mêmes règles de création que tout item).
3. `attachStory({ blockId, storyId })` / `detachStory({ blockId })` ; refuse un cycle (fait). Commandes de document depuis le 12 déc. : la vue graphe les écrit pour le bloc de n'importe quelle story (règles d'association à éprouver à l'usage).
4. `duplicateStory({ storyId })` → copie profonde (items, contenus, décors, zones), nouveaux
   identifiants, story distincte (fait).
5. « Ajouter une story à partir d'items existants » (fait côté façade : `EditorActionsFacade.createStoryFromItems`,
   `tests/story-model/story-from-items.spec.ts` ; aucune entrée dans l'interface, à décider avec l'utilisateur). Une transaction, un
   Undo : `createStory` (qui reprend la racine de la story source) + `createItem` / `assignType` / `attachStory` (le bloc,
   qui dure autant que les items : intro à leur premier instant, outro verrouillé à leur dernier, lié s'ils vont
   jusqu'à la fin de la story, juste au-dessus du plus haut d'entre eux) + `moveItemsToStory`. Le transfert
   (`story-model/story-commands.ts`) ne vaut que pour des items de premier niveau avec leur sous-arbre ; les instants de
   scène sont conservés : une borne liée est d'abord verrouillée à l'instant que la source lui avait résolu, puis chaque
   KF perd l'intro du bloc ; les zones de racine qui placent les items les suivent (refus si un item qui reste les
   partage) ; un KF lié à un repère de scène en est détaché. Le bloc couvrant tous les KFs, aucun n'est hors fenêtre à
   la création ; un KF qui sortirait plus tard de la fenêtre du bloc devient indisponible par la règle B-9.
   Une transaction enchaîne désormais des commandes de document (liste des stories, repères) et de la story éditée
   (`mutateTransaction`, contrôleur central).
6. Cloisonnement (fait) : sélection, gestes et commandes ne visent que les items de la story éditée et
   les blocs story de son niveau. Les repères sont ceux de la scène : `moveMarker`, `removeMarker` et
   `removeMarkerTrack` sont des commandes de document (elles atteignent les KFs du layout, quelle que soit la story
   éditée), et `validateStories` refuse un KF d'item de story de contenu lié à un repère. Seuls les KFs du layout
   (les blocs de premier niveau) s'y rattachent ; le calage d'un bloc imbriqué sur un repère de scène suppose une
   conversion de temps et reste à décider.
Acceptation : tests de commandes et d'historique (un Undo par opération et par séquence),
SQLite, sélection cloisonnée.

### Action 4 — Builder

**Principe retenu** : la **vue d'une story** (`story-model/story-view.ts`, `storyView`) est un document à
racine unique (premier niveau, zones de racine, `rootCapsule` et durée de la story). Tous les circuits écrits
pour une racine (bornes, Builder, timeline, commandes) la lisent tels quels : aucun n'apprend les stories.
Le Builder compose les vues ; un document sans `stories` (une vue) suit le chemin d'avant, inchangé.

**Fait** (`tests/story-model/`, `tests/scene-bounds/story-bounds.spec.ts`, `tests/builder-v2/stories.spec.ts`) :
- `StoryDef.rootCapsule` (la racine du layout reste `EditorScene.rootCapsule`).
- Bornes par story (`resolveStoryResolutions`) : le layout d'abord, puis la story de chaque bloc ; l'intro du
  bloc est le zéro de la story, sa longueur sa durée ; l'union des résolutions sert à tous les lecteurs.
- Builder : un niveau par story tenue par un bloc ; le bloc est un perso `list` aux dimensions de sa place
  (`story-blocks.ts`, géométrie du décor ignorée) qui porte la classe de grille de la racine de sa story ; les
  items de premier niveau de la story s'y placent ; leurs instants sont décalés du temps de scène de l'intro du
  bloc (`leadMs` de `resolveCapsule`, pré-roll commun) ; bloc masqué ou story détachée : rien n'est émis.
- Validation : `EDITOR_V2_STORY_INVALID`, type `story` admis, pas de contenu sur un bloc.
- Preuve en vraie instance CodPlay : bloc affiché de 2 à 4 s, items de la story de 2,5 à 3,5 s.

**Fait aussi** (`builder-v2/story-docs.ts`, `tests/builder-v2/stories.spec.ts`, `tests/builder-v2/story-docs.spec.ts`) :
- Une `StoryDoc` par instance de story (règle de la décision « Compilation ») : le layout garde `story-main`, une story
  `<id>`, sa copie `<id>--<n>`. `data-item-id` garde le préfixe `story-main:` : c'est un nom d'item, pas la `StoryDoc` ;
  le pont Décor vise la vraie `StoryDoc` d'un item (`storyDocIdOfItem`).
- Instances : un bloc de plus qui tient une story en fait une copie (`resolveStoryInstances`, une résolution par bloc,
  donc ses propres bornes et son temps ancré sur l'intro de son bloc). La première instance garde les ids des items et
  est celle que l'auteur édite ; une copie suffixe ses ids de persos (`<id>--<n>`, placements suivis) et n'a pas
  `data-item-id`. Pré-roll : le plus long des instances. Limite : les KFs indisponibles (B-9) et les gestes suivent la
  première instance.
- Validé Safari (scène jetable, supprimée ensuite) : scène neuve (Story 1 et son bloc), création d'un bloc tracé, l'opération « story depuis des items » (zone et KFs suivis, un Undo, un Redo ; essayée par un lien d'interface retiré depuis), aperçu palette et geste du cadre dans une `StoryDoc` séparée, deux blocs qui tiennent la même story (la copie se joue de 5 à 7 s, la première instance de 1 à 3 s). Reste la revue manuelle de l'utilisateur.
- Preuve en vraie instance CodPlay : le texte de la copie paraît de 6,5 à 7,5 s (son bloc va de 6 à 8 s), celui de la
  première instance de 2,5 à 3,5 s.

### Action 5 — Vue d'édition d'une story fille

1. Story éditée : état du contrôleur central (pas du document) ; ouverture et retour au niveau parent par
   l'onglet « Scène » (fait), puis par la vue graphe ; aucun contrôle propre sur le bloc.
2. Timeline : lignes des items de la story éditée ; une ligne de fond pour le contexte (bloc et
   master du parent) ; bornes du bloc éditables (commandes existantes de KF sur le bloc) ; vue
   centrée sur la fenêtre du bloc avec une marge (constante de config) ; pose la plage de
   l'action 1 sur cette fenêtre.
3. Scène : le contexte parent couvert d'une surface semi-opaque, non éditable. Un perso de l'éditeur, comme les
   cibles de placement : le Builder place un voile (`editor-story-veil`) devant chaque bloc story, dans le même
   parent, au même rang d'empilement et juste avant lui (donc sous lui, au-dessus de ce qui est dessous), sans
   `attr` ni action ni pointeur. Le voile est frère du bloc, pas son enfant : il ne suit pas le fondu d'entrée du
   bloc, le contexte reste couvert pendant la transition. L'hôte de la scène porte la classe de la story éditée
   (`editor-edit-<story>`) ; la feuille de style de scène, bornée à l'hôte (`:scope`), donne sa surface (couleur
   calculée, `CONTEXT_VEIL_BACKGROUND`) aux voiles des blocs qui mènent à cette story (`:has`). Aucune
   reconstruction au changement de story. Fait : `story-blocks.ts`, `scene-player-bridge.ts`.
   Reste : réglage d'affichage « atténué / masqué » (même emplacement que « Afficher les zones », hors document et
   hors historique).
Acceptation : Safari — ouvrir une story fille, voir le contexte atténué, le masquer, éditer un
item, déplacer une borne du bloc, Play limité aux bornes, retour au parent.

### Action 6 — Cadre-conteneur du bloc story (décidé 9 déc., en cours : étape 1 faite)

Décisions (utilisateur) : à la création au clic, le conteneur est un cadre 16/9 (la scène), modifiable. Le cadre est
un nouveau contexte de dimensionnement : la story est à l'échelle de sa largeur. La story s'y
loge à la meilleure place sans déformation ; un paramètre d'échelle et de position règle l'ajustement ; l'accès au
cadre depuis la story donne le crop et la position relative à l'emprise (réutilise `image-framing`).

Deux rôles légitimes d'une story, construits et joués à l'identique, de finalité distincte (exemple de l'utilisateur,
9 déc.) :
- la diapo : la scène est une présentation, les stories en sont les étapes ; la cohérence d'échelle avec la scène est
  recherchée → mode `scène` : la story reste à l'échelle de la scène, la taille du cadre est ignorée (cas de la démo) ;
- l'asset : une story qui a sa propre identité (un emoji qui rebondit), placée à plusieurs endroits, de tailles, de
  durées et de trajets différents → mode `cadre` : le cadre est un contexte de dimensionnement, la story s'y ajuste.
Les noms `scène` et `cadre` sont provisoires (« cadre » ne satisfait pas) ; ils valent mieux que « instanciée ». Le mode est une
propriété de la story (il dit ce qu'un cqw y signifie) : la notion est celle d'un statut qui permet à la story de
changer de contexte de dimensionnement (l'utilisateur la nomme provisoirement « instanciable » : terme à trouver).
Il ne dépend pas de l'instanciation. Plusieurs instances paramétrées et le catalogue sont un point entier, traité plus
tard : [note](./notes/finalisation/scenes-et-stories-reutilisables.md).

Naissance du mode `cadre` (retenu 9 déc.) : une décision a posteriori, jamais un tracé préalable. Toute story naît en
mode `scène` (le bloc se crée au clic, cadre 16/9 plein écran, comme aujourd'hui). L'auteur la rend ensuite autonome
(terme provisoire) : une seule opération, un seul Undo, qui passe la story en mode `cadre` et pose le cadre du bloc sur
l'emprise de son contenu (« Ajuster à l'emprise »), sans que rien ne bouge à l'écran (acceptation).

Ancrage du contenu (retenu 9 déc., fait, validé Safari) : le canevas de la story est ancré au centre du cadre
(`left: 50%; top: 50%`), décalé par `Decor.contentOffset` du décor du bloc (défaut 0 : centré ; le document stocke le décor en entier, aucune migration). Déplacer le cadre déplace donc son
contenu, interpolé comme le cadre ; redimensionner le cadre ne déplace pas le contenu : le cadre coupe. Règle du document
(`keepStoriesInResizedFrames`, appliquée à la fusion d'une commande sur la story éditée) : quand la taille du décor initial
du bloc change, le décalage reprend ce que le centre du cadre a perdu. Pendant le geste, le pont Décor présente le canevas
où le commit le laissera (`previewedCanvasFit`, même règle), sans quoi le contenu glisse jusqu'à la reconstruction. Les items
de premier niveau d'une story de contenu sont composés par leur parent (`isNestedItem`) : le CS reste juste.
Limites : la compensation ne vaut que pour le décor initial (une édition à un autre keyframe du cadre ne déplace pas le
décalage) ; le décalage n'est pas animé.

Forme retenue, mode `cadre` : dans les deux modes, le bloc est le cadre (sa géométrie, il coupe son débordement) et
porte un canevas de la taille de la scène (100 × 56,25 cqw) qui porte la racine de la story ; en mode `cadre`, le canevas mis à l'échelle et centré dans le cadre
(« contain », sans déformation) par `scale` et `translate` calculés au build depuis la boîte du cadre. Un container CSS
ne convient pas : CodPlay convertit les longueurs de pose (x, y, largeur, hauteur) en px sur la seule largeur de la
racine de l'instance (`resolveRootNumericLengthScale`), un container imbriqué n'y change rien ; seule une
transformation met ces longueurs à l'échelle, sans toucher au cœur. Réglage de l'auteur : échelle k, décalage dx, dy
(défaut 1, 0, 0) en plus de l'ajustement. « Ajuster à l'emprise » (emprise = union des boîtes des items à toutes leurs
poses) calcule k, dx, dy en un seul Undo. Étape 1 faite (Builder, `story-blocks.ts`, `story-model/story-frame.ts` ;
`StoryDef.sizing` ; ajustement calculé sur la boîte initiale du cadre) ; Safari : bande à l'échelle 0,5 dans un cadre
de 50 cqw.

Impact : le pont Décor garde la largeur de la scène pour base d'unité (la base d'unité par container est abandonnée).
Un item de premier niveau d'une story de contenu a le canevas pour parent : le CS compose sa pose comme celle d'un
parent de capsule (`captureParentTransform`) — fait.

Ordre : 1. Builder (cadre + canevas, `story-blocks.ts`) — fait ; 2. parent du pont Décor (`decor-editor-bridge.ts`) — fait ; 3. paramètres k, dx, dy dans le
décor du bloc ; 4. opération « rendre autonome » (mode + « Ajuster à l'emprise ») ; 5. cadrage à la souris (`image-framing`). Acceptation par étape : test
du Builder (DOM réel) ; CS d'un item de la story juste avec un cadre déplacé, réduit, de ratio ≠ 16/9 ; Safari.
Réglage de l'auteur : `Decor.contentOffset` (retenu : le décor, animable plus tard par keyframe ; `storyBlock` abandonné, ses champs sont normalisés en colonnes et le décalage y était perdu à l'enregistrement). À trancher : mode par défaut (proposé : `scène`) ; en mode `scène`, le contenu suit-il le coin du cadre ou reste-t-il en coordonnées de scène ;
comportement hors canevas (coupé). Édition d'une story `cadre` : sur son propre canevas qui remplit le stage, sans contexte (proposé).

## Invariants

- Aucun changement de `packages/codplay`.
- Le bloc story est un item : mêmes circuits que tout item (sélection, KFs,
  décors, historique, persistance).
- Le son n'est pas un item ; il reste hors de cette tranche.
