# Elcé — diagnostic d'architecture : contrat de construction et coût d'un geste

Note de diagnostic. Elle confronte le code d'Elcé au contrat de construction
prescrit et mesure ce que coûte un geste d'édition sur un document de 1500
pages. Elle prépare le
[plan de réalignement du domaine](../plan/2026-12-16-elce-realignement-domaine-plan.md)
et le [plan d'enregistrement granulaire](../plan/2026-12-16-elce-enregistrement-granulaire-plan.md).

Le [diagnostic du 25 novembre](../plan/2026-11-25-diagnostic-elce.md) reste la
référence pour les défauts ponctuels (identifiants non échappés, terme
interdit), les utilitaires répétés, les exports morts et la documentation. Il
n'est pas repris ici, sauf quand un de ses points rejoint une cause de
structure.

## 1. Contrat de référence

Le contrat de construction est posé par
l'[étude de composition des mods](../mods/notes/2026-10-20-mod-composition-internal-api-study.md),
le [plan de reconfiguration des mods](../mods/plan/2026-10-20-elce-mods-reconfiguration-plan.md)
et l'[audit des frontières métier et interface](../plan/2026-10-06-audit-separation-metier-interface-remix.md) :

- le métier est implémenté dans des classes ;
- chaque module définit ses données, leurs références, leur validation, leur
  lecture et leur persistance ;
- les façades exposent les intentions permises et les transmettent au
  propriétaire concerné ;
- les machines XState coordonnent événements, transitions et effets, et
  délèguent les calculs aux classes ;
- les composants ne font que le rendu : ils affichent des valeurs lues chez
  leur propriétaire et appellent ses méthodes ; ils ne calculent aucun
  contenu métier et ne gardent aucune copie d'une valeur métier ; un état de
  composant ne concerne que l'interface ;
- un état est tenu par une classe ou une machine, pas par une fermeture
  (_closure_ : variables capturées par une fonction).

S'y ajoutent les exigences de ce diagnostic :

- un document de 1500 pages s'édite sans ralentissement ;
- un geste ne déclenche aucun traitement du document entier, ni dans
  l'éditeur, ni dans le cache local, ni au serveur, ni dans la preview ;
- l'effort serveur et la pression mémoire restent proportionnels à ce que le
  geste modifie ;
- DRY, SOLID, KISS, pas de fichier géant.

## 2. Mesures

Document synthétique construit par les vraies commandes : 30 chapitres de 50
pages, une Section d'environ 150 mots par page (1501 pages, 1501 BDC, aucun
média). Un document réel porte plusieurs BDC et des médias par page : ces
chiffres sont un plancher. Mesures sous Node 24, médiane de plusieurs essais ;
un navigateur est plus lent. Script hors dépôt, généré par esbuild.

| Mesure | Résultat |
| --- | --- |
| Construction : 3 tranches de 500 pages | 0,7 s, puis 2,7 s, puis 6,2 s |
| Taille du document sérialisé | 3,8 Mo |
| `applyCommand` d'une mise à jour de Section | 8,2 ms |
| — dont `assertDocumentInvariants` | 7,7 ms |
| `JSON.stringify` du document | 3,4 ms |
| `structuredClone` du document (écriture IndexedDB, `postMessage`) | 8,9 ms |
| Recherche des pages du panneau Scénario (`pages.find` par entrée) | 4,8 ms |
| Catalogue de scènes de la preview, cache froid | 276 ms |
| Catalogue de scènes de la preview, cache chaud, après un geste | 157 ms |
| `createProject` (écriture complète) | 99 ms |
| `saveDocument` après un geste (suppression et réinsertion de tout) | 127 ms |
| `findProject` (relecture complète) | 253 ms |

La croissance de la construction (×4 puis ×2,3 par tranche) montre un coût par
geste qui croît avec la taille du document.

Pour un mot tapé, la chaîne actuelle cumule donc : 8 ms dans le contrôleur,
9 ms de copie vers IndexedDB, le rendu de toute l'application, puis après
500 ms 3,8 Mo envoyés, 127 ms de serveur bloquant SQLite, et 157 ms ou plus de
preview si elle est ouverte en synchronisation automatique.

## 3. Écarts au contrat

### 3.1 Domaine : un document monolithique, pas des propriétaires

- **Le document est une valeur unique.** `LearningDocument` emballe
  `LearningDocumentData` (listes `pages`, `chapters`, `bdcs`, `medias`,
  `scenarioEntries`) sans index ni propriétaire par unité. Les recherches
  parcourent les listes (`findPage`, `findBdc`, `findChapter` dans
  `core/document/content-placement-service.ts`).
- **Les opérations sont des fonctions libres qui reconstruisent le document.**
  `mods/learning/commands/operations/` construit directement le document en 28
  endroits (`new LearningDocument(...)`), plus 15 appels à `withData`. Plusieurs
  réécrivent des listes entières (`mergeMedia` parcourt tous les BDC).
