# Elcé — surface de preview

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

Le contenu de la scène persistante du menu, installée dans le slot de l’aside,
est le plugin `elce-summary-menu` fourni par Learning. Il reçoit le graphe du
Sommaire et les états calculés par le circuit de présentation existant, et émet
les mêmes routes vers les actions de scénario. Son renderer tient le DOM du
tiroir et sa transition CSS ; `bindLearningMenuDrawer` tient seul
`aria-expanded`, le dialogue modal mobile, `aria-hidden`, `inert`, le focus, le
piège de tabulation, le breakpoint et la fermeture après Échap, sélection ou
route Sommaire. Le remplacement de la scène menu pendant la synchronisation
conserve cette même source de scène plugin en preview.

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
résultat réel. En Auteur, les réponses peuvent être saisies depuis la première
Question de l’Évaluation jusqu’au Résultat sans parcourir le cours précédent.
Le Résultat Automatique utilise les réponses validées de ce chapitre.
La diffusion et les exports conservent leurs gardes normales.

Après une bascule d’Auteur à Visiteur, la preview conserve la page affichée.
Le lecteur considère les pages qui la précèdent comme déjà parcourues pour
l’accès et la navigation. Les filtres de visibilité continuent de s’appliquer.
À partir de la page de reprise, avancer demande de remplir les conditions de
progression. Cette reprise ne marque aucune page comme lue et ne crée aucune
réponse. Elle reste propre à la session et disparaît à la réinitialisation de la
progression. Une carte Résultat déjà calculée est restaurée à partir des réponses
réelles. Une branche forcée en Auteur ne devient pas un résultat Visiteur.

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
de Play, Pause, Seek, fin/replay et retrait/remontage des commandes. Dans la preview standard, l’audio est à zéro et suspendu avant Play ; Pause est
stable, Seek atteint la deuxième carte, la fin vocale est suivie du replay, les
commandes disparaissent sur Page A et la lecture revient à zéro sans duplication.
Les commandes restent dans la barre à 1280 × 756 et 390 × 844, sans débordement
horizontal. Le mode Manuel conserve la première carte visible à zéro avant
Play. À 1280 × 756, les six éléments visibles ont leur centre vertical commun ;
à 390 × 844, chaque rangée conserve son propre centre commun.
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
le routage local des fichiers `.ttf`.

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
les prérequis de chapitre et les règles d’Évaluation. En Visiteur, une page
Résultat reste verrouillée tant que la progression requise est incomplète.
Sans reprise d’Auteur, cela comprend toutes les pages du cours qui la précèdent.
Avec une reprise, un Résultat situé après la page de reprise exige la progression
depuis cette page et les réponses validées aux Questions précédentes de sa propre
Évaluation. Si la page Résultat demandée est verrouillée au démarrage, le lecteur
reprend au Sommaire quand il est configuré, sinon à la première page accessible.

« Précédent » dépend de l’existence d’une page précédente, sans condition de
complétion. « Suivant » demande que la page courante puisse être quittée et que
sa destination soit accessible. En multi-SCO, la destination de bordure est
disponible seulement avec l’identifiant stable du SCO voisin. La garde de sortie
ne vérifie pas l’existence de cette destination ; l’action inter-SCO la
revalide avec la complétion de la page avant d’appeler le LMS.

## Mises à jour par unités

Quand l'éditeur tient son document en unités, la preview suit un geste en
recevant les seules unités qu'il a changées, au lieu d'un nouvel instantané.

**Transport.** L'hôte (`PopupPreviewHost`) reçoit une source de changements qui
lui donne le lot de chaque geste validé, avant que les abonnés de l'instantané
ne soient notifiés. Au prochain changement du document, il envoie le message
`units` : un rang `sequence` (de 1 en 1 dans la session) et le patch
(`patchOfBatches`) des lots accumulés. Il envoie `editor-changed` à la place,
donc le circuit d'instantané, quand le lecteur n'a pas encore dit `ready`,
quand un changement n'a pas de lot (le contrôleur a remplacé son magasin
d'unités), quand aucun lot n'est connu, ou quand la feuille de style change avec
le document. Quand la page sélectionnée de l'éditeur change, il envoie, après le
patch qui a éventuellement créé cette page, le message `selection`
(`selectedPageId`). Chaque instantané porte le rang `sequence` du dernier patch
qu'il inclut ; celui de l'ouverture ne le porte que si le document de
l'éditeur n'a pas changé depuis.

