# Elcé — BDC Carousel, Carte et Graphe

## Statut

**Fixe — Carousel v4 avec vues enfant Carte et Graphe ; cinq layouts Carte.**
La vue Graphe a été ajoutée et vérifiée dans Brave le 9 octobre 2026. L’insertion du
Carousel dans un BDC Texte reste hors de cette tranche. Son emploi comme BDC
par défaut d’une Diapo est décrit dans la
[spécification du builder Diapo](./diapo-scene-builder-spec.md).

## Rôle et modèle métier

Dans une page Flux, le BDC Carousel occupe une place dans la séquence ordonnée
des BDC. Dans une page Diapo, il peut occuper l’unique emplacement BDC direct.
Dans les deux cas, il porte les réglages de présentation et référence une
séquence ordonnée de vues enfant Carte ou Graphe. Chaque vue enfant
a le Carousel comme parent ; elle ne figure donc pas dans `page.bdcIds` ni dans
le catalogue. Le
modèle BDC Carte peut aussi être placé directement dans la séquence d’une page
Flux ou comme unique BDC direct d’une Diapo ; ces Cartes autonomes n’ont pas de
parent Carousel et figurent alors dans `page.bdcIds`. La Diapo créée par défaut
avec un Carousel doit d’abord en retirer ce BDC avant d’accepter un BDC direct.
Le BDC Graphe peut aussi être direct en Flux ou Diapo, ou ancré dans une
Section ; ses données et ses rendus sont décrits dans la
[spécification du Graphe](./statistical-graph-spec.md). Aucun BDC
Carte n’est placé au catalogue. Les changements de layout ne créent pas un
nouveau BDC.

`CarouselContent` contient la durée commune, le mode manuel ou automatique, le
nombre fini de répétitions, le ratio, la transition et la liste ordonnée
`cards` d’entrées `{ bdcId, durationMs, cue? }`. Chaque entrée référence un BDC
Carte ou Graphe enfant. La durée particulière appartient à l’entrée du
Carousel ; `null` signifie que la durée commune s’applique. Dans une Diapo
narrée, `durationMs` reste la source de vérité : les débuts de vue sont calculés
en cumulant ces durées. Une association facultative de transcript identifie
l’Avatar, la prise et l’index de l’occurrence ; son temps sert à recalculer les
durées concernées pendant l’édition, sans être stocké comme début absolu. Le
contrat d’association est détaillé dans la
[spécification du BDC Avatar](./avatar-bdc-spec.md). Un Carousel doit contenir
au moins une vue.

Chaque BDC Carte porte dans `card` tous les champs : surtitre (`overline`),
titre, description, message (250 caractères maximum), note, légende et
position de l’image. Son `presetId` sélectionne l’un des layouts configurés :
Texte court, Texte avec image, Photo ou vidéo plein cadre, Image avec légende
ou Titre sur image. Les champs et `mediaId` restent conservés
lorsqu’un layout ne les projette pas. Photo ou vidéo plein cadre accepte une
image ou une vidéo ; Texte avec image, Image avec légende et Titre sur image
acceptent une image ; Texte court ne projette aucun média. Une image ou vidéo
référencée est une ressource du catalogue, indépendante et réutilisable ; les
règles d’import et de projection dépendent du layout actif.

Titre sur image projette uniquement le titre et une image facultative. Sans
image, l’auteur choisit un fond uni ou l’un des dégradés de la palette Style.
Les autres champs et le média restent conservés au changement de layout.

Ces cinq layouts sont les seuls layouts Carte enregistrés dans
`CARD_PRESETS`. Un ancien preset statique « Message » n’était proposé ni par
l’éditeur ni par le builder Carte et a été retiré ; les champs de texte court
restent dans le preset Texte court prévu à cet effet.

À la création du Carousel, la même commande crée son premier BDC Carte
identifié en layout Texte court. L’auteur peut ensuite ajouter une vue Graphe
statistique dans la même séquence. Un BDC Carte peut être déplacé vers un autre
Carousel par le placement parent existant : son identifiant, son layout, ses
champs et son média sont conservés ; l’entrée du Carousel de destination reçoit
sa durée par défaut (`null`). Le déplacement est refusé si le Carousel source
deviendrait vide, car chaque Carousel conserve au moins une vue. La suppression
d’un Carousel supprime ses vues enfant ; les ressources média des Cartes restent
conservées. Le retrait d’une vue est également refusé lorsqu’il laisserait son
Carousel vide.

