# Elcé — réalignement du domaine sur des propriétaires par unité

## Objet

Réaligner Elcé sur son contrat de construction (classes métier propriétaires
de leurs données, façades, machines XState) de sorte qu'un geste ne traite que
les unités qu'il modifie, de l'éditeur à la preview et au serveur.

Constat et mesures :
[diagnostic d'architecture](../notes/2026-12-16-diagnostic-architecture-elce.md).
L'écriture au serveur et la synchronisation font l'objet du
[plan d'enregistrement granulaire](2026-12-16-elce-enregistrement-granulaire-plan.md),
qui emploie les contrats posés ici.

## Préalables

- Le [plan Sighty des scènes modifiables](../../sighty/plan/2026-12-16-sighty-scenes-modifiables-plan.md)
  est réalisé : Sighty ajoute, remplace et retire une scène en cours de
  lecture, sans rechargement global.
- Les bibliothèques d'Elcé sont à jour (étape 0) : le nouveau code est écrit
  directement contre leurs versions courantes.

## Exigences

- Un document de 1500 pages s'édite sans ralentissement.
- Un geste ne déclenche aucun traitement du document entier : ni contrôle, ni
  copie, ni sérialisation, ni rendu, ni reconstruction de la preview, ni
  réécriture au serveur. Le coût d'un geste est proportionnel aux unités qu'il
  touche.
- L'effort serveur et la pression mémoire suivent la même règle.
- Le métier vit dans des classes dédiées ; les façades transmettent les
  intentions au propriétaire ; XState coordonne.
- Les composants ne font que le rendu. Ils affichent des valeurs lues chez
  leur propriétaire et appellent ses méthodes ; ils ne calculent aucun contenu
  métier et ne gardent aucune copie d'une valeur métier. Un état de composant
  ne concerne que l'interface (menu ouvert, survol, onglet affiché, saisie en
  cours avant sa validation).
- Un état est tenu par une classe ou une machine, jamais par une fermeture.
- DRY, SOLID, KISS ; un fichier, un propriétaire ; pas de fichier géant.
- Chaque classe, fonction et variable importante porte un commentaire JSDoc
  qui dit ce qu'elle tient ou fait, et pourquoi.
- Ces contrats sont ceux sur lesquels s'appuiera l'édition simultanée à
  plusieurs.

## Vocabulaire

- _unité_ : la plus petite partie du document qui a un propriétaire, une
  identité et une persistance propres.
- _clé d'unité_ : l'identité d'une unité, par exemple `page:<id>` ou
  `bdc:<id>`.
- _transaction d'unités_ : le seul moyen de modifier le document ; elle lit et
  écrit des unités par leur clé et relève celles qu'elle écrit.
- _lot de changements_ : ce qu'un geste a modifié, unité par unité, avec la
  valeur avant et la valeur après.
- _règle d'unités_ : un invariant déclaré avec les types d'unités qui le
  déclenchent et les unités qu'il lit.

## Modèle

### Unités de Learning

| Clé | Contenu | Propriétaire |
| --- | --- | --- |
| `document` | Nom, apparence du document, réglages du sommaire, profil, transitions par défaut, couleurs personnalisées | Classe document du mod |
| `scenario:root`, `scenario:<chapterId>` | Liste ordonnée des entrées d'un parent | Classe organisation du mod |
| `catalog` | Pages et BDC du catalogue | Classe organisation du mod |
| `chapter:<id>` | Un chapitre | Classe organisation du mod |
| `page:<id>` | Une page, dont l'ordre de ses BDC | Ressource du type de page (Flux, Diapo) |
| `bdc:<id>` | Un BDC, dont l'ordre et les réglages de ses enfants | Ressource du type de BDC |
| `media:<id>` | Les métadonnées d'un média | Service média du noyau |

Chaque type d'unité est décrit une fois, par une _définition d'unité_ fournie
par son propriétaire :

- la forme de sa valeur et sa validation, sur l'unité seule ;
- les commandes qu'il traite ;
- les règles d'unités qu'il possède ;
- son codec de persistance (enregistrement IndexedDB, lignes SQLite) ;
- les dépendances de lecture qu'il apporte à une scène de page.

Le mod compose les définitions de ses unités ; le noyau ne connaît que le
contrat de définition.

### Magasin d'unités

Le document est tenu par un magasin d'unités indexé par clé : l'accès à une
unité est direct, sans parcours de liste. Le magasin n'est modifiable que par
une transaction d'unités ouverte par le contrôleur XState pour un geste.

Le magasin est mutable et possédé par le contrôleur. Le contexte XState garde
le magasin et un numéro de version. Une transaction écrit en place, incrémente
la version de chaque unité écrite et produit le lot de changements.
L'historique conserve des lots, pas des états : la mémoire suit les unités
touchées. Les vues comparent des versions d'unité. Hors transaction, le
magasin n'expose que des lectures.

### Commandes

Une table de traitement, indexée par le `type` de commande et typée de façon
exhaustive sur l'union des commandes du mod, adresse chaque commande à son
propriétaire. Une commande ajoutée sans traitement ne compile pas. Le
traitement reçoit la transaction d'unités ; il ne construit jamais le document.

Exemple : `bdc.section.update` est traitée par la ressource Section. Elle
écrit `bdc:<section>`, et supprime par la même transaction les BDC enfants
dont elle retire l'ancre ; la ressource Liste supprime de même les Listes
dont la référence disparaît. Le lot contient exactement ces unités.

### Règles d'unités

Les contrôles du document entier ne s'exécutent plus à chaque geste : des règles
d'unités les remplacent (`assertDocumentInvariants` ne valide plus qu'un document lu). Après
une transaction, seules les règles déclenchées par les types d'unités écrites
sont évaluées, en ne lisant que les unités qu'elles déclarent.

