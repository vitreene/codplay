# Machines implicites — plan d'intervention

Statut : **Fixe** (l'utilisateur a validé l'ordre le 11 déc. et m'a confié les décisions restantes) ; les sept points sont réalisés, revue de l'utilisateur en attente. Un seul repère : le numéro du point, qui
est aussi son rang d'exécution. Les preuves (fichiers et lignes) sont dans la [note](./notes/2026-12-11-machines-implicites-inventaire.md),
sous les mêmes numéros. Le [plan du graphe](./2026-12-07-editor-rete-poc-plan.md) est suspendu jusqu'à la fin du point 4.

## Principe

Un mode, une vue ou une phase de geste est un état de la machine du contrôleur (ou d'une machine dédiée), jamais un
drapeau local copié d'un composant à l'autre. Les composants lisent l'état ; ils ne le recalculent pas.

## Invariants

- Aucun changement de comportement visible, sauf celui que le point annonce.
- Rien dans `packages/codplay` ni dans `authoring/selection-frame` (cœur et bibliothèque partagée).
- Coordination par états et événements de machine, jamais par rappel ni promesse entre ponts.
- Chaque point se clôt par : tests ciblés, suite Editor, `tsc`, build, Safari (procédure du navigateur), votre revue ;
  la spec ([intégration V2, « Sélection, phases et lecture »](../specs/editor-v2-integration-spec.md)) n'est mise à
  jour qu'après cette validation.

## Les points, dans l'ordre

**1. Fixer le comportement actuel des outils de la scène.** — *Fait.* `tests/scene-tools/` : le tableau passe sur la vraie machine et les vrais ponts (cadre, surcouche de trajectoire, surcouche de zones, palette, éditeur de capsule, commandes de création, sélection au pointeur).
Tests, sur la vraie machine et les vrais ponts : pour chaque état (lecture, création, mode zone, geste d'édition,
graphe) et chaque outil (cadre de sélection, surcouche de trajectoire, éditeur de capsule, surcouche de zones,
palette, commandes de création, sélection au pointeur), l'outil est-il suspendu ou actif ? Acceptation : le tableau
passe sur le code actuel ; la colonne « graphe » est écrite avec l'attendu et reste en échec tant que le point 2 n'est pas fait.

**2. Une seule règle « la scène est suspendue ».** — *Fait, validé dans Safari ; revue de l'utilisateur en attente.*
Aujourd'hui elle est recalculée à la main en plus de huit endroits, avec des formules qui diffèrent ; l'état `graph`
n'est lu que par une partie. Intervention : une règle unique dans le contrôleur, lue par tous ; les copies locales
(`suspended`, `disabled`) ne sont plus que des projections alimentées par une seule souscription.
Décision prise (utilisateur, 11 déc.) : la distribution et la portée des outils relèvent d'une machine ; la règle est
donc portée par les états du contrôleur (étiquettes sur `playing`, `creating` et `graph`, interrogées par tous), pas par
une fonction écrite à part. Ma lecture, à confirmer : le mode d'outil (`authoringMode`, aujourd'hui un champ de contexte
lu dans les formules) entre aussi dans la machine, de sorte que « quel outil est actif, et où » se lise entièrement
dans son état.
Réalisé : étiquettes `toolsOff` (`playing`, `graph`), `sceneHidden` (`graph`) et `tracing` (`creating`) sur les états ;
signal `toolsOffChanged` émis à l'entrée et à la sortie de `playing` et de `graph` ; règles dans un seul module
(`controller/scene-tools.ts`) lues par le pont de décor, la surcouche de zones, la région Décor et la sélection au
pointeur. Choix qui m'a été confié : le mode d'outil (`authoringMode`) reste un champ du contexte de la machine, lu à un
seul endroit, le module de règles ; en faire des états parallèles obligerait à réécrire toutes les lectures
`matches(...)` du contrôleur. Acceptation : le tableau du point 1 passe en entier, graphe compris ; plus aucune formule
« lecture ou création ou mode zone » dans le pont de décor ; vérifié dans Safari (cadre, surcouche, zones, palette
suspendus avec le graphe et pendant la lecture, rendus au retour ; révision de la scène inchangée).

**3. Le panneau de l'inspecteur dans la machine.** — *Fait, validé dans Safari ; revue de l'utilisateur en attente.*
Aujourd'hui le composant le garde, puis le recopie dans le pont par un rappel. Intervention : un état du contrôleur, lu
par le composant et par la surcouche de zones ; suppression du rappel et de la copie.
Décision prise (par moi, sur délégation de l'utilisateur) : le contrôleur a déjà un emplacement « panneaux ouverts »
(`openPanels`) que seuls ses propres tests utilisent ; je crée un champ « panneau affiché » et je supprime l'ancien
emplacement, dont la sémantique (plusieurs panneaux ouverts) n'est pas celle d'un panneau affiché.
Réalisé : `controller/inspector-panel.ts` (cible du panneau, panneau par défaut, panneau affiché) ; le contrôleur tient
`inspector` dans son contexte, le recalcule après chaque événement par une transition sans événement à la racine, et
reçoit `INSPECTOR_PANEL_SET` ; la région et la surcouche de zones le lisent ; le rappel `setInspectorPanel` et la copie
du pont sont supprimés, ainsi que l'emplacement `openPanels` et ses événements. Acceptation : changer de panneau change
la surcouche de zones comme avant (test `tests/scene-tools/inspector-panel-zones.spec.ts`) ; plus de rappel entre la
région et le pont ; vérifié dans Safari sur une copie de test (scène sans sélection, capsule, onglets, bloc simple ;
révision inchangée).

**4. Le geste de déplacement de bloc et la visibilité des zones.** — *Fait, validé dans Safari ; revue de l'utilisateur en attente.*
La visibilité des zones combine sept sources, dont deux hors machine (le panneau, réglé au point 3, et un drapeau posé
par des rappels pendant le déplacement d'un bloc). Intervention : établir d'abord si ce geste lève déjà la phase
d'édition de la machine, sinon la lever ; supprimer le drapeau et les rappels ; faire de la décision de visibilité une
fonction pure d'un instantané de la machine, testée en tableau. Réalisé : le geste commençait déjà une phase d'édition de la machine, mais au premier aperçu ; le drapeau couvrait
aussi l'instant entre l'appui et le premier mouvement. La machine gagne donc l'état `blockMovePressed` (appui sans
mouvement) et le sous-état `editing.blockMove`, tous deux portant l'étiquette `blockMove` ; événements
`BLOCK_MOVE_PRESSED` et `BLOCK_MOVE_RELEASED`. `editing` devient un état composé (`free`, `blockMove`) : les deux tests qui
comparaient sa valeur brute lisent désormais `matches('editing')`. La décision de visibilité des zones est la fonction
pure `zoneOverlayState` (`bridges/decor-edit/zone-overlay-state.ts`), testée en tableau ; la surcouche de zones ne
reçoit plus de rappels ni de drapeau. Acceptation tenue : visibilité identique sur tous les cas du tableau ; vérifié
dans Safari sur une copie de test : l'appui sur la commande de déplacement montre les cibles, le relâchement sans
mouvement les masque, un déplacement les montre, Échap les masque, révision inchangée.
Constat hors périmètre, reproduit le 12 déc. avec de vrais événements souris, identique sur la version commitée (HEAD) : après un déplacement de bloc validé, un second déplacement annulé par Échap en cours de glissement laisse le contrôleur hors de `idle` (Play ne démarre plus, même après avoir sélectionné un autre item) ; un déplacement annulé sans déplacement validé avant revient à `idle`. Corrigé le 12 déc. : l'annulation du déplacement d'un bloc (pointeur annulé, commande masquée sous le pointeur) n'envoyait pas la fin du geste à la session, contrairement à la validation et à l'annulation du cadre ; `SceneOverlays` l'envoie maintenant (tests `block-move-gesture.spec.ts` : annulation par le pointeur, annulation après un déplacement validé, Play accepté ensuite ; Safari : après un déplacement validé puis un second annulé par Échap, le contrôleur revient à `idle` et Play démarre).

→ À la fin du point 4, le plan du graphe reprend : le premier état (lecture seule) est déjà réalisé, le second
(attacher et détacher) suit sur un état `graph` lu par tous les outils.

**5. Le pont de décor.** — *Fait pour l'origine d'un changement et la coalescence du redimensionnement, validé dans Safari ; revue de l'utilisateur en attente.*
Le pont possède déjà une machine pour la session d'édition (geste, registre des éditions, édition temporaire en attente,
aperçu actif, candidat de commit, présentation). Lecture complète faite ; ce qui était encore une phase hors machine :
- *l'origine d'un changement* (`lastObservedScene`, `lastSelectionKey`) : le pont reconstituait seul si un
  `sceneCommitted` venait d'un changement de sélection ou d'une mutation du document. Réalisé : le contrôleur tient ce
  qu'il a présenté en dernier (`observed`) et l'événement porte `sceneChanged` et `selectionChanged` ; `selectionKey` et les
  deux variables du pont sont supprimés ; le pont lit les deux indicateurs ;
- *la coalescence du redimensionnement* (`resizeProjectionQueued`) : devient la région `resize` (`idle`/`queued`) de la machine
  de session, qui émet `resizeProjectionRequested` ; le pont ne garde que l'identifiant de l'image d'animation (une ressource
  du DOM, pas un état).
