# Elcé — surface de preview

## Statut

**En cours — la fenêtre distincte, la navigation indépendante, la
synchronisation automatique débrayable et la composition Sighty/CodPlay sont vérifiées. Le
lecteur est rendu par Remix sans dépendance React. Le sommaire présente encore
un `aria-expanded` incohérent au passage de 800 à 801 px et un retour de focus
tardif à la fermeture ; ces points restent suivis dans le plan de construction.**

## Contrat

Le bouton « Prévisualiser » ouvre le lecteur dans une fenêtre distincte. Cette
fenêtre reçoit le document de l’éditeur et la page sélectionnée au moment de
son ouverture.
Si une ancienne session n’a plus de liaison avec l’éditeur, cliquer de nouveau
sur « Prévisualiser » relance une session fraîche dans la même fenêtre nommée
`elce-player-preview`. Elle reçoit alors le document courant et la page active.

Une preview de session ne charge que l’instantané transmis par son éditeur.
Si la fenêtre émettrice est absente, le lecteur demande de rouvrir la preview
depuis l’éditeur. Si aucun instantané n’arrive, il termine l’attente et indique
que l’éditeur n’a pas transmis le document. Il ne remplace pas cet instantané
par un document local par défaut, qui pourrait appartenir à une autre session
ou à une version antérieure.

Le lecteur monte la composition Sighty/CodPlay réelle dans son propre contexte
de navigateur. La synchronisation automatique est activée à chaque ouverture
de session : les corrections et les changements de page de l’éditeur se
retrouvent dans la preview. Naviguer vers une autre page dans la preview
arrête volontairement ce suivi et rend sa navigation indépendante.

La barre du lecteur propose deux commandes :

- « Revenir sur la page éditée » réactive le suivi et demande en une seule
  synchronisation le dernier document et la page active dans l’éditeur,
  y compris si cette page vient d’être créée.
- La bascule « Synchro active » / « Synchro arrêtée » active ou arrête les
  actualisations automatiques. Son état est exposé par `aria-pressed` ; son
  nom accessible indique l'action disponible. La reprise utilise le même
  circuit que le retour à la page éditée et suit de nouveau l’éditeur.

L'acteur XState auteur signale les commits du document et les changements de
page sélectionnée par `editor-changed` via le protocole `postMessage` existant.
Une sélection inchangée ne déclenche pas de synchronisation.
Pendant le chargement d'un instantané, les nouvelles
notifications sont réunies en une demande suivante, qui récupère le dernier
document et la page courante de l’éditeur. Une réponse automatique arrêtée
avant son application n'est pas
présentée. La fermeture de la liaison libère l'abonnement auteur.

Quand le suivi est arrêté, les modifications de l’éditeur n’actualisent pas
la preview : la page lue, ses nœuds DOM, son défilement et sa lecture native
restent intacts. L’observation Sighty existante `onSlotChange` signale les
changements réels d’identité de page dans la preview et coupe alors le suivi.
Le montage initial d’un instantané ne constitue pas une navigation autonome.
Aucun rendu différé ni nouveau circuit de navigation Sighty/CodPlay n’est
introduit.

Chaque commande associe une icône à son libellé. À 800 px et en dessous, le
libellé visible est masqué et l’icône reste seule. Le texte reste disponible
dans `title` et dans le nom accessible du bouton. Au-dessus de 800 px, l’icône
et le libellé sont visibles ensemble.
Le bouton « Test auteur » suit la même adaptation : son libellé est masqué sur
petit écran, tandis que son nom accessible descriptif reste disponible.
À 800 px et en dessous, la grille du player passe sur une seule colonne ; le
titre de page et le bouton d’accès au sommaire restent visibles. Le bouton
ouvre le menu dans un tiroir superposé et le contenu Flux occupe toute la
largeur, sans colonne latérale réservée. Au-dessus de 800 px, le menu et le
contenu reprennent leurs colonnes latérales et le bouton mobile est masqué.