Le preset `carousel-basic` fournit le cadre responsive et sa navigation. Le
Carousel n’ajoute ni un format de page Diapo ni une story CodPlay au modèle
métier. Les contenus des vues restent des données de BDC Elcé ; les builders
les projettent dans les parts du preset. Les placements directs de Carte en
Flux et en Diapo partagent le même BDC ; la restriction à un seul BDC direct de
Diapo est décrite dans la [spécification du builder Diapo](./diapo-scene-builder-spec.md).

## Édition

« Ajouter un bloc Carousel » crée le conteneur à la fin de la séquence de la
page Flux et ouvre son éditeur Remix. Les changements passent par les commandes
XState et les services métier ; la vue ne conserve pas une seconde copie du
document.

`LearningEditorFacade` expose les intentions auteur au mod Learning et délègue
les réglages à `ElceCarouselFacade` dans
[`resources/bdcs/carousel/authoring/`](../src/resources/bdcs/carousel/authoring/).
Cette façade orchestre le Carousel et délègue les champs à `ElceCardFacade`
dans [`resources/bdcs/card/authoring/`](../src/resources/bdcs/card/authoring/).
Les mêmes actions ressource Carte servent aux BDC directs de Flux ou Diapo et
aux Cartes enfants du Carousel ; Learning reste propriétaire de la création,
du placement documentaire et de l’accès au contrôleur. Quiz Hunt compose aussi
les actions de `ElceCardFacade` pour ses Cartes de résultat, avec son propre
dispatch et son import média. La façade Carte reçoit un getter du contenu
courant : deux éditions successives partent ainsi du dernier état du document,
qu’il s’agisse d’une Carte directe, enfant du Carousel ou de résultat. Les
commandes de création et de placement restent propres au mod.
Le champ Message de la Carte affiche les commandes Gras et Italique sous forme
d’icônes uniquement ; leurs noms accessibles restent « Gras » et « Italique ».
Le rendu est fourni par le champ texte partagé dans
[`learning-inline-text-field.tsx`](../src/mods/learning/inline-text/learning-inline-text-field.tsx)
et ses styles d’éditeur dans
[`app-layout.css`](../src/app/layout/app-layout.css).
Pour les layouts Texte court et Texte avec image, le compteur de 250 caractères
du Message est rendu dans son champ, immédiatement après le textarea ou
l’éditeur de texte. Les Cartes enfants du BDC Résultat réutilisent ce même
éditeur et ce même placement.

L’auteur peut ajouter, supprimer et réordonner les vues Carte et Graphe
statistique dans la même séquence. Les cinq layouts et leurs champs restent
propres aux BDC Carte ; le Graphe conserve son éditeur, ses données et son
layout. Chaque entrée conserve sa durée propre. Les valeurs masquées des Cartes
restent éditables après retour à un layout qui les affiche. Les médias arrivent
depuis le catalogue ou l’import existant ; aucun nouveau circuit média n’est
créé.
Lors d’un import de plusieurs fichiers sur une Carte, le premier média reste
rattaché à cette Carte et chaque fichier suivant crée une nouvelle Carte enfant
dans le même Carousel, avec le layout, le cadrage et la position du média de la
Carte cible. Chaque ressource importée conserve sa propre référence média.
Les boutons d’ajout de vue affichent « Carte » et « Graphe » sous leur icône ;
leur nom accessible conserve la description complète.
Le menu d’ajout est un panneau compact ancré immédiatement à droite du bouton
« + » ; il reste hors du flux horizontal et ne repousse pas les cibles Corbeille
et Catalogue. Ce comportement est porté par
[`renderCarouselViewActions`](../src/resources/bdcs/carousel/authoring/remix-carousel-editor.tsx)
et [`carousel-editor.css`](../src/resources/bdcs/carousel/authoring/carousel-editor.css).
`RemixCarouselEditor` garde l’état du menu et les commandes Carte/Graphe ; le
clic extérieur est géré par
[`installOutsideMenuDismissal`](../src/core/authoring/menus/outside-menu-dismissal.ts).
Le rendu Safari MCP du Projet 3 confirme le menu flottant de 118,75 × 44,375 px
et la rangée inchangée de 111,17 px. Un clic hors du menu le ferme, y compris
sur une autre commande flottante ; choisir Carte exécute l’ajout et ferme le
menu.

