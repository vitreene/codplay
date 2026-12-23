# Elcé — accès d’édition et synchronisation par focus

## Rôle

Le Web Lock garde un seul éditeur actif parmi les fenêtres de même origine qui
partagent le même profil. Le droit SQLite exclut aussi une deuxième édition
depuis un autre navigateur. Chaque cache reste indépendant et les lecteurs
suivent la dernière révision confirmée par le serveur. Cette coordination ne
crée ni document éditorial parallèle, ni
synchronisation directe entre navigateurs ; l’API projet reste responsable de
la persistance durable. IndexedDB conserve une entrée de cache par projet
ouvert, avec ses médias non transférés et son checkpoint de synchronisation.
Des fenêtres sur des projets différents gardent des caches indépendantes.

## Contrat

- `ProjectEditorLock` prend un Web Lock exclusif nommé à partir de l’identifiant
  du projet et diffuse les demandes de transfert par `BroadcastChannel`. Il ne
  demande le verrou que si la fenêtre est visible et possède le focus ; une
  fenêtre ouverte en arrière-plan reste en attente.
- Un acteur XState interne à `ProjectEditorLock` possède les états d’accès
  `idle`, `waiting`, `granting`, `active`, `suspending` et `lost`. Il sépare le
  refus ou l’échec de l’acquisition, l’échec récupérable d’une suspension, et la
  fermeture de l’accès perdu. Un axe distinct garde l’exception du sélecteur
  natif (`awaitingEvent` puis `eventReceived`) jusqu’au retour visible et
  focalisé ; Web Locks, `BroadcastChannel` et les effets serveur restent dans
  la façade.
- L’éditeur attend le Web Lock et la paire de droit serveur avant d’autoriser les
  commandes. `controllerMachine` démarre dans l’état `suspended` ; les commandes
  documentaires et les imports sont acceptés uniquement lorsque son contexte
  XState porte `editAccess: 'active'`.
- Une fenêtre qui demande l’accès annonce sa demande. La fenêtre propriétaire
  suspend d’abord les nouvelles commandes, laisse terminer les imports déjà
  acceptés et attend la sauvegarde locale puis la confirmation serveur du
  document et de tous ses médias avant de libérer le droit serveur, puis le
  Web Lock. Un `media.merge` issu d’un upload déjà accepté peut terminer sous
  suspension, sans entrée Undo ni nouvelle commande auteur.
- La barrière de synchronisation attend le flush local, puis publie le document
  courant de l’acteur XState. Si ce flush ou une normalisation interne remplace
  l'objet document, elle planifie cette valeur désormais persistée et attend sa
  confirmation avant de poursuivre. Sans flush local confirmé, un document
  courant différent de la dernière valeur planifiée reste refusé.
- `blur` suspend les nouvelles commandes, attend la fin des commandes déjà
  acceptées et des écritures IndexedDB, puis confirme le document et les
  médias sans attendre le délai local de 500 ms. Une requête en cours est
  attendue. Une erreur réseau garde le checkpoint en attente **et retient le
  droit** : une autre page ne peut pas éditer le document source. Le retour du
  réseau ou du focus reprend la sortie sur la même session, y compris si le
  focus a été perdu juste après l’acquisition du Web Lock ; un conflit de
  révision n’est pas répété comme une panne réseau.
- Quand un clic sur `input[type="file"]` ouvre le sélecteur natif, le verrou
  conserve le droit serveur et le Web Lock à travers le `blur` et le passage
  éventuel à `hidden`. Le `change` ou `cancel` est traité après les gestionnaires
  de l’input. Si la page n’a pas encore retrouvé le focus, le verrou et l’accès
  XState restent actifs jusqu’au retour d’une page visible et focalisée ; cela
  évite une suspension transitoire pendant la soumission de l’import. Une
  demande de transfert ordinaire reçue pendant cette séquence attend sa fin,
  puis reprend la suspension et la synchronisation normales. Si le navigateur
  n’émet aucun événement de sélection, le retour du focus ferme l’exception
  après un bref délai. Le forçage explicite et la fermeture de page gardent
  leurs règles actuelles.
- `visibilitychange` vers `hidden` suspend également l’édition et libère le
  verrou après la même sauvegarde locale, sauf pendant le sélecteur natif décrit
  ci-dessus. Au retour visible ou du focus, la fenêtre demande le verrou quand
  elle possède effectivement le focus.