Non touchés, et pourquoi : `frameTarget`, `authorFramePx`, `displayFramePx`, `frameLogicalValue`, `activeMotion` sont la
projection courante (des valeurs recalculées par chaque projection), la phase qui les gouverne (geste, édition en attente,
aperçu, présentation) est déjà dans la machine de session. `lastKnownTimelineMs` n'est pas une copie de la tête de lecture
du séquenceur : c'est le dernier temps demandé au lecteur (signal `seek`). Les deux coïncident quand le séquenceur déplace
la tête (il met sa valeur à jour avant d'émettre) mais pas pour une capture de keyframe différée, qui demande au lecteur le
temps de la capture sans bouger la tête (`sequence-editor-bridge.ts`, `captureSeekRequested` → `requestSeek`). La remplacer
par `coordination.getAuthorTimeMs()` changerait le temps lu par le pont pendant cette capture ; elle reste donc une donnée du
pont (lu dans le code, non exécuté).
Acceptation tenue : tests du pont inchangés ; tests nouveaux (`tests/controller/scene-committed-origin.spec.ts`, région `resize`
de `tests/app/decor-edit-session-machine.spec.ts`) ; Safari sur une copie de test : une édition de palette en attente est
validée par un changement de sélection, par un renommage (le document final porte les deux) et par un déplacement de la tête ;
le redimensionnement de la fenêtre garde le cadre et la trajectoire alignés, l'édition en attente est conservée ; lecture et arrêt
sans erreur ; révisions des scènes de l'utilisateur inchangées.

**6. La barre de lecture.** — *Fait, validé dans Safari ; revue de l'utilisateur en attente.*
La boucle (`loopRestarting`, levé jusqu'à la fin d'une promesse), le relais de la tête de lecture au lecteur (`lastPlayheadMs`,
comparé dans le `render`) et le bouton Stop (une condition à cinq termes) décidaient hors de la machine de la timeline.
Réalisé : la machine garde `relayedMs` (dernière date confiée au lecteur) et `loopRestarting`, et émet ce qu'elle demande au
lecteur (`playheadRelayed`, `loopRestartRequested`, `pauseRequested`) ; le montage les traduit en appels de transport et ne
garde plus aucun drapeau. Une transition sans événement à la racine relaie une date auteur non encore confiée au lecteur,
quelle qu'en soit la cause (Seek, sélection d'un keyframe, chargement) ; `PLAYHEAD.RECONCILE` adopte la date sans la relayer ;
le montage demande son premier relais par `PLAYHEAD.RELAY`, comme le faisait le premier rendu. Stop devient `PLAYHEAD.STOP` :
le montage ne rapporte que les faits du lecteur (immobile et présentant déjà cette date), la machine garde la mémoire et
décide. La fin de lecture est `PLAYBACK.END_REACHED` : la machine choisit redémarrage (une fois, tant que le précédent n'est
pas fini, `LOOP.RESTART_DONE`) ou pause. Choix qui m'a été confié : `loopRestarting` est un champ du contexte, pas un état
de la valeur de la machine, qui reste non parallèle (le montage compare `value` à `'idle'`) ; même choix qu'au point 2 pour
`authoringMode`. Acceptation tenue : tests de la timeline, du pont de scène (boucle et Stop sur le vrai lecteur et le vrai
contrôleur) inchangés ; nouveaux tests `tests/sequence-editor/playback-phases.spec.ts` ; Safari sur une copie de test :
lecture jusqu'à la fin de la scène (pause à 5,0 s), Stop puis second Stop (0,0 s), plage posée par les icônes `[` et `]`,
boucle (la date repasse sans cesse de la fin au début de la plage, lecture maintenue), pause, Stop au début de la plage,
sans boucle (pause à la fin de la plage), déplacements de la tête après la fin de lecture suivis par la scène ; révisions de
vos scènes inchangées.

