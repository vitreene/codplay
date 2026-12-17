# Elcé — modèle de document et commandes

## Statut

**Fixe — structure documentaire v17 et invariants de placement vérifiés. La
validation complète des transitions de Révélation par Carte reste en cours dans
le [plan de synchronisation locale](../plan/2026-10-06-elce-local-first-synchronisation-plan.md).
Sommaire et profils sont décrits dans la [spécification dédiée](./summary-profile-spec.md).**

Cette spécification couvre le document métier manipulé par l’application et
la voie de modification utilisée par l’interface. La projection des cartes
dans le player est décrite dans la spécification du Carousel et du builder
Flux.

## Modèle

Un `ElceDocument` version 17 contient des tableaux de chapitres, pages, BDC et
médias, ainsi que `scenarioEntries`, une séquence ordonnée de références de
type `page` ou `chapter`. Une page autonome est une entrée racine sœur d’une
entrée de chapitre ; ces deux formes peuvent alterner dans la même séquence.
Chaque chapitre conserve son propre ordre de pages. La séquence racine et les
ordres internes des chapitres déterminent ensemble l’ordre de lecture. Les
pages du catalogue restent hors scénario. Une page possède un type (`flux` ou
`diapo`), un nom, une affectation de chapitre éventuelle, un ordre de BDC et
des réglages d’apparence facultatifs. Une page peut aussi porter
`allowEarlyExit`, un choix explicite qui autorise ou interdit de quitter la page
avant sa fin fonctionnelle. Quand la propriété est absente, le lecteur dérive le
défaut de la présence d’un lien interne dans les BDC de la page, y compris leurs
enfants : activé si un lien existe, désactivé sinon. Ce réglage reste disponible
sur toute page, avec ou sans lien.

Chaque BDC a un emplacement unique : dans une page, dans le catalogue, ou
comme enfant d’un BDC conteneur. Une Liste est un BDC enfant autonome d’une
Carte texte ou d’une Section ; le nœud Tiptap `listBdc` du champ riche référence
son identifiant et le payload reste attaché au BDC. Dans l’éditeur, son NodeView
reste à la position du bloc dans le flux. Il affiche par défaut la Liste ; le
bouton circulaire Settings2 ouvre l’éditeur Liste partagé au même emplacement,
et son bouton « Mode vue » revient au rendu. Un contour tireté gris clair
`#9da9a5` de `2px` identifie le BDC dans ces deux modes. La bascule est un état
local à l’éditeur et n’altère ni le nœud riche ni le payload métier. Une page
Flux peut contenir plusieurs BDC ; une page Diapo en contient au plus un, parmi
les types proposés par sa whitelist.
La whitelist règle les contextes d’ajout sans créer des types BDC distincts
selon l’emplacement. Un BDC Carousel peut être affecté à une page ou conservé au
catalogue ; il porte ses réglages ainsi qu’une séquence ordonnée d’entrées
`{ bdcId, durationMs }`. Chaque identifiant désigne un BDC Carte ou Graphe
statistique dont `parentBdcId` désigne le Carousel. Une Question peut être affectée à une page ou
conservée au catalogue. Un BDC Résultat peut être au catalogue ou placé sur une
page d’un chapitre Évaluation. Une Carte peut occuper directement une page,
être conservée au catalogue, ou être enfant d’un Carousel ou inline d’une
Section ; le JSON Tiptap porte alors sa position exacte. Une Carte
porte son layout dans `presetId`, ses valeurs et sa référence média facultative
dans `card.mediaId`. Un Graphe peut occuper directement une page,
être conservé au catalogue, ou être enfant d’un Carousel ou inline d’une
Section. Une Question porte son illustration facultative dans
`question.mediaId`. Les ressources média sont indépendantes et peuvent être
partagées par plusieurs BDC. `MediaMetadata` conserve le MIME, pas une
catégorie image/vidéo : l’application déduit celle-ci du MIME. Changer de layout
masque éventuellement des valeurs, mais ne les retire pas du BDC. La création
propose un Carousel avec sa première Carte enfant.