- Le droit serveur porte un bail de 12 secondes, renouvelé toutes les
  3 secondes par la page détentrice. Si un renouvellement échoue, la page se
  suspend immédiatement. L’expiration permet à une page lectrice de reprendre
  le projet et relire la dernière révision confirmée ; elle ne révoque pas le
  détenteur courant avant cette reprise. Les anciennes paires restent refusées
  après leur remplacement.
- Le bouton temporaire « Forcer l’accès » permet à une page lectrice de
  remplacer immédiatement le droit serveur, même si son bail est encore actif.
  Dans le même profil, `BroadcastChannel` suspend l’ancien détenteur ; dans un
  autre navigateur, l’ancien détenteur le découvre au prochain renouvellement.
  Le nouveau détenteur installe la révision confirmée avant d’activer l’édition.
- Une reprise forcée ou après expiration fait de la révision serveur la valeur
  de référence et remplace le cache local de la page entrante. Elle ne crée pas
  de copie de secours ni d’accusé de réception supplémentaire ; les changements
  locaux non confirmés ne sont pas récupérés automatiquement par ce chemin.
- Une page sans droit affiche la révision confirmée, avec la surface auteur
  `inert`. Elle conserve séparément sa copie IndexedDB `pending` ou `conflict`
  et suit les notifications de révision de son projet quand elle est visible.
  Elle relit le projet à la connexion, à la reconnexion, au retour visible ou
  du focus. Les tentatives d’acquisition continuent toutes les deux secondes
  lorsque la fenêtre visible a le focus et attend le droit. Après acquisition,
  la page restaure sa copie locale, achève sa publication en attente, puis
  relit et installe la révision confirmée dans le même acteur XState avant
  d’autoriser les commandes.
  Le contrôleur conserve la page sélectionnée si elle existe encore.
- Tant que le projet reste ouvert, le cadre auteur conserve les mêmes règles
  de hauteur et de défilement lorsque l’accès passe entre `active` et
  `waiting`. La perte de focus rend la surface `inert` sans retirer le cadre ni
  réinitialiser la position de ses zones défilantes ; la reprise réactive
  l’édition dans ce même cadre.
- Une copie locale identique au document courant ne vide pas
  l’[historique documentaire](./document-history-spec.md) lors d’un simple
  retour de focus. L’installation d’un document différent le vide.
- La révision HTTP et `If-Match` détectent une écriture faite depuis une copie
  périmée ; le droit serveur refuse en plus les anciennes pages. Il n’y a ni
  dernier-écrit-gagnant ni fusion de documents.
- Enregistrer, supprimer ou rejeter un ancien format de document ne retire pas
  les caches des autres projets. Les médias sont indexés par `MediaId` et
  rattachés aux projets par la liste `medias` du document.
- Le contenu éditorial reste dans l’acteur XState. La persistance IndexedDB,
  `ProjectSyncCoordinator` et `ProjectEditorLock` gèrent leur cycle de vie ; ils
  ne changent pas le document en dehors des événements XState.
- Sans droit d’édition, la surface auteur est `inert` et montre le document
  confirmé. L’état ordinaire reste indiqué par « Lecture seule » : les refus
  `edit_access_occupied` et la perte du droit d’une autre page ne montrent pas
  de message d’erreur ni de commandes d’accès. Une interaction dans une page
  visible et focalisée déclenche d’abord la reprise automatique. Après trois
  tentatives de reprise consécutives échouées, l’interface montre un message de
  récupération et les commandes « Réessayer l’accès » et « Forcer l’accès ».
  Une reprise réussie efface cet état. Un `TypeError` de transport survenu
  lorsque la page est masquée ou sans focus ne crée pas d’alerte périmée ; les
  tentatives existantes reprennent au retour du réseau ou du focus. Si l’échec
  persiste sur une page visible et focalisée, le message indique seulement que
  la communication avec le serveur a échoué et propose de réessayer l’accès.
  Le début d’une nouvelle tentative efface cette erreur transitoire : un refus
  normal `409 edit_access_occupied` ou `409 edit_access_lost` laisse le projet
  en lecture seule sans ancienne alerte. Cette transition conserve les
  messages de récupération après plusieurs échecs et les avertissements de
  synchronisation.
  Pour une copie indépendante, un `TypeError` pendant la synchronisation indique
  que celle-ci a échoué et que l’état local est conservé ; il n’affirme pas que
  le réseau est indisponible. Une reprise réussie efface l’avertissement. Les
  erreurs de synchronisation gardent leur message propre. Si un document local
  reste `pending` ou `conflict`, « Enregistrer la copie locale sous… » apparaît
  indépendamment de l’accès. Aucun événement d’édition de cette page ne peut
  modifier le document source.