- **Le routage des commandes n'est pas déclaratif.** `applyCommand` essaie
  chaque service à tour de rôle (`pageCommands.apply(...) ?? bdcCommands.apply(...) ?? …`)
  au lieu d'adresser la commande à son propriétaire
  ([learning-document-command-service.ts](../src/mods/learning/commands/learning-document-command-service.ts)).
- **Chaque commande se termine par deux passes sur le document entier.**
  `reconcileListBdcReferences` relit le texte enrichi de tous les BDC ;
  `assertDocumentInvariants` contrôle toutes les pages et tous les BDC et
  analyse le contenu de chaque Section pour y trouver ses ancres
  ([document-invariants.ts](../src/mods/learning/commands/operations/document-invariants.ts)).
  C'est 94 % du coût mesuré d'un geste.
- **La propriété des règles est partagée entre ressource et mod.** Les
  ressources BDC possèdent leur codec SQL (`resources/bdcs/*/persistence/sqlite`)
  et une partie de leur domaine, mais les règles de leurs commandes vivent
  dans les opérations du mod Learning (`section-commands.ts`,
  `avatar-commands.ts`, `list-commands.ts`). Avatar, Liste et Sommaire n'ont
  pas de codec de persistance propre : leurs lignes sont écrites dans la
  persistance du mod.
- **Un module global dépend du mod.** `domain/commands/document-commands/`
  réexporte et appelle `mods/learning`. `check:architecture` échoue sur
  `core/preview/popup-preview-window.tsx`, qui importe un type de
  `mods/learning/evaluation`.

### 3.2 Contrôleur et états hors XState

- **Plusieurs propriétaires d'état autour du contrôleur.** L'enregistrement
  local (`attachDocumentPersistence`), la synchronisation
  (`ProjectSyncCoordinator`), le verrou (`ProjectEditorLock`) et la session de
  projet (`ProjectSessionCoordinator`) tiennent chacun leur propre état et
  envoient des événements au contrôleur. Leurs cycles de vie sont codés par
  des booléens, des promesses et des minuteries : 10 champs d'état dans le
  verrou, 5 dans la synchronisation, 21 champs et 28 méthodes en 870 lignes
  dans la session de projet. Le
  [plan des machines explicites](../plan/2026-11-09-elce-explicit-state-machines-plan.md),
  qui visait le verrou, la synchronisation et la preview, n'a pas été appliqué.
- **État tenu par des fermetures.** `attachDocumentPersistence` tient
  `persistedDocument`, `pendingSave`, `lastSaveError` et `retainedMediaIds`
  dans une fermeture. Les composants Remix racines tiennent leur état de la
  même façon : 22 variables dans `LearningProjectApplication`, 15 dans
  `QuizHuntProjectApplication`, 6 dans `LearningPageEditor` et
  `RemixCarouselEditor`. Ces variables mêlent état d'affichage et états
  métier : cycle d'un export (`exportBusy`, `exportKind`, `exportError`,
  `exportNotice`), administration des thèmes (six variables `adminTheme…`),
  erreurs d'édition et de preview. Certaines recopient une valeur déjà tenue
  par le contrôleur : `appearanceProjectId` et `themeProjectId` dupliquent
  l'identifiant du projet actif, et la vue racine garde sa propre copie de
  l'instantané (`view`).
- **Fabrique générique à fermetures.** `createControllerMachine` prend 11
  paramètres de type et définit ses fonctions de travail dans sa fermeture.

### 3.3 Interface : vues qui calculent, rendu global

- **Vues qui calculent le contenu métier.** `learning-evaluation-result-editor.tsx`
  instancie `ElceEvaluationResultService` et calcule le nouveau contenu
  (`updateBranch`), ce que l'audit du 6 octobre avait exclu. `list-editor.tsx`
  et `remix-card-editor-fields.tsx` instancient `ListService` ;
  `summary-profile-settings.tsx` appelle `learningProfileService`.
- **Rendu de toute l'application à chaque geste.** La vue racine inclut le
  document ; tout changement de document relance le rendu de
  `LearningProjectApplication` et de ses enfants, dont le panneau Scénario
  complet. Ce panneau cherche chaque page par `pages.find` (de l'ordre de
  2 millions de comparaisons pour 1500 pages). `selectEditorViewModel`
  reconstruit à chaque instantané la table de tous les médias.

### 3.4 Enregistrement local et serveur

- **IndexedDB.** Le document complet est écrit à chaque changement d'état
  du contrôleur, sans regroupement. Au retour du focus, deux documents complets
  sont sérialisés pour être comparés. À chaque changement d'état,
  `retainedHistoryMediaIds` parcourt les médias des 100 entrées d'historique.
- **Synchronisation.** Le document complet part au serveur après 500 ms de
  calme (`PUT …/document`).