`ElceDocument` v17 conserve `data.summary`, `data.profile`, les Listes autonomes
et les réglages d’apparence facultatifs sur le document, chaque page et chaque
BDC. Le preset
général d’apparence est réservé au document ; le modèle enregistre séparément
les polices de titre et de corps. Les détails et la résolution par propriété
figurent dans la [spécification d’apparence](./appearance-spec.md).
`data.summary` et `data.profile` gardent leur structure et leurs invariants
décrits dans la [spécification Sommaire et profils](./summary-profile-spec.md).
`ElceDocument.fromJSON()` accepte les versions 7 à 17 et retourne toujours un
modèle v17. La migration v7 convertit les anciens textes enrichis ; la migration
v8 ajoute le réglage facultatif de sortie anticipée ; les versions v9 et v10
reçoivent les transitions Carte par défaut ; v11 convertit les anciens repères
Avatar en durées de Carousel ; v12 ajoute la palette de couleurs du projet ;
v13 convertit les listes de pages des chapitres en entrées de scénario ordonnées ;
v15 ajoute la case à cocher `card.list` du format historique de Carte ; v16
ajoute le payload des BDC Liste autonomes sans déplacer ces données historiques ;
v17 promeut les tokens de variables de résultat uniquement dans les messages des
branches du BDC Résultat. L’atome `evaluationResultLabel` reste dans le champ
riche existant et ne crée pas de nouvelle colonne SQLite.
SQLite conserve le réglage automatique de sortie anticipée comme `NULL`
et les choix explicites comme `0` ou `1` dans `pages.allow_early_exit`. Les
autres versions documentaires sont rejetées.

Les placements de BDC sont déclarés dans
[`content-location.ts`](../src/core/document/content-location.ts) :
`BDC_LOCATION` distingue page, parent et catalogue ; `BDC_ORDER` porte le type
MIME du réordonnancement par glisser-déposer ; `BdcPlacement` décrit les trois
destinations à partir des identifiants communs.
Les constantes média (`MEDIA_TYPE`, `MEDIA_MIME_PREFIX`, filtres de fichiers
et `MediaType`) sont dans
[`media-config.ts`](../src/core/media/media-config.ts).
[`CATALOG_REFERENCE`](../src/core/catalog/catalog-config.ts) définit le MIME
JSON et les discriminants `bdc`/`media` des références transférées ; les onglets
communs BDC et média sont également déclarés dans cette configuration. Chaque
ressource possède sa configuration dans `resources/` : ancrage, Carte,
Carousel, Question, Section, Graphe, Révélation, Flux et Diapo. Learning compose
ces identités dans
[`learning-definition.ts`](../src/mods/learning/learning-definition.ts) et
porte les types de chapitre, d’évaluation, d’organisation, de lecture et
d’interface auteur dans `mods/learning/`. Les types de placement de page
(`chapter`, `scenario`, `catalog`) appartiennent à
[`learning-page-placement.ts`](../src/mods/learning/organization/learning-page-placement.ts).
Les identifiants, métadonnées et vues de placement minimales partagées sont
dans [`content-document-types.ts`](../src/core/document/content-document-types.ts).
Les payloads BDC et leur vue de lecture commune sont dans
[`resource-document-types.ts`](../src/resources/document/resource-document-types.ts).
Le modèle documentaire v17 complet et ses types appartiennent à Learning dans
[`learning-document.ts`](../src/mods/learning/document/learning-document.ts) et
[`learning-document-types.ts`](../src/mods/learning/document/learning-document-types.ts).
Le contenu
éditable d’une Section (`RichTextDocument`, `SectionContent`) et sa valeur vide
initiale sont possédés par la ressource Section dans
[`resources/bdcs/section/`](../src/resources/bdcs/section/section-config.ts) ;
les types de transitions Révélation sont possédés par
[`revelation-types.ts`](../src/resources/revelation/revelation-types.ts). Ces
transferts ne changent ni les clés JSON ni les noms des commandes. L’union de
commandes Learning est dans
[`learning-document-command-types.ts`](../src/mods/learning/commands/learning-document-command-types.ts) ;
elle compose les sous-unions de Carte, Carousel, Question, Section, Graphe et
ancrage déclarées dans leurs dossiers `resources/*/authoring/`. Les façades
Carte, Question, Carousel et Graphe utilisent leurs unions de ressource. Les
factories de création de BDC correspondantes appartiennent à ces ressources.
Les factories de page par défaut, chapitre et Résultat sont des méthodes de
`LearningDocumentService`. Aucune de ces extractions ne change les noms des
commandes envoyées ni le format documentaire courant v17.

