# Elcé — API locale des projets

## Rôle

Le routeur Fetch Remix expose les opérations du catalogue local des projets.
Les projets existants peuvent conserver un document v7 à v14.
`LearningDocument.fromJSON()` migre les versions v7 à v13 vers le modèle v14.
Les créations et remplacements envoyés par l’éditeur utilisent le format v14.
Le navigateur crée le document initial ; le serveur reçoit ensuite sa valeur
structurée et la persiste. Le routeur ne crée pas un second document initial.

Cette spécification décrit le contrat HTTP du routeur et du contrôleur. La
frontière `ProjectPersistence` isole le stockage ; ce contrat ne transforme
pas le document complet en colonne JSON de SQLite. Le contenu métier du BDC
Graphe est l’exception : `StatisticalGraphContent` est conservé en
JSON opaque dans `statistical_graphs.content_json`. Les métadonnées communes
d’identité et de placement de ce BDC restent relationnelles.

## Accès direct depuis l’éditeur

L’éditeur appelle l’API depuis le navigateur, sans proxy Vite. L’origine par
défaut est `http://127.0.0.1:5181` ; `VITE_ELCE_API_ORIGIN` permet de la
remplacer pour l’environnement local. En lancement normal, le serveur de
développement écoute sur `127.0.0.1` uniquement.

Pendant le portage Remix, `npm run dev:elce` à la racine démarre ensemble
l’éditeur Vite sur le port `5175` et cette API sur le port `5181`, en réutilisant
les scripts de développement existants. Cette orchestration est temporaire ;
le plan de transposition prévoit son remplacement par les scripts du serveur
Remix quand cette étape sera appliquée. Pour lancer l’API seule :
`npm run dev:api --workspace=@codplay/elce`.

`ELCE_DATA_DIRECTORY` désigne le répertoire qui contient `elce.sqlite` et
`media/`. La commande racine `npm run dev:elce` conserve une valeur explicite ;
sinon, elle sélectionne le premier répertoire qui contient la base et le dossier
`media/`, dans cet ordre : `~/Projets/Elce/Elce-donnees`, puis
`~/Elce-donnees`. Si aucun des deux ne convient, le serveur utilise
`.elce-data` dans le paquet Elcé.

Pour essayer le lecteur sur un téléphone du même réseau local, la commande
racine `npm run dev:elce:network` lance l’interface et l’API sur les ports
`5175` et `5181`, liées aux interfaces réseau de la machine. Le lancement
choisit une IPv4 privée active et imprime les adresses de preview et d’API.
Ce mode est opt-in ; il ne change pas le lancement local habituel.

Pour les requêtes navigateur, le serveur autorise les origines HTTP de boucle
locale (`localhost`, `127.0.0.1` et `[::1]`), quelle que soit leur origine de
port. Le prévol `OPTIONS` autorise les méthodes `GET`, `POST`, `PUT`, `PATCH`,
`DELETE` et les en-têtes `Content-Type`, `If-Match`, `X-Elce-Page-Id` et
`X-Elce-Edit-Grant`. Il expose `ETag` à l’éditeur ainsi que `Content-Disposition`
et `X-Elce-Scorm-Filename` pour l’export SCORM. En mode réseau, l’origine
exacte de la preview peut lire le document, l’état test initial et les médias,
mais n’effectue aucune mutation. Les écritures du document, des médias et de
l’état test, l’index des projets et les droits d’édition restent refusés depuis
cette origine. Le prévol réseau autorise seulement `GET` et `HEAD` pour les
lectures du document et de l’état test ; un prévol `PUT /test-state` est refusé.

Chaque réponse API destinée à une origine locale autorisée, y compris une
réponse média diffusée par FileStorage, inclut `Access-Control-Allow-Origin`
avec l’origine de la requête et `Vary: Origin`. Le prévol seul ne suffit pas :
le navigateur doit aussi pouvoir lire les octets média par `fetch`, notamment
lorsqu’une copie indépendante récupère les médias du projet source.

## Requêtes et réponses