Le document de preview reste à la taille du viewport et ne défile pas lui-même.
La racine flex `.elce-popup-reader` porte `height: 100vh` et `min-height: 0` :
elle peut se contracter lorsque la fenêtre devient moins haute que 20 rem,
sans imposer une hauteur minimale au lecteur.
Le contenu Flux défile dans son scrollport vertical ; la barre de navigation
reste au bord inférieur de la fenêtre. Le scrollport masque le débordement
horizontal et conserve le défilement vertical. Les changements successifs de
largeur et de hauteur gardent ces mêmes limites ; le passage sous 800 px
change la disposition du menu sans agrandir le document hôte.
Les icônes d’interface du lecteur, y compris l’ouverture et la fermeture du
sommaire Sighty/CodPlay, suivent la hauteur de capitale de la police courante
avec `block-size: 1cap` et une largeur automatique, sans taille fixe dans les
attributs SVG. Les boutons gardent leur gabarit propre : la barre conserve ses
cibles de 40 px sur mobile et le menu garde ses cibles tactiles de 44 px.

La popup auteur propose « Test auteur » pour ouvrir les réglages du profil et
de la progression. Son icône Lucide List est la même que celle du bouton
« Sommaire » dans l’éditeur.

Ce panneau permet de choisir le parcours « Visiteur » ou « Auteur ». Visiteur
conserve les gardes habituelles de lecture. Auteur donne accès directement aux
pages, sans validation des Questions ni achèvement de page ; les contraintes de
visibilité du profil restent appliquées lorsque « Appliquer le profil et ses
filtres » est coché. En Auteur, si le document contient un BDC Résultat, le
panneau propose aussi Automatique, Réussite et Échec. Le choix forcé ne crée ni
réponse, ni score, ni tentative ; il ne sert qu’à afficher la branche du BDC
Résultat dans cette session de preview. Le parcours Automatique garde le
résultat réel. La diffusion et les exports ne reçoivent pas ces réglages de
preview et conservent leurs gardes normales.

Les choix Visiteur/Auteur et Automatique/Réussite/Échec s’ouvrent sous leur
champ dans le panneau, afin que chaque menu reste attaché au réglage concerné.
Le panneau et ses choix sont portés par
[`popup-preview-window.tsx`](../src/core/preview/popup-preview-window.tsx) et
[`popup-player.css`](../src/core/preview/popup-player.css) ; l’état de parcours
et de branche est propre à la session dans
[`learning-preview-session.ts`](../src/mods/learning/preview/learning-preview-session.ts).

Chaque instantané appliqué monte une nouvelle composition sur la page
transmise par l’éditeur. La navigation et l’historique restent
propres à cette session. L’état du test —
profil, progression et réponses — est chargé et enregistré séparément du
document ; la popup auteur et la preview réseau utilisent le même état serveur.
La popup locale peut fonctionner sans persistance lorsque le serveur est
indisponible. Le contrat détaillé figure dans la
[spécification Sommaire et profils](./summary-profile-spec.md).

Dans la popup, une reconstruction provoquée par la remise à zéro de la
progression reprend la page courante du lecteur depuis Sighty. Une demande
explicite « Synchroniser » utilise la page sélectionnée dans l’éditeur. Le
[test d’intégration popup](../src/mods/learning/integration/learning-preview-session.test.tsx)
exerce ces deux actions avec la composition Sighty/CodPlay réelle et vérifie
qu’une réponse de preview ne déclenche aucune écriture API. Les tests de
[composition du player](../src/mods/learning/reading/learning-player.test.ts) vérifient
la réutilisation des scènes Flux/Diapo, la restauration ou la suppression des
réponses, et l’absence d’une nouvelle validation.

Le document de l’éditeur reste la source unique. La communication entre les
fenêtres transporte des demandes et des instantanés ; elle ne crée ni document,
ni catalogue, ni navigation parallèle. Pour un média dont le transfert est
confirmé dans le checkpoint du projet, le lecteur utilise l’URL stable fournie
par l’API Elcé ; le navigateur charge le fichier comme une ressource ordinaire
et peut réutiliser son cache HTTP. Tant qu’un transfert reste en attente, le
lecteur crée une URL objet depuis le Blob conservé localement. Après
confirmation du transfert d’une image, le Blob n’est pas requis par le lecteur.

### Télécommande de la Diapo narrée de démonstration