`LearningDocumentCommandService` est l’unique répartiteur des commandes
documentaires Learning. Il délègue aux services de page, BDC, ancrage, média et
Révélation, puis appelle les invariants avant de retourner le nouveau document.
Les commandes de page, de chapitre, de Section, de BDC (création, placement,
suppression) et de réglages du document s’appliquent sur les unités du document
(`handlers/` du dossier `commands/`, voir
[document-units-spec.md](document-units-spec.md)). `LearningDocumentService` porte les factories Learning de page,
chapitre et Résultat. Les autres transformations Learning restent dans
`mods/learning/commands/operations/` et sont appelées par leur service dédié.
L’ancien point d’import `domain/commands/document-commands/` délègue au service
Learning ; il ne constitue pas un second répartiteur.

Les façades d’édition qui envoient ces commandes au contrôleur XState sont des
adaptateurs applicatifs rangés dans `app/facades/` ; elles ne font pas partie
du domaine. `EditorActionsFacade` compose ces façades et les commandes de
document au point d’entrée de l’application, sans créer un autre acteur ni un
autre circuit d’écriture. `selectEditorViewModel` dérive les données affichées
depuis un snapshot XState sans modifier le document.
Un nouveau document contient un chapitre, une page Flux `Page A` et un BDC
Section vide associé au preset `section-basic`. Les registres sont déclarés
par ressource sous `resources/bdcs/*/*-presets.ts`. Le BDC Résultat n'a pas
d'entrée dans ces registres : ses branches reposent sur des Cartes enfants.
[`learning-presets.ts`](../src/mods/learning/learning-presets.ts) assemble les
registres choisis par Learning. Chaque entrée fixe le markup HTML, ses zones,
leur catégorie de contenu et leur caractère requis.
`src/core/presets/` porte les types de preset et `ElceCardPresetBuilder`.
Son constructeur reçoit obligatoirement un registre
`Readonly<Record<string, CardPreset>>` ; il n’importe aucun registre applicatif.
La composition de lecture Learning construit les builders avec ce registre.
Le moteur instancie le markup avec un identifiant racine et des parts CodPlay
propres à l’instance ; il ne crée ni BDC ni composant CodPlay.
Le BDC Résultat porte l'identifiant de preset `evaluation-result-basic`,
exigé par les invariants du document, et deux branches, `success` et
`failure`, qui référencent chacune une Carte enfant au layout Texte court. Le
BDC Carousel utilise `carousel-basic` ;
il est créé atomiquement avec un BDC Carte enfant au layout initial
`text-short-basic`. Les quatre layouts Carte partagent le même jeu de champs
métier.

`LearningDocument.toJSON()` fournit la valeur structurée enregistrable en
version 17. Le payload des Listes est stocké dans la table SQLite `list_bdcs`,
liée au BDC commun par son identifiant. Il porte la transition d’apparition
partagée des items, avec `fade` par défaut ; les références valides sont celles
du registre Révélation Elcé, comme le déclarent
[`list-types.ts`](../src/resources/list/domain/list-types.ts) et
[`list-service.ts`](../src/resources/list/domain/list-service.ts). La migration
SQLite [`add_list_transition`](../src/server/sqlite/migrations/legacy-learning/20261117150000_add_list_transition/up.sql)
ajoute `fade` aux payloads Liste plus anciens qui ne possèdent pas encore cette
propriété. Les payloads Liste conservés dans `cards.list_json` par les Cartes
historiques `list-basic` reçoivent aussi `fade` à la lecture lorsqu’ils n’ont pas
encore cette propriété ; le JSON stocké reste inchangé par cette lecture. Les
octets des médias sont conservés à part par la frontière IndexedDB.

