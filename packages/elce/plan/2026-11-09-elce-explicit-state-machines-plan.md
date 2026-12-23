# Plan — machines à états explicites dans Elcé

**Décisions : Fixe. Avancement : En cours.** Les conversions sont intégrées.
Dans Brave, le sélecteur et son import, le transfert d’accès et le player sont
vérifiés. Il reste à observer `visibilitychange` entre une page cachée et son
retour visible. Le détail est à l’étape 5.

## Objectif

Rendre explicites les cycles de vie Elcé déjà décrits par des contrats vérifiés,
sans changer leur comportement ni leurs interfaces publiques. Les machines
portent les transitions ; les classes existantes gardent les effets navigateur,
IndexedDB, API et player.

## Périmètre et frontières retenues

1. **Session documentaire.** Le `controllerMachine` reste l’unique machine de
   session : ses états `suspended`, `ready`, `projectOperation` et
   `resumeProjectAccess` possèdent déjà la sérialisation des opérations et
   l’accès au document. `ProjectSessionCoordinator.perform()` reste l’adaptateur
   d’effets appelé par cet acteur. Ne pas ajouter de seconde machine de session,
   de second document, ni refondre le coordinateur en propriétaire parallèle.
2. **Verrou de fenêtre.** `ProjectEditorLock` devient une façade d’acteur XState
   pour ses transitions d’attente, acquisition, droit prêt, suspension, perte,
   reprise et exception du sélecteur natif. Web Locks, `BroadcastChannel`, les
   événements du navigateur et les minuteries restent ses effets.
3. **Persistance locale.** `DocumentPersistence` reçoit une machine interne pour
   la restauration, l’écoute des commits, la file d’écriture, la compaction,
   l’échec récupérable et le détachement. La façade retournée par
   `attachDocumentPersistence` garde les mêmes méthodes et résultats.
4. **Synchronisation.** `ProjectSyncCoordinator` reçoit une machine interne
   pour le délai, l’écriture active, le travail regroupé, la suspension, la
   reprise et l’échec. Ses méthodes publiques restent la façade utilisée par la
   session projet et le verrou.
5. **Preview.** La session commune `PreviewSession` et sa machine XState sont
   déjà réalisées et vérifiées. Learning et Quiz Hunt restent leurs adaptateurs.
   `PopupPreviewHost` reste le relais de protocole côté éditeur ; il ne possède
   pas le cycle requête/réponse du lecteur et ne reçoit pas une seconde machine.

## Décisions acceptées

- Réutiliser XState 5, déjà dépendance directe d’Elcé et déjà employé par le
  contrôleur et `PreviewSession`. N’ajouter aucune bibliothèque.
- Garder le contrôleur comme propriétaire du document, de la sélection, de
  l’accès logique et de la sérialisation des opérations de projet.
- Garder `ExclusiveSyncSession` comme propriétaire du droit serveur, de la
  publication complète, de la lecture de révision et de son installation.
  `ProjectEditorLock` ne décide que de l’accès local et des signaux du navigateur.
- Garder les signatures publiques de `ProjectEditorLock`,
  `AttachedDocumentPersistence` et `ProjectSyncCoordinator`. Les acteurs
  internes remplacent les booléens et promesses servant d’état métier ; les
  références à un timer, canal, Web Lock ou promesse d’effet restent des
  ressources d’exécution.
- Ne pas changer le protocole `postMessage`, l’API projet, le format IndexedDB,
  les statuts de synchronisation, les commandes, l’historique ou le comportement
  SCORM.
- Ne pas modifier `packages/authoring/exclusive-sync`, `packages/codplay` ni les
  démos. Leurs contrats et l’intégration réelle d’Elcé restent les frontières
  de validation.

## Invariants à préserver

- L’édition ne devient active qu’après acquisition du verrou local, confirmation
  du droit serveur et installation de la révision confirmée.
- Transfert ordinaire, `blur`, visibilité, réseau, forçage, fermeture de page et
  sélecteur natif gardent leurs séquences actuelles. En particulier, une erreur
  de publication retient le droit quand le contrat l’exige, et l’import accepté
  dans le sélecteur finit avant une suspension ordinaire.
