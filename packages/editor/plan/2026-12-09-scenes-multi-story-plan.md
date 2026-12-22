# Scènes multi-story — plan

Statut : **Fixe** — plan revu entièrement et validé le 18 déc., à partir du fonctionnement de CodPlay. Réalisé : lecture
d'un fragment, modèle de document, opérations de façade, Builder par instance (T-1, T-2), édition à travers la vue,
onglet « Scène », graphe (placement et liens temporels), cadre-conteneur étape 1, action 7 (en attente de revue
manuelle). Prochaines exécutions : revue de l'action 7, puis actions 2, 3, 5, 6 (restes).
Étude et raisonnement :
[note multi-story](./notes/finalisation/scenes-multi-story.md),
[liaisons événementielles](./notes/finalisation/liaisons-evenementielles.md).
Le module de graphe est suivi par le [plan Rete](./2026-12-07-editor-rete-poc-plan.md).

## Modèle CodPlay (vérifié, point de départ)

Editor est un éditeur pour CodPlay : chaque notion d'Editor se compile en une notion CodPlay, sans circuit propre.

- **Story** : groupe plat de persos avec ses eventimes, sa track, ses `listen` et ses straps. Une story ne crée ni
  racine ni conteneur ; un point d'entrée visuel unique est une convention portée par un perso. La parenté visuelle se
  construit par le `move` de chaque perso, y compris d'une story vers un perso d'une autre (cibles résolues dans toute
  la scène). [Scène et stories](../../codplay/specs/scene-authoring-spec.md#stories-et-parenté-visuelle),
  [move](../../codplay/specs/move-v2-spec.md).
- **Temps** : un eventime porte un `startAt` relatif au zéro de sa story ou à son nœud parent ; `events` imbrique des
  enfants ; date absolue = ancre + somme des `startAt` du chemin
  ([Story §10–11](../../../docs/formalisation/v1-story-spec.md), `flattenCompiledEventimes`). La scène décide de
  l'instant de départ d'une story, elle ne redéfinit pas son contenu. Départ déterministe : dates calculées au build.
  Départ à l'exécution : le même arbre est inséré ancré au temps courant (`instance.events.emit`,
  [insertion dynamique](../../codplay/specs/event-pipeline-v2-spec.md#insertion-dynamique-deventimes)) ou planifié
  par un strap (ancre + `offsetMs`).
- **Tracks** : tous les cues et KFs sont écrits dans des tracks ; les eventimes d'une story vont sur sa track
  (`story.trackId`, sinon `story.id`), ceux de la scène sur la track globale, communs à toutes les stories. Play et Seek
  lisent les mêmes faits. Une track se désactive par `track:activate`/`track:deactivate`.
- **Actions** : une occurrence nommée sélectionne l'action de même clé des persos, dans la portée de sa track
  ([action-sequence](../../codplay/specs/action-sequence-tween-v2-spec.md)). Un KF d'Editor est donc une occurrence
  nommée et l'action de même nom sur le perso de l'item.
- **Événements** : un fait daté (eventime compilé, occurrence planifiée, insertion datée) ne repasse jamais par
  `listen` ; `listen → transform → straps → emit` traite les sources immédiates (hôte, clavier, clic). L'isolation
  (`active`) et le reset de story sont des règles `listen` ([isolation](../../codplay/specs/story-isolation-spec.md)).
- **Instances** : CodPlay compile toutes les stories avant la lecture (`schedule` est sans effet) ; il n'a pas de
  gabarit instancié : une instance est une `StoryDoc` distincte, avec ses propres identifiants.

## Correspondance Editor → CodPlay

| Editor | CodPlay |
|---|---|
| scène | `SceneDoc` |
| layout `scene-layout` | `StoryDoc` `story-main` ; sa racine est un perso `list` placé à `@root` |
| story de contenu, une par bloc qui la montre | une `StoryDoc` par instance (`<id>`, `<id>--<n>`) |
| bloc story (cadre, canevas, voile) | persos de la story parente ; les persos de premier niveau de la story montrée visent le canevas par `move` |
| item | perso |
| KF | occurrence nommée sur la track de la story + action de même nom sur le perso |
| intro du bloc = zéro de la story | racine `<instance>:start` de l'arbre d'eventimes de l'instance (T-1) |
| fin de la story | occurrence `<instance>:end` (T-2) |
| lancement de B par A | date de `<B>:start` calculée au build depuis `<A>:end` (T-3) |
| événement extérieur (feu rouge) | eventime de scène, track globale, reçu par toutes les instances |
| vidéo ou son master | perso média du layout, piloté par ses occurrences ([media-sync](../../codplay/specs/media-sync-v2-spec.md)) |
| marqueur fixe | instant d'Editor, dans le temps de sa story ; aucun objet CodPlay propre |
| cue, événement (voix, langue) | occurrence d'une référence distincte, sur sa track (T-1, tracks multiples) |

## Décisions acceptées

- **Layout** `scene-layout` : `StoryDoc` du niveau scène ; sa racine est la capsule racine, matérialisée par le perso
  `list` racine. Seuls des blocs story y sont admis ; exceptions : la vidéo master, rattachée par son son, et l'item
  sous-titres de chaque master, placé au-dessus des stories. Masters jamais simultanés ; ils peuvent se suivre.
- **Story** : existe indépendamment de ses blocs (collection des stories : identité, libellé, arbre d'items propre ;
  les items de premier niveau portent leur story). Une story détachée reste dans la scène, non compilée.
- **Bloc story** : item dédié (`Item.<typeDef>`, comme la capsule), mêmes circuits que tout item. Il compile en persos
  de la story parente (cadre, canevas, voile) ; la story qu'il montre occupe toute la surface du canevas, sans grille
  ni zones. Son intro est le zéro de l'instance (T-1).
- **Compilation** : une `StoryDoc` par instance ; la première instance garde les identifiants des items (c'est celle
  que l'auteur édite), une copie suffixe les siens.
- **Instances** (utilisateur, 18 déc.) : l'instance est unique et matérialisée dans le graphe, sans ambiguïté : un
  bloc qui montre une story. Une story montrée par plusieurs blocs a une seule édition. Le graphe offre aussi
  « Dupliquer » : une copie qui devient une story distincte.
- **Nouvelle scène** : layout et Story 1 (bloc de toute la surface, qui dure la scène) créés dès la création, Story 1
  éditée.
- **Transfert d'items** vers un bloc : par `attachItem` ; les instants de scène sont conservés et convertis en temps
  local ; un KF hors de la fenêtre du bloc devient indisponible (B-9).
- **Édition d'une story fille** : une seule story éditée à la fois. Scène : contexte parent atténué, non éditable,
  masquable. Timeline : contexte réduit à une ligne de fond, vue centrée sur la fenêtre du bloc avec une marge, bornes
  du bloc éditables. Lecture : bornée au bloc par défaut ; la tête placée avant l'intro fait partir de ce point.
  Une story `cadre` s'édite sur son propre canevas, qui remplit le stage, sans contexte.
- **Cloisonnement** (utilisateur, 18 déc.) : au niveau parent, on manipule le bloc, pas son contenu ; on n'accède aux
  items d'une story imbriquée qu'en ouvrant cette story. Un bloc, imbriqué ou non, se réfère toujours à la racine de
  la story à laquelle il appartient : ses KFs sont dans le temps de cette story, jamais converti en temps de scène.
- **Repères des KFs** (utilisateur, 18 déc.) : deux systèmes cohabitent. Les marqueurs temporels fixes (un instant,
  « 2,5 s ») et les cues et événements, dont le temps dépend d'une référence distincte (une voix, une langue). Ceux-ci
  sont privilégiés pour l'i18n et, en général, pour caler une animation sur une voix.
  Ouvert, à éclaircir avec l'intégration des sons et surtout des cues (étape 3) : appartenance des repères à la
  scène ou à la story ; les deux accès, interne et niveau scène, se défendent (utilisateur, 18 déc.). Caler sur des
  événements plutôt que sur des repères fixes change beaucoup le rendu d'une story. Aujourd'hui : repères de scène
  (commandes de document), refusés dans une story de contenu (`validateMarkerLinks`).
- **Événements extérieurs** : eventime de scène, à un instant unique, reçu par chaque instance quel que soit son
  état (ex. « passe au rouge » émis par le master).
- **Navigation** (utilisateur, 9 déc.) : onglet « Scène » du menu gauche : liste, ouverture, création, duplication
  des stories ; complément de la vue graphe. Lien « Story depuis la sélection » dans cet onglet (18 déc.).
- **Graphe = relations temporelles** (utilisateur, 19 déc.) : un nœud par instance ; le layout n'est pas un nœud, c'est
  le contexte général de la scène ; les nœuds se déplacent à la main (places gardées le temps de la page, hors document). Sorties : les
  repères temporels de la story (`end`, fin de son master, principalement ; marqueurs et cues ensuite) ; entrée
  unique `start`, l'intro. Un lien = un repère relié à
  l'événement `start` d'une autre story (action 7) ; tirer relie, cliquer détache. Une story est enfant d'un bloc
  ou suiveuse d'une autre, jamais les deux (utilisateur, 19 déc.) : une story montrée par un bloc d'une autre story
  tient son début et sa fin de l'intro et de l'outro de ce bloc, dans la story parente ; seules les stories montrées
  par le layout se suivent. D'autres possibilités viendront avec les actions et modifieront ce graphe. Les cues propres du layout (ceux de ses masters) sont représentés comme le propose le BDC Avatar d'Elcé : le mot seul, choisi dans le transcript, référencé par son occurrence (utilisateur, 20 déc.). L'accroche géométrique (un bloc montre une story) est au mieux une information
  affichée, pas une interface ; elle pourra le devenir, c'est secondaire.
- **Lancement** (utilisateur, 18 déc.) : le lancement d'une story par une autre est un événement intentionnel, le
  même quelle qu'en soit la source (fin de story, clavier, clic). Premier lien : la fin de A lance B ; B garde sa
  durée. L'intro du bloc de B suit la fin de A : non déplaçable à la main tant que le lien existe ; la chaîne suit ;
  supprimer le lien libère l'intro à sa place. Plus tard : la durée viendra du master ; des stories s'ajouteront en
  calques par une action de l'auteur.

## Forme temporelle d'une instance (**Fixe**, utilisateur 18 déc.)

Proposition, déduite du modèle CodPlay ci-dessus ; elle remplace les dates absolues que le Builder écrit aujourd'hui
(`levelPreRollMs + keyframe.timeMs`, `build-scene.ts`) pour les stories de contenu.

- **T-1** — chaque instance d'une story de contenu écrit sur sa track un seul arbre : la racine `<instance>:start`,
  et les occurrences de ses KFs en enfants (`startAt ≥ 0` à chaque nœud, relatif à son parent : `isValidEventime`,
  `codec.ts` ; le build CodPlay ne le vérifie pas, le Builder le garantit). Le zéro d'Editor n'est pas celui du
  lecteur : le Builder en tient compte, comme pour la scène (utilisateur, 18 déc.). La racine est au zéro lecteur de
  l'instance (intro du bloc moins l'avance de pré-roll propre à l'instance, `level.bounds.preRollMs`) ; un enfant est
  à son instant local d'Editor plus cette avance. L'auteur ne voit aucun changement. Le contenu de la story ne dépend plus de
  l'endroit où elle démarre : c'est l'arbre qu'une insertion ancrée posera tel quel quand un clic lancera la story
  (interactions). Le layout garde la forme actuelle (son zéro est celui de la scène).
- **T-2** — l'arbre porte l'enfant `<instance>:end` à la durée de l'instance : la sortie que montre le graphe.
- **Tracks multiples** (utilisateur, 18 déc.) : une story peut piloter plusieurs tracks ; c'est le support des voix et
  de l'i18n. Une voix a une durée variable selon la langue : l'enchaînement de stories reste lié à un événement, et
  la date de `<A>:end` dépend de la track active. Comportement attendu (utilisateur, 18 déc.) : voix de A de 4 s en
  français et 5 s en anglais, titre de B à 1 s de son début → B démarre à 4 s et le titre paraît à 5 s en français,
  B à 5 s et le titre à 6 s en anglais.
  Forme retenue (utilisateur, 18 déc.) : ce qui ne dépend pas de la langue reste sur la track de la story ;
  pour chaque langue, le Builder écrit sur une track de langue les arbres dont la date en dépend (`<A>:end`, l'arbre
  `<B>:start` et ses enfants, qui gardent la track de leur racine) ; changer de langue active sa track
  (`track:activate`/`track:deactivate`, comme `quiz-series`). L'i18n est la raison principale des animations par
  événements (utilisateur, 18 déc.) : une animation est une action déclarée une fois sur le perso, sélectionnée par
  le nom de l'occurrence ; seules les occurrences (nom et date) changent d'une langue à l'autre. L'auteur n'édite
  qu'une fois le contenu de B.
  Premier état, sans voix ni langue : une seule track, T-1 à T-3 tels quels ; les tracks de langue viennent avec
  l'étape 3.
- **T-3** — lien temporel A → B, départ déterministe : la date de `<B>:start` est celle de `<A>:end`, calculée au
  build. Aucune règle `listen` ni strap : un fait daté ne passe pas par `listen`. Les persos du bloc de B (layout)
  gardent leurs propres occurrences, aux mêmes instants.

## Reporté

- **Instances alignées sur les pratiques établies** (direction retenue, utilisateur, 22 déc.) : référence par
  défaut, instancier ou dupliquer, overrides locaux limités, rupture explicite du lien, variantes (points 1 à 5 de
  la [note](./notes/finalisation/scenes-et-stories-reutilisables.md#pratiques-établies)). Points 1 et 2
  acquis ; 3 à 5 à planifier, avec un possible aménagement important du modèle.
- Relations temporelles étendues aux actions (utilisateur, 19 déc.) : un événement pourra aussi déclencher
  des actions, par le même circuit (le `name` de l'événement choisit l'action de même clé).
- Avec les interactions : sources immédiates (clavier, clic) par `listen`, l'arbre `<B>:start` inséré ancré au temps
  du déclencheur (même arbre que T-1) ; isolation et remise à zéro (`active`/`reset` sur `enter`, `leave`, `reset`).
- Réception d'un événement extérieur par une story (entrée → changement d'état) : suppose des **définitions
  d'actions** (animations rattachées à une action, non à la timeline). À concevoir séparément.
- Autres sources de lancement : cue du master, marqueur (chacune une occurrence reliée de la même façon).

## Exécution

Lire d'abord : les specs CodPlay citées plus haut, puis [modèle de document](../specs/editor-document-model-spec.md),
[intégration V2](../specs/editor-v2-integration-spec.md), [persistance SQLite](../specs/editor-sqlite-persistence-spec.md),
[cues et marqueurs](../specs/sequence-editor-v2-cues-markers-spec.md).
Règles : aucun changement de `packages/codplay` ; commandes documentaires par la façade (`app/commands/facade.ts`) et
`EditorActionsFacade` ; coordination par états XState ; longueurs en cqw ; pas de `getBoundingClientRect` ; tests
depuis `packages/editor` ; specs mises à jour après validation Safari et revue de l'utilisateur. Chaque action se clôt
par : tests ciblés, suite Editor, `tsc`, build, Safari MCP sur une copie de scène (scène active vérifiée), revue
manuelle.

### Action 1 — Lecture d'un fragment de séquence — fait

Plage tracée sur la règle et lue par la timeline, arrêt borné (`clampPauseTimeline`), boucle (`loopPlayRange`,
`restartPlaybackAt`). Preuve : `tests/sequence-editor/play-range.spec.ts`. Reste : report dans la spec de la timeline.

### Action 2 — Modèle multi-story — fait, sauf adaptation des scènes

Fait (`tests/story-model/`, `tests/app/persistence/`) : `ItemType` `'story'`, `EditorScene.stories`, `Item.storyId`
(premier niveau), `Item.storyBlock`, `Zone.storyId` ; `scene-layout` implicite ; `validateStories` au chargement et à
la sauvegarde ; migration `20261209090000_add_stories` ; scène neuve (`tests/story-model/new-scene.spec.ts`).
Reste :
- adapter les scènes de la base locale par l'API Editor (jamais `.editor-data`) : leurs items de premier niveau
  passent dans Story 1, sous un layout et un bloc ; adaptateur jetable déjà essayé sur une copie (dix scènes validées
  et compilées par `CodPlay.build()`) ; serveur de dev requis ;
- refuser l'enregistrement d'un document sans `stories` (décidé 18 déc. : une scène neuve a toujours layout et
  Story 1), après l'adaptation des scènes de la base ; la trentaine de tests qui enregistrent un document à racine
  unique passent à des documents complets ; les vues d'une story, jamais enregistrées, restent sans `stories`.

### Action 3 — Opérations de façade — fait, sauf une entrée d'interface

Fait : `createStory`, `createStoryBlock`, `attachStory`/`detachStory` (commandes de document, refus d'un cycle),
`duplicateStory`, `createStoryFromItems` (`tests/story-model/story-from-items.spec.ts`), cloisonnement de la sélection
et des commandes, repères en commandes de document.
Reste : lien « Story depuis la sélection » dans l'onglet « Scène » (appelle `EditorActionsFacade.createStoryFromItems`).
Décidé (18 déc.) : un bloc imbriqué se cale sur les repères de la story à laquelle il appartient, pas sur ceux de la
scène ; aucune conversion de temps (voir « Cloisonnement » et « Repères des KFs »).

### Action 4 — Builder

Fait (`builder-v2/build-scene.ts`, `story-blocks.ts`, `story-docs.ts` ; `tests/builder-v2/stories.spec.ts`,
`story-docs.spec.ts`) : vue d'une story à racine unique (`storyView`) lue par tous les circuits ; bornes par story ;
une `StoryDoc` par instance ; bloc compilé en cadre, canevas et voile ; preuves en vraie instance CodPlay (bloc de 2 à
4 s, items de 2,5 à 3,5 s ; copie de 6,5 à 7,5 s).
T-1 et T-2 faits (18 déc.) : `instanceTree` (`build-scene.ts`) écrit chaque instance de story de contenu comme un
arbre `<instance>:start` (au zéro lecteur : intro du bloc moins l'avance de l'instance) → occurrences relatives →
`<instance>:end` à la durée ; diagnostic bloquant `EDITOR_V2_STORY_TIME_BEFORE_ZERO` si une occurrence précédait le
zéro. Layout inchangé ; sonde du pont et B-9 inchangés (instants de scène). Preuves (`tests/builder-v2/stories.spec.ts`) :
forme de l'arbre, `end` à 4 s, enfants ≥ 0, aller-retour par le codec CodPlay ; vraie instance CodPlay : mêmes
instants qu'avant (bloc de 2 à 4 s, texte de 2,5 à 3,5 s) ; suite Editor, `tsc`, build.
Reste : revue manuelle (Safari fait sur la démo multi-story : scène compilée, chaîne de stories).

### Action 5 — Vue d'édition d'une story fille

Fait : story éditée (état du contrôleur), ouverture par l'onglet « Scène » ; voile de contexte (`story-blocks.ts`,
`scene-player-bridge.ts`) ; boîte du bloc et sélection au pointeur (Alt-clic) validées Safari.
Reste :
1. réglage « atténué / masqué » du voile, à côté de « Afficher les zones » (hors document et hors historique) ;
2. timeline : ligne de fond du contexte (bloc et master du parent) ; vue centrée sur la fenêtre du bloc avec une marge
   (constante de config) ; plage de l'action 1 posée sur cette fenêtre.
Acceptation : Safari — ouvrir une story fille, contexte atténué puis masqué, éditer un item, déplacer une borne du
bloc, Play limité aux bornes, retour au parent.

### Action 6 — Cadre-conteneur du bloc story (étapes 1 et 2 faites)

Deux rôles d'une story (utilisateur, 9 déc.) : la diapo (mode `scène` : la story reste à l'échelle de la scène) et
l'asset (mode `cadre` : le cadre est un contexte de dimensionnement). Noms provisoires. Le mode est une propriété de la
story (`StoryDef.sizing`). Toute story naît en mode `scène` ; « rendre autonome » (terme provisoire) la passe en
mode `cadre` et pose le cadre sur l'emprise de son contenu, en un seul Undo, sans que rien ne bouge à l'écran.
Forme : le bloc est le cadre (il coupe) et porte un canevas de la taille de la scène qui reçoit les persos de la
story ; en mode `cadre`, le canevas est mis à l'échelle et centré par `scale` et `translate` calculés au build.
CodPlay convertit les longueurs de pose sur la largeur de la racine de l'instance
(`resolveRootNumericLengthScale`) : seule une transformation les met à l'échelle. Ancrage : canevas centré dans le
cadre, décalé par `Decor.contentOffset` ; `keepStoriesInResizedFrames` compense un redimensionnement ;
`previewedCanvasFit` pendant le geste.
Fait : 1. Builder (cadre + canevas) ; 2. parent du pont Décor (`captureParentTransform`).
Reste : 3. paramètres k, dx, dy dans le décor du bloc ; 4. « rendre autonome » (mode + « Ajuster à l'emprise ») ;
5. cadrage à la souris (`image-framing`) ; édition d'une story `cadre` sur son propre canevas.
Décidé (utilisateur, 18 déc.) : mode par défaut `scène` ; à ce niveau, la story se comporte comme un média : son
contenu suit le cadre et est coupé hors du canevas.
Acceptation par étape : test du Builder (DOM réel) ; CS juste avec un cadre déplacé, réduit, de ratio ≠ 16/9 ; Safari.

### Action 7 — Lien temporel : un repère relié à un événement (dépend de T-1 à T-3, **Fixe**)

Principe (utilisateur, 19 déc.) : les repères temporels (marqueurs, cues, fin d'une story) créent les eventimes ;
les KFs en sont les applications. Dans Editor, on relie un repère à un événement, jamais un KF à un autre KF ni une
story à une autre. Le lien temporel est ce même geste : l'intro du bloc de B (l'événement `<B>:start`) est reliée au
repère `end` de A. Aucune notion ni commande de « lancement ».

1. **Une seule référence vers un repère** (utilisateur, 19 déc.) : `Keyframe.markerId` devient
   `Keyframe.referenceId`, qui désigne un repère quel qu'il soit : marqueur (son id), fin d'instance, plus tard cue.
   La fin d'une instance est désignée par son bloc, `end:<blockId>` (le Builder la nomme `<instance>:end`) ; elle
   n'est pas stockée : c'est l'outro résolue du bloc (la durée d'une instance est la fenêtre de son bloc,
   `walkStories`). Persistance : colonne `keyframes.marker_id` renommée `reference_id` (nouvelle migration).
2. **Commandes** : `attachMarkerToKeyframe` / `detachMarkerFromKeyframe` (`sequence-editor/commands.ts`) deviennent
   `attachReferenceToKeyframe` / `detachReferenceFromKeyframe`, commandes de document, un Undo chacune ; les
   appelants suivent (le geste de la timeline reste « relier un marqueur »). Refus dans `validateStories`, et
   `canAttachReference` pour le graphe : bloc du repère absent ou non story ; KF relié autre que l'intro verrouillée
   d'un bloc story (premier état) ; portée : le bloc de B et le bloc du repère sont deux blocs du layout (une story enfant d'un bloc ne
   suit pas) ; cycle (A attend B qui attend A).
3. **Résolution** : l'intro reliée est une borne verrouillée dont la date est réécrite depuis le repère (ce n'est
   pas une borne liée de capsule). Après chaque mutation, au niveau du document (après le report de la vue éditée,
   `mutateEditedStory`), les intros reliées prennent la date du repère (les deux blocs sont au layout : temps de scène), dans l'ordre de la
   chaîne ; l'outro et les autres KFs du bloc suivent du même écart (B garde sa durée), ce que
   `followResolvedBounds` ne fait pas pour une borne verrouillée. Aucun geste ne déplace une intro reliée ; la
   détacher la laisse à sa date. Le marqueur garde son circuit (`moveMarker` réécrit les KFs reliés).
4. **Builder** : T-3 en découle : la racine `<B>:start` reçoit la date résolue, égale à celle de `<A>:end`.
5. **Graphe** (`app/story-graph/story-graph-data.ts`, `packages/authoring/story-graph`) — **codé, Safari fait, en
   attente de revue** : décision (utilisateur, 19 déc.) : les fils de placement sont conservés, plus discrets, et
   gardent leur geste (rattacher/détacher) ; les liens temporels sont des fils d'un style distinct. Les nœuds restent
   par story ; une story montrée par un seul bloc du layout a des signes de début (entrée) et de fin (sortie), sans libellé. Une
   story enfant d'un bloc, ou montrée par plusieurs blocs, n'en a pas (premier état ; le nœud par instance reste à faire avec les
   instances multiples). Tirer `Fin` → `Début` appelle `startStoryAtEndOf` (façade, après `canAttachReference`,
   refus silencieux) ; cliquer le fil appelle `releaseStoryStart`.
Acceptation : tests de commandes (relier, refus, cycle, Undo/Redo, chaîne qui suit, détacher ; marqueurs inchangés),
aller-retour SQLite,
Builder (`<B>:start` à la date de `<A>:end`) ; vraie instance CodPlay : un item de B à 500 ms locales paraît à fin de
A + 500 ms en Play et après un Seek, et suit un déplacement de la fin de A ; Safari : tirer et supprimer un lien,
chaîne suivie dans la timeline ; revue manuelle.

## Annexe — réalisé, en attente de revue (à reporter dans les specs après validation)

- **Édition à travers la vue** : `story-model/edited-story.ts` : `editedScene` (vue de la story éditée),
  `mergeEditedScene` (ce que la commande a fait à la story rejoint le document : premiers niveaux et zones de racine
  créés donnés à la story, `storyId` retiré d'un item qui entre dans une capsule, réglages de racine de la story,
  décors et contenus encore utilisés ailleurs conservés, durée de scène préservée), `defaultEditedStoryId`. Contrôleur
  central : `editedStoryId`, `EDITED_STORY_SET` (sélection vidée, annoncé comme un commit), `RUN_COMMAND` et
  `RUN_TRANSACTION` appliqués à la vue puis refondus (un commit, un Undo). Timeline, pont Décor, sélection, façade de
  création, menu et panneau lisent `editedSceneOf(context)` ; player, historique et persistance lisent le document.
  Preuves : `tests/story-model/edited-story*.spec.ts`, `tests/controller/edited-story.spec.ts`.
- **Onglet « Scène »** (validé Safari) : `app/layout/story-tab/` — liste (layout, stories, « non utilisée »), ouvrir,
  créer, dupliquer ; tuile « Story » de l'onglet « Créer » (désactivée sans `stories`) ; verrou pendant Play, tracé et
  changement de scène ; rattacher/détacher reste au graphe. Preuves : `tests/app/story-tab.spec.ts`,
  `tests/app/menu-tabs.spec.ts`, `tests/guards/story-block-class.spec.ts`.
- **Boîte du bloc** (validé Safari) : géométrie de son décor (`STORY_BLOCK_GEOMETRY` à la création), non forcée par le
  Builder ; sans géométrie, toute la place de son parent. Non vérifié : un bloc dans une racine en grille fine.
- **Sélection au pointeur** (validé Safari) : un clic simple ne prend jamais un bloc story ; l'Alt-clic parcourt en
  cycle les items empilés (Alt+Maj en sens inverse), y compris depuis le corps du cadre de sélection. Preuve :
  `tests/story-model/scene-selection-stories.spec.ts`.
- **Voile de contexte** : le Builder place un perso `editor-story-veil` juste avant chaque bloc, dans le même parent et
  au même rang d'empilement, sans `attr`, action ni pointeur ; frère du bloc, il ne suit pas son fondu d'entrée.
  L'hôte porte `editor-edit-<story>` ; la feuille de scène, bornée à l'hôte (`:scope`), colore (`CONTEXT_VEIL_BACKGROUND`)
  les voiles des blocs qui mènent à la story éditée (`:has`). Aucune reconstruction au changement de story.
- **Instances** : `resolveStoryInstances`, une résolution par bloc (bornes propres, temps ancré sur l'intro de son
  bloc) ; une copie suffixe ses ids de persos (`<id>--<n>`, placements suivis) et n'a pas `data-item-id` ;
  `data-item-id` garde le préfixe `story-main:` ; le pont Décor vise la vraie `StoryDoc` (`storyDocIdOfItem`) ;
  pré-roll : le plus long des instances. Limite : KFs indisponibles (B-9) et gestes suivent la première instance.
- **Story depuis des items** : une transaction, un Undo : `createStory` (reprend la racine de la story source) +
  `createItem` / `assignType` / `attachStory` (bloc de la durée des items : intro à leur premier instant, outro
  verrouillé à leur dernier, lié s'ils vont jusqu'à la fin de la story, juste au-dessus du plus haut d'entre eux) +
  `moveItemsToStory` (items de premier niveau avec leur sous-arbre ; borne liée d'abord verrouillée à son instant
  résolu, puis chaque KF perd l'intro du bloc ; zones de racine suivies, refus si un item restant les partage ; KF lié
  à un repère détaché). `mutateTransaction` enchaîne commandes de document et de story éditée.
- **Repères** : `moveMarker`, `removeMarker`, `removeMarkerTrack` sont des commandes de document ; `validateStories`
  refuse un KF d'item de story de contenu lié à un repère.

## Invariants

- Aucun changement de `packages/codplay` ; toute notion d'Editor se compile en notion CodPlay existante.
- Le bloc story est un item : mêmes circuits que tout item (sélection, KFs, décors, historique, persistance).
- Le contenu d'une story ne dépend pas de l'endroit où elle démarre (T-1).
- Le son n'est pas un item ; il reste hors de cette tranche.