Les types communs ne contiennent pas les payloads Learning : les services
d’ancre, d’apparence et de réglages de lecture consultent `ResourceDocumentData`
et les types de page/BDC partagés. L’adaptateur d’ancre Learning fournit
séparément le libellé de son BDC Résultat. Les registres de presets appartiennent
à leurs ressources ou à Learning, puis sont assemblés au point de composition.
Les tests du document, des commandes, de l’apparence, de l’ancrage et des
réglages, avec le typecheck et le build, vérifient ces frontières. Le 28 octobre
2026, Safari MCP a modifié le titre d’une Section et le preset d’une Carte dans
le projet temporaire ; les deux mises à jour ont été observées en
`PUT /document` `200`, avec l’état « Synchronisé ».

## Commandes

`LearningDocumentCommandService.applyCommand(document, command)` applique une
transformation immuable, vérifie la chaîne d’invariants et retourne la nouvelle
valeur. L’export historique `applyDocumentCommand` délègue à ce service. Les
commandes couvrent
la création, le renommage et le déplacement de chapitres et de pages, le
déplacement et le retrait au catalogue des bdc, la suppression définitive
d’une page ou d’un bdc disponible, la mise à jour d’une Section, d’une Question,
d’un Résultat, d’un Carousel ou d’un Graphe, l’ajout de métadonnées
média et le renommage du document.
La suppression définitive d’une page supprime ses bdc, mais conserve les médias
du catalogue. `bdc.delete` ne peut supprimer qu’un BDC inutilisé et présent dans
`catalogBdcIds` ; son média reste dans le document.
`bdc.remove` déplace au catalogue un BDC racine affecté directement à une
page. Le déplacement conserve son identifiant et ses enfants : les Cartes
restent enfants de leur Carousel ou de leur Section. Les enfants ne deviennent
pas des entrées de catalogue autonomes. La suppression définitive d’un
conteneur du catalogue supprime aussi ses BDC enfants, mais conserve les
ressources média.
`bdc.section.delete` supprime un BDC Section affecté à une page et ses BDC
Carte ou Graphe enfants référencés par des ancres ; les ressources média restent dans le
catalogue. `bdc.question.delete` supprime le BDC Question de sa page et
conserve son illustration média. `bdc.evaluation-result.delete` retire de la
page le BDC Résultat affecté ; il ne le remet pas au catalogue. La commande
`bdc.evaluation-result.update` édite ensemble ses branches Réussite et Échec ;
le service métier vérifie qu’une action choisie est permise pour sa branche.
`bdc.carousel.update` remplace les réglages et l’ordre des entrées, sans
modifier l’ensemble des BDC Carte et Graphe enfants. `bdc.card.update`,
`bdc.card.layout.set`, `bdc.card.media.set` et `bdc.card.media.attach` modifient
une carte identifiée sans dupliquer une ressource existante.
`bdc.carousel.card.delete` retire un BDC Carte enfant, mais refuse de vider le
Carousel. `bdc.carousel.delete` retire le parent et ses BDC Carte et Graphe enfants en
conservant les médias référencés. `bdc.move` peut déplacer une carte vers un
autre Carousel ; l’opération enlève son ancienne relation parent/enfant et en
crée une nouvelle tout en gardant le BDC Carte lui-même.

`page.rename` et `chapter.rename` valident un nom non vide après suppression
des espaces de bord. Ces commandes ne changent ni l’affectation des pages, ni
leur ordre, ni les BDC.

`page.create` conserve le `PagePlacement` explicite et crée une page Flux
avec un BDC initial choisi par la configuration du chapitre visé : un BDC
Section pour un chapitre standard ou une page racine, un BDC Question pour un
chapitre Évaluation. Les deux restent des BDC d’une page Flux ; aucun nouveau
format de page n’est créé pour le Quiz. Le preset et le contenu initial
viennent des constantes et services métier existants.

Une création explicitement demandée en Diapo crée un BDC Carousel direct et
sa première Carte enfant. Une Carte peut aussi être le contenu direct d’une
page ; la whitelist de l’éditeur propose ce placement selon le type de page.
Les commandes et invariants refusent plusieurs BDC directs sur une Diapo et
les types qui ne sont pas pris en charge par ce format.

