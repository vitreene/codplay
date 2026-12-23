# Elcé — gestion de la session documentaire

## Rôle

La session de projet sélectionne le document auteur pour l’onglet actif. Le
catalogue appartient au mod de la route et reste distinct du catalogue de
contenus affiché dans l’éditeur. Le contrôleur XState reste l’unique
propriétaire du document, de la sélection et de l’accès d’édition.

## Routes et sélection

- `/` est l’entrée d’orientation et affiche le catalogue Learning par défaut.
  `/new` affiche le même sélecteur avec le formulaire de création. « Autre… »
  permet de choisir un mod et son type reste visible. Les catalogues Learning
  et Quiz Hunt sont chargés séparément par leurs API et filtres existants.
- `/learning/:documentId` et `/hunt/:documentId` choisissent la composition
  auteur et désignent le document. L’identifiant de route est prioritaire sur
  celui mémorisé dans `sessionStorage`. Le document doit exister dans le
  catalogue du mod demandé ; un identifiant absent affiche une erreur et ne
  restaure pas un autre document.
- `?mod=quiz-hunt` ne sélectionne plus la composition auteur. Les paramètres
  propres à la preview restent traités par son circuit de lecture.
- L’ouverture depuis un clic ou l’historique navigateur passe par la façade et
  le coordinateur de session du mod. L’acteur prépare la révision confirmée,
  synchronise le document courant, puis transfère le droit d’édition et installe
  le document cible avant de demander son verrou. Toute commande déjà acceptée
  finit son écriture locale avant la synchronisation. En cas d’échec ou de
  conflit, le document courant, son cache et son accès restent actifs.
- Le passage vers une composition d’un autre mod synchronise le document
  courant, libère son verrou et ses ressources d’édition, puis conserve sa copie
  IndexedDB confirmée. Une erreur garde la composition et la route courantes.
  Un seul acteur possède une session documentaire à la fois dans l’onglet.
- La création sur `/new` exige un nom. Le service documentaire du mod crée un
  document sous une identité neuve avec ce nom ; après confirmation serveur,
  son identifiant est ouvert dans la route correspondante. La vue ne crée pas
  un document provisoire pour le renommer ensuite.

## Cycle de vie et accès

- « Fermer » synchronise le document, libère son verrou et supprime sa copie
  IndexedDB. Le projet et son document restent sur le serveur.
- « Supprimer » demande confirmation et supprime d’abord le projet serveur.
  Pour le projet actif, son verrou et son cache IndexedDB sont retirés après la
  confirmation serveur. La suppression d’un autre projet ne touche pas l’accès
  actif ; elle prend d’abord son propre droit serveur.
- Si le cache local d’un projet serveur contient un format non pris en charge,
  l’application lit d’abord la version confirmée du serveur. Après cette
  lecture seulement, elle remplace le cache ciblé et son checkpoint. L’ancien
  cache n’est ni converti ni publié. Si la lecture serveur échoue, le cache et
  le catalogue sont conservés avec l’erreur. Cette récupération ne vise pas une
  copie locale indépendante absente du serveur.
- « Enregistrer sous… » crée une identité indépendante depuis le document
  confirmé affiché, sans modifier le projet source. La copie garde les
  identifiants de ses médias ; pour les fichiers absents localement, elle garde
  l’identité du projet source. Elle peut rester éditable hors connexion et
  publier ses médias à la reprise. `ProjectApiClient.downloadMedia` récupère
  ces octets avec `cache: 'no-store'` pour éviter qu’une ancienne réponse
  navigateur sans CORS soit réutilisée après le redémarrage de l’API. Un média
  source introuvable laisse la copie locale en attente avec une indication
  explicite. Le test du client API vérifie l’option de cache ; le parcours Brave
  réel vérifie le transfert média et le retour à l’état « Synchronisé ».
- Si la synchronisation du projet source échoue, « Enregistrer la copie locale
  sous… » peut conserver sous une autre identité son cache `pending` ou
  `conflict`, puis libérer le droit source sans publier l’ancienne valeur. La
  copie du serveur reste intacte. Cette action n’est proposée que lorsqu’une
  copie locale non confirmée existe. Une copie de secours rouverte sans focus
  affiche son contenu en lecture seule jusqu’à l’acquisition de l’édition.
- Chaque onglet mémorise son projet actif séparément. Le verrou local exclut
  l’édition concurrente entre fenêtres du profil ; le droit serveur exclut une
  seconde édition entre navigateurs. Le coordinateur ouvre un abonnement SSE
  pour le projet serveur actif. Le
  [`ProjectRevisionFollower`](../src/core/projects/project-revision-follower.ts)
  regroupe les notifications reçues pendant une lecture ; le coordinateur
  installe la révision confirmée via `ExclusiveSyncSession`.
  Il ferme l’abonnement à la libération de la session et récupère la révision
  confirmée à la connexion, à la reconnexion et au retour du focus, selon la
  [spécification d’accès par fenêtre](./editor-window-access-spec.md).
- Une page lectrice permet de réessayer l’accès ou de le forcer selon le
  mécanisme prévu. Le forçage remplace le droit serveur puis installe la révision
  confirmée dans le même acteur avant de réactiver les commandes ; il ne crée
  pas une copie des changements locaux non confirmés.

