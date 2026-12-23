# Elcé — cache documentaire IndexedDB

## Rôle et contrat

`IndexedDbDocumentStore<TDocument>` conserve dans IndexedDB les documents locaux,
les blobs média et le checkpoint de synchronisation de chaque projet. Il reçoit
un `DocumentStoreCodec<TDocument>` qui définit la lecture, l’écriture, l’identité
documentaire, les identifiants média et le `DocumentUnitCodec` qui découpe le
document en unités ; le stockage n’importe pas le modèle Learning.

### Image, journal et compaction

Un document est gardé en deux parties :

- l’_image_ : un en-tête (`headers`, par `documentId`, avec la position de la
  prochaine unité et la liste des médias référencés) et un enregistrement par
  unité (`units`, clé `[documentId, key]`, avec sa `position` de création) ;
- le _journal_ (`journal`) : un enregistrement par geste, qui garde pour chaque
  unité changée sa clé et sa valeur après (`undefined` pour une unité retirée).

Un geste n’écrit que son enregistrement de journal (`appendBatches`), la liste
de médias de l’en-tête et le checkpoint. `loadDocument` lit l’image, rejoue le
journal dans l’ordre sur une `UnitImage` puis assemble le document par le
`DocumentUnitCodec` ; l’ordre de création des unités, dont dépendent les
collections du document, est rétabli par `position`. `compact` reporte dans
l’image les seules unités que le journal a touchées, retire celles qu’il a
supprimées, avance la position suivante et vide le journal ; le document lu est
le même avant et après. `saveDocument` et `saveDocumentAndDeleteMedia`
remplacent l’image entière et vident le journal. Un enregistrement `documents`
d’une ancienne version devient l’image au premier `loadDocument` et est
supprimé.

Le raccord de persistance programme `compact` après un temps calme
(`DEFAULT_COMPACTION_DELAY_MS`, réglable par `compactionDelayMs`) et à sa
fermeture (`detach`). Un unique écrivain par document est supposé : l’image et
le journal décrivent le document que le contrôleur tient.

`DocumentPersistence` utilise un acteur XState interne pour les phases de cycle
de vie `restoring`, `prepared`, `listening`, `restoreFailed`, `detaching` et
`detached`, les états d’écriture `idle`, `writing`, `settling` et le délai de
compaction `idle` ou `waiting`. La façade conserve les appels vers IndexedDB,
les remplacements de document et la restauration des sources média. Une
écriture en échec marque le journal comme incomplet ; la machine transmet cette
information à la prochaine tâche de sauvegarde au moment où elle démarre. Ainsi,
même une tâche déjà en file remplace l’image entière avant de poursuivre les
écritures par lots.

### Checkpoint

Le checkpoint `sync` est indexé par `documentId`. Un enregistrement local le
marque `pending`, conserve la révision distante et l’état `conflict`, et filtre
les médias déjà confirmés pour ne garder que ceux encore référencés. Il garde
aussi `pendingUnitKeys` : les clés des unités changées depuis la dernière
confirmation du serveur. Un geste ajoute ses clés à cette liste quand elle est
connue (checkpoint `synced` ou liste déjà présente) ; elle reste absente quand
elle n’est pas connue, et le serveur doit alors recevoir le document entier.
Une réécriture d’image l’efface. Le coordinateur de synchronisation consomme
cette liste (voir la [spécification de session](project-session-spec.md)) :
après un patch confirmé, il retire les clés envoyées dont la version n'a pas
changé.

Supprimer un document retire son image, son journal, son checkpoint et ses blobs
non partagés ; les médias encore référencés par tout autre cache sont conservés.
Le nettoyage `deleteOrphanedMedia()` supprime les blobs absents des listes de
médias de tous les en-têtes et des anciens enregistrements `documents`. Les
octets confirmés peuvent être retirés par `deleteMedia()` sans toucher au
document.

L’adaptateur Learning `learningDocumentCodec` relie le store au modèle courant
v10. Les
autres compositions peuvent fournir leur propre codec et partager le même
contrat de persistance technique.

## Invariants

- Le store ne possède ni ne valide le modèle métier ; seul son codec le lit et
  l’écrit.
- Un projet, son image, son journal et son checkpoint sont adressés par le même
  identifiant de document.
- Le journal n’a pas de trou : après une écriture en échec, la suivante
  remplace l’image entière.
- Les médias référencés par un document se lisent dans son en-tête, sans
  reconstruire le document, quel que soit le mod qui l’a écrit.
- `deleteDocument()` et `deleteOrphanedMedia()` conservent les médias référencés
  par un autre document local.
- Un enregistrement local ne remplace pas une révision distante connue et ne
  transforme pas un conflit en état `pending`.

## Limites

- Une unité retirée puis réécrite dans le même geste garde sa position au
  rejeu, alors que le magasin vivant la place en dernier : l’ordre des
  collections peut différer d’un cran après rechargement dans ce seul cas.
- Lire ou supprimer un projet reconstruit son image entière ; seule l’écriture
  d’un geste ne dépend pas de la taille du document.

## Tests de référence

- [`document-store.test.ts`](../src/mods/learning/integration/document-store.test.ts)
  vérifie le codec Learning, la conservation des médias partagés, les
  checkpoints et le nettoyage des blobs orphelins.
- [`unit-image.test.ts`](../src/core/persistence/local-cache/unit-image.test.ts)
  compare le rejeu du journal (créations, réécritures, retraits, Undo, Redo) au
  magasin d’unités vivant, unité par unité et dans l’ordre, et vérifie les
  enregistrements qu’une compaction réécrit.
- [`sync-marking.test.ts`](../src/core/persistence/local-cache/sync-marking.test.ts)
  vérifie le calcul de `pendingUnitKeys`.
  [`project-sync-coordinator.test.ts`](../src/mods/learning/integration/project-sync-coordinator.test.ts)
  vérifie le patch des unités en attente et le renvoi d'une unité modifiée
  pendant l'envoi.
- [`local-cache-journal.test.ts`](../src/mods/learning/integration/local-cache-journal.test.ts)
  vérifie, sur un magasin image + journal en mémoire et le contrôleur réel,
  qu’un geste n’écrit que son lot, que le document relu égale le document vivant
  avant et après compaction, que la compaction a lieu au calme et à la
  fermeture, et que l’image est réécrite après un échec, y compris si l’écriture
  suivante était déjà en file.
- [`document-persistence.test.ts`](../src/mods/learning/integration/document-persistence.test.ts)
  vérifie la restauration et l’installation de documents confirmés avec les
  écritures locales en attente.