Pour une Diapo qui porte un BDC Avatar avec une prise, le lecteur monte la
télécommande partagée `@codplay/remote/remote` dans
`#elce-navigation-remote`, à l’intérieur de la barre de navigation. Elle reste
extérieure à la scène Diapo. Le statut de page et les commandes
Précédent/Suivant restent présents. La présentation affiche Play/Pause,
Revenir au début et le curseur de progression ; les vitesses et les diagnostics
de la télécommande partagée sont masqués. Sur écran large, les boutons de
navigation, les commandes de transport, le curseur et le compteur de page
partagent le même centre vertical ; le compteur suit le curseur sur la même
ligne. À 800 px et en dessous, les
commandes de transport occupent une seconde ligne de la même barre.

`bindLearningNavigationRemote` utilise `runtime.getInstance(sceneKey).telco`
sur la sélection du slot `content`. Les commandes et les abonnements de
progression appartiennent à la télécommande existante. Un changement de page
détruit l’ancienne télécommande et ses abonnements ; une page sans
configuration masque son emplacement. La destruction du player libère cette
liaison avant le runtime.

`LearningPlayer` dérive le démarrage de la Diapo du `playbackMode` de son
Carousel : Manuel laisse la page narrée à zéro jusqu’au clic Play ; Automatique
l’autorise au démarrage. À l’initialisation, `runtime.playAll` démarre les
scènes actives autorisées. À chaque entrée sur une page en attente, l’observateur
du slot la suspend par sa telco avant le clic Play. Les pages ordinaires
conservent leur démarrage. Le champ persistant `avatar.autoStart` n’influence
pas la lecture.