`media.merge` rattache au média canonique les détails Carte et Question qui
référencent les médias en doublon, puis retire leurs métadonnées du document.
Les BDC, les pages, leur ordre et le média canonique ne changent pas ; le nom et les autres
métadonnées du canonique sont conservés. La commande exige des identifiants
distincts déjà présents et des métadonnées compatibles (MIME et taille).
Pour la consolidation vidéo réalisée le 2026-10-03, les blobs ont aussi été
comparés par SHA-256 avant l’envoi de cette commande.

Tout import depuis fichier passe par `ElceMediaResourceService` dans le worker
asynchrone de la file XState. Avant de sauvegarder le blob, il compare sa taille
et son SHA-256 aux ressources documentées et aux blobs correspondants. Une
correspondance réutilise les métadonnées et le blob existants, même si le nom de
fichier diffère. Des octets différents restent deux ressources, même avec le
même nom et la même taille. Le dépôt d’image ou de vidéo crée une Carte distincte
et lui rattache la ressource réutilisable ; il ne crée pas un BDC média. L’import d’une
illustration de Question rattache la ressource dans `question.mediaId`. Le
retrait d’un BDC ne crée pas de copie de la ressource au catalogue.
`media.merge` reste disponible pour consolider explicitement d’anciennes ressources déjà
dupliquées.

`LearningDocumentService.assertDocumentInvariants()` (validation d’un document lu) appelle le contrôle commun
`assertContentPlacementInvariants()` avec les pages, BDC et emplacements de
catalogue/scénario, puis le contrôle Learning. Le contrôle commun fonctionne
avec des types de page et de BDC indépendants de Learning ; il vérifie les
identifiants et emplacements uniques, les références directes page/BDC et
catalogue/BDC, et expose les recherches génériques de page, BDC et chapitre.
Les placements internes de Carousel et de Section, les règles des payloads et
les relations du parcours restent vérifiés au niveau Learning avec les
services métier des ressources.

Le contrôle Learning vérifie les affectations uniques, les références
page/BDC et parent/enfant, les données propres au type de BDC, et l’intégrité
des ancres : une référence désigne une Carte ou un Graphe enfant de
la même page, sans doublon dans une ou plusieurs Sections. Tout BDC racine peut être conservé au
catalogue ; les règles d’affectation par page et de chapitre restent appliquées
par les mêmes invariants. Une Carte a exactement un emplacement : une page, le
catalogue, un parent Carousel ou une Section. Un Graphe suit les
mêmes emplacements racines, Carousel ou Section. La Carte porte son layout,
ses champs et, si nécessaire, `card.mediaId`. Une Question porte son illustration dans
`question.mediaId`. Une Diapo contient au plus un BDC direct parmi les types
autorisés par sa whitelist. Les Carousels ne peuvent pas être vides. Une mise à jour
de Section compare les références avant et après l’édition ; chaque BDC dont
l’ancre a disparu est supprimé dans cette même commande et son média reste
conservé. Pour le geste explicite de retour, `bdc.anchor.return` met à jour le
contenu de la Section et affecte simultanément ce même BDC au catalogue : son
identifiant et son média sont conservés. Cette commande retire l’ancre dans la
même geste. Le clavier Suppr et une édition ordinaire qui efface l’ancre gardent
leur autre résultat : le BDC est supprimé et n’est pas remis au
catalogue ; un nouveau BDC peut être créé pour le même média.
Les commandes peuvent créer et supprimer un chapitre
vide, déplacer une page entre chapitre, racine du scénario et catalogue,
retirer une page vers le catalogue ou la supprimer définitivement avec ses bdc.
`chapter.move` réordonne une entrée de chapitre dans `scenarioEntries` sans
modifier les pages qu’elle contient. `page.move` insère une page racine à un
index de cette même séquence ; déplacer une page de chapitre vers la racine
crée une entrée racine distincte.
Le contrôleur XState possède le document et n’accepte les changements que par
un événement de commande (`document.apply` ou `page.create`). L’événement
`page.create` exige un `PagePlacement` explicite ; les actions d’interface
choisissent entre la racine du scénario et un chapitre précis. La création ne
déduit jamais un chapitre à partir de l’ordre des chapitres. Le contrôleur
possède aussi l’onglet courant du catalogue (`catalogTab`), initialisé sur les
BDC disponibles et modifié par `catalog.tab.select`.
`CATALOG_TAB` et `CatalogTabType` sont composés dans la configuration auteur
Learning à partir des onglets communs du catalogue ; l’interface affiche
séparément les BDC disponibles, les médias réutilisables et le profil. La vue
auteur ne conserve pas de copie métier ni d’état d’onglet.