Exemple : la règle « un BDC ancré dans une Section en est l'enfant » se
déclenche sur l'écriture d'une Section et lit les BDC qu'elle ancre.

### Lot de changements

Chaque transaction produit un lot de changements. Ce lot est l'unique
description d'un geste pour tous ses consommateurs :

| Consommateur | Emploi du lot |
| --- | --- |
| Historique | Annuler applique les valeurs avant ; Rétablir les valeurs après |
| Cache local | Ajoute le lot au journal IndexedDB |
| Synchronisation | Ajoute les clés du lot aux unités en attente |
| Preview | Reçoit le lot et reconstruit les seules scènes concernées |
| Rendu | Les vues abonnées aux unités du lot se mettent à jour |

Annuler et Rétablir produisent eux-mêmes un lot (les mêmes clés), consommé de
la même façon.

### Dépendances de scène

Les dépendances d'une scène de page deviennent une déclaration, tirée des
définitions d'unités : la page, ses BDC et leurs enfants, le `document` pour
l'apparence, et, si la page contient un Sommaire, les listes du scénario et
les titres. Un index inverse donne, pour une clé d'unité, les scènes qui en
dépendent. Il remplace la signature calculée par sérialisation.

### Cycles de vie

Le `controllerMachine` reste l'unique propriétaire XState de la session
documentaire et de l'accès logique : il sérialise ses opérations de projet.
`PreviewSession`, `ProjectEditorLock`, `DocumentPersistence` et
`ProjectSyncCoordinator` ont leurs machines internes vérifiées par les suites
Elcé. `ProjectSessionCoordinator` raccorde ces services au contrôleur et à
`ExclusiveSyncSession` ; il ne crée pas une seconde machine de session. Le
transfert d'accès, le parcours `click`/`change`/`cancel` du sélecteur et le rendu
média sont vérifiés dans Brave. L'acceptation reste ouverte pour le passage
`visibilitychange` `hidden`/`visible` : le MCP expose `visible`/`hasFocus()` même
quand Finder est au premier plan, et macOS refuse les saisies de `osascript`
avec TCC 1002. Le découpage et l'acceptation sont dans le
[plan des machines explicites](2026-11-09-elce-explicit-state-machines-plan.md).

## Réécrire, modifier, conserver

Une partie construite sur le document entier, ou dont l'état est tenu par une
fermeture, ne peut pas devenir granulaire par retouches : elle est réécrite
contre les nouveaux contrats, puis l'ancienne est supprimée dans la même
étape. Une partie déjà propriétaire de ses données est modifiée.