Dans une Diapo narrée, l’association de transcript est éditée dans chaque BDC
Carte enfant, avec un bouton radio caché par occurrence. Elle n’apparaît pas
comme un sélecteur global dans le Carousel. Le champ alterne entre « Mot
associé » avec le mot choisi et la durée de la vue, sous le libellé
« Durée (sec.) ». Sans association, la durée reste éditable. Les temps des mots
sont convertis en intervalles de durées lors de l’édition ; le BDC Avatar
précise le comportement de retrait, de remplacement et de réassociation.

Le Carousel règle aussi le mode, la durée commune, le ratio, la transition et
le nombre de passages automatiques supplémentaires. Les valeurs initiales
sont définies dans `CAROUSEL_CONFIG` : mode manuel, ratio 16:9, durée de cinq
secondes et dix répétitions supplémentaires. La transition n’a pas de défaut
propre au Carousel : les nouveaux projets héritent de `swipe-right` pour
l’entrée et la sortie depuis `ELCE_EDITOR_SETTINGS.revelation.projectDefaults`.
`CAROUSEL_CONFIG` ne définit donc aucune transition par défaut. Le nombre de
répétitions va de 0 à 10 ; 0 correspond à un passage. En lecture automatique,
une durée particulière remplace la durée commune pour l’entrée concernée. Les points
permettent de sélectionner une vue dans les deux modes. Cliquer sur un point
pendant la lecture automatique sélectionne cette vue et interrompt la
progression temporisée de l’instance courante : la lecture se poursuit en mode
manuel et les clics suivants peuvent sélectionner d’autres vues. Cette
bascule de lecture n’écrit pas dans le `playbackMode` enregistré du Carousel.
Sur un écran tactile, un glissement horizontal d’au moins 48 px CSS, plus ample
que son déplacement vertical, sélectionne la vue suivante vers la gauche ou la
précédente vers la droite. Il utilise la même sélection que les points : les
limites ne bouclent pas et une sélection acceptée arrête la progression
automatique de l’instance courante. Le défilement vertical et le pincement
restent disponibles ; un geste vertical ou trop court ne sélectionne pas de
vue. Les vues média transmettent le geste via la capture existante de
l’agrandissement de viewport, même lorsque le média n’est pas agrandi. La
capsule déclare `touch-action: pan-y pinch-zoom`. Le seuil et l’interprétation
du geste résident dans [`carousel.ts`](../src/builders/scene-functions/carousel.ts)
et [`viewport-expansion.ts`](../src/builders/scene-functions/viewport-expansion.ts) ;
la capture des vues est composée dans
[`carousel-scene-builder.ts`](../src/resources/bdcs/carousel/reading/carousel-scene-builder.ts).

### Agrandissement des images

Le clic sur l’image et les touches Espace ou Entrée sur l’image focalisée
déplacent la vue courante vers le cadre d’agrandissement. Une fois le
déplacement terminé, le cadre contient une image entière à son ratio
d’origine, y compris après un redimensionnement de la fenêtre. Les actions
`img.style` appliquent le cadrage `contain` durant l’agrandissement et
rétablissent le cadrage de la vue à son retour.

La [source clavier Elcé](../src/resources/viewport-expansion/viewport-expansion-keyboard-source.ts)
envoie la demande de bascule au strap de la story du média focalisé via le port
HTML de CodPlay. Le clic et le swipe restent portés par la capture du média.
Espace ou Entrée sur une flèche focalisée active le bouton natif de cette
flèche, qui émet la commande de sélection de vue. Échap ferme le cadre, libère
le défilement et rend le focus au média de la vue sélectionnée.

Pendant une transition d’agrandissement (ouverture, fermeture, changement de
vue agrandie), clic, Espace, Entrée, Échap, flèche et swipe sont ignorés. Les
straps d’agrandissement et du Carousel posent l’état de story
`viewportTransitionPending` en démarrant le `move` et planifient sa levée
(`context.planned.wait`) après sa durée, `durationMs` des réglages
d’agrandissement. Aucun `move` d’un média ne démarre ainsi pendant celui d’un
autre. [`scene-functions.test.ts`](../src/mods/learning/integration/scene-functions.test.ts)
vérifie le refus pendant la transition et la levée planifiée ; le test du
lecteur vérifie qu’Échap à l’ouverture et un clic à la fermeture sont ignorés.

Le [test du lecteur](../src/mods/learning/reading/learning-player.test.ts)
exerce la sélection au clavier, le cadrage et sa restauration, le changement de
vue, le swipe et la réactivation après Pause, Seek et Play. Le même circuit
alimente la Preview et la [diffusion Sighty](./sighty-export-spec.md).

### Enchaînement automatique et commandes de session