| Méthode et chemin | Requête | Réponse |
| --- | --- | --- |
| `POST /api/exports/sighty` | `multipart/form-data` : `document` JSON v7 à v14 et un fichier `media:<id>` par média référencé | `200 application/zip`, `Content-Disposition: attachment; filename="<nom>.sighty.zip"`, `Cache-Control: no-store` ; aucune persistance |
| `POST /api/exports/scorm` | `multipart/form-data` : `sightyPackage` ZIP, `documentName`, `version` (`1.2`, `2004v3` ou `2004v4`) et `monoSco` (`true` ou `false`) | `200 application/zip`, nom stable dans `Content-Disposition` et `X-Elce-Scorm-Filename`, nombre de packages dans `X-Elce-Scorm-Package-Count`, `Cache-Control: no-store` ; aucune persistance |
| `GET /api/projects` | — | `200 { "projects": [{ "id", "name", "revision" }] }` |
| `POST /api/projects` | `ElceDocumentData` v14 en JSON | `201 { "project": { "id", "name", "revision": 0 } }` et `ETag: "0"` |
| `GET /api/projects/:projectId` | — | `200 { "project", "document" }` et l’ETag de la révision courante |
| `GET /api/projects/:projectId/events` | Abonnement SSE de l’éditeur au projet du mod courant | `200 text/event-stream` ; révision confirmée ou `null` après suppression |
| `POST /api/projects/:projectId/edit-access` | `{ "pageId": string, "force"?: true }` | `200 { "grantId": string, "recovered": boolean }` ; une répétition normale par la page détentrice retrouve son droit ; `force: true` le remplace |
| `GET /api/projects/:projectId/edit-access` | En-têtes de droit | `200 { "held": boolean }` |
| `PUT /api/projects/:projectId/edit-access` | En-têtes du droit courant | `204` si le bail est renouvelé ; `409 edit_access_lost` sinon |
| `DELETE /api/projects/:projectId/edit-access` | En-têtes de droit | `204` si la paire courante a libéré le droit |
| `PATCH /api/projects/:projectId` | `{ "name": string }` et en-têtes de droit | `200 { "project" }`, avec le nom mis à jour, la révision suivante et son ETag |
| `DELETE /api/projects/:projectId` | En-têtes de droit | `204` |
| `PUT /api/projects/:projectId/document` | `ElceDocumentData` v14, `If-Match: "<revision>"` et en-têtes de droit | `200 { "project" }` et l’ETag de la nouvelle révision |
| `PATCH /api/projects/:projectId/document` | `{ "units": [{ "key", "value" } \| { "key", "removed": true }] }`, `If-Match: "<revision>"` et en-têtes de droit | `200 { "project" }` et l’ETag de la nouvelle révision ; seules les lignes des unités nommées sont réécrites |
| `GET /api/projects/:projectId/units?keys=<clé>,<clé>` | — | `200 { "project", "units": { "<clé>": valeur } }` et l’ETag de la révision de lecture ; une unité inexistante est absente de `units` |
| `GET /api/projects/:projectId/test-state` | — | `200 { "state" }` et un ETag de révision indépendant |
| `PUT /api/projects/:projectId/test-state` | `{ "state": ProjectTestState }`, `If-Match: "<revision>"` | `200 { "state" }` et l’ETag suivant ; `412` si périmé |
| `PUT /api/projects/:projectId/test-state/profile` | `{ "profileValues": ProjectTestState["profileValues"] }`, `If-Match: "<revision>"` | Enregistre le profil soumis sans remplacer les autres champs de l’état ; `200 { "state" }` et l’ETag suivant ; `412` si périmé |
| `PUT /api/projects/:projectId/media/:mediaId` | Octets du média en corps brut et en-têtes de droit | `201 { "media": { "id", "url" } }`, ou `204` si les octets sont déjà enregistrés sous cette ressource |
| `GET /api/projects/:projectId/media/:mediaId` | — | Fichier média avec son type MIME et sa taille |

Les corps JSON de création et de remplacement sont les documents v14 structurés
produits par `LearningDocument.toJSON()`. La route d’export Sighty peut aussi
lire les formats v7 à v13 et les reconstitue avant l’export. La persistance
projette le document vers les tables ; le JSON riche de Tiptap et le contenu
complet du BDC Graphe sont les deux champs JSON en base. Les autres BDC, dont
Question/Réponses, conservent leurs projections relationnelles.

L’état auteur lu par `GET /test-state` est initialisé à `{ schemaVersion: 1 }`
et à la révision `0` lorsqu’aucune ligne n’existe encore. Son premier `PUT`
crée la ligne. Cette ressource ne demande pas le droit d’édition documentaire
et n’incrémente pas la révision du projet.

