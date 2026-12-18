# Elcé — enregistrement granulaire du document

## Objet

Une modification n'enregistre que ce qu'elle change : le navigateur envoie les
unités modifiées, le serveur n'écrit que leurs lignes, les autres fenêtres ne
relisent que ces unités. Ni le navigateur ni le serveur ne traitent le
document entier pour enregistrer une modification.

Ce plan est l'étape 7 du
[plan de réalignement du domaine](2026-12-16-elce-realignement-domaine-plan.md),
dont il emploie le vocabulaire et les contrats : unités, clés d'unité,
définitions d'unité, lot de changements, règles d'unités. Constat et
mesures : [diagnostic d'architecture](../notes/2026-12-16-diagnostic-architecture-elce.md).

Exemple : un mot ajouté dans une Section de la page 3 envoie l'unité
`bdc:<section>`. Le serveur remplace ses lignes (`content_blocks`, `sections`)
et la révision du projet. Les autres fenêtres reçoivent la clé et relisent
cette seule unité.

## Constat

- Le navigateur envoie le document complet (`PUT /api/projects/:id/document`)
  après 500 ms sans modification.
- Le serveur supprime puis réinsère toutes les lignes du document
  (`clearDocumentRows`, `writeDocumentRows`) : 127 ms mesurés pour un document
  de 1500 pages minimales, transaction SQLite bloquante.
- Un changement de révision fait relire le document complet (253 ms) aux
  autres fenêtres.
- Learning et Quiz Hunt dupliquent cette persistance.

## Modèle

### Lignes possédées par unité

Chaque définition d'unité fournit le codec de ses lignes. Une ligne appartient
à l'unité dont elle tire ses valeurs.

| Unité | Lignes possédées |
| --- | --- |
| `document` | La ligne `projects` (hors révision et bail) |
| `scenario:root`, `scenario:<chapterId>` | Les entrées `scenario_entries` de cette liste |
| `catalog` | `catalog_pages` et le catalogue des BDC |
| `chapter:<id>` | Sa ligne `chapters` |
| `page:<id>` | Sa ligne `pages` et les placements de ses BDC directs (`page_id`, position) |
| `bdc:<id>` | Sa ligne `content_blocks`, ses lignes de détail (`sections`, `cards`, `questions`, `question_answers`, `graph_*`, `avatars`, `list_bdcs`…) et les placements de ses enfants (vues de Carousel, éléments d'Avatar) |
| `media:<id>` | Sa ligne `media_resources` |

Exemple : déplacer un BDC de la page 3 à la page 5 produit un lot avec
`page:3`, `page:5` et le BDC. Le serveur réécrit les lignes de ces trois
unités.

### Révision

Le document garde une seule révision, contrôlée par `If-Match`, et un seul
bail d'édition. Le patch ne porte pas de révision par unité : elle ne se
justifie qu'avec les exclusivités par page et par sommaire, dont la portée
reste à fixer ([note ACL, section 3.6](../notes/2026-12-16-acl-roles-note.md)).
Le patch nomme déjà chaque unité par sa clé, ce qui laisse la place à une
révision par unité ou par portée sans changer l'écriture.

### Navigateur : unités en attente et patch

La synchronisation consomme les lots de changements. Elle tient l'ensemble
des _unités en attente_ : les clés modifiées depuis la dernière confirmation
du serveur, enregistrées dans le checkpoint IndexedDB.

À l'envoi, le _patch_ contient, pour chaque unité en attente, sa valeur
actuelle ou sa suppression, et sa révision de base. Une unité modifiée
plusieurs fois part une fois, dans son dernier état.

### Serveur : écriture par unité

`PATCH /api/projects/:projectId/document` reçoit le patch avec `If-Match` sur
la révision du document et les en-têtes du droit d'édition. Dans une
transaction :

1. vérifier la révision du document et le droit d'édition ;
2. valider chaque unité par sa définition ;
3. évaluer les règles d'unités déclenchées par les unités du patch, en ne
   lisant que les unités qu'elles déclarent, dans le patch ou dans la base ;
4. pour chaque unité, remplacer les lignes qu'elle possède, ou les supprimer ;
   l'ordre suit les clés étrangères ;
5. incrémenter la révision du document ;
6. publier la révision et les clés écrites.

Le serveur ne charge pas le document et ne le reconstruit pas. Les définitions
et les règles d'unités sont les mêmes que celles de l'éditeur.

### Persistance commune

Le noyau fournit une persistance SQLite générique : projets, bail d'édition,
médias, écriture et lecture par unité, ordre des clés étrangères. Un mod lui
fournit ses définitions d'unité et sa clé. Les fonctions dupliquées entre
Learning et Quiz Hunt disparaissent.

### Diffusion

Le flux SSE publie la révision et les clés écrites. Une fenêtre en lecture
seule demande les seules unités concernées par
`GET /api/projects/:projectId/units?keys=…` et les applique à son magasin.

### Remplacement complet

`PUT /api/projects/:projectId/document` reste réservé aux opérations qui
remplacent un document : création, import, forçage d'accès, reprise d'une
copie locale. Il écrit toutes les unités par les mêmes codecs. La relecture
complète (`GET /api/projects/:projectId`) reste celle de l'ouverture.

## Étapes

### 1. Spécifications

Mettre à jour avant le code :

- [project-api-spec.md](../specs/project-api-spec.md) : routes `PATCH …/document`
  et `GET …/units`, format du patch, réponses (`200` avec la
  révision et son ETag, `412` sur révision
  de document périmée, `400` sur unité invalide ou règle violée), contenu des
  notifications SSE ;
- [document-store-spec.md](../specs/document-store-spec.md) : image, journal,
  compaction et unités en attente dans le checkpoint (étape 6 du plan de
  réalignement) ;
- [project-session-spec.md](../specs/project-session-spec.md) : choix entre
  patch et remplacement complet, relecture par unités.

### 2. Codecs de lignes par unité

Réalisé pour l'écriture de Learning : `LearningUnitRowWriter` et
`LearningBdcRows` écrivent les lignes de chaque unité ; le remplacement
complet de `LearningSqliteProjectPersistence` passe par eux. Les lignes d'ordre
suivent la règle d'appartenance de la
[spécification de l'API](../specs/project-api-spec.md) ; l'acceptation ligne à
ligne est le test `learning-unit-row-writer.test.ts`.

Réalisé pour la lecture de Learning : `LearningUnitRowReader` lit chaque unité
depuis ses lignes (test `learning-unit-row-reader.test.ts`) et `LazyUnitReader`
fournit aux règles un lecteur qui charge à la demande.

### 3. Persistance commune du noyau

Réalisé : `SqliteProjectCatalog` (projets du mod, droit d'édition, avance de
révision, résumés, fichiers média) et les helpers SQL communs sont dans le
noyau ; Learning et Quiz Hunt les emploient et les fonctions dupliquées ont
disparu. Pas de révision par unité (voir « Révision »). Reste à l'étape 6 :
l'écriture et la lecture par unité de Quiz Hunt.

### 4. Route `PATCH` et relecture par unités

Validation par unité, règles d'unités, écriture par unité, révisions,
publication des clés ; route `GET …/units`.

Réalisé pour Learning, sans la publication des clés : `PATCH …/document` et
`GET …/units` (`LearningSqliteProjectPersistence.patchDocument` et
`readUnits`, membres optionnels `temp` de `ProjectPersistence` jusqu'à
l'étape 6). Les clés écrites sont publiées par le flux SSE. Le compteur de
lignes écrites est vérifié pour une page et pour une Section (chaque ligne écrite
porte l'identifiant de l'unité, hors la ligne de révision du projet).

Acceptation : tests du contrôleur pour chaque réponse ; après chaque suite de
commandes de test, la base écrite par patchs est identique ligne à ligne à
celle d'un remplacement complet du même état ; une mise à jour de Section
n'écrit que les lignes de son unité et la révision (compteur de lignes écrites).

### 5. Synchronisation du navigateur

Le coordinateur, devenu machine, tient les unités en attente et envoie le
patch. Il envoie le remplacement complet quand l'ensemble des unités en
attente est inconnu (checkpoint antérieur à ce plan). Un refus `412`
suit le circuit de conflit actuel. Un refus `400` suit le circuit de rejet
actuel : diagnostic remonté, pas de nouvel essai, copie locale conservée en
attente, sans remplacement complet.

Les fenêtres en lecture seule relisent les unités publiées.

Réalisé : le coordinateur envoie le patch des unités en attente
(`ProjectSyncCoordinator`, indicateur `patchesByUnit` du mod) ; l'événement
SSE `units` porte la révision et les clés écrites ; une fenêtre en lecture
seule lit les seules clés publiées et les applique à son magasin
(`document.units.apply`), avec relecture complète si une révision manque.
Limite connue : `view()` reconstruit encore le document entier après chaque
application ; C8 le retire du chemin de rendu.

### 6. Quiz Hunt

Quiz Hunt passe sur la persistance commune avec ses définitions d'unité.

Réalisé : Quiz Hunt emploie `SqliteProjectCatalog` (étape 3). Reste : son
écriture par unité, qui dépend du découpage de son document en unités (étape 11
du [plan de réalignement](2026-12-16-elce-realignement-domaine-plan.md), chantier
C10) : son codec n'a aujourd'hui qu'une unité `document`. À ce moment, il fournit
ses définitions d'unité, ses lecteur et écrivain de lignes, implémente
`patchDocument` et `readUnits`, et l'indicateur `patchesByUnit` ainsi que le
caractère optionnel de ces membres disparaissent.

### 7. Vérification dans l'application

Dans Brave, sur une copie du projet « Accueil pour le personnel intérimaire
Nutrition & Santé » et sur le document de 1500 pages (généré par le banc de
mesure) :

- taper dans une Section : le réseau montre un `PATCH` limité à ce BDC ; la
  base ne modifie que ses lignes et les révisions. Vérifié : `PATCH` du seul
  `bdc:bdc-section-page-1` sur la copie, `PATCH` de la seule unité `page:…` sur
  le document de 1500 pages, dès la première écriture après l'ouverture ;
- coût indépendant du volume : un `PATCH` d'une unité dure 30 ms sur la copie
  (400 Ko) et 36 ms sur 1500 pages (5,8 Mo), contre 127 ms pour une lecture ou
  un remplacement complet de ce document ;
- Annuler, Rétablir, ajout puis annulation d'une page et d'un sous-chapitre,
  réordonnancement d'une page (`chapter:` et `scenario:` du chapitre), page
  déplacée vers un autre chapitre (les deux chapitres, leurs scénarios et
  `page:`), renommage du projet (unité `document`), retrait d'une ancre qui
  supprime le BDC ancré (propagé en `removed`) : chaque geste est un `PATCH` et
  une révision, limités aux unités touchées. Le déplacement d'un BDC entre
  pages et la fusion de médias en double ne sont pas rejoués dans Brave : ils
  sont couverts par l'équivalence patch / remplacement complet du test serveur
  et par le test de fusion du coordinateur de synchronisation ;
- couper le réseau, modifier le titre d'une page et une Section, rétablir : un
  seul `PATCH` regroupe les unités touchées, une révision, point de contrôle
  revenu à `synced`. Un bail expiré hors ligne sans modification ne réécrit
  plus le point de contrôle ;
- deux fenêtres : la fenêtre en lecture seule ne relit que les unités publiées
  (un `PATCH` d'une page par un autre détenteur du droit donne un seul
  `GET …/units?keys=page:…`, sans lecture du projet). « Enregistrer sous… » crée
  le projet puis le fait suivre par `PATCH`. Le forçage d'accès n'est proposé
  par l'interface que dans l'état de récupération ; son chemin est couvert par
  les tests du coordinateur de session ;
- prévisualisation et exports Sighty et SCORM : ouverts sans erreur sur la
  copie du projet réel.

## Vérification

Chaque étape passe le [contrôle d'architecture](../../../docs/plans/2026-12-16-controle-architecture-depot-plan.md) :
`check:architecture` passe, et chaque fichier réécrit ou modifié par l'étape
est sorti de `architecture.baseline.json`.

## Limites

- **Granularité du BDC.** L'unité transmise est le BDC entier : une longue
  Section est renvoyée entière après chaque pause de saisie.
- **Règles d'unités.** Le contrôle serveur vaut ce que vaut la déclaration des
  règles ; leur inventaire est fait à l'étape 4 du plan de réalignement.
- **Lignes possédées.** Une ligne attribuée à la mauvaise unité ne serait pas
  réécrite quand sa source change ; les acceptations ligne à ligne des étapes
  2 et 4 gardent ce point.
- **Ouverture et exports.** L'ouverture d'un projet et les exports lisent tout
  le document, une fois, hors du chemin d'édition.
  Le chargement partiel est étudié dans la
  [note du chargement partiel](../notes/2026-12-17-chargement-partiel-document-note.md).