- La persistance garde un seul écrivain par document, attend les écritures
  antérieures, écrit un lot par geste, remplace l’image après trou du journal,
  conserve les blobs de l’historique et compacte au calme ou au détachement.
- La synchronisation garde une seule publication active, publie le dernier
  document après le travail regroupé, transfère ses médias, préserve le
  checkpoint local et les conflits, et attend l’écriture active lors d’une
  suspension.
- Une opération projet continue d’être sérialisée par `controllerMachine`.
  Un échec garde le projet et l’accès courants selon le contrat de session.
- Une réponse de preview reste liée à la session et à la requête actives ; les
  notifications pendant une lecture sont regroupées et le suivi arrêté ne
  remplace pas la lecture courante.

## Étapes

### 1. Frontières et acceptance de référence — Fini

- Prendre les contrats des spécifications propriétaires comme autorité.
- Garder `controllerMachine` comme machine de session existante ; ne pas créer
  de machine de projet concurrente dans `ProjectSessionCoordinator`.
- Considérer la machine de preview comme réalisée ; garder l’hôte popup comme
  transport.
- Porter les tests actuels de chaque frontière comme non-régression, puis
  ajouter des tests de transition ciblés pour chaque acteur introduit. Un test
  isolé ne remplace pas les parcours intégrés acteur → service → API/IndexedDB.

### 2. Convertir `ProjectEditorLock` — Implémenté

- Ajouter la machine au propriétaire existant et faire envoyer des événements
  typés par les callbacks du navigateur et les résultats des effets.
- Modéliser l’attente du Web Lock, l’acquisition et la confirmation du droit,
  l’état actif, la suspension, la perte et la reprise. Garder l’exception du
  sélecteur natif et la demande de transfert comme états ou axes explicites,
  sans réduire leurs règles à un booléen global.
- Retirer les indicateurs métier redondants une fois leurs lectures migrées vers
  l’état acteur. Garder uniquement les handles et tâches d’effets nécessaires.

### 3. Convertir `DocumentPersistence` — Implémenté

- **Acceptance du journal :** après un échec, une écriture déjà en file doit
  aussi remplacer l'image complète. `local-cache-journal.test.ts` couvre ce
  parcours sous le contrat existant de `document-store-spec.md`.
- Ajouter la machine interne sans déplacer la possession du document hors du
  contrôleur ni modifier `DocumentStore`.
- Faire traverser à l’acteur les phases de restauration et d’attachement, les
  commits mis en file, l’écriture sérialisée, la compaction temporisée, l’erreur
  récupérable et le détachement.
- Préserver `flushLocalChanges`, `restoreCurrentDocument`,
  `installServerDocument` et `detach`, y compris l’ordre des remplacements de
  magasin, des sources média et des écritures IndexedDB.

### 4. Convertir `ProjectSyncCoordinator` — Implémenté

- Ajouter la machine interne dans le propriétaire actuel. Le coordinateur garde
  les façades `schedule`, `waitUntilCurrentDocumentSynced`, `flushNow`,
  `suspend`, `resume`, `hasPendingWork` et `destroy`.
- Remplacer par l’état acteur les indicateurs `running`, `queued`, `suspended`
  et l’échec métier ; conserver les promesses et timers uniquement comme
  handles d’effets en cours.
- Préserver le patch d’unités, le remplacement complet, les uploads, la fusion
  de média, le `412`/conflit, le dernier document, le checkpoint et la reprise
  réseau tels que définis par les spécifications de session et de cache.

### 5. Vérifier les compositions et consolider les références — En cours

- Garder `ProjectSessionCoordinator` comme frontière d’intégration de
  `controllerMachine`, du verrou, de la persistance, de la synchronisation et de
  `ExclusiveSyncSession`. N’en extraire un adaptateur que si une dépendance
  d’effet des machines l’exige ; aucune seconde orchestration d’état.