La route `PUT /test-state` sert aux contextes auteur qui enregistrent
explicitement l’état complet. La preview réseau peut lire l’état, mais son
écriture complète reste interdite. Après validation du formulaire, le popup
local utilise `PUT /test-state/profile` pour enregistrer uniquement le profil
et l’état soumis, avec le même compare-and-swap. Les réponses, la progression,
les évaluations et la navigation de consultation restent en mémoire et ne sont
pas enregistrées par cette route. Fermer le popup détruit ces changements
non enregistrés.

Les documents reçus passent par `ElceDocument.fromJSON()` puis
`assertDocumentInvariants()`. Le corps d’un remplacement doit porter le même
identifiant que `:projectId`. Un remplacement n’est appliqué que si la révision
envoyée dans `If-Match` est la révision courante.

Un `PATCH …/document` ne charge pas le document. Dans la transaction, la
révision et le droit sont contrôlés, les unités avant écriture sont lues par
clé, chaque valeur est validée par la définition de son type d’unité, les
règles d’unités du mod sont évaluées sur le lot (elles lisent à la demande les
unités qu’elles déclarent, dans le patch ou dans les lignes), puis les lignes
des unités sont écrites et la révision avance. Le patch est refusé en entier
(`400`) s’il est vide, nomme deux fois une unité, porte une clé dont
l’identifiant a une forme invalide, ou si une définition ou une règle refuse
une unité. Tant qu’une persistance n’offre pas l’écriture par unité, `PATCH`
et `GET …/units` répondent `501`.

Les écritures d’un projet existant (`PATCH`, `DELETE`, `PUT document`, `PATCH
document`, `PUT media`) et la libération du droit présentent la paire
`X-Elce-Page-Id`/`X-Elce-Edit-Grant`. SQLite garde une seule paire par projet.
L’acquisition d’une autre page renvoie `409 edit_access_occupied` tant que le
bail est actif. Après expiration, une autre page peut le reprendre ; jusque-là,
la paire actuelle reste valide et peut renouveler le bail ou effectuer une
écriture. L’expiration seule ne révoque pas le détenteur. La libération, une
reprise par une autre page ou `force: true` remplace le droit ; l’ancien droit
ne peut alors plus écrire. Le contrôle du droit et la mutation documentaire se
font dans la même transaction. Le `PUT` média revérifie la paire dans la
transaction qui publie sa clé de fichier ; un fichier refusé est retiré. La
création d’un nouveau projet reste libre, pour permettre une copie indépendante.
Une reprise après expiration ou avec `force: true` retourne un droit neuf et
`recovered: true`; l’éditeur relit alors la dernière révision confirmée avant
d’activer ses commandes.

## Erreurs

Les réponses d’erreur ont la forme `{ "error": "<code>" }`, sauf les
diagnostics documentaires et le doublon de média qui ajoutent leurs champs
spécifiques :

| Statut | Code | Sens |
| --- | --- | --- |
| `400` | `invalid_request` | JSON, document v14, identifiant ou nom de type invalide ; un `PUT /document` ajoute le diagnostic décrit ci-dessous |
| `404` | `project_not_found` | Le projet demandé n’existe pas |
| `409` | `project_already_exists` | L’identifiant du document existe déjà |
| `409` | `edit_access_occupied` / `edit_access_lost` | Une autre page détient le projet, ou la paire envoyée n’est plus courante |
| `428` | `edit_access_required` | Une mutation n’a pas présenté les deux en-têtes de droit |
| `412` | `revision_mismatch` | La révision de `If-Match` est périmée ; aucune écriture n’est faite |
| `428` | `if_match_required` | Un remplacement de document doit fournir sa révision |
| `400` | `invalid_media_body` / `media_size_mismatch` | Le corps fichier manque ou sa taille ne correspond pas aux métadonnées SQLite |
| `400` | `invalid_export_body` / `invalid_export_document` / `unknown_export_media` / `invalid_export_media` / `invalid_export_media_size` | Le formulaire d’export, son document ou ses fichiers sont invalides |
| `422` | `sighty_export_failed` | Le document ou ses ressources ne peuvent pas produire un paquet Sighty complet |
| `400` | `invalid_scorm_export_body` / `invalid_scorm_export_package` / `invalid_scorm_export_version` / `invalid_scorm_export_mono_sco` / `invalid_scorm_export_document_name` | Le formulaire, le ZIP Sighty, l’édition, l’option monoSCO ou le nom du projet est invalide |
| `422` | `scorm_export_failed` | L’assemblage SCORM du paquet Sighty a échoué |
| `404` | `media_not_found` | La ressource ou son fichier serveur est absent |
| `409` | `media_changed` / `media_already_has_file` | Les métadonnées ont changé pendant l’upload ou la ressource possède déjà un autre contenu |
| `409` | `media_already_exists` | Les octets appartiennent déjà à une autre ressource du projet ; la réponse inclut son `mediaId` canonique |
| `415` | `unsupported_media_type` | Le type MIME du média ne fait pas partie des types pris en charge par le modèle |