La story Carousel conserve la séquence de vues et traite les commandes
next, previous, first, goTo avec un viewId stable, pause et play. Les
producteurs émettent `{ command, viewId? }` sur l’événement story de contrôle
du Carousel ; `viewId` désigne l’identifiant BDC de la vue. Ils ne changent pas
directement la visibilité des vues. Le mode documentaire initialise la session
sans interdire une commande utilisateur : play démarre ou reprend
l’automatique, y compris si le mode auteur était manuel. Une navigation
utilisateur met fin à l’automatique pour cette session et ne modifie pas le
document. Les limites ne bouclent pas.

Les vues non vidéo gardent leur durée fixe. La story planifie leurs échéances
avec les helpers CodPlay et invalide celles d’une ancienne activation par une
génération de session. Une pause conserve le temps restant ; la reprise
reprogramme ce temps. Les commandes de l’agrandissement réutilisent cette même
pause et cette même reprise.

En mode automatique, une Carte vidéo démarre par une commande START au perso
media. La story attend le signal ended relayé par le composant média, puis
attend une seconde avant la vue suivante. Elle ne mesure pas la durée et
n’ajoute pas de minuteur au lecteur Elcé. La pause/reprise utilise les
commandes PAUSE et RESUME de la synchronisation média CodPlay pour préserver la
position native ; pendant l’intervalle après ended, elle conserve le temps
restant sans relancer la vidéo. Une erreur média est signalée au lecteur sans
progression automatique. Si une vidéo est lancée par ses contrôles natifs avant
que l’état automatique de session soit établi, son événement ended conserve la
progression en mode auteur automatique tant qu’aucune sélection manuelle de vue
n’a interrompu cette session.

À l’épuisement du nombre configuré de répétitions, le Carousel garde sa dernière
vue. Il ne réémet pas la sélection de cette même vue et ne remet pas sa vidéo
à zéro. Il n’ajoute pas d’intervalle après cette vue terminale. Les répétitions
auteur restent appliquées avant cette fin.

Les échéances de timer sont filtrées par génération et identifiant de vue ; les
signaux média sont filtrés par vue active et par leur temps source comparé au
début de cette activation. Une Carte action future pourra émettre le même
événement de commande sans devenir propriétaire de la séquence.

[`scene-functions.test.ts`](../src/mods/learning/integration/scene-functions.test.ts)
vérifie les six commandes, les limites sans bouclage, la priorité de `play` sur
le mode manuel, l’invalidation d’un `ended` tardif, l’intervalle d’une seconde,
la pause/reprise pendant cet intervalle, l’acceptation d’une fin vidéo lancée
manuellement avant l’état automatique de session, son rejet après une sélection
manuelle et la fin sans nouvelle sélection.
[`learning-player.test.ts`](../src/mods/learning/reading/learning-player.test.ts)
vérifie dans le player réel les durées fixes, la sélection par point, l’attente
de la vidéo jusqu’à son `ended`, l’absence d’avance sur erreur, ainsi que la
pause et la reprise de l’automatique lors de l’agrandissement. Les tests du
composant média dans
[`media-auto-sync-playback.spec.ts`](../../../codplay/tests/runtime/runner-html/media-auto-sync-playback.spec.ts)
et [`media-sync-module.spec.ts`](../../../codplay/tests/runtime/capabilities/media-sync-module.spec.ts)
vérifient le relais des signaux natifs et `RESUME` sans seek.

Les circuits sont composés dans
[carousel-scene-builder.ts](../src/resources/bdcs/carousel/reading/carousel-scene-builder.ts),
[carousel.ts](../src/builders/scene-functions/carousel.ts) et
[learning-player.ts](../src/mods/learning/reading/learning-player.ts).
CodPlay documente RESUME et les signaux média dans sa
[spécification de synchronisation média](../../../codplay/specs/media-sync-v2-spec.md).

Dans l’éditeur, les réglages du Carousel restent sur une rangée unique.
Les libellés sont espacés de `0.35rem` de leurs champs. La rangée des
réglages garde `0.35rem` avant les onglets des vues ; les onglets ont
`0.4rem` d’espace vertical intérieur. Les réglages de la vue sélectionnée
gardent `0.45rem` au-dessus et `0.75rem` au-dessous.
Les valeurs affichées suivent le document courant. Une création utilise les
défauts configurés ; après édition, le mode et la transition enregistrés restent
sélectionnés après un changement de page et un rechargement. La transition
effective est résolue par `ElceEditorSettingsResolver` avant l’appel au builder :
les valeurs du Carousel remplacent champ par champ celles du parent/projet, puis
chaque entrée peut remplacer ses propres champs. Une valeur `null` hérite. Le
builder Carousel ne recalcule pas ces priorités ; il reçoit les références
effectives avec les réglages de projection centralisés dans
[`editor-settings.ts`](../src/config/editor-settings.ts).
Le fondu des vues Carousel dure 800 ms ; les autres transitions gardent la durée
de leur définition Capsule.