Le 28 octobre 2026, Safari MCP a créé puis supprimé un chapitre vide dans le
projet temporaire « MCP Mods pilote presets 2026-10-27 ». Les deux commandes
ont été appliquées dans l’éditeur et enregistrées par `PUT /document` avec une
réponse `200` ; le chapitre n’est plus présent et le projet est revenu en
lecture seule sans alerte. Les commandes, le contrôleur, l’historique, les
builders Flux/Diapo et le player passent 139 tests ciblés ; les 16 tests
SQLite/API, le typecheck et le build passent aussi.

Le panneau « Blocs disponibles » liste chaque BDC racine conservé au catalogue.
Pour les BDC directement affectés à la page sélectionnée, son groupe « Blocs
dans la page » propose « Renvoyer au catalogue » et envoie `bdc.remove` par
`document.apply`. La ressource média reste dans le document et dans IndexedDB.
Une Carte ou un Graphe ancré se renvoie au catalogue par le circuit d’ancre afin
de retirer aussi sa référence du texte ; un enfant de Carousel ne se détache pas
individuellement par cette action.

Quand une Carte ou un Graphe disponible est déposé dans une Section Flux, la
commande `bdc.anchor.attach` rattache ce même BDC : son identifiant n’est pas
recréé et quitte `catalogBdcIds`. Tous les layouts Carte et les rendus Graphe
sont admis. Après le dépôt, le service ne propose plus ce BDC comme disponible.

## Persistance média

`attachDocumentPersistence` sérialise les écritures du document. Lorsqu’une
commande retire des métadonnées média, le raccord de persistance appelle
`ElceDocumentStore.saveDocumentAndDeleteMedia` pour les blobs dont
l’[historique documentaire](./document-history-spec.md) n’a plus besoin.
`IndexedDbDocumentStore` enregistre le document et supprime ces blobs dans une
seule transaction `readwrite` couvrant les deux magasins IndexedDB. L’opération
de fusion reste déclenchée par `document.apply` dans la machine XState ; le
raccord ne choisit pas quels médias fusionner.

`flushLocalChanges()` relit le document courant de l’acteur XState avant
d’attendre la file. Si un commit vient d’être publié et que l’abonnement n’a
pas encore mis cette révision en file, l’appel l’y ajoute. `onLocalSave` ne
programme la synchronisation qu’après la fin de l’écriture locale.

Le store local conserve plusieurs caches projet dans la même base IndexedDB :
documents et checkpoints sont indexés par identifiant de document, et les
blobs média par `MediaId`. Enregistrer un document ne retire pas les autres
caches. `ElceDocumentStore.deleteDocument(documentId)` supprime le document, son
checkpoint et les médias qu’il référence sans effacer un média encore référencé
par un autre document local. Le menu de projets attend la confirmation serveur
avant cette suppression locale ; fermer un projet ne supprime pas le projet
serveur.

## Preuves

- [`document-commands.test.ts`](../src/domain/commands/document-commands.test.ts)
  vérifie création, renommage, déplacement, retrait, suppression, réemploi
  d’un média, la suppression catalogue d’un BDC et le refus d’effacer un BDC de page,
  avec conservation du média, la suppression conditionnelle d’un chapitre,
  le retrait au catalogue d’un BDC
  placé directement dans une page, suppression d’un BDC ancré sans retour au
  catalogue, conservation et réemploi de son média, exclusivité et aller-retour
  JSON, fusion de médias, conservation des BDC et placements, rejet de
  métadonnées incompatibles.
- Le même fichier vérifie la création, la mise à jour des deux branches et le
  retrait par commande du BDC Résultat.
- Le même fichier vérifie que les versions 1, 2 et 3 sont rejetées, le mélange et
  le déplacement d’entrées page/chapitre à la racine, le déplacement d’une
  page de chapitre vers la racine et les invariants de placement correspondants.