Un rejet de validation par `PUT /api/projects/:projectId/document` retourne
`{ "error": "invalid_request", "diagnosticId": "<uuid>",
"diagnosticReason": "<reason>" }`. Les raisons distinguent
`invalid_if_match`, `invalid_json`, `invalid_document_shape`,
`document_rehydration_rejected`, `document_invariants_rejected` et
`document_id_mismatch`. Un `PATCH …/document` retourne le même corps avec, pour
raison, le message du refus de l’unité. L’API journalise le même identifiant, le projet, la
route et la raison ; lorsque la reconstitution ou les invariants échouent, le
log conserve au plus huit frames d’appel, sans le message dynamique de
l’erreur. Ni le corps, ni le nom, ni le contenu éditorial du document ne sont
journalisés. Le client garde l’identifiant et la raison dans
`ElceProjectApiError`, affichés avec l’erreur de synchronisation, et ne
réessaie pas un `invalid_request` déterministe. La copie locale reste en
attente afin de pouvoir l’inspecter ou la récupérer.

## Persistance SQLite vérifiée

[`SqliteProjectCatalog`](../src/core/server/projects/sqlite-project-catalog.ts)
porte ce que les persistances de mod partagent : projets du mod, droit
d'édition, avance de révision avec son bail, résumé de projet et fichiers média.
Les persistances de Learning et de Quiz Hunt l'emploient et n'ajoutent que leurs
lignes de document. Les requêtes SQL communes (`queryRows`, `requireRow`,
`byPosition`, `serializeOptionalJson`) sont dans
[`sqlite-statements.ts`](../src/core/persistence/sqlite/sqlite-statements.ts).

`SqliteProjectPersistence` implémente `ProjectPersistence` avec
`remix/data-table/sqlite`. À l’ouverture, `openProjectDatabase()` applique les
migrations SQL chargées avec `loadMigrations()` de Remix. Les tables relationnelles
stockent les champs du modèle ; la colonne `format_version` permet de lire les
documents v7 à v14, et les migrations ajoutent les colonnes des versions
ultérieures. Aucune table ne contient le document Elcé entier en JSON.
`sections.content_json` garde le JSON Tiptap et
`sections.markup_html` son export HTML. `statistical_graphs` garde le contenu
complet du Graphe dans `content_json` ; les tables `graph_categories`,
`graph_series` et `graph_values` sont supprimées. Question/Réponses conserve
les tables `questions` et `question_answers`. Les colonnes `summary_json` et
`profile_json` enregistrent les réglages du Sommaire et du profil. La table
`project_test_states` conserve séparément le JSON de test auteur et sa révision.
Les détails des BDC Liste sont stockés dans `list_bdcs`. La migration
`20261117120000_backfill_list_bdc_payloads` récupère le payload des anciennes
Listes référencées qui n’ont pas encore de détail dédié, depuis le
`cards.list_json` de leur Carte parente, sans supprimer ni modifier cette valeur
historique. Les Cartes `list-basic` historiques lisent aussi leur propre
`cards.list_json` ; si ce payload n’a pas encore de transition, le décodeur
retourne `fade` dans le document reconstruit sans réécrire la valeur persistée.
Les colonnes `appearance_json` de `projects`, `pages` et `content_blocks`
enregistrent les réglages d’apparence facultatifs correspondants. La migration
`20261024190000_flatten_demo5_local_appearance_presets` convertit les presets
locaux uniquement pour Demo5 ; le contrat complet figure dans la
[spécification d’apparence](./appearance-spec.md).
La migration `20261025120000_rebuild_appearance_class_system` convertit le
document Demo5 du format 6 au format 7 : les références de duo deviennent des
choix distincts pour titre et corps, et Transparent devient `density: "none"`.
Elle ne convertit pas les autres projets. Son application à la base locale a
été vérifiée : `GET /api/projects/demo5-elce-comparison` retourne le document
v7 et l’éditeur l’ouvre sans erreur de version.
La migration `20261015100000_add_summary_page_continuation_mode` complète les
réglages existants avec `pageContinuationMode: "endpage"` seulement quand cette
clé manque ; elle préserve une valeur déjà enregistrée.
La migration `20261103120000_add_card_revelation` ajoute les colonnes
`intro_transition_ref` et `outro_transition_ref` à `cards` et fait passer les
projets v9 au format v10. Les deux colonnes sont nullables afin de conserver les
remplacements de transition par Carte sans réécrire les valeurs existantes.