- Web Locks et `BroadcastChannel` coordonnent les fenêtres du même profil.
  Une identité de page issue d’une recharge peut être conservée dans
  `sessionStorage` ; une identité copiée dans un onglet vivant est remplacée
  avant l’acquisition. SQLite est l’arbitre commun aux autres navigateurs.

## Lire l’implémentation

- [`project-editor-lock.ts`](../src/core/sync/project-editor-lock.ts) contient
  l’usage de Web Locks, de `BroadcastChannel`, de `focus` et de
  `visibilitychange`.
- [`project-editor-lock-machine.ts`](../src/core/sync/project-editor-lock-machine.ts)
  possède les transitions d’accès et l’exception du sélecteur ;
  [`project-editor-lock-machine.test.ts`](../src/core/sync/project-editor-lock-machine.test.ts)
  vérifie attente, acquisition, refus, suspension, perte et sélecteur.
- [`controller-machine.ts`](../src/core/controller/controller-machine.ts)
  possède le verrou d’édition logique et refuse les commandes lorsque l’accès
  est suspendu.
- [`document-persistence.ts`](../src/core/persistence/document-persistence.ts)
  attend la fin des écritures IndexedDB, restaure le document actif avec ses
  sources média et installe une révision serveur confirmée dans l’acteur.
- [`document-store.ts`](../src/core/persistence/indexed-db/document-store.ts)
  conserve plusieurs caches projet dans la même base et expose la suppression
  ciblée d’un projet avec `deleteDocument()`.
- [`project-sync-coordinator.ts`](../src/core/sync/project-sync-coordinator.ts)
  suspend les nouvelles requêtes réseau pendant le transfert, confirme sans
  délai la copie au blur, attend une requête déjà en cours et reprend à partir
  du document restauré.
- [`project-session-coordinator.ts`](../src/core/projects/project-session-coordinator.ts)
  relit la révision serveur avant de réactiver l’édition et raccorde
  [`ExclusiveSyncSession`](../../authoring/exclusive-sync/specs/exclusive-sync-spec.md)
  au même acteur.
- [`learning-project-session-coordinator.ts`](../src/mods/learning/persistence/learning-project-session-coordinator.ts)
  injecte les règles documentaires Learning dans le coordinateur commun.
- [`authoring-composition.tsx`](../src/mods/learning/composition/authoring-composition.tsx)
  compose ces services autour de l’unique acteur XState de l’éditeur.

## Tests de référence

- [`project-editor-lock-machine.test.ts`](../src/core/sync/project-editor-lock-machine.test.ts)
  couvre les transitions d’attente, acquisition, refus, suspension, perte,
  reprise et exception du sélecteur.
- [`project-editor-lock.test.ts`](../src/core/sync/project-editor-lock.test.ts)
  couvre le transfert, le focus et la visibilité, les événements `change` et
  `cancel`, les erreurs de suspension, le renouvellement et la reprise.
- [`project-session-coordinator.test.ts`](../src/mods/learning/integration/project-session-coordinator.test.ts)
  couvre l’installation de la révision confirmée, les refus d’accès et la
  reprise après erreur de transport.
- [`project-sync-coordinator.test.ts`](../src/mods/learning/integration/project-sync-coordinator.test.ts)
  couvre le flush au blur, l’attente d’une écriture active et la reprise de la
  publication du document courant.
- [`page-editor.test.tsx`](../src/app/remix/workspace/page-editor.test.tsx)
  couvre l’import d’un fichier accepté pendant une perte de focus.
- [`project-application.test.tsx`](../src/app/remix/project-application.test.tsx)
  couvre les commandes de reprise d’accès et leur affichage.
- [`learning-sqlite-project-persistence.test.ts`](../src/mods/learning/persistence/server/sqlite/learning-sqlite-project-persistence.test.ts)
  couvre le renouvellement, l’expiration, la reprise et le refus d’un ancien
  droit serveur.