## Projection et lecture

Une vidéo Carte utilise `media` en `sync: 'independent'`, avec ses contrôles
natifs. Le `STOP` de sortie de page est porté par la composition du lecteur,
selon la [spécification preview](./player-preview-spec.md#lecture-des-vidéos-et-sortie-de-page).
Cette règle de sortie de page n’ajoute pas de transport à la sélection d’une
vue Carousel.

`ElceFluxSceneBuilder` conserve la place du Carousel dans la page Flux et lui
transmet les BDC du document. `ElceCarouselSceneBuilder` résout les IDs des
enfants dans `CarouselContent.cards`, puis délègue chaque Carte à
`ElceCardBdcSceneBuilder` et chaque Graphe à
`ElceStatisticalGraphSceneBuilder`. `ElceCardPresetBuilder` reste propriétaire
du markup fixe de chaque layout Carte. Les persos de texte et de média CodPlay ciblent
les ancres commentaire `<!-- data-part="…" -->` générées pour le BDC Carte
sélectionné. Les champs texte sont insérés directement sous leur élément
parent comme `h2`, paragraphe ou `footer`, avec leur classe de style issue du
preset ; aucun élément texte vide ne les enveloppe. Les conteneurs de cadre,
de média et de groupe restent lorsque le CSS ou la sémantique en a besoin, et
portent le commentaire à l’intérieur.

Dans l’éditeur Liste à points, l’intervalle commun et les délais particuliers
des lignes s’affichent et se saisissent en secondes, avec un pas de `0,1 s`.
Un délai de ligne vide conserve le comportement par défaut. L’éditeur convertit
ces valeurs vers les millisecondes utilisées par le modèle et le player.

Le layout `list-basic` compose le sous-module Liste dans sa zone sémantique
`list`. En Flux, la racine d’une Carte Liste demande `initial: 'enter'` à son
observation : si la première mesure la trouve dans la zone, elle émet le même
signal d’entrée que lors d’une entrée ultérieure et déclenche la révélation des
lignes par le strap de Liste. Les dispositions Carte sans Liste gardent leur
comportement d’observation initial.
Chaque signal de révélation applique à la ligne une `TweenAction` CodPlay
linéaire de `200 ms` qui fait évoluer son opacité de `0` à `1`. Le signal de
sortie masque la ligne ; une nouvelle révélation repart de `0`. Cette action
reste attachée au même événement de ligne, qu’il provienne d’un strap live ou
d’un eventime compilé. Le player matérialise la progression au fil de ses
frames ; la feuille CSS ne déclare aucune transition pour la révélation.

Dans « Texte avec image », `card.imagePosition` règle la projection partagée.
Gauche et Droite gardent le média dans une colonne latérale et les textes dans
la colonne opposée. En position Centrée, tous les textes sont centrés ; le
média reste dans le flux entre description et message et occupe l’espace qui
reste après les textes. `card.imageFit` continue de régler son cadrage sans
déformer l’image. Cette projection est commune au builder Carte ; le rendu
player vérifié dans Brave le 27 octobre couvre actuellement la Carte directe
en Flux sur écran large et mobile. Diapo, Carousel et aperçu d’ancre restent
à valider dans le plan actif.

Dans un Carousel, « Texte court » et « Texte avec image » partagent les mêmes
règles de taille pour le titre et le message. Les tailles `cqi` sont référées à
la largeur commune du BDC Carte, même quand le contenu Texte avec image occupe
une piste plus étroite. Les placements latéraux utilisent Grid avec une piste
de média de 40 %, une piste de séparation de `2rem` et la piste de texte ; la
position Droite inverse les côtés. Le dimensionnement responsive et ce gap
sont décrits par les règles player dans
[`card-player-style.ts`](../src/resources/bdcs/card/reading/card-player-style.ts),
[`carousel-player-style.ts`](../src/resources/bdcs/carousel/reading/carousel-player-style.ts)
et [`reading.css`](../src/config/appearance/css/typography/reading.css).

Dans « Titre sur image », la Carte conserve le ratio 16:9 et place le titre au
centre des deux axes. Le titre est gras (`700`) et ses lignes utilisent
`text-wrap: balance`. Il repose sur un cadre ajusté à sa largeur, avec un
padding de `0.5em` et une largeur maximale de `calc(100% - 2em)` pour garder une
marge aux bords de la Carte. Le cadre utilise la Surface du projet à 82 %
d’opacité, le rôle Premier plan de Surface pour le texte et un
`backdrop-filter: blur(0.5rem)` ; l’image reste visible sous le cadre et ses
détails persistent davantage. Si `color-mix()` n’est pas pris en charge, le
fond opaque Surface sert de repli. Ce traitement fixe prime sur Couleur Texte
et Contraste auto pour ce layout et s’applique au player comme à l’aperçu
d’ancre. Il remplace `mix-blend-mode: difference`, écarté après vérification
visuelle car le titre y devenait difficile à lire. Il ne requiert ni analyse
des pixels ni réglage auteur. Les fonds
dégradés locaux de Carte sont décrits dans la
[spécification d’apparence](./appearance-spec.md).

En Flux, la racine Carousel `section` contient directement la Capsule et la
navigation `nav`. Le point de montage `frame` est un commentaire avant la
Capsule ; il n’ajoute pas de `div` et n’a pas de règle CSS propre. En Diapo, la
Capsule et la navigation sont montées directement sur le `scroll-container`
racine. La carte Photo conserve
son conteneur média afin que ce même emplacement puisse évoluer vers
`<picture>` et une légende ; la vidéo peut y recevoir des éléments `<track>`.

Dans un Carousel Flux, le perso layout porte l’article racine de la carte. Le
builder ajoute à cet article la classe racine fournie par le preset, avec les
classes de la vue Capsule, afin que les styles s’appliquent au nœud matérialisé.
Dans un Carousel Diapo, une Carte Photo conserve son `div` média comme racine
visuelle de la vue ; le builder y porte l’identifiant et les classes de layout,
de vue et de transition. Ce cas n’ajoute pas l’`article` externe. La racine
Photo garde les ancres commentaire CodPlay de racine et de média. Elle est
conservée comme emplacement futur pour un rendu `<picture>` et une légende ;
le conteneur vidéo reste disponible pour de futurs éléments `<track>`.

Les zones média et les éléments natifs image/vidéo sont dimensionnés à 100 % de
leur conteneur ; `object-fit` règle le cadrage `cover` ou `contain` de l’image.
L’image ne conserve donc pas ses dimensions intrinsèques au-delà du cadre. La
vidéo plein cadre utilise la même part média responsive et remplit son logement
avec le cadrage `cover`. Le perso `media` porte la classe de dimensionnement sur
son conteneur CodPlay, tandis que la feuille de style player règle l’élément
`video` natif. Cette règle s’applique aux Cartes Photo directes et aux Cartes
enfant de Carousel en Flux comme en Diapo.
Pour une Diapo, le marqueur de fin cible un commentaire dans la carte finale ;
la racine Carousel plein cadre utilise elle aussi son commentaire d’insertion.
Ces marqueurs n’ajoutent pas de boîtes DOM. Dans le chemin vérifié Safari d’une
image Photo de Carousel Diapo, les cinq éléments depuis la région de contenu
sont : la région `section`, la racine Carousel `section`, la racine Photo
`div`, le conteneur média CodPlay `div`, et `img.cp-img-inner`.

`AutoCapsule` fournit le type Carousel et les transitions ;
`CapsuleDistribution` résout les plages construites depuis la durée commune et
les durées particulières. Le mode automatique ajoute à la story Carousel un
seul eventime public à `0`, `elce:carousel:auto-start`, qui porte l’identité de
la story et son événement de commande. Les durées de vue, le nombre de
répétitions et les identifiants de vue sont transmis à la scène d’enchaînement
par l’état `elceCarouselRuntime` de la story : la story planifie les échéances
des vues, répétitions comprises, selon la section précédente. Les points
émettent un événement CodPlay ; le strap et les actions des persos changent
l’état visible et la navigation. En mode automatique, le strap émet au clic le
contrôle CodPlay `track:deactivate` pour la track effective de cette story,
tandis que les sélections émises sur la track de strap restent disponibles. Un
builder qui incorpore la story dans une autre scène transmet à Carousel son
identité finale afin que le contrôle cible la même track. Le réglage métier
`playbackMode` n’est pas modifié. Aucun minuteur ni état de lecture parallèle
n’est ajouté dans React ou dans Elcé.

## Preuves

- [`document-commands.test.ts`](../src/domain/commands/document-commands.test.ts)
  vérifie la conservation des champs et médias à travers les cinq layouts,
  le retrait d’une carte avec maintien de la dernière, le refus de supprimer
  cette dernière, le déplacement d’un BDC Carte vers un autre Carousel sans
  clonage, la suppression en cascade du Carousel avec conservation des médias,
  la fusion des médias référencés par une Carte et le rejet des documents
  v1/v2/v3.
- [`carousel-service.test.ts`](../src/resources/bdcs/carousel/domain/carousel-service.test.ts) vérifie
  l’ajout, le retrait, le réordonnancement des IDs et la conservation de la
  durée de chaque entrée lors du réordonnancement.
- [`statistical-graph-placements.test.ts`](../src/mods/learning/integration/statistical-graph-placements.test.ts)
  compile une vue Graphe enfant via le builder Carousel réel et vérifie sa place
  dans la séquence et son rôle de vue finale.
- Le 9 octobre 2026, Brave DevTools crée une vue Graphe dans l’éditeur Remix,
  recharge le document, puis la sélectionne dans la preview. Le builder monte
  son SVG nommé et son tableau sémantique ; le point active cette vue et l’ordre
  Carte puis Graphe reste enregistré après rechargement.
- [`learning-project-application.test.tsx`](../src/mods/learning/authoring/learning-project-application.test.tsx) vérifie la
  création du Carousel, l’édition de cartes identifiées, leurs layouts et
  l’attachement de média par les commandes de l’éditeur.
- [`learning-editor-facade.test.ts`](../src/mods/learning/authoring/learning-editor-facade.test.ts)
  vérifie que les éditions successives de Question et Carte lisent le dernier
  document et partagent Undo/Redo. [`learning-page-editor.test.tsx`](../src/mods/learning/authoring/learning-page-editor.test.tsx)
  exerce les BDC directs et les Cartes enfants du Carousel dans la page Remix.
  Quiz Hunt couvre sa Carte résultat et son import média dans
  [`quiz-hunt-controller.test.ts`](../src/mods/quiz-hunt/authoring/quiz-hunt-controller.test.ts).
- [`flux-scene-builder.test.ts`](../src/mods/learning/integration/flux-scene-builder.test.ts)
  vérifie la projection des BDC Carte, des champs visibles, des médias selon
  le layout, les commentaires d’insertion et les plages Capsule, ainsi que dix
  passages automatiques supplémentaires finis ; CodPlay compile la scène.
- [`card-preset-builder.test.ts`](../src/core/presets/card-preset-builder.test.ts)
  vérifie les cinq layouts, la part image facultative de Titre sur image et que
  la vidéo Carte cible la part responsive `elce-carousel-media` ;
  [`elce-player-composition.test.ts`](../src/mods/learning/reading/learning-player.test.ts)
  vérifie son montage dans le vrai composant CodPlay et la règle CSS qui adapte
  l’élément vidéo au logement. Le test d’export vérifie aussi la présence de
  cette règle dans la feuille de style du package. La composition réelle monte
  Titre sur image avec image, dégradé et navigation en Carousel, puis en BDC
  direct de Diapo ;
  l’export vérifie l’image, le dégradé et les styles du layout dans le package.
- [`elce-anchor-extension.test.ts`](../src/resources/anchoring/authoring/elce-anchor-extension.test.ts)
  vérifie que l’aperçu d’ancre reçoit la classe d’apparence et sa feuille
  générée pour le layout Titre sur image.
- [`appearance-scene-style-sheet.test.ts`](../src/player/appearance-scene-style-sheet.test.ts)
  vérifie les rôles Surface, le padding et le flou dans le player et l’aperçu
  d’ancre, ainsi que leur absence de `mix-blend-mode: difference`.
- Brave DevTools vérifie la feuille de style de l’aperçu auteur sur une Carte
  témoin avec image locale, à grand viewport et à 500 unités CSS de largeur :
  le panneau épouse le titre, garde son padding proportionnel, conserve une
  marge aux bords et ne déborde pas de la Carte.
- Les 499 tests du package passent. Le typecheck et le build passent également.
- Brave DevTools, le 27 octobre 2026, vérifie le player réel d’une Carte directe
  Flux en position Centrée sur écran large et mobile : les textes sont centrés,
  l’ordre surtitre/titre/description/image/message/note est conservé, l’image
  réutilisée charge sans déformation et la page ne déborde pas horizontalement.
  Gauche et Droite conservent leurs colonnes latérales. La Carte témoin est
  supprimée après vérification ; la preview resynchronisée et l’éditeur ne
  contiennent plus ses textes, et le catalogue conserve ses quatre médias.
  Diapo, Carousel et aperçu d’ancre restent à valider.
- [`elce-player-composition.test.ts`](../src/mods/learning/reading/learning-player.test.ts)
  exécute le player réel en DOM de test : sélection manuelle, passage en lecture
  manuelle après un clic pendant l’automatique, absence de double Carte/point
  après les échéances et répétitions suivantes, maintien des sélections
  ultérieures sur Flux et Diapo, y compris après le passage de la story Carousel
  sous l’identité de page Diapo. Il vérifie aussi la fin fonctionnelle d’une
  Diapo Carousel après sélection de sa dernière Carte, l’avancement temporisé,
  la répétition, l’arrêt sur la dernière carte, le montage d’un média de carte et
  la conservation de la structure et de la ressource Photo après navigation de
  page et retour.
- Brave DevTools sur 5175, le 9 octobre 2026, charge en lecture seule le
  document du Projet 1 et initialise `ElcePlayerComposition` en mémoire sur
  Page B, Diapo Carousel automatique à cinq vues. Après sélection de la vue 5,
  l’échéance automatique suivante laisse une seule vue et un seul point actifs ;
  un second clic sélectionne la vue 2. La révision reste 93 et le mode
  enregistré reste `automatic`.
- Brave DevTools, le 6 octobre 2026, vérifie sur l’application construite que
  l’auteur crée et ordonne des BDC Carte, édite les champs, change entre les
  quatre layouts sans perdre les valeurs, puis recharge l’éditeur. L’ordre,
  les relations parent/enfant, les layouts, les champs et le document v4 sont
  relus depuis IndexedDB. La preview distincte affiche les cartes et les points
  changent la carte active ; après synchronisation vers le mode automatique,
  le changement temporisé est observé. À 390 px, le cadre reste en ratio 16:9
  et la carte active conserve ses attributs visibles. Aucun média importé
  depuis un fichier n’a été vérifié dans ce parcours navigateur ; le montage
  média est couvert par les tests builder et player.
- Après la correction du 6 octobre 2026, Brave mesure en mode Photo/vidéo
  plein cadre l’article, l’hôte média et l’image à 916 × 515 px sur ordinateur,
  puis 298 × 168 px à 390 px de largeur. `scrollWidth` et `scrollHeight` restent
  égaux aux dimensions du cadre ; l’image conserve le cadrage `contain`. La
  validation visuelle des trois autres layouts reste suivie dans le plan actif.
- Vérification du 6 octobre 2026 : typecheck réussi, 140 tests réussis dans
  20 fichiers et build réussi. Le build émet un avertissement sur le chunk
  JavaScript supérieur à 500 kB.
- Vérification du 7 octobre 2026 : Safari MCP monte une composition réelle
  Sighty/CodPlay avec un Carousel Flux, une Carte Photo et une Carte Texte.
  La Capsule et la navigation sont les deux enfants directs de la racine ; le
  wrapper `.elce-carousel__frame` est absent. Le cadre mesure `686 × 386 px`
  avec `aspect-ratio: 16 / 9`, l’image charge, et un clic sur le second point
  change `aria-current` de `[true, false]` à `[false, true]`.
- [`learning-page-editor.test.tsx`](../src/mods/learning/authoring/learning-page-editor.test.tsx)
  vérifie dans la page Remix de production les Cartes directes Flux et Diapo,
  les Cartes enfants, les champs partagés, la conservation après changement de
  layout, le réordonnancement et l’import multiple de médias via les façades
  existantes.
- Le 8 octobre, Brave DevTools vérifie dans la page Remix de production une
  Carte directe en Flux, une Carte directe dans une Diapo après retrait du
  Carousel initial, puis une Carte enfant et le réordonnancement du Carousel
  par séparateur. Les champs de la Carte sont éditables aux deux placements.
  Dans le même parcours, Manuel et Zoom sont enregistrés puis restent affichés
  après navigation Page A → Page B → Page A et rechargement complet. La lecture
  du document serveur et d’IndexedDB confirme `playbackMode: manual` et les
  remplacements `revelation.intro/outro: zoom`. Le test de production couvre
  également le remount et la restitution de ces sélections.