Le dépôt restitue le document à partir des lignes `projects`, `chapters`,
`pages`, `scenario_entries`, `catalog_pages`, `media_resources`,
`content_blocks`, `content_block_placements`, `statistical_graphs.content_json`
et des tables de détail des BDC relationnels. L’ordre des entrées de scénario,
des pages de chapitre, des BDC et des médias est conservé par les positions
relationnelles. Les réglages Évaluation sont des colonnes facultatives du
chapitre. Les Cartes et les Questions portent
leurs références média distinctes ; la ressource garde le type MIME, la clé
de fichier serveur et l’empreinte optionnelle.

La création, le renommage, la suppression et le remplacement du document se
font dans une transaction. Le remplacement incrémente la révision uniquement
si `If-Match` correspond à la révision courante. Une sauvegarde du document
préserve la clé de stockage et l’empreinte déjà enregistrées pour les médias
qui restent présents.
Les lignes d’un projet Learning s’écrivent par unité, par
`LearningUnitRowWriter` (`persistence/server/sqlite/`) : le remplacement du
document est l’écriture de toutes ses unités. Chaque unité possède ses lignes :
`document` les colonnes du projet autres que la révision et le bail,
`media:<id>`, `chapter:<id>` et `page:<id>` leur ligne, `bdc:<id>` sa ligne
`content_blocks`, ses lignes de détail et, pour une vue de Carousel, les
placements de ses enfants ; `scenario:<id>` les entrées d’une liste,
`catalog` les pages du catalogue et les placements du catalogue, `page:<id>`
les placements de ses BDC directs. Un BDC enfant d’un parent qui n’est pas un
Carousel possède son propre placement. L’écriture d’un ensemble d’unités suit
quatre temps : libérer les lignes d’ordre et de détail de chaque unité écrite,
supprimer les unités retirées, écrire les lignes de contenu (document, médias,
chapitres, pages, BDC), écrire les lignes d’ordre. Une unité modifiée réécrit
ses lignes en place, ce qui garde les lignes qui y renvoient ; un média
nouveau prend la dernière position et un média existant garde la sienne.
Écrire les lots d’une suite de gestes donne les mêmes lignes qu’écrire en une
fois le document final (comparaison table par table :
[`learning-unit-row-writer.test.ts`](../src/mods/learning/persistence/server/sqlite/learning-unit-row-writer.test.ts)).
La migration `20261011180000_add_project_edit_access` conserve le détenteur et
l’identifiant du droit dans `projects`, y compris après réouverture de SQLite.
La migration `20261012120000_add_project_edit_lease` ajoute son échéance. Le
serveur accorde un bail de 12 secondes ; la page détentrice le renouvelle toutes
les 3 secondes. Après expiration, une autre page peut acquérir un droit neuf ;
tant qu’elle ne l’a pas fait, le titulaire courant peut encore renouveler et
écrire. La reprise et le renouvellement sont sérialisés par les transactions
SQLite : le premier validé décide si l’ancien droit reste courant. `force: true`
remplace aussi immédiatement un bail encore actif. Les requêtes présentant
l’ancien droit sont refusées après son remplacement.