**Session commune.** Le protocole de la preview avec son éditeur appartient
au noyau : `PreviewSession`
([`preview-session.ts`](../src/core/preview/preview-session.ts)) relaie les
messages de la fenêtre éditeur à un acteur XState
([`preview-session-machine.ts`](../src/core/preview/preview-session-machine.ts))
et expose les commandes (démarrer, revenir sur la page éditée, basculer la
synchronisation, signaler une navigation du lecteur, détruire). La machine
possède l'échange : échange d'ouverture (`ready`, puis premier document, délai de 3 s), demande et réponse
numérotées, suivi de l'éditeur, regroupement en une demande suivante des
notifications reçues pendant une demande, file ordonnée des changements
(`units`, `selection`) et destruction. Un mod garde derrière son adaptateur
(`PreviewSessionAdapter`) ce qui lui est propre : décodage de l'instantané,
médias, état de consultation, lecteur. L'adaptateur dit comment charger un projet
serveur, présenter un instantané, s'il montre déjà un document, et applique
un changement suivi en répondant `applied`, `ignored` ou `resync` (un
instantané est alors demandé). Les sessions de Learning et de Quiz Hunt
sont deux adaptateurs de cette même session ; sans `applyChange`, l'adaptateur
ne suit que des instantanés.

**Réception.** Le `PreviewUnitFollower` commun initialise le magasin à
l’ouverture et retient le rang de l’instantané. Il transmet chaque lot en
ordre au lecteur et résout les seuls médias du lot. Un rang ancien est
ignoré. Un trou dans les rangs, une unité `document` ou un lot refusé
déclenche une reprise par instantané. Le remontage demandé depuis
« Test auteur » assemble la version courante du magasin.

**Application Learning.** `LearningSceneUpdatePlanner` travaille à partir du
lot et des unités. `LearningSceneDependencyIndex` maintient les BDC, leurs
descendants et leurs références média par page. Le calcul relit et projette
les contenus des pages touchées. Il actualise les références de Question
et de Résultat, les règles de sortie et les données de présentation
concernées. La compatibilité des réponses et des tentatives est évaluée sur
les Questions et évaluations affectées.

Quand l’organisation change, le planificateur utilise les métadonnées des
pages et les entrées de scénario pour recalculer la navigation et les
Sommaires. Les builders des scènes lisent les BDC, le profil et les médias
des pages qu’ils reconstruisent. Le lecteur garde une scène dont la
signature reste identique. Ce chemin n’assemble aucun document complet.

`page.rename` et `chapter.rename` mettent à jour les noms dans `elceRuntime`
et transmettent le nouveau titre aux éléments déjà montés : titre courant,
entrées du menu, du Sommaire racine et des BDC Sommaire actifs. Le répartiteur
de présentation recalcule les états d'accès avec les gardes existantes, puis
transmet les seuls états ou libellés modifiés sans reconstruire de scène. Le
renommage ne modifie ni les identifiants,
ni l'ordre ou l'affectation des pages, ni les BDC.

Le lecteur remplace les scènes par `runtime.mutate(..., 'preserve')` :
`add-scene` avant les vues, opérations de vue, `remove-scene` après, puis
`replace-scene`. Les opérations de vue viennent de `ViewGraphDiff`, qui compare
le graphe de vues affiché et celui du nouveau document (`viewGraph` du
constructeur de scénario) : `add-view`, `remove-view`, `update-view` des seuls
champs changés (routes Suivant et Précédent des voisines, actions de la vue
racine). La comparaison refuse une portée de graphe modifiée (vue de départ,
conditions d'accès, route de repli), une scène ou un jeu de slots modifié, un
champ de vue retiré et un graphe en liste ; elle ne produit alors aucune
opération.

Les données dérivées du document (`ElceRuntimeData`) vivent dans le contexte
Sighty sous la clé `elceRuntime`. Pour un lot de contenu traité directement,
le lecteur ajuste les valeurs locales touchées. Pour une modification de
structure, il recalcule aussi les routes et les entrées de Sommaire. Il
publie les données modifiées par `runtime.updateContext`. La présentation
(`PRESENTATION_REFRESH`) n'est actualisée que lorsque ces données changent ou
qu'une scène affichée a été remplacée et que son état de présentation est
restitué par l'actualisation : une scène non page (menu, titre, navigation), une
page Question (réponse) ou une page de BDC Sommaire (menu déplié). Le
remplacement d'une page sans l'un d'eux ne déclenche aucune actualisation.

**Actualisation de la présentation.** Chaque événement envoyé à une scène
CodPlay entre dans son journal d'événements et la rematérialise en entier :
un événement par entrée de menu coûte entrées × personnages à chaque
actualisation. Le lecteur prête donc à ses actions un `LearningPresentationDispatcher`
(contexte Sighty, clé `elcePresentationDispatcher`) qui retient, par occurrence
de scène, l'état que montre chaque entrée de menu, de Sommaire et de BDC
Sommaire, et n'envoie que les entrées dont l'état a changé. Un état commun est
posé par un seul événement de diffusion : `PRESENTATION_MENU_ALL_LOCKED` (toutes
les entrées verrouillées) ou `PRESENTATION_MENU_ALL_AUTHORED` (toutes dans l'état
du balisage). L'actualisation choisit la diffusion de l'état majoritaire, puis
n'envoie que les entrées qui en diffèrent. Les attributs d'une entrée viennent
d'une seule fonction (`menuPageStateAttributes`), partagée par l'envoi par
entrée et par les actions statiques de diffusion. La mémoire du répartiteur est
oubliée pour toute scène remplacée par `replace-scene` ; sans répartiteur dans
le contexte, chaque entrée est envoyée.

**Sélection.** Le message `selection` déplace le lecteur vers la page choisie
dans l'éditeur sans le reconstruire : `LearningPlayer.showPage` navigue par la
route de menu, gardée par les règles d'accès (profil, verrous, prérequis), et le
changement de slot qui en résulte n'est pas compté comme une navigation du
lecteur : le suivi reste actif. La page choisie doit appartenir au scénario
(`runtimeData.pageIds`) ; sinon, ou si l'accès la refuse, la session demande un
instantané.

**Retrait de la page affichée.** Le lecteur navigue d'abord vers la page
survivante la plus proche (la suivante, sinon la précédente dans l'ancien
scénario), puis applique le retrait. Cette navigation passe aussi par `showPage`.

**Repli.** Le lecteur répond `false`, sans rien modifier, et la session demande
un instantané (reconstruction du lecteur) quand :

- le changement contient une unité `document` (apparence, profil, Sommaire et
  transitions touchent toutes les scènes) ;
- le graphe de vues change d'une façon que `ViewGraphDiff` ne sait pas dire :
  changement de page de départ d'un chapitre ou du scénario, qui est une portée
  de graphe pour laquelle Sighty n'offre pas de mutation ; retrait de la
  première page d'un chapitre, qui en est un cas. Une mutation refusée par
  les gardes suit la même reprise ;
- la page affichée est retirée sans page survivante vers laquelle naviguer ;
- la narration d'une page Carousel change (la télécommande de navigation est
  liée une seule fois, au démarrage du lecteur) ;