| Partie | Sort | Ce qui change |
| --- | --- | --- |
| `mods/learning/commands/` (service, `operations/`, `document-invariants.ts`) | Réécrit | Traitements par propriétaire et règles d'unités (étape 4). |
| `core/controller/controller-machine.ts` | Réécrit | Le contrôleur tient le magasin et ouvre les transactions ; la fabrique à fermetures disparaît (étape 3). Il garde aussi l'unique machine de session projet (étape 10). |
| `core/history/document-history.ts` | Réécrit | Historique par lots (étape 5). |
| `core/persistence/document-persistence.ts` | Réécrit | Cache local en image et journal, machine et classe d'effets (étape 6). |
| `core/sync/project-editor-lock.ts`, `core/sync/project-sync-coordinator.ts`, `core/persistence/document-persistence.ts` | Modifié | Ajouter des machines internes, en gardant leurs façades d'effet (étape 10). |
| `core/projects/project-session-coordinator.ts`, sessions de projet des mods | Conservé | Raccordent le contrôleur XState, les machines de cycle de vie et les services propres au mod ; pas de machine de session concurrente (étape 10). |
| Persistances SQLite de Learning et de Quiz Hunt | Réécrit | Persistance commune du noyau, par unité ([plan d'enregistrement](2026-12-16-elce-enregistrement-granulaire-plan.md)). |
| Sessions de preview des mods, catalogues de scènes de page | Réécrit | Session commune en machine, index des dépendances de scène (étape 8). |
| `learning-project-application.tsx`, `quiz-hunt-project-application.tsx` | Réécrit | Rendu seul ; leurs états métier passent chez leurs propriétaires (étape 9). |
| Éditeurs de BDC et panneaux (Section, Carrousel, Liste, Carte, Résultat, réglages du sommaire, panneau Scénario) | Modifié | Lecture par unité, appels de façade, état d'interface dans un `Store` (étape 9). |
| Ressources BDC et pages : domaine et codecs | Modifié | Elles deviennent les définitions de leurs unités (étapes 3 et 4). |
| Contrôleur d'API Remix | Modifié | Route de patch par unité ([plan d'enregistrement](2026-12-16-elce-enregistrement-granulaire-plan.md)). |
| Union des commandes, classes de domaine des BDC, exports Sighty et SCORM, configuration d'apparence | Conservé | Les exports lisent le magasin au lieu du document. |

## Étapes

Chaque étape laisse l'application fonctionnelle et ses tests verts.

### 0. Mise à jour des bibliothèques

Avant toute réécriture, et avec l'accord explicite de l'utilisateur pour
l'installation :

- `remix` de 3.1.0 (version figée) à 3.4.0. Lire les notes de version 3.2,
  3.3 et 3.4 des modules employés par Elcé : `component` et `component/test`,
  `data-table` et `data-table/sqlite`, `spa`, `router`, `assets`,
  `node-fetch-server`, `file-storage`, `lazy-file`, `fs`, `response`,
  `component-hmr`. Relever les changements d'API et les nouveautés utiles au
  plan (état, abonnements, rendu partiel) avant de les employer.
- Les mises à jour mineures : `xstate` (5.33), `vite` (8.4), TipTap et les
  autres dépendances relevées par `npm outdated`.
- Les versions majeures disponibles (TypeScript 7, Vitest 5) sont partagées
  par tout le dépôt : elles ne sont pas faites ici et relèvent d'une décision
  séparée.

Réalisé : `remix` 3.4.0, `xstate` 5.33, `vite` 8.4 et TipTap 3.35 installés.

Acceptation : typecheck, tests, `check:architecture`, build, et dans Brave
l'ouverture d'un projet, une saisie, la preview et un export.

### 1. Spécifications