**7. La file d'enregistrement.** — *Fait, validé dans Safari ; revue de l'utilisateur en attente.*
Six champs de `EditorScenePersistence` (`status`, `deletingSceneId`, `pendingSnapshots`, `writeQueues`, `activation`…) dessinaient des
états jamais nommés : attente, écriture, activation, suppression, erreur.
Décision prise (par moi, sur délégation) : machine dédiée, `app/persistence/persistence-machine.ts`, en deux machines. `sceneWriterMachine`,
une par scène (`idle`/`writing`) : une requête en vol, les instantanés qui arrivent pendant ce temps remplacés par le plus récent,
écrit ensuite ; elle émet `written` (avec `superseded` quand un plus récent attend) et `writeFailed`. `persistenceMachine`, parallèle :
`outcome` (`ready`/`warning`/`error`, avec le message), `activation` (la dernière scène chargée remplace une activation en cours) et
`deletion` (une suppression à la fois, refusée tant que le résultat est une erreur). La classe garde les caches, les révisions et les
requêtes, qu'elle fournit aux machines comme ports ; l'API publique est inchangée (`flush()` attend les écrivains inactifs puis
l'activation ; `getStatus()` et `isDeletingScene()` lisent les états). Acceptation tenue : tests de persistance et de bascule de scène
inchangés ; nouveaux tests `tests/app/persistence/persistence-machine.spec.ts` ; Safari sur deux copies de test : une modification
est enregistrée (révision 0 puis 1, message « Modèle auteur sauvegardé dans SQLite. »), un changement de scène avec une
modification en attente la sauvegarde avant de charger l'autre (révision 2, scène B active), « Nouvelle scène » crée la ligne en base
et l'active, « Supprimer la scène » la supprime et active le remplaçant (message « Scène supprimée. ») ; révisions de vos scènes
inchangées. Non vérifié dans Safari : le parcours d'erreur (arrêter l'API aurait perturbé votre serveur) ; il est couvert par les tests
de conflit de révision et de refus répété.
Le contrôleur ne reçoit plus de promesses : `SceneSwitch` devient une description (`select` ou `delete` d'une scène), le contrôleur
annonce `sceneSwitchRequested` en entrant dans `switchingScene.preparing` (après l'arrêt d'une lecture), et la persistance répond par
événements : `SCENE_LOADED`, `SCENE_SWITCH_ABANDONED`, `SCENE_SWITCH_ACTIVATED`. La façade n'a plus besoin de la persistance
(`selectScene(id)`, `deleteScene(id)`) ; les défauts de scène (`withSceneDefaults`) sont appliqués par la persistance au chargement.
Vérifié dans Safari : changement de scène pendant une lecture (la lecture s'arrête, la scène quittée est sauvegardée, l'autre devient
active), suppression par le menu ; révisions de vos scènes inchangées.

Suite : le découpage du pont de décor en classes est dans le [plan dédié](./2026-12-11-pont-de-decor-decoupage-plan.md) (**Fixe**).

## Observés : traités avec le découpage des fonctions lourdes

Structures réelles, sans bug observé : la poignée de hauteur de la timeline (`AppLayout`), la surcouche de trajectoire (`createMotionOverlay` ;
son orientation est relue dans le DOM alors que `Item.rotationMode` est dans le document), l'état de dessin de l'adaptateur du graphe. Elles
sont dans les fichiers que le [découpage des fonctions lourdes](./2026-12-11-pont-de-decor-decoupage-plan.md) et ses suites reprennent :
leur machine y est faite en même temps que leur découpage, pas avant.