La migration `20261013120000_store_statistical_graph_json` convertit les lignes
relationnelles des Graphes existants en `StatisticalGraphContent` JSON puis
supprime leurs trois tables de détail. Sa migration inverse recrée les lignes
relationnelles. Les lignes Question/Réponses ne sont pas touchées.

### Base commune aux mods Learning et Quiz Hunt

Le [répertoire de données](#accès-direct-depuis-léditeur) est commun aux deux
mods. Un chemin absolu hors du dépôt rend ces données indépendantes des
changements de branche. Si le serveur web réutilise une API déjà en écoute,
cette API conserve son répertoire ouvert au démarrage.

[`openElceProjectDatabase()`](../src/server/elce-project-database.ts) charge
l’historique SQL partagé conservé sous
[`src/server/sqlite/migrations/legacy-learning/`](../src/server/sqlite/migrations/legacy-learning/)
et les migrations propres aux mods (actuellement Quiz Hunt), les ordonne par
identifiant puis les applique à une seule base. Les migrations historiques
gardent leurs identifiants et leur contenu SQL. `projects.mod_key` sépare les
catalogues (`learning` par défaut, `quiz-hunt` pour Quiz Hunt) sans ajouter
d’identité de mod au document. Chaque adaptateur de persistance filtre ses
lectures et écritures par cette clé et garde ses propres transactions,
organisation et réglages.

Les protocoles partagés des projets et des médias reçoivent explicitement la
clé du mod. Les lectures et mutations d’un projet ou de son média restent
filtrées par cette clé ; seule l’énumération globale des clés de stockage est
commune, afin que le nettoyage des fichiers physiques protège les médias des
deux mods.

Les opérations SQLite d’acquisition, de renouvellement, de vérification et de
libération du droit sont partagées dans
[`sqlite-project-edit-access.ts`](../src/core/server/projects/sqlite-project-edit-access.ts).
Chaque dépôt fournit explicitement son mod et conserve la transaction qui
encadre les mutations. La publication transactionnelle de la référence média
est partagée dans
[`sqlite-media-publication.ts`](../src/core/server/media/sqlite-media-publication.ts) ;
elle revérifie le droit courant avant de publier la clé de fichier.

Learning et Quiz Hunt enregistrent les identités, placements et contenus des
BDC communs dans les mêmes tables relationnelles. Les requêtes d’écriture et
les conversions de lignes sont préparées par les ressources Section, Question,
Carte, Carousel et Graphe ; les deux adaptateurs les exécutent dans leurs
transactions. Quiz Hunt conserve ses réglages de jeu, ses groupes et les
options couleur/obligatoire des pages dans ses tables propres. Les métadonnées
média restent dans `media_resources`.

[`quiz-hunt-sqlite-project-persistence.test.ts`](../src/mods/quiz-hunt/persistence/server/sqlite/quiz-hunt-sqlite-project-persistence.test.ts)
vérifie la sauvegarde et la réouverture d’une Question, d’une Section, d’une
Carte et de leurs références média dans les tables communes, avec un projet
Learning dans la même base. Il vérifie aussi que chaque dépôt ne peut pas lire
le projet ni les médias de l’autre mod. Les listes de chaque adaptateur ne
retournent que les projets de leur mod. Les allers-retours relationnels Learning restent
couverts par
[`learning-sqlite-project-persistence.test.ts`](../src/mods/learning/persistence/server/sqlite/learning-sqlite-project-persistence.test.ts).
Ce fichier vérifie aussi qu’une Carte `list-basic` historique sans transition
se relit avec `fade` sans réécrire son `cards.list_json`.

## Notifications de révision

Le routeur projet ouvre un abonnement par projet depuis l’éditeur local.
Un projet absent du catalogue du mod retourne `404 project_not_found`.
Un message SSE contient l’entier de la révision après confirmation SQLite
d’une sauvegarde ou d’un renommage, ou `null` après suppression. Un
`PATCH …/document` publie à la place l’événement nommé `units` :
`{ "revision", "keys" }`, avec les clés des unités écrites ; le client le
transmet à la fenêtre en lecture seule, qui lit ces clés par `GET …/units`. SQLite reste
la source du document, que l’éditeur lit via sa route existante après
connexion ou reconnexion. L’API termine les flux en cours à son arrêt.
La politique de preview réseau réserve cet abonnement à l’éditeur local.
Le test « streams committed project revisions and deletion » couvre aussi
l’absence de notification d’une écriture périmée.
[Routeur projet](../src/core/server/http/project-api-router.ts) ·
[Test SQLite](../src/mods/learning/persistence/server/sqlite/learning-sqlite-project-persistence.test.ts)

## Fichiers média

L’éditeur crée d’abord la ligne `media_resources` avec son nom, son type MIME
et sa taille. `PUT /api/projects/:projectId/media/:mediaId` reçoit ensuite le
fichier en corps HTTP brut. Le serveur écrit le flux dans un fichier temporaire
et calcule son SHA-256 pendant cette écriture. La taille reçue doit être
identique à celle déclarée dans SQLite. Le fichier fini est copié dans le
FileStorage filesystem de Remix ; la transaction SQLite publie ensuite sa
`storage_key` et son empreinte. Une interruption avant publication laisse un
fichier sans référence, nettoyé au prochain démarrage.

Le stockage est immuable par ressource média. Répéter le même upload pour le
même `mediaId` renvoie `204`. Envoyer un contenu différent pour une ressource
déjà enregistrée renvoie `409 media_already_has_file`. Si les mêmes octets sont
envoyés sous un autre `mediaId` du même projet, l’API renvoie `409
media_already_exists` avec l’identifiant canonique ; aucun second fichier ni
référence n’est publié. Le document peut ensuite consolider les références par
sa commande métier `media.merge`. Cette réponse est l’exception au format
d’erreur simple : elle inclut aussi `mediaId`.

`GET` sert le fichier via `createFileResponse()` de Remix, à partir de sa clé
FileStorage. La réponse déclare `Cache-Control: public, max-age=31536000,
immutable`. L’aide Remix fournit les réponses conditionnelles et les requêtes
`Range` pour les types média non compressibles ; Elcé n’implémente pas de
gestionnaire `Range` parallèle. Le test HTTP vérifie une réponse `206` et son
`Content-Range` pour une vidéo. [`sqlite-project-persistence.test.ts`](../src/mods/learning/persistence/server/sqlite/learning-sqlite-project-persistence.test.ts)
vérifie également les en-têtes CORS et `Vary: Origin` sur une réponse média
complète.

La suppression d’une ressource du document ou du projet supprime aussi les
fichiers qui ne sont plus référencés. Le nettoyage protège les clés d’uploads
en cours ; à leur finalisation, il retire également les fichiers rendus
orphelins par une suppression concurrente. Le démarrage supprime les
temporaires interrompus et les fichiers sans référence.

Le contrat de disponibilité à la lecture reste celui de Sighty/CodPlay : si un
builder fournit une URL serveur à la scène, le preload déjà en place assure la
disponibilité du média avant le montage. Cette API ne crée aucun préchargeur
ni circuit de lecture Elcé.

L’export Sighty reçoit un instantané documentaire par formulaire multipart.
Le navigateur envoie uniquement les médias référencés par les scènes directes
du scénario ; le serveur transmet le ZIP sans enregistrer ce document ou ces
octets. Le contrat d’assemblage et de téléchargement figure dans la
[spécification d’export Sighty Elcé](./sighty-export-spec.md).

## Tests de référence

[`ProjectApiController`](../src/core/server/projects/project-api-controller.ts)
délègue les lectures et mutations documentaires à la persistance commune
[`ProjectPersistence`](../src/core/server/projects/project-persistence.ts).
L’état test est traité par
[`LearningTestStateApiController`](../src/mods/learning/persistence/server/learning-test-state-api-controller.ts)
et ses routes Learning. Le routeur HTTP et la politique de preview sont des
services communs dans `core/server/http/` ; la composition du routeur et le
stockage SQLite restent possédés par Learning. Les tests couvrent les
opérations API avec le dépôt isolé, puis avec SQLite Remix en mémoire. Une base
fichier est fermée puis rouverte ; les projets restent lisibles et le document
v14 conserve ses relations et ordres. La révision périmée est refusée sans
perdre les métadonnées de stockage média.

[`learning-sqlite-document-patch.test.ts`](../src/mods/learning/persistence/server/sqlite/learning-sqlite-document-patch.test.ts)
vérifie qu’un `PATCH` d’une seule unité laisse le même document qu’un
remplacement complet, que le retrait d’une unité l’efface, que chaque refus
(`412`, `409`, `428`, `400`, `404`) n’écrit rien, et que `GET …/units` lit les
unités demandées avec leur révision.

`createElceHttpServer()` assemble le listener Node, le routeur Fetch Remix,
SQLite et FileStorage. Le test intégré envoie un vrai `POST`, des `PUT` média
et des `GET` au serveur en écoute ; il vérifie les octets, la déduplication,
le cache HTTP, la lecture partielle vidéo, le nettoyage après fusion de médias,
la suppression d’un projet Learning sans suppression du fichier encore utilisé
par Quiz Hunt, puis le nettoyage après suppression du dernier projet. Il vérifie
aussi le prévol depuis l’origine
éditeur `http://localhost:5175` et le refus d’une origine distante.

`ProjectHttpTransport` dans `core/persistence/project-api/` possède la résolution
des URL, `fetch`, les erreurs HTTP et la lecture des ETags. Le client générique
`ProjectApiClient<TDocument, TSerialized>` reçoit un `ProjectDocumentCodec` et
gère les opérations projet et média. `LearningProjectApiClient` injecte le codec
Learning ; le client d’état de test Learning réutilise le même transport tout
en gardant une révision indépendante du document.

Les propriétaires sont [`ProjectApiClient`](../src/core/persistence/project-api/project-api-client.ts),
[`ProjectHttpTransport`](../src/core/persistence/project-api/project-http-transport.ts),
[`LearningProjectApiClient`](../src/mods/learning/persistence/learning-project-api-client.ts)
et [`LearningTestStateApiClient`](../src/mods/learning/persistence/learning-test-state-api-client.ts).

Les tests vérifient les chemins HTTP, les méthodes, les corps, les ETags, la
remontée de l’identifiant média canonique en cas de doublon et la propagation du diagnostic documentaire.
Ils vérifient aussi le renouvellement du bail et l’envoi du forçage. Les tests
API vérifient les catégories de rejet `PUT /document`, la corrélation entre la
réponse et le log, ainsi que l’absence de contenu documentaire dans ce log ;
le coordinateur vérifie que l’identifiant et la catégorie remontent dans
l’erreur de projet, qu’un rejet n’est pas réessayé et que la copie locale reste
en attente. Les tests SQLite couvrent le renouvellement, l’expiration, la
reprise forcée et le refus d’une écriture de l’ancienne paire.

Le port `5175` étant occupé, Vite a servi l’entrée sur `5176` ; les requêtes
HTTP vers `http://localhost:5176/` et `http://127.0.0.1:5181/api/projects` ont
répondu avec la page Elcé et la liste vide attendue. L’arrêt du lanceur a libéré
les deux ports.

La migration Graphe et son aller-retour, y compris la conservation de
Question/Réponses, sont vérifiés par
[`sqlite-project-persistence.test.ts`](../src/mods/learning/persistence/server/sqlite/learning-sqlite-project-persistence.test.ts).
La couverture API est dans
[`api-router.test.ts`](../src/mods/learning/integration/api-router.test.ts) et la couverture
relationnelle dans
[`sqlite-project-persistence.test.ts`](../src/mods/learning/persistence/server/sqlite/learning-sqlite-project-persistence.test.ts).
La couverture de l’adaptateur navigateur est dans
[`project-api-client.test.ts`](../src/core/persistence/project-api/project-api-client.test.ts)
et [`project-api-client.test.ts`](../src/mods/learning/integration/project-api-client.test.ts).
Les routes sont assemblées dans
[`learning-api-router.ts`](../src/mods/learning/composition/server/learning-api-router.ts)
et [`server-composition.ts`](../src/mods/learning/composition/server/server-composition.ts).
Les routes d’état test et la persistance SQLite correspondante sont dans
`src/mods/learning/persistence/server/` ; les contrôleurs média et leur
frontière de persistance commune sont dans `src/core/server/media/`.

Le test SQLite vérifie qu’une deuxième page reçoit `409`, qu’un ancien droit ne
peut plus enregistrer après transfert, et que le droit persiste après
redémarrage. Il simule aussi la perte de la première réponse d’acquisition après
commit : une nouvelle demande de la même page retrouve le droit initial. Le test
HTTP complet, exécuté avec un port local autorisé, vérifie également les uploads
avec les en-têtes requis et le prévol CORS.