- Les suites Elcé, le typecheck et le build passent avec les services et ports
  établis. Dans Brave, le transfert d’accès entre deux pages et la fermeture du
  projet sont observés. La popup de preview suit les mises à jour de la page.
- Le clic du libellé de média dans Brave a produit `click`, `blur` et `focus`.
  `upload_file` ciblé sur son texte accessible a suivi `waitForFileChooser` puis
  `accept`, et le navigateur a produit `change`. Le transfert vers une seconde
  page a produit `cancel` et passé la première en lecture seule ; la seconde a
  reçu l’accès. L’API média a répondu `201` et le player a rendu l’image.
- Le cycle réel `visibilitychange` `hidden`/`visible` reste à observer. Le MCP
  lance sa propre instance de Brave, distincte de la fenêtre Brave habituelle.
  Après activation de cette instance, la minimisation manuelle a fait passer
  macOS à Code, mais l’onglet contrôlé par le MCP n’a consigné aucun
  `visibilitychange` ; son évaluation a continué de renvoyer `visible` et
  `hasFocus() === true`. `select_page` n’a pas davantage fait changer l’état de
  la page. Garder C9 ouvert jusqu’à une observation réelle dans le même onglet,
  sans simuler l’état ni élargir les autorisations macOS.
- Consolider les contrats vérifiés dans
  `editor-window-access-spec.md`, `document-store-spec.md` et
  `project-session-spec.md`. `player-preview-spec.md` reste la référence de la
  machine déjà réalisée. Supprimer ce plan quand les trois conversions sont
  vérifiées et que les références entrantes sont mises à jour.

## Acceptance

- **Verrou :** tests de transition pour attente, acquisition, refus, perte,
  suspension réussie/échouée, reprise et destruction ; conserver les parcours
  existants de focus pendant transfert, fenêtre visible sans focus, sélecteur
  `change`/`cancel`, forçage, priorité après interaction, renouvellement,
  réseau et droit serveur. Aucune commande ne s’active avant confirmation.
- **Persistance :** couvrir restauration de cache absent/identique/différent,
  installation serveur après file locale, commits en ordre, remplacement
  complet, échec puis reprise par image, blobs de l’historique, compaction au
  calme et au détachement. Les tests existants sont
  `document-persistence.test.ts` et `local-cache-journal.test.ts`.
- **Synchronisation :** couvrir délai et `flushNow`, regroupement, modification
  pendant une requête, séquence document/médias, suspension pendant l’écriture,
  reprise, conflit, panne réseau et checkpoint conservé. Le test intégré de
  référence est `project-sync-coordinator.test.ts`.
- **Session :** garder les tests `controller-machine.test.ts` et
  `project-session-coordinator.test.ts` verts pour l’ordre des opérations,
  l’accès avant/après transfert, l’échec et l’installation de révision. La
  session documentaire ne reçoit pas de machine concurrente.
- **Intégration :** suites ciblées et non-régression, typecheck et build Elcé
  passés. Dans Brave, le transfert, le clic du libellé, `change`/`cancel`, la
  persistance du média et le rendu player passent par les vraies façades. Garder
  en attente le cycle `visibilitychange` `hidden`/`visible`.
- Vérifier que les contenus documentaires, checkpoints, révisions, requêtes,
  messages de preview et rendus visibles restent inchangés hors transitions
  explicitement testées.

## Références contractuelles

- [Accès d’édition et synchronisation par focus](../specs/editor-window-access-spec.md)
- [Cache documentaire IndexedDB](../specs/document-store-spec.md)
- [Gestion de la session documentaire](../specs/project-session-spec.md)
- [Surface de preview](../specs/player-preview-spec.md)
- [Session de synchronisation exclusive](../../authoring/exclusive-sync/specs/exclusive-sync-spec.md)
- [Plan de synchronisation locale-first](./2026-10-06-elce-local-first-synchronisation-plan.md)
- [Plan d’accès exclusif inter-navigateurs](./2026-10-11-elce-acces-exclusif-inter-navigateurs-plan.md)
- [Réalignement du domaine](./2026-12-16-elce-realignement-domaine-plan.md)