- l'état de consultation devient incompatible avec le nouveau document (réponse
  d'une Question qui ne correspond plus) ;
- la page sélectionnée est refusée par les règles d'accès, ou n'appartient pas
  au scénario (page du catalogue) ;
- un patch manque dans la suite des rangs, ou a été reçu pendant une demande.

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

## Tests de référence

### Médias indépendants

- [`elce-player-composition.test.ts`](../src/mods/learning/reading/learning-player.test.ts)
  exerce une vidéo Carte dans la composition Sighty/CodPlay réelle : fin de
  page par l’adaptateur d’observation, clic Suivant, `STOP` à zéro, clic
  Précédent et réutilisation du même nœud et de la même source à zéro.
- Les tests [Flux](../src/mods/learning/integration/flux-scene-builder.test.ts)
  et [Diapo](../src/mods/learning/integration/diapo-scene-builder.test.ts)
  couvrent aussi le mode indépendant des vidéos de Question et les commandes de
  viewport Flux conservées.
- La suite complète compte 293 succès et 9 échecs, tous reproduits sur `HEAD`
  avant changement : sept assertions de composition/navigation, une attente de
  paramètres fetch et un listener SQLite refusé par l’environnement (`listen
  EPERM`). Les suites globales restent donc à corriger séparément.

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
- Revenir à A depuis la preview coupe ce suivi. Une correction de Section sur B
  laisse alors A affichée, garde le même élément vidéo en lecture (`paused:
  false`, zéro événement `pause` ou `emptied`) et le même scrollport à 91 px. «
  Revenir sur la page éditée » ouvre ensuite B corrigée et réactive la
  synchronisation ; sélectionner A dans l’éditeur est de nouveau suivi. La
  vérification responsive précédente à 390 px conserve un libellé visuel masqué,
  un nom accessible disponible et une cible de 40 px. Aucun avertissement ou
  erreur n'est relevé dans la console de la popup.

### Mises à jour par unités

- [`learning-preview-session.test.tsx`](../src/mods/learning/integration/learning-preview-session.test.tsx)
  ouvre 1 500 pages et reçoit une retouche de Section, une annulation, un
  rétablissement, un renommage et un ajout. La même composition applique
  les cinq lots avec zéro appel au codec. Un remontage demandé ensuite
  retrouve le dernier texte.
- [`learning-scene-update-planner.test.ts`](../src/mods/learning/reading/learning-scene-update-planner.test.ts)
  couvre le déplacement d'un BDC imbriqué entre deux pages, puis son retrait
  et l'actualisation des références média.