Les deux tests de
[`learning-navigation-remote.test.ts`](../src/mods/learning/reading/navigation-remote/learning-navigation-remote.test.ts)
emploient Sighty et les vraies instances avec leurs propres scènes : attente
de Play, Pause, Seek, fin/replay et retrait/remontage des commandes. Safari MCP
vérifie le 5 novembre 2026 la preview standard du Projet 3 : audio à zéro et
suspendu avant Play, Pause stable pendant 1,2 s, Seek à 7,5 s avec la deuxième
carte, fin vocale puis replay, disparition des commandes sur Page A et retour
à zéro sans duplication. Les commandes restent dans la barre à 1280 × 756 et
390 × 844, sans débordement horizontal. Le mode Manuel conserve la première
carte visible à zéro avant Play. Mesures dans le
[relevé](../notes/assets/talking-head/elce-project-3-acceptance.json).
L’alignement est mesuré à 1280 × 756 : les six éléments visibles ont leur
centre vertical à 724 px. À 390 × 844, chaque rangée conserve son propre
centre commun, sans débordement horizontal. Le test de styles et le build
passent après ce changement de CSS.
Le placement de l’Avatar et son affichage initial dans le canvas sont suivis
dans la [spécification du BDC Avatar](./avatar-bdc-spec.md) et le lot 4 du
[plan talking head](../plan/2026-11-04-talking-head-plan.md#lot-4--intégration-auteur--implémentation-en-cours).

### Sources de style du scénario

La preview et l’export consomment le même scénario produit par
`createElcePlayerScenario`. Les styles partagés du lecteur, d’expansion du
viewport et d’apparence documentaire sont attachés à la source de la scène
layout persistante. Les styles de géométrie des builders restent attachés aux
scènes de page. La feuille layout porte les définitions `@font-face` uniques
pour les familles, styles et poids utilisés par le document ; les scènes de
page n’en redéclarent aucune. Dans la preview, `/fonts/<famille>/<style>-<poids>.ttf` est
servi par le routeur Elcé via le service d’assets Remix, qui le résout depuis
`/assets/elce/assets/fonts/`. Dans le package Sighty, l’exporteur copie les
fichiers utilisés et leurs licences ; la feuille emploie `./fonts/` pour rester
autonome après extraction.
Le CSS de présentation d’une ressource peut être partagé avec son interface
auteur ; sa source canonique est aussi jointe à la feuille de scène du lecteur.
Le rendu de lecture et son export ne dépendent pas des feuilles globales de
l’application d’édition.
Les classes d’apparence sont lisibles, réutilisables et indépendantes des
identifiants de cibles. Elles restent distinctes des classes de layout et de
transition des builders. Les identifiants DOM et les cibles `data-part` ne
changent pas.

La racine du layout lecteur déclare la pile typographique de base
`Inter, ui-sans-serif, system-ui, sans-serif`, avec
`font-synthesis: none` et `text-rendering: optimizeLegibility`. Cette règle
reprend la typographie de base de la preview dans la feuille partagée du
lecteur. Les classes d’apparence du contenu gardent priorité pour les familles
auteur choisies ; le player exporté ne dépend donc pas de la feuille globale de
l’application pour le titre, le menu et la navigation.

Les réglages d’apparence du document s’appliquent par classes et feuilles CSS
de scène. Le fond projet cible la racine layout, tandis que sa typographie et
sa densité visent la zone de contenu ; les réglages de page et de chaque BDC
conservent leurs surfaces propres. Les déclarations statiques restent dans les
classes CSS ; les attributs CodPlay `style` restent réservés aux propriétés
animées et à leur état de repos. Le détail du résolveur, du panneau et des rôles
de surface figure dans la [spécification d’apparence](./appearance-spec.md).

Le lecteur charge comme assets les feuilles de palette, de famille, de densité
et la règle de lecture commune effectivement utilisées. La feuille de la scène
layout porte les règles de couleurs personnalisées et les `@font-face` propres
au document. Les feuilles de l’application d’édition ne sont pas ajoutées au
document lecteur. Dans le package Sighty, les mêmes feuilles utilisées sont
importées localement par la scène layout et le paquetage les développe selon
son circuit CSS existant.

[`appearance-font-assets.test.ts`](../src/player/appearance-font-assets.test.ts)
vérifie la déduplication des règles et les chemins preview/package ;
[`elce-local-server.test.ts`](../src/server/elce-local-server.test.ts) vérifie
le routage local des fichiers `.ttf`. La validation Safari du rendu Demo5 après
chargement de la migration v7 reste ouverte dans le
[plan Style](../plan/2026-10-22-elce-style-tab-plan.md).

### Preview réseau sur mobile

Le lancement local opt-in `npm run dev:elce:network` publie une origine de
preview sur l’adresse IPv4 privée de la machine. Depuis « Prévisualiser »,
`PopupPreviewHost` ouvre cette origine avec l’identifiant du projet et la page
sélectionnée. Cette URL autonome ne reçoit pas de copie IndexedDB :
`PopupPlayer` relit le document confirmé par le serveur avec une requête sans
cache et utilise les URL serveur des médias. Recharger cette URL récupère la
dernière révision synchronisée ; les changements qui ne sont pas encore
confirmés par le serveur n’y apparaissent pas.

Cette route masque l’en-tête Elcé et la barre d’actions de la preview. Le lecteur
occupe la hauteur disponible sans marge extérieure. Le sommaire et les
commandes de navigation du lecteur Sighty/CodPlay restent présents pour
parcourir le document.

Le lecteur rend le menu, le titre de page, le contenu Flux et la navigation
précédente/suivante avec les compositions Sighty/CodPlay existantes. Le menu et
l’ordre de lecture reprennent la séquence racine du document : les pages
autonomes sont au même niveau que les chapitres. Les pages du catalogue restent
exclues du scénario.

La page sélectionnée dans l’éditeur au démarrage d’un instantané devient
l’origine de sa progression en avant. Le réglage du Sommaire `endpage | free`
détermine si la complétion est requise pour Suivant et l’accès direct aux pages
ultérieures ; `endpage` est le défaut. `free` retire cette attente pour les
pages ordinaires, mais les gardes Sighty continuent d’appliquer la Visibilité,
les prérequis de chapitre et les règles d’Évaluation. Un BDC Résultat conserve
son garde global et reste inaccessible tant que le parcours requis pour son
évaluation n’est pas terminé. Les pages antérieures à l’origine de preview ne
reçoivent aucune progression ni réponse.

« Précédent » dépend de l’existence d’une page précédente, sans condition de
complétion. « Suivant » demande que la page courante puisse être quittée et que
sa destination soit accessible. En multi-SCO, la destination de bordure est
disponible seulement avec l’identifiant stable du SCO voisin. La garde de sortie
ne vérifie pas l’existence de cette destination ; l’action inter-SCO la
revalide avec la complétion de la page avant d’appeler le LMS.

## Lecture des vidéos et sortie de page

Les builders Flux et Diapo déclarent leurs vidéos `media` avec
`initial.sync: 'independent'`. Elles conservent leurs contrôles natifs et les
broadcasts déclarés par leur builder ; leur temps ne suit pas celui de la
scène. Le défaut générique CodPlay reste `auto`, selon la
[spécification média](../../codplay/specs/media-sync-v2-spec.md).

`ElcePlayerComposition` observe le changement du slot de contenu par
`runtime.onSlotChange`. Elle conserve le handle public de l’occurrence
précédente et lui adresse un événement privé par `instance.events.emit`, dans
chaque story contenant ses médias indépendants. Le catalogue déclare dans ces
stories le broadcast `STOP` et son `listen`, pour le livrer même après leur
pause par Sighty. Les cibles viennent du snapshot logique existant ; aucun
accès au nœud vidéo ne commande la lecture.

Cette sortie arrête et remet à zéro ensemble. Le retour sur la page n’ajoute
pas une commande de reset : ses éventuelles commandes d’entrée existantes
restent celles du builder. La destruction désabonne cette observation et
détruit les ressources du lecteur.

## Preuves

### Médias indépendants

- [`elce-player-composition.test.ts`](../src/mods/learning/reading/learning-player.test.ts)
  exerce une vidéo Carte dans la composition Sighty/CodPlay réelle : fin de
  page par l’adaptateur d’observation, clic Suivant, `STOP` à zéro, clic
  Précédent et réutilisation du même nœud et de la même source à zéro.
- Les tests [Flux](../src/mods/learning/integration/flux-scene-builder.test.ts) et
  [Diapo](../src/mods/learning/integration/diapo-scene-builder.test.ts) couvrent aussi le
  mode indépendant des vidéos de Question et les commandes de viewport Flux
  conservées. Leurs 22 tests passent le 14 octobre 2026.
- Safari MCP, le 14 octobre 2026, monte un document et un MP4 produits pour la
  validation, sans modifier un projet enregistré. Les clics Suivant puis
  Précédent donnent A → B → A ; à la sortie comme au retour, la vidéo est
  suspendue à zéro, avec le même nœud et la même source, sans erreur du
  lecteur. L’onglet MCP étant masqué, la fixture utilise un ordonnanceur de
  frames par timer et injecte le signal public de fin de page dans Sighty.
  Ce parcours vérifie navigation et transport média ; il ne certifie pas
  l’observation native du bas de page en onglet masqué.
- Vérification du 14 octobre : typecheck et build réussis. La suite complète
  compte 293 succès et 9 échecs, tous reproduits sur `HEAD` avant changement :
  sept assertions de composition/navigation, une attente de paramètres fetch
  et un listener SQLite refusé par l’environnement (`listen EPERM`). Les
  suites globales restent donc à corriger séparément.

### Synchronisation automatique — vérification du 30 octobre 2026

- [`popup-preview-host.test.ts`](../src/app/player/popup-preview-host.test.ts)
  exerce l'acteur XState et les messages : commit du document, changement de
  sélection, sélection inchangée ignorée et désabonnement à la destruction.
- [`popup-player.test.tsx`](../src/app/player/popup-player.test.tsx) couvre
  l'arrêt d'une réponse automatique en vol, la reprise, la synchronisation
  unique d'une page nouvelle et les reprises de session existantes.
- [`popup-player-auto-sync.test.tsx`](../src/app/player/popup-player-auto-sync.test.tsx)
  utilise des documents autonomes et la véritable composition Sighty/CodPlay :
  activation initiale, commits consécutifs, arrêt/reprise, suivi des changements
  de page de l’éditeur, arrêt par navigation de la preview, identité du DOM et
  du scrollport pendant cet arrêt, puis retour au dernier contenu et reprise
  du suivi des corrections et des changements de page.
- Brave vérifie deux fenêtres réelles sur un projet de validation isolé :
  sélectionner B dans l’éditeur affiche B dans la preview avec le suivi actif.
  Revenir à A depuis la preview coupe ce suivi. Une correction de Section sur
  B laisse alors A affichée, garde le même élément vidéo en lecture
  (`paused: false`, zéro événement `pause` ou `emptied`) et le même scrollport
  à 91 px. « Revenir sur la page éditée » ouvre ensuite B corrigée et réactive
  la synchronisation ; sélectionner A dans l’éditeur est de nouveau suivi.
  La vérification responsive précédente à 390 px conserve un libellé visuel
  masqué, un nom accessible disponible et une cible de 40 px.
  Aucun avertissement ou erreur n'est relevé dans la console de la popup.
- Brave vérifie le 2 novembre 2026 le circuit de synchronisation sur « Test
  Elcé — liens et date » dans la copie intégrée isolée : changer de page dans
  le Scénario actualise la preview avec le suivi actif ; naviguer dans la
  preview coupe le suivi ; « Revenir sur la page éditée » affiche la dernière
  page choisie dans l’éditeur et réactive le suivi.
- Suite Elcé : 523 tests réussis ; typecheck, build et `git diff --check`
  réussis. L'avertissement de taille du bundle Vite reste présent.

### Preuves des étapes précédentes

- [`ProjectApplication`](../src/core/authoring/layout/project-application.tsx) ouvre le
  popup depuis la page sélectionnée et détruit sa liaison à la fermeture de
  l’application auteur.
- [`PopupPreviewHost`](../src/core/preview/popup-preview-host.ts) transmet les
  instantanés et les demandes au moyen du protocole de messages existant,
  attaché à l’acteur XState auteur.
- [`PopupPlayer`](../src/mods/learning/preview/learning-preview-view.tsx) est rendu par le routeur
  `remix/spa`. Il reçoit les instantanés, résout les médias confirmés par l’URL
  de l’API Elcé et crée temporairement des URLs objet pour les transferts en
  attente. Il remonte la composition réelle à chaque instantané.
- [`popup-player.css`](../src/core/preview/popup-player.css) conserve les
  libellés sur ordinateur et masque le texte au profit des icônes à 800 px et
  en dessous.
- [`popup-preview-host.test.ts`](../src/core/preview/popup-preview-host.test.ts)
  vérifie la page de départ, la synchronisation du document édité et la
  sélection de la page courante.
- [`popup-player.test.tsx`](../src/mods/learning/preview/learning-preview-view.test.tsx) vérifie la
  synchronisation unique lorsqu’une page éditée vient d’être créée et la
  résolution d’un média confirmé dont le Blob n’est plus présent en local. Il
  vérifie aussi l’icône partagée du bouton « Test auteur », ainsi que les
  messages de reprise sans éditeur et sans réponse initiale, sans chargement
  d’un ancien document local.
- [`elce-player-composition.test.ts`](../src/mods/learning/reading/learning-player.test.ts)
  vérifie la réutilisation des sources de scènes inchangées après une
  réorganisation et la reconstruction de la scène d’une page éditée. Il
  vérifie aussi le départ direct à la Question D, son achèvement par réponse et
  scroll-end, l’accès à F, le maintien du verrou de G tant que ses prérequis
  globaux restent incomplets. Le test de révélation monte la composition réelle,
  garde stable la racine observée, vérifie une première mesure sans animation,
  puis fait passer la Carte de `inside` à `outside` et de nouveau à `inside` ;
  il vérifie l’opacité média fixe à `0.92`, l’absence d’état `opacity` animé sur
  la racine image et la translation horizontale du média sur les deux trajets.
  Il utilise un `IntersectionObserver` contrôlé et ne remplace pas la
  validation visuelle de l’observer natif dans le navigateur. Les contrôles de
  composition passent tous les 45.
- Brave DevTools, le 5 octobre 2026, a vérifié l’ouverture dans une fenêtre
  distincte, la navigation indépendante, la synchronisation manuelle, le
  retour à la page éditée et la synchronisation unique d’une nouvelle page.
  Il a aussi vérifié les libellés accessibles à 390 px, 800 px et 801 px.
- Brave DevTools, le 26 octobre 2026, a vérifié la preview en largeur mobile et
  ordinateur : le contenu passe en une colonne sur mobile sans débordement
  horizontal ; le libellé « Test auteur » est masqué et son nom accessible
  conservé. Sur ordinateur, le libellé réapparaît et la composition reprend
  ses colonnes. Le test `popup-player.test.tsx` vérifie le libellé et son
  enveloppe responsive dans le DOM.
- Brave DevTools, le 8 octobre 2026, a vérifié le chargement d’une image
  confirmée depuis l’URL serveur dans l’éditeur et dans le popup, sans Blob
  conservé dans IndexedDB ; l’image y était décodée à `1 × 1 px` et la console
  ne contenait ni alerte ni erreur.
- Brave DevTools, le 8 octobre 2026, a lancé l’application Remix avec
  `npm run dev:elce`, puis ouvert le popup natif depuis l’auteur. Le lecteur
  « Lecture Elcé » a affiché la Diapo sélectionnée avec cinq images complètes
  chargées depuis leurs URL API. « Réafficher la page éditée » a réaffiché la
  même page. Les consoles étaient vides et aucun asset React, ReactDOM,
  `@react-refresh` ou `react/jsx-runtime` n’a été demandé.
- Safari MCP, le 25 octobre 2026, confirme dans l’éditeur la prise en charge de
  `1cap` et l’absence d’attributs SVG de taille fixe sur les icônes. La feuille
  du popup applique la même règle ; ses cibles tactiles restent configurées à
  40 px et 44 px.
- Brave DevTools, le 13 octobre 2026, a ouvert depuis l’éditeur synchronisé
  `elce-document`, page « Titre », l’URL réseau
  `http://192.168.1.47:5175/?elce-preview-project=elce-document&elce-preview-page=page-a`.
  L’API a répondu `200` à la lecture du document, révision 10, et les médias
  visibles ont chargé. À 390 × 844, l’en-tête et les actions de preview sont
  absents ; le lecteur occupe l’écran et garde ses commandes de navigation.
  L’API refuse la liste des projets (`403`) et un prévol d’écriture (`403`).
  Brave émule ici un téléphone ; l’accès depuis un téléphone réel reste à
  vérifier sur le même réseau local.
- Brave DevTools, le 26 octobre 2026, a rechargé une ancienne URL de session
  sans fenêtre émettrice. Avant correction, le secours chargeait le document
  local par défaut v4 et affichait son erreur de version avec l’indication de
  chargement encore visible. Désormais, le lecteur affiche seulement la
  consigne de réouverture. Une nouvelle preview ouverte depuis l’éditeur rend
  le document v7, sans message d’erreur ni erreur console.
- Brave DevTools, le 26 octobre 2026, a aussi vérifié le rétablissement après
  « L’éditeur n’a pas transmis le document » alors que la fenêtre de l’éditeur
  restait ouverte. Un nouveau clic sur « Prévisualiser » réutilise la popup,
  crée une nouvelle session et charge la page active (« Repérer les grandes
  formes — itération 3 ») sans fermer la fenêtre.
- Safari MCP, le 27 octobre 2026, a validé une réponse dans la preview réseau
  d’un projet temporaire. À la réouverture, la Question était vierge ; une
  lecture API a confirmé l’état serveur à la révision 0 avec
  `questionAnswers: {}`. Un prévol `PUT` présenté avec l’origine preview a
  répondu `403` et n’a autorisé que `GET`, `HEAD` et `OPTIONS`.
- Safari MCP, le 28 octobre 2026, a exécuté le harnais browser du vrai
  `LearningPlayer` dans un onglet isolé. Le harnais injecte un scheduler de
  frames déterministe par l’option publique `frameScheduler`, car l’onglet MCP
  reste en arrière-plan ; le player conserve son scheduler normal en
  production. Sighty/CodPlay et l’`IntersectionObserver` natif sont réels. Le
  harnais laisse d’abord Safari distribuer les observations natives, puis vide
  les frames injectées ; cette attente ne change pas le runtime. Deux parcours
  dans des onglets frais, sans instrumentation de l’observer, ont soumis le
  profil, validé une réponse Question et amené le scrollport Flux au marqueur
  bas. La progression et « Suivant » se sont déverrouillés ; Page A → Page B →
  Page A a conservé le profil soumis, les deux pages terminées et la réponse.
  L’image locale de Page B est chargée (`complete`, largeur intrinsèque 8).
  Dans les deux parcours, la destruction vide le stage et l’inspecteur réseau
  ne compte aucune requête `/test-state`.
- Pour ce parcours, 114 tests ciblés sur 9 fichiers, le typecheck et le build
  passent. Le build conserve son avertissement existant de chunk JavaScript
  supérieur à 500 kB. La vérification browser du départ direct dans Projet 1
  reste suivie au plan de construction.