- [`learning-sqlite-project-persistence.test.ts`](../src/mods/learning/persistence/server/sqlite/learning-sqlite-project-persistence.test.ts)
  vérifie l’ajout des colonnes d’apparence facultatives et la migration ciblée
  des anciens presets locaux de Demo5, avec restauration des presets canoniques
  au rollback. Les autres projets ne sont pas convertis.
  Il vérifie aussi la migration des anciens projets, la conservation du défaut
  automatique de sortie anticipée sous forme de valeur nulle, l’aller-retour
  SQLite des choix explicites et la lecture/écriture du document v16 avec les
  payloads des BDC Liste.
- Le même fichier vérifie les champs et médias d’un BDC Carte à travers les
  layouts, le déplacement vers un autre Carousel, la suppression enfant/parent,
  la Carte autonome dans la séquence Flux et comme unique BDC direct d’une
  Diapo, le rejet d’une seconde entrée directe dans la Diapo et l’exclusivité
  des données de type.
- Le même fichier vérifie le retrait au catalogue et le retour vers une page
  compatible pour les six types de BDC racines, le refus d’un Résultat hors
  chapitre Évaluation, ainsi que la conservation des enfants d’un
  Carousel ou d’une Section catalogués.
- Après le déplacement de `BDC_LOCATION` et `BDC_ORDER` vers
  [`content-location.ts`](../src/core/document/content-location.ts),
  [`controller-machine.test.ts`](../src/mods/learning/integration/controller-machine.test.ts)
  et [`page-editor.test.tsx`](../src/app/remix/workspace/page-editor.test.tsx)
  vérifient encore les placements et le réordonnancement via le MIME existant.
  Les trois suites ciblées passent avec 61 tests.
- [`anchor-drop-service.test.ts`](../src/domain/anchor/anchor-drop-service.test.ts)
  vérifie les six types racines au catalogue et la dépose d’une Carte ou d’un
  Graphe dans le texte.
- [`page-editor.test.tsx`](../src/app/remix/workspace/page-editor.test.tsx)
  vérifie dans le workspace Remix le glisser d’une Carte disponible vers une
  page compatible et son retour par l’action « Renvoyer au catalogue ».
- [`diapo-scene-builder.test.ts`](../src/builders/diapo/diapo-scene-builder.test.ts)
  vérifie Carousel, Carte et Question en Diapo ;
  [`statistical-graph-placements.test.ts`](../src/builders/statistical-graph/statistical-graph-placements.test.ts)
  vérifie le Graphe direct en Diapo.
- [`app-layout.test.tsx`](../src/app/layout/app-layout.test.tsx) vérifie les
  actions icônes accessibles de création à la racine et dans un chapitre,
  l’emplacement produit, ainsi que l’édition centrale des noms de page et de
  chapitre via le contrôleur XState.
- [`document-persistence.test.ts`](../src/mods/learning/integration/document-persistence.test.ts)
  vérifie que le remplacement d’un média utilisé et la suppression de son blob
  passent par une seule opération de persistance.
- [`project-operations.test.ts`](../src/mods/learning/integration/project-operations.test.ts)
  vérifie qu’un changement de projet vide également une révision XState tout
  juste validée, avant d’attendre la confirmation distante.
- [`controller-machine.test.ts`](../src/mods/learning/integration/controller-machine.test.ts)
  vérifie la possession du document par XState, une modification visible par
  commande, la sélection d’onglet du catalogue et `bdc.delete`, ainsi que la
  création de pages à la racine ou dans le chapitre explicitement indiqué, et
  la sélection de la page créée. Il vérifie aussi la pose d’ancre d’un BDC
  inutilisé par `bdc.anchor.attach` et la
  suppression du BDC ancré (avec conservation du média) lors d’une édition
  ordinaire qui supprime son ancre. Il vérifie aussi le retour dédié par
  `bdc.anchor.return`, qui conserve l’identifiant du BDC et sa ressource média.
- Le même fichier vérifie les imports identiques via les commandes XState :
  le second fichier réutilise le média et le blob déjà conservés tout en
  créant un nouveau BDC ancré ; une illustration réimportée dans une autre
  Question partage également la ressource existante.