- [`learning-player-document-change.test.ts`](../src/mods/learning/reading/learning-player-document-change.test.ts)
  monte la composition réelle : une édition de BDC ne remplace que la scène de
  sa page et actualise le DOM ; une édition d'une page non affichée ne touche ni
  le contexte ni la présentation ; un renommage de page met à jour le contexte,
  le titre courant, le menu et l'entrée du Sommaire racine sans mutation de
  scène ; un renommage de chapitre met à jour les titres du menu et du Sommaire
  racine sans mutation de scène ;
  l'ajout, le retrait et le déplacement d'une page passent par `add-scene`,
  `add-view`, `update-view`, `remove-view` et `remove-scene` dans l'ordre
  attendu et mettent le menu à jour ; l'unité `document` est refusée sans rien
  modifier ; le retrait de la page affichée la remplace d'abord par la page
  survivante la plus proche, et est refusé quand `showPage` échoue ;
  `showPage` ne se déclare pas comme navigation du lecteur et refuse une page
  hors du scénario.
- [`learning-scene-update-planner.test.ts`](../src/mods/learning/reading/learning-scene-update-planner.test.ts)
  couvre l'index des dépendances et le classement des changements.
- [`view-graph-diff.test.ts`](../src/core/reading/view-graph-diff.test.ts)
  couvre les opérations de vue produites et les cas refusés.
- [`popup-preview-host.test.ts`](../src/core/preview/popup-preview-host.test.ts),
  [`controller-unit-change-source.test.ts`](../src/core/preview/controller-unit-change-source.test.ts)
  et [`popup-player-auto-sync.test.tsx`](../src/core/preview/popup-player-auto-sync.test.tsx)
  couvrent l'envoi des patchs dans l'ordre, le repli sur `editor-changed`, le
  rang porté par l'instantané, l'application d'un patch sans reconstruire le
  lecteur ni demander d'instantané, et la demande d'instantané quand un rang
  manque.
- [`preview-session.test.ts`](../src/core/preview/preview-session.test.ts)
  exerce la session commune avec un adaptateur de test : échange d'ouverture et
  délai sans réponse, fenêtre éditeur fermée, réponse périmée ou d'une autre
  session, regroupement des notifications, réponse automatique non présentée
  après l'arrêt du suivi, arrêt par navigation du lecteur et reprise, patchs et
  sélection appliqués dans l'ordre, demande d'instantané sur `resync`, échec
  d'un instantané, projet serveur et silence après destruction.
- [`learning-presentation-dispatcher.test.ts`](../src/mods/learning/reading/learning-presentation-dispatcher.test.ts)
  couvre l'envoi unique d'un état inchangé, l'état de base jamais envoyé, la
  diffusion d'une base par portée et l'oubli d'une scène remplacée.
- Dans le navigateur, une frappe dans une Section envoie un message `units`
  qui ne porte que l'unité `bdc:` éditée (rangs 1, 2, 3, sans `snapshot`), le
  texte de la preview suit et la racine DOM du lecteur est conservée ; un
  renommage de page et un renommage de chapitre envoient chacun une seule unité,
  mettent les libellés correspondants à jour et ne remplacent aucune scène ;
  sélectionner une autre page dans l'éditeur envoie un message `selection` seul
  et déplace la preview sans changer son nœud racine ni demander d'instantané ;
  le suivi reste actif.

### Preuves des étapes précédentes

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
  globaux restent incomplets. Il vérifie aussi le calcul du Résultat en Auteur,
  sa conservation après reprise en Visiteur et l’accès aux pages précédentes
  sans simuler leur complétion. Le test de révélation monte la composition réelle,
  garde stable la racine observée, vérifie une première mesure sans animation,
  puis fait passer la Carte de `inside` à `outside` et de nouveau à `inside` ;
  il vérifie l’opacité média fixe à `0.92`, l’absence d’état `opacity` animé sur
  la racine image et la translation horizontale du média sur les deux trajets.
  Il utilise un `IntersectionObserver` contrôlé et ne remplace pas la
  validation visuelle de l’observer natif dans le navigateur. Les contrôles de
  composition passent tous les 45.
- Sur ordinateur, le libellé réapparaît et la composition reprend ses colonnes.
  Le test `popup-player.test.tsx` vérifie le libellé et son enveloppe responsive
  dans le DOM.
- Sighty/CodPlay et l’`IntersectionObserver` natif sont réels. Deux parcours
  dans des onglets frais, sans instrumentation de l’observer, ont soumis le
  profil, validé une réponse Question et amené le scrollport Flux au marqueur
  bas. La progression et « Suivant » se sont déverrouillés ; Page A → Page B →
  Page A a conservé le profil soumis, les deux pages terminées et la réponse.
  L’image locale de Page B est chargée (`complete`, largeur intrinsèque 8). Dans
  les deux parcours, la destruction vide le stage et l’inspecteur réseau ne
  compte aucune requête `/test-state`.