Le contrat du noyau (définition d'unité, transaction, lot, magasin) est décrit
par [document-units-spec.md](../specs/document-units-spec.md), l'historique par
[document-history-spec.md](../specs/document-history-spec.md). Restent à écrire,
avec leur étape : les règles d'unités (étape 4), les dépendances de scène
(étape 8), puis la mise à jour de
[document-model-spec.md](../specs/document-model-spec.md) (étape 4).

### 2. Banc de mesure et compteurs

Réalisé : générateur de 1500 pages et banc (`npm run bench:gesture`), compteurs
d'unités lues et écrites du magasin. Reste : tests de comptage, par geste, des
règles évaluées (étape 4), des scènes reconstruites (étape 8) et des lignes
écrites (étape 6). Ces compteurs sont les critères d'acceptation des étapes
concernées.

### 3. Magasin, transaction et lot

Réalisé : les deux mods utilisent le magasin d’unités, les transactions et
les lots. Le contrôleur tient le magasin. Il assemble une vue complète à la
demande pour l’ouverture, l’export ou une reprise. La
[spécification des unités](../specs/document-units-spec.md) décrit le contrat.

### 4. Commandes par propriétaire

La table de traitement des commandes ; migration des opérations de
`mods/learning/commands/operations/` vers les propriétaires (ressources BDC et
pages, classes organisation et document du mod). Les règles de chaque
ressource la rejoignent. Suppression du routage `?? … ??`, des constructions
directes du document et des passes globales par geste.

Démarche, pour laisser l'application fonctionnelle à chaque famille de
commandes :

1. Noyau : `UnitRule` (types d'unités déclencheurs, lecture des changements
   avant/après du lot, vérification sur un `UnitReader`) et `UnitRuleSet`, qui
   compte les règles évaluées. Le traitement d'une commande évalue les règles
   dans la transaction : une règle qui échoue annule les écritures.
2. Learning : un `LearningCommandProcessor` reçoit le magasin et la commande.
   La table des commandes associe un type de commande à son traitement
   (transaction typée : `page(id)`, `bdc(id)`, écriture d'une unité) ; elle est
   exhaustive (`{ [type in LearningDocumentCommand['type']]: … }`) et le
   compilateur refuse un type sans traitement.
3. Règles : `assertDocumentInvariants` est découpé en contrôles par unité
   (`assertBdcInvariants`, placement d'une page, entrée de scénario, document)
   qui lisent par un accès commun (`page(id)`, `bdc(id)`, `media(id)`). La
   passe globale existante les appelle sur toutes les unités ; les règles les
   appellent sur les seules unités écrites. Une règle globale par nature
   (cycle des prérequis de lecture, références du profil) se garde par
   comparaison avant/après du lot.
4. Familles, dans l'ordre : réglages du document (nom, sommaire, profil,
   transitions, apparence, palette) ; texte de Section et ancres (geste le plus
   fréquent) ; pages et chapitres ; création, déplacement et suppression de
   BDC ; Question, Carte, Carrousel, Graphe, Liste, Avatar, Résultat ; médias.
   `deleteBdc` devient une suppression d'unités : enfants issus du contenu de
   la Section (ancres, références de Liste), du Carrousel et du Résultat ; page
   ou catalogue qui le porte ; entrée du Carrousel parent ; associations de
   mots de l'Avatar limitées à sa page.

Réalisé : toutes les familles de commandes écrivent leurs unités ; table
exhaustive ; suppression de l'ancien circuit sur document entier, du routage
`?? … ??`, de `reconcileListBdcReferences` et du pont `moveTo` pour Learning
([spec](../specs/document-units-spec.md)).
Restent : `canMoveBdcToPage` construit encore un magasin du document entier à
chaque survol de glisser-déposer (étape 7 : aperçu par lots) ; la fusion de
médias et le nom automatique d'une page lisent respectivement tous les BDC et
toutes les pages.

Acceptation : pour chaque type de commande, le lot ne contient que les unités
attendues ; aucune règle hors de celles déclenchées n'est évaluée ; une mise à
jour de Section sur le document de 1500 pages lit et écrit un nombre d'unités
indépendant de la taille du document (vérifié pour la Section).

### 5. Historique par lots

Réalisé : l'historique conserve des lots et la sélection ; Annuler et Rétablir
appliquent le lot au magasin ; `media.merge` réécrit seulement les lots qui
touchent un BDC ou un média ; les médias retenus se déduisent des lots.

### 6. Cache local : journal et compaction

Réalisé : le cache local garde chaque document en image (en-tête et une
entrée par unité) et en journal (un enregistrement par geste) ; la compaction
est programmée après un temps calme et à la fermeture ; un ancien
enregistrement de document devient l’image à sa première lecture ;
`pendingUnitKeys` est tenu par le checkpoint. Le raccord de persistance est la
classe `DocumentPersistence`, qui consomme les lots par l’écouteur de commit du
magasin d’unités. Le contrat est dans la
[spécification du cache documentaire](../specs/document-store-spec.md).

Reste :

- la lecture et la suppression d’un projet reconstruisent encore le document
  entier (lecture seule, hors geste) ;
- la persistance locale est une classe sans machine XState : ses phases de
  restauration, d'écoute, d'écriture et de compaction passent dans sa machine
  interne à l'étape 10, sans modifier `DocumentStore` ni le format IndexedDB ;
- `pendingUnitKeys` n’est pas encore consommé : l’envoi par unités est
  l’étape 7 ;
- la réécriture de l’image entière d’un document remplacé (ouverture d’un
  projet, révision serveur installée) reste un coût proportionnel au document.

### 7. Synchronisation et serveur

[Plan d'enregistrement granulaire](2026-12-16-elce-enregistrement-granulaire-plan.md).

### 8. Preview par lots

La preview emploie les opérations de scène de Sighty
([plan des scènes modifiables](../../sighty/plan/2026-12-16-sighty-scenes-modifiables-plan.md)).

- Une session de preview commune au noyau, en machine XState, remplace les
  deux sessions des mods.
- À l'ouverture, la preview reçoit le document une fois ; ensuite, elle
  reçoit les lots. Sa copie du magasin les applique.
- L'index des dépendances de scène donne les scènes à reconstruire. Elles
  sont remplacées dans le lecteur en cours par `replace-scene`, avec la
  politique `preserve`. Une page créée devient `add-scene` puis `add-view` ;
  une page supprimée, `remove-view` puis `remove-scene` ; un déplacement de
  page, une opération de vue.

Découpage en trois incréments, chacun livré et vérifié dans Brave avant le
suivant :

- **8a. Données runtime, lots et scènes de page.** Réalisé et vérifié (spec
  [player-preview-spec](../specs/player-preview-spec.md#mises-à-jour-par-unités)).
  Les données runtime vivent dans le contexte Sighty ; la preview reçoit les
  patchs, applique le geste de contenu à la seule scène concernée par l'index
  des dépendances.
- **8b. Structure.** Réalisé et vérifié. `ViewGraphDiff` exprime : ajout, retrait
  et déplacement de page, routes des voisines, scènes de menu et de sommaire.
  Un renommage de page ou de chapitre ne change que le nom : le contexte et les
  libellés de présentation sont actualisés sans opération de scène ou de vue.
  Le retrait de la page affichée navigue d'abord
  vers la page survivante la plus proche ; la sélection de l'éditeur déplace le
  lecteur par `showPage`, sans reconstruction. Les replis qui subsistent sont
  des décisions de contrat, listés dans la [spec](../specs/player-preview-spec.md#mises-à-jour-par-unités) :
  l'unité `document` ; le changement de page de départ d'un chapitre ou du
  scénario (Sighty n'a pas de mutation de portée de graphe : écart à décider
  côté Sighty, non inventé ici) ; le changement de narration d'une page Carousel
  (télécommande liée une fois au démarrage) ; l'état de consultation devenu
  incompatible ; une sélection refusée par les règles d'accès ou hors scénario.
- **8c. Session commune.** Réalisé et vérifié. `PreviewSession` et sa machine
  XState (`core/preview`) portent le protocole ; les sessions de Learning et de
  Quiz Hunt sont deux adaptateurs minces. Le [plan des machines explicites](2026-11-09-elce-explicit-state-machines-plan.md)
  classe cette tranche comme réalisée et n'ajoute pas de machine à
  `PopupPreviewHost`. Aucune règle
  n'interdit de toucher le mod Quiz Hunt d'Elcé : l'interdiction vise les démos
  de `packages/demos`.
- **8d. Volume.** Mesures ci-dessous. Le transport et le remplacement de
  scènes suivent les unités. C10 retire les traitements globaux qui
  subsistent dans la planification de la preview.

Mesures à 1500 pages (document généré, 30 chapitres de 50 pages), avant → après :

| Mesure | Avant | Après |
|---|---|---|
| Construction du lecteur, jsdom, 201 pages | 5,1 s | 0,29 s |
| Construction du lecteur, jsdom, 451 pages | 53,7 s | 0,61 s |
| Construction du lecteur, jsdom, 901 pages | 395 s | 1,5 s |
| Construction du lecteur, jsdom, 1500 pages | plantage du renderer dans Brave | 1,5 s |
| Geste de contenu (`applyDocumentChange`), jsdom, 1500 pages | 1,7 s | 0,09 s (0,024 s à 200 pages) |
| dont `runtime.mutate` (validation du scénario) | 1,5 s | 0,008 s |
| dont planification (index et lectures de Carousel) | 0,047 s | 0,003 s |
| Navigation vers une page, jsdom, 1500 pages | non mesuré | 0,2 s (0,018 s à 200 pages) |
| Ouverture de la preview dans Brave, 1500 pages | plantage (Target closed) | chargée en 0,5 s ; 1501 entrées de menu, 1499 verrouillées |
| Frappe dans l'éditeur → message `units` reçu par la preview, Brave, 1500 pages | 0,59 à 0,70 s (petit document de 101 pages : 0,04 à 0,06 s) | 0,14 à 0,16 s |
| Interaction de frappe (INP), éditeur + preview, Brave, 1500 pages | 919 ms | 142 ms |

Causes et corrections : l'actualisation de la présentation envoyait un
événement par entrée à des scènes collectives, chacun rematérialisant la scène
(coût en N², journal d'événements croissant) : le répartiteur de présentation
n'envoie que les entrées modifiées, après une diffusion unique de l'état
majoritaire ([spec](../specs/player-preview-spec.md#mises-à-jour-par-unités)).
La validation de scénario de Sighty reparcourait le graphe entier pour chaque
route d'action : elle indexe désormais chemins et labels (une passe). Les
données runtime, la règle de sortie anticipée et les lectures de Carousel
cherchaient chaque BDC par balayage de tous les BDC : un index par document.

Causes trouvées par profil de la frappe (Brave, 1500 pages) : chaque rendu
d'icône reparsait son SVG (`DOMParser`, 670 ms sur 919) ; `LearningDocument`
recalculait l'ordre du scénario à chaque accès et cherchait BDC et pages par
balayage (quadratique dans la projection du lecteur, les règles de profil et la
réconciliation de l'état de test). Les icônes sont analysées une fois par asset
et le document tient des index (`bdc(id)`, `page(id)`, `scenarioPageIds`).

Le panneau Scénario est une région isolée (étape 9) : une frappe dans un BDC
(lots `bdc:`) ne redessine pas sa liste ; il suit les familles `document`,
`scenario`, `chapter` et `page`. L'actualisation de la présentation n'a lieu
pour une page remplacée que si cette page restitue un état (Question, BDC
Sommaire). Mesuré à 1500 pages, la frappe → message `units` passe de 701 et
590 ms à 155 et 138 ms ; le texte est à jour dans la preview au même instant.

Reste, mesuré à 1500 pages : recalcul des données runtime ≈ 35 ms, projection du
lecteur ≈ 11 ms, éditeur de page ≈ 44 à 57 ms (constant), tick du moteur
≈ 53 ms.

Décisions retenues pour C7 :

- La portée d'un graphe Sighty reste immuable en cours de lecture. Quand un
  déplacement ou un retrait change la vue de départ ou les conditions d'accès,
  Elcé garde le repli existant sur la reconstruction de preview ; C7 n'ajoute
  pas d'opération de mutation de graphe.
- Le calcul de présentation garde les gardes d'accès Sighty comme source de
  vérité. `LearningPresentationDispatcher` ne transmet que les entrées dont
  l'état ou le titre a changé. Le calcul incrémental des gardes n'est pas requis
  pour fermer C7 : l'INP mesurée sur 1500 pages reste à 142 ms, et le coût
  résiduel mesuré est documenté ci-dessus.

Invariant : `runtime.reset` restaure le contexte initial fourni à la
construction ; la preview reconstruit déjà le lecteur pour une remise à zéro de
la progression, de sorte que le contexte restauré est celui du document courant.

Acceptation : un geste sur une page reconstruit la seule scène de cette page
(et celles qui en dépendent déclarativement) ; un changement de titre met à
jour le contexte et les libellés sans recréer ni remplacer de scène. Les
replis de portée de graphe et le calcul des gardes restent ceux décrits ici.

### 9. Rendu par unité et respect des façades

- Les vues s'abonnent aux unités qu'elles affichent ; la vue racine n'inclut
  plus le document. Le panneau Scénario lit les listes du scénario et les
  titres par clé. Mécanisme : la région isolée
  ([spec](../specs/document-units-spec.md#abonnement-aux-lots-et-rendu-par-région)) ;
  le panneau Scénario est la première région, la liste du catalogue et les
  autres panneaux suivent le même mécanisme.
- Les vues n'instancient plus de service métier : l'éditeur de Résultat, la
  Liste, la Carte et les réglages du profil appellent les méthodes de leur
  façade.
- Les copies de valeurs métier tenues par les composants disparaissent : le
  composant lit la valeur chez son propriétaire. Exemples dans
  `LearningProjectApplication` : `appearanceProjectId` et `themeProjectId`
  recopient l'identifiant du projet actif, déjà tenu par le contrôleur.
- Les états métier tenus par les composants rejoignent une classe dédiée ou
  une machine : exports (`exportBusy`, `exportKind`, `exportError`,
  `exportNotice`), administration des thèmes (six variables `adminTheme…`,
  feuille d'administration et son abonnement), erreurs d'édition et de
  preview. Le composant appelle leurs méthodes et affiche leur état.
- Un état d'interface est tenu par une classe `Store`, inspirée de la
  bibliothèque zustand, sur le modèle de celle d'Editor (`getState`,
  `setState`, `subscribe`, `subscribeTo`) ; une annonce ponctuelle passe par
  une classe `Emitter`. Les deux classes sont placées dans le noyau d'Elcé
  (`core/state/`).

Acceptation : une mise à jour de Section ne relance que le rendu de cette
Section et des vues abonnées à son unité.

Tranches C8, dans l'ordre :

1. **Rendu par unité.** Les régions peuvent s'abonner aux familles d'unités
   affichées et aux clés exactes des ressources sélectionnées. Dans
   `learning-project-application.tsx`,
   `learning-authoring-service.ts`, les types de vue et d'espace de travail,
   `learning-page-editor.tsx`, `learning-content-catalog-panel.tsx` et
   `learning-appearance-panel.tsx`, retirer le document assemblé des props de
   rendu. Les vues lisent et suivent les seules unités utilisées ; la racine,
   `ScenarioUnitRegion`, le catalogue, la page et l'apparence ne recalculent pas
   un modèle complet. Acceptation : dans la composition auteur réelle, une
   mise à jour `bdc:<id>` de Section conserve les autres lignes et ne redessine
   que cette Section et les vues abonnées à sa clé. Le test
   `isolated-region.test.tsx` seul ne suffit pas.
2. **Façades des éditeurs de ressources.** Dans
   `resources/list/authoring/list-editor.tsx`,
   `resources/bdcs/card/authoring/remix-card-editor-fields.tsx` et
   `mods/learning/authoring/learning-evaluation-result-editor.tsx`, retirer les
   constructions directes de `ListService` et
   `ElceEvaluationResultService`. Les opérations Liste et Résultat passent par
   les propriétaires existants ; les opérations Carte restent dans
   `CardFacade`. Acceptation : les parcours d'édition gardent leurs résultats
   et écrivent via les façades, sans service métier construit par un composant.
3. **Propriétaires des états métier.** Sortir les états d'export, l'état et la
   souscription CSS d'administration des thèmes, ainsi que les erreurs auteur
   et preview, de `LearningProjectApplication` vers leurs propriétaires.
   Supprimer les copies `appearanceProjectId` et `themeProjectId` au profit des
   identifiants du contrôleur. Acceptation : export et administration gardent
   leurs états de chargement, résultat et erreur pendant les changements de
   projet, sans état métier tenu par la fermeture du composant.
4. **État d'interface.** Ajouter `core/state/Store` et `Emitter`, puis remplacer
   les états locaux de contrôles qui doivent notifier un sous-arbre sans
   redessiner toute l'application. Acceptation : tests de notification et
   d'abonnement ciblé, puis validation sur les contrôles raccordés.

État : **Fini**. Les projections de workspace, catalogue, page et apparence
sont par unité ; `IsolatedRegion` suit aussi les clés exactes et l'état UI
sélectionné. Les vues Liste et Résultat appellent les opérations fournies par
leurs façades, y compris les Listes de Section et de Carte. Les états d'export,
d'administration des thèmes, d'auteur et de preview ont un propriétaire dédié.
Le Store et l'Emitter notifient les abonnés raccordés.

Acceptation vérifiée :

1. `learning-workspace.test.tsx` modifie une Section dans le workspace assemblé
   et vérifie que le Scénario, la Section et le BDC frère gardent leurs nœuds,
   tandis que la vue Style abonnée à `bdc:<id>` lit le nouveau titre.
2. `learning-editor-facade.test.ts` vérifie les commandes Liste et le passage
   des actions de Liste intégrée à une Carte par `CardFacade` ;
   `learning-page-editor.test.tsx` vérifie l'édition Résultat dans la page
   auteur réelle. Les constructions de services métier restent dans leurs
   façades, pas dans les composants de rendu.
3. `learning-admin-theme-facade.test.ts` vérifie qu'une réponse d'un ancien
   projet est écartée ; `learning-project-application.test.tsx` vérifie
   l'export depuis le snapshot capturé pendant que l'éditeur reste accessible.
4. `core/state/store.test.ts` couvre les notifications de Store et Emitter ;
   `learning-workspace.test.tsx` vérifie que l'erreur Sommaire/Profil redessine
   sa région sans remplacer le Scénario.

Le typecheck Elcé et le lot ciblé de 11 fichiers (65 tests) passent, ainsi que
le build Elcé. La preuve
intégrée est dans `learning-workspace.test.tsx` ; le test isolé de région ne
sert qu'aux invariants de son mécanisme.

### 10. Cycles de vie en machines

Statut : **En cours**. `controllerMachine` reste le propriétaire de la session
projet ; `ProjectSessionCoordinator` garde la frontière d'effets et ne reçoit
pas de machine concurrente. Les machines de `PreviewSession`,
`ProjectEditorLock`, `DocumentPersistence` et `ProjectSyncCoordinator` sont
intégrées ; leurs contrats et suites Elcé sont alignés. Dans Brave, le sélecteur
produit `click`/`blur`/`focus`/`change`/`cancel`, le transfert entre pages garde
une seule page en édition et le player affiche le média. Le passage réel de
`visibilitychange` `hidden`/`visible` reste à valider ; TCC 1002 bloque les
saisies système nécessaires à la minimisation. Voir le
[plan détaillé](2026-11-09-elce-explicit-state-machines-plan.md).

### 11. Quiz Hunt

**Fini (C10).** Les commandes Quiz Hunt écrivent leurs unités directement.
Les deux mods appliquent le protocole commun de prévisualisation et la
persistance SQLite par unité. Les contrats et les tests figurent dans les
spécifications [Unités](../specs/document-units-spec.md),
[Learning](../specs/player-preview-spec.md#mises-à-jour-par-unités) et
[Quiz Hunt](../specs/quiz-hunt-mod-spec.md#prévisualisation-par-unités).

L’acceptation vérifie les lots exacts, la lecture et l’écriture SQLite par
clé, l’équivalence entre patchs et remplacement et zéro assemblage côté
auteur et preview sur le document de 1 500 pages. Dans Brave, le renommage
Learning garde le même titre monté. L’ajout, l’annulation et le rétablissement
d’une page en mode Auteur transmettent seulement les lots et la sélection
au même lecteur. Dans Quiz Hunt, une Question retouchée pendant une épreuve
seedée s’actualise en conservant l’épreuve et le panier.

Les 903 tests Elcé et les 153 tests Sighty passent avec les typechecks et
builds. Le contrôle d’architecture conserve les écarts préexistants, suivis
à l’étape 12.

### 12. Frontières et tailles

**Fini (C11).** Les commandes de production et leurs tests relèvent du mod
Learning ; les tests d’intégration passent par sa composition. Les applications
Learning et Quiz Hunt confient projections, état de vue et effets de session à
leurs propriétaires. Les façades partagées couvrent les panneaux, les menus,
les interactions de page, la preview et l’export.

Acceptation vérifiée :

- `npm run check:architecture -- --package elce` ne trouve aucun nouvel écart ;
  `architecture.baseline.json` a été réduite pour les fichiers repris.
- Suite Elcé : 147 fichiers et 905 tests ; typecheck et build réussis.
- Brave : copie du parcours Nutrition & Santé avec édition de Section, Undo,
  Redo, déplacement de BDC et de page, puis preview synchronisée. Le générateur
  charge le modèle de 1501 pages, qui accepte édition de Section, Undo, Redo,
  déplacement de page et preview synchronisée. Quiz Hunt ouvre sa composition
  auteur et sa preview depuis un document de test dédié.

## Vérification

Le [contrôle d'architecture](../../../docs/plans/2026-12-16-controle-architecture-depot-plan.md)
vérifie que chaque fichier repris est sorti de
`architecture.baseline.json`. L’acceptation auteur couvre les commandes par
unité, la saisie dans une Section, l’historique, les déplacements de BDC et de
pages, et la preview déjà ouverte sur la copie Nutrition & Santé et le modèle
de 1500 pages.

## Limites

- Le magasin mutable impose que toute écriture passe par la transaction ;
  l'encapsulation du magasin (lecture seule hors transaction) en est la
  garantie, vérifiée par les tests de comptage.
- L'ouverture d'un document charge et indexe toutes ses unités, et la
  compaction réécrit l'image : ce sont les seuls traitements complets, hors
  du chemin d'édition.
- Les exports Sighty et SCORM lisent par nature tout le document ; ils restent
  des traitements complets, hors du chemin d'édition.