- [`media-resource-service.test.ts`](../src/core/media/media-resource-service.test.ts)
  vérifie que SHA-256 reconnaît les mêmes octets sous un nom différent ou un
  MIME différent, et garde séparés des octets différents de même taille. Le
  MIME stocké sur la ressource est la source de la catégorie de rendu.
- Après le déplacement de la configuration média vers
  [`media-config.ts`](../src/core/media/media-config.ts),
  [`card-editor-rules.test.ts`](../src/app/editor/card/card-editor-rules.test.ts)
  vérifie les types média admis par layout, et
  [`summary-profile-settings.test.tsx`](../src/app/remix/workspace/summary-profile-settings.test.tsx)
  vérifie le filtre de fichier image. Les tests Flux, Diapo et ancre couvrent
  les projections concernées. Les six suites ciblées passent avec 58 tests.
- [`catalog-config.ts`](../src/core/catalog/catalog-config.ts) porte désormais
  `CATALOG_REFERENCE` ; `anchor-drop-service.test.ts` vérifie les références
  BDC/média, et `page-editor.test.tsx` vérifie leur transfert JSON au dépôt.
  Les suites catalogue, ancre, Carte et page éditeur passent avec 31 tests.
- [`card-preset-builder.test.ts`](../src/core/presets/card-preset-builder.test.ts)
  vérifie le moteur avec un preset fourni par sa fixture, sans registre
  applicatif, ainsi que le markup, les classes, les identifiants de zone et
  l’erreur d’un preset absent.
- [`card-preset-builder.test.ts`](../src/builders/card/card-preset-builder.test.ts)
  vérifie tous les objets du registre Learning, les catégories et zones
  requises du preset Question, les `id` des éléments produits, la distinction
  entre deux instances du même preset et l’insertion du texte Section dans sa
  zone. Les tests des builders Carte, Carousel, Question, Résultat, Flux et
  Ancre vérifient leurs intégrations avec le registre injecté.
- Dans Safari, supprimer l’ancre de test sur Page E a supprimé son BDC sans
  augmenter le catalogue des BDC disponibles. Le média est resté disponible ;
  un nouveau dépôt a créé un BDC à identifiant distinct qui référence ce même
  média.
- Dans Safari, les onglets « Blocs disponibles » et « Médias » affichent chacun
  leur collection, et les boutons de sélection changent l’onglet via XState.
  La suppression d’un BDC au catalogue conserve les ressources média ; après
  rechargement, les trois anciens BDC de test restent supprimés, les trois
  médias demeurent au catalogue et Page A conserve ses deux ancres.
- Dans Safari MCP, déposer un BDC ancré directement sur le bouton « Blocs
  disponibles » depuis l’onglet « Médias » active l’onglet et remet le même BDC
  au catalogue après retrait de son ancre. Le geste passe par le `dragend`
  Tiptap, `SectionEditor`, la façade, XState et `bdc.anchor.return` ; aucune
  copie du BDC n’est créée.
- Dans la copie temporaire « MCP Mods pilote presets 2026-10-27 » sur Safari
  MCP, une Carte nouvellement créée est rendue dans une Section avec le preset
  `text-short-basic`. Le dépôt catalogue→Section conserve le même `bdcId` et
  passe par le gestionnaire Tiptap, la façade et la commande XState. Un Graphe
  est ensuite réordonné avant la Section avec le MIME
  `application/x-elce-bdc-order+json`. Les événements de glisser-déposer ont été
  émis par l’outil MCP `evaluate_javascript` ; les gestionnaires de l’interface
  réelle ont été exécutés, mais le parcours ne vérifie pas un déplacement
  physique à la souris.
- Le même parcours dépose un PNG de test dans l’éditeur d’une Carte au preset
  `photo-basic`. La requête média envoie `Content-Type: image/png`, l’API répond
  `201` avec l’URL et l’identifiant de ressource, l’aperçu du même éditeur affiche
  l’image en 1 × 1 et la sauvegarde du document répond `200`. Cela vérifie
  l’import, la déduction du type et le rattachement au BDC par le circuit auteur
  existant.