- **Serveur.** `saveDocument` supprime puis réinsère toutes les lignes du
  document. La persistance est dupliquée entre Learning et Quiz Hunt : 16
  fonctions de même nom, copies qui ne diffèrent que par la mise en forme ou
  la clé du mod (point E3 du diagnostic du 25 novembre).
- **Diffusion.** Un changement de révision fait relire le document complet
  (253 ms mesurés) aux autres fenêtres.

### 3.5 Preview

- **Transport complet.** La preview reçoit le document complet par
  `postMessage`.
- **Reconstruction complète.** À chaque instantané, la session détruit le
  lecteur et en crée un nouveau (`composition.destroy()`, `createPlayer`) ;
  le scénario entier, la feuille d'apparence et la feuille du lecteur sont
  reconstruits. Seule la compilation des scènes de page est mise en cache.
- **Signature coûteuse.** Le catalogue calcule pour chaque page une signature
  par `JSON.stringify` de ses dépendances, après des recherches linéaires
  (`pages.find`, `bdcs.find` par BDC, `bdcs.filter` pour les enfants) : un coût
  quadratique, 157 ms mesurés avec le cache chaud. Une page qui contient un
  Sommaire sérialise en plus tout le scénario et tous les noms de pages.
- **Protocole dupliqué.** Les sessions de preview Learning (532 lignes) et
  Quiz Hunt (279 lignes) recodent le même protocole (`requestEditor`,
  `finishRequest`, `pending`, `synchronizeAgain`, `responseTimer`…), avec une
  dizaine de booléens de cycle de vie.
- **Capacité du lecteur.** Sighty sait ajouter, modifier, retirer, masquer et
  afficher des vues d'un scénario en cours (`runtime.mutate`), entre les
  scènes déclarées à sa création. Il ne sait ni remplacer la source d'une
  scène déclarée, ni en déclarer une nouvelle : les scènes sont lues dans le
  scénario fourni au départ (`RuntimeSceneManager`), la politique `reload`
  recompile toutes les scènes depuis ces mêmes sources, et la spécification
  (`authoring-library-spec.md`, § 7.5) ne prévoit pas d'autre opération. La
  preview ne peut donc remplacer une scène qu'en recréant le lecteur, ce
  qu'elle fait à chaque instantané. Le
  [plan des scènes modifiables](../../sighty/plan/2026-12-16-sighty-scenes-modifiables-plan.md)
  ajoute ces opérations.

### 3.6 Taille des fichiers

Le seuil de 400 lignes sert d'indicateur pour repérer un fichier à examiner ;
il n'est pas une limite. Trente fichiers le dépassent, dont : `summary-profile-settings.tsx`
(1329), `quiz-hunt-workspace.tsx` (1047), `quiz-hunt-scenario-builder.ts`
(1036), `learning-layout-style.ts` (949), `learning-scenario-actions.ts` (942),
`learning-sqlite-project-persistence.ts` (902), `project-session-coordinator.ts`
(870), `flux-scene-builder.ts` (857), `remix-carousel-editor.tsx` (850),
`controller-machine.ts` (626). Chacun réunit plusieurs responsabilités.

## 4. Causes

Les écarts relevés se ramènent à trois causes.

1. **Pas de propriétaire par unité.** Le document est une valeur unique ; les
   règles, la validation, la persistance et la préparation de la lecture
   travaillent sur lui entier. C'est ce qui rend chaque geste proportionnel
   à la taille du document, de l'éditeur jusqu'au serveur.
2. **Pas de description de ce qu'un geste change.** Faute de propriétaire,
   aucun geste ne produit la liste des unités qu'il modifie. Chaque
   consommateur (historique, cache local, synchronisation, serveur, preview,
   rendu) retrouve le changement en retraitant le document.
3. **Des cycles de vie hors des machines.** L'enregistrement, la
   synchronisation, le verrou, la session et la preview tiennent leur état
   dans des classes à booléens ou des fermetures, autour du contrôleur et non
   en lui.

## 5. Points d'appui

- La frontière interface → façade → contrôleur XState existe et est employée
  par les actions durables.
- Les commandes forment une union fermée et typée (`LearningDocumentCommand`),
  avec des cibles explicites.
- Les opérations conservent les objets qu'elles ne touchent pas.
- Les ressources BDC possèdent déjà leur codec SQL de lignes.
- Le stockage relationnel est identifié par les identifiants du modèle.
- La preview a déjà la notion de dépendances d'une page (sa signature) et un
  cache de scènes par page.
- Sighty dispose d'une API de mutation de scénario en cours de lecture, sur
  laquelle les opérations manquantes peuvent s'appuyer.
- La branche Editor a introduit une classe `Store` (état lu et suivi, sur le
  principe de la bibliothèque zustand) et une classe `Emitter` (annonces),
  qui remplacent les états tenus par des fermetures. Elcé en tient sa propre
  copie dans son noyau.