## Circuit

Les intentions de gestion passent de l’application Remix à la façade commune,
puis à l’événement `project.operation` du même acteur XState. Le
`ProjectSessionCoordinator` raccorde cet acteur à l’API, au cache, à la
synchronisation et au verrou ; il ne possède pas de document éditorial
parallèle. Chaque composition fournit son propre store, son transport, son
codec et son catalogue de mod.

- [`browser-entry.tsx`](../src/app/remix/browser-entry.tsx) et
  [`remix-spa-router.tsx`](../src/app/remix/remix-spa-router.tsx) résolvent les
  routes et montent la composition auteur ou preview correspondante.
- [`project-application.tsx`](../src/core/authoring/layout/project-application.tsx)
  rend le sélecteur superposé, le formulaire nommé et les actions d’ouverture
  et de suppression. Il utilise
  [`CoreEditorFacade`](../src/core/authoring/core-editor-facade.ts), qui envoie
  les intentions au contrôleur propriétaire.
- [`controller-machine.ts`](../src/core/controller/controller-machine.ts)
  sérialise les opérations et installe le document reçu avant de demander son
  verrou.
- [`project-session-coordinator.ts`](../src/core/projects/project-session-coordinator.ts)
  coordonne l’API, le cache, la synchronisation et le verrou à travers les
  services injectés. Les compositions Learning et Quiz Hunt fournissent leurs
  propres stores et coordinateurs de mod.
- [`project-sync-coordinator.ts`](../src/core/sync/project-sync-coordinator.ts)
  envoie au serveur un patch des seules unités en attente du checkpoint
  (`PATCH …/document`, `If-Match` sur la révision confirmée) lorsque le mod
  écrit par unité (`patchesByUnit`) et que ces unités sont connues. Il envoie
  le document entier (`PUT`) dans les autres cas : première écriture, ensemble
  d'unités inconnu, mod qui n'écrit pas par unité. Le patch porte la valeur
  courante de chaque unité, ou sa suppression. Après confirmation, une unité
  reste en attente si sa version a changé depuis sa lecture, et part dans
  l'envoi suivant ; après un remplacement complet, rien n'est en attente si
  aucune unité n'a changé depuis la lecture du document, et l'ensemble est
  inconnu sinon. Une révision périmée (`412`) suit la confirmation par lecture
  complète du projet : document identique, révision adoptée ; sinon conflit.
  L'identité de deux documents (`sameDocument`, [`document-equality.ts`](../src/core/projects/document-equality.ts))
  ne dépend pas de l'ordre des clés : le document lu du serveur et celui assemblé
  des unités locales listent leurs champs dans un ordre différent, et une
  comparaison par texte les jugerait différents, ce qui réécrirait le point de
  contrôle et rendrait inconnu l'ensemble des unités en attente. Un
  patch refusé (`400`) laisse la copie locale en attente et n'est pas remplacé
  par un envoi complet.
  Une fenêtre en lecture seule reçoit l'événement SSE `units` (révision et
  clés écrites). Quand les patchs publiés se suivent sans trou depuis sa
  dernière révision confirmée et qu'elle n'a pas de cache local, elle lit les
  seules clés publiées (`GET …/units`) et les applique à son magasin d'unités
  par l'événement `document.units.apply` du contrôleur, sans historique. Une
  unité absente de la réponse est une unité supprimée. La lecture partielle ne
  vaut que si la révision lue est celle du dernier patch publié ; sinon, comme
  pour une révision manquée ou publiée sans clés, la fenêtre relit le projet
  entier. Le coût réseau et serveur d'une révision suit le nombre d'unités
  écrites, pas la taille du document. Son acteur interne porte les états
  `idle`, `scheduled`, `writing`, `settling`, `failed` et `suspended`. Il garde
  le document courant et celui de l’écriture active séparément : une nouvelle
  valeur reçue pendant une publication est envoyée après celle-ci, tandis
  qu’une suspension attend l’écriture en cours avant de bloquer les suivantes.
  Le coordinateur conserve les effets API, checkpoint, médias et écoute réseau.

## Tests de référence

- [`elce-authoring-routes.test.ts`](../src/app/remix/elce-authoring-routes.test.ts)
  couvre la résolution des routes et le choix du mod.
- [`remix-spa-router.test.ts`](../src/app/remix/remix-spa-router.test.ts)
  couvre les routes SPA et la séparation de la preview.
- [`learning-project-application.test.tsx`](../src/mods/learning/authoring/learning-project-application.test.tsx)
  couvre le sélecteur superposé et la création nommée.
- [`project-session-coordinator.test.ts`](../src/mods/learning/integration/project-session-coordinator.test.ts)
  et [`project-operations.test.ts`](../src/mods/learning/integration/project-operations.test.ts)
  couvrent la synchronisation, la création nommée, l’ouverture demandée, la
  conservation de la session après erreur et la libération inter-mod via le
  même acteur.
- [`project-sync-coordinator.test.ts`](../src/mods/learning/integration/project-sync-coordinator.test.ts)
  vérifie la publication regroupée, les patchs d’unités, les uploads, l’échec
  réseau, la suspension pendant une requête et la reprise.
