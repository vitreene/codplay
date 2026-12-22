# Diyapo — architecture, données et résolveur d'intentions

Étude ouverte le 22 décembre 2026.

Diyapo (2015–2018) est un ancien projet d'affichage dynamique en point de
vente : saisir des contenus sur un mobile, les diffuser sur une TV, piloter la
diffusion depuis le même appareil. Cette note étudie sa reprise comme **projet
autonome** :

- sa base et son modèle de données diffèrent de ceux d'Elcé ; un mod Elcé ne
  suffirait pas ;
- il n'est pas lié au cadre d'entreprise d'Elcé ;
- comme l'Editor, il vit dans ce dépôt tant qu'il partage beaucoup avec lui,
  puis aura son propre repo et y appellera les librairies dont il a besoin.

Sa réactivation est plus lointaine que celle d'Elcé TV (le mod
`digital-signage`). Le travail réalisé pour Elcé TV sera réemployé pour Diyapo.

Diyapo ne se construit pas maintenant. Le relire sert à en tirer des idées
utiles aux deux projets, à l'exception de la structure de données, qui reste
propre à Diyapo. Deux sujets communs sont à étudier dès maintenant :

- le **résolveur d'intentions**, qui traduit des appréciations de l'auteur
  (« posé », « vif ») en paramètres de construction (section 6) ;
- la **circulation des informations vers le player**, avec ses mises à jour en
  temps réel (section 5).

La note contient :

1. les idées de Diyapo à conserver ;
2. ses parties obsolètes ;
3. l'analyse de sa structure de données d'époque ;
4. un modèle de données proposé, décrit en entités et relations ;
5. un principe d'architecture et la circulation vers le player ;
6. le résolveur d'intentions ;
7. la segmentation d'image par IA, pour le projet mobile.

Les notes d'origine sont dans `/Users/Rve/Projets/Diyapo app` (documents
Pages, hors dépôt).

### Statut et lecture

**Nature.** Étude prospective, placée dans `prospective/` à la demande de
l'utilisateur. Ce n'est ni un plan ni une spécification : aucun code n'est à
écrire sans accord explicite de l'utilisateur.

**Décisions de l'utilisateur** (22 décembre 2026) :

- Diyapo est un projet autonome, hors d'Elcé ; il vivra dans ce dépôt, puis
  dans son propre repo qui consommera CodPlay et Sighty comme librairies.
- Elcé TV passe avant ; son travail sera réemployé pour Diyapo. Seuls le
  résolveur d'intentions (section 6) et la circulation vers le player
  (section 5) sont à étudier dès maintenant.
- Les technologies d'époque (Meteor, Mongo) sont ignorées. Les données sont
  décrites en entités et relations, sans tables.
- Le système suit le dépôt : des apps métier construisent un SceneDoc, lu par
  un player CodPlay embarqué.
- La structure d'époque est analysée dans son état le plus abouti, sans
  distinguer ses versions successives (section 3).
- Les motifs de publication relèvent du scheduler d'Elcé TV ; ils seront
  repris lors du travail sur Elcé TV (section 2).
- La diffusion passe par une app TV (probablement Flutter : kiosque,
  données du serveur, télécommande mobile, webview CodPlay). Le POC part
  d'Android TV ; le multiplateforme est lointain (section 5).
- Pour le POC, la TV reçoit les données et compile dans la webview ; une
  nouvelle version est construite avant de remplacer l'ancienne ; les
  commandes de la télécommande passent avant toute construction (section 5).
- Le contrôle d'urgence est décrit par des priorités d'usage, pas par une
  fonctionnalité cadrée (section 5).
- Les durées reprendront les solutions retenues par Elcé TV (section 4).
- Référence et copie suivent les pratiques établies (instances, overrides,
  variantes), comme dans Editor (section 4).
- Le sujet d'une image est généré par segmentation et remplace la zone
  dessinée à la main ; la segmentation relève du futur projet mobile
  (sections 2 et 7).

**Propositions de l'agent, non validées** : le détail du modèle de données
(section 4, dont « pas de clone lié », suppression réelle, marge sur les
seuils, règle d'attente des durées) ; les pistes de réalisation du contrôle
d'urgence ; les crans, profils et modulations du résolveur (section 6).

**Vocabulaire.**

| Terme | Sens dans cette note |
| --- | --- |
| Contenu | Données saisies : titre, description, offres, médias |
| Diapo | Une présentation d'un contenu ; les diapos d'un même contenu en sont les variantes |
| Passage | Une diapo placée dans une séquence (son instance) ; la « vue » du contrôle d'urgence |
| Séquence, programme | Une suite de passages ; un programme affecte des séquences aux zones d'un layout |
| Résolveur, RI | Résolveur d'intentions : traduit « posé », « vif » en réglages d'animation |
| Sujet | Ce que montre une image, détecté par segmentation (masque et boîte englobante) |

**Documents liés** : pratiques de référence et d'instance dans les
[stories réutilisables d'Editor](../../packages/editor/plan/notes/finalisation/scenes-et-stories-reutilisables.md#pratiques-établies) ;
suite Elcé–Editor dans le
[pont Elcé–Editor](../../packages/editor/plan/notes/finalisation/integration-elce-editor.md) ;
calendrier d'Elcé TV dans le
[plan digital-signage](../../packages/elce/mods/plan/2026-11-11-digital-signage-calendar-program-plan.md).

Les études DGS menées pour Elcé restent une matière utile : elles traitent des
mêmes questions de calendrier, de programmes et de diffuseurs.
Voir [séquence et scheduler](../sighty-tv/2026-10-20-sequence-scheduler-study.md)
et [DGS et famille Elcé](../sighty-tv/2026-10-20-dgs-mod-study.md).

## 1. Idées de Diyapo à conserver

| Idée Diyapo | Appui existant dans le dépôt | Suite proposée |
| --- | --- | --- |
| L'utilisateur saisit des contenus, jamais une mise en page ; le système décide du placement. | Même intention dans les Cartes Elcé. | Règle de produit centrale. |
| Un contenu unique et polyvalent (titre, description, offre, prix, image) ; le modèle d'affichage se déduit des champs remplis. | Aucun : Elcé part de blocs typés. | Cœur du modèle de données (section 4). |
| Séparer les données saisies, abstraites, du rendu compilé pour un écran. | Une app métier construit un SceneDoc, exécuté par le player CodPlay. | Acquis par le système actuel (section 5). |
| Une diapo sert plusieurs fois sans copie ; l'ordre et la visibilité appartiennent à la séquence, pas à la diapo. | Étude DGS : une page est référencée par plusieurs passages. | Relation d'association (section 4). |
| Vue composite : des zones qui jouent des séquences filles, et un « feu vert » quand toutes ont fini. | Slots Sighty et CodPlay ; règle *Sync* de l'étude DGS. | À reprendre sur ces librairies. |
| « Tick / tac » : la diapo signale sa fin, le contrôleur autorise la suivante. | `scene:end` de Sighty, fin fonctionnelle distincte du démontage. | À reprendre. |
| Modes de séquence `continue`, `rewind`, `step` (une seule diapo par passage). | Règles de programme de l'étude DGS, sans `step`. | Modes de la séquence Diyapo ; motifs de publication (section 2). |
| Agenda de diffusion attaché à la séquence. | Scheduler de l'étude DGS. | À reprendre. |
| Télécommande : play, pause, goto, retour de la diapo affichée. | Télécommande CodPlay `telco`. | Télécommande distante sur mobile (section 5). |
| Écrans nommés par leur emplacement (« vitrine gauche », « comptoir »). | Diffuseurs de l'étude DGS. | À reprendre. |
| Synchroniser plusieurs écrans par un temps absolu envoyé par le serveur. | Échéances datées de l'étude DGS. | Calendrier : à reprendre. Transitions synchronisées : ouvert. |
| La skin est une feuille de style à noms de rôle standard ; le système produit des classes génériques (position, aspect, animation). | Même logique dans l'[apparence Elcé](../../packages/elce/specs/appearance-spec.md). | Reprendre la logique ; les feuilles sont propres à Diyapo. |
| Taille de titre calculée pour remplir la zone ; « vision de près / de loin ». | Formule en `cqi` de la [taille responsive Elcé](../../packages/elce/specs/responsive-text-sizing-spec.md). | S'en inspirer, avec un réglage de distance de lecture. |
| Accroches typées *action* (« -50 % »), *condition* (« jusqu'au 15/10 »), *légal* ; badge ou bandeau, placement déduit du rôle. | Aucun. | Entité du modèle. |
| Compteur piloté depuis la télécommande (« il reste {{ 2 }} pièces », score). | Aucun vérifié. | Donnée live (section 5). |
| Tempo et rythme de séquence, de Lento à Presto. | Aucun. | Résolveur d'intentions (section 6). |
| Découverte sans compte, puis identification progressive par e-mail. | Aucun. | Question produit. |

## 2. Parties obsolètes

### Traitement d'image

Diyapo calculait l'image : un recadrage par bibliothèque dédiée, une réduction
sous la limite canvas d'environ 5 mégapixels, un redressement EXIF manuel, des
proxies générés par zone et par orientation, un enregistrement en coordonnées
polaires, et un « montage flou » produit par le serveur. Tout ce circuit
existait parce que le navigateur ne savait pas faire ces opérations au rendu.

Aujourd'hui, le cadrage devient une **donnée de présentation appliquée par le
rendu**, et non une image recalculée. Trois choses distinctes y concourent :

| Notion | Ce qu'elle décrit | Porteur | Stockée |
| --- | --- | --- | --- |
| **Sujet** | Où se trouve le sujet dans l'image, et sa boîte englobante. Diyapo le faisait dessiner par l'utilisateur (le « cerne ») ; la segmentation le génère (section 7) | Un dérivé du média (masque) : vrai pour tous ses usages | Non : recalculable depuis l'original |
| **Cadrage** | Comment une diapo présente l'image : `cover` ou `contain`, et, si l'auteur le veut, un recadrage sur une partie de l'image (un détail) | La diapo : un choix de présentation | Oui |
| **Placement** | Position et échelle de l'image dans un cadre donné (`object-position`, zoom) | Le rendu, d'après la boîte du sujet, le cadrage et le ratio du cadre | Non : calculé |

La diapo ne modifie jamais le sujet : il ne change pas d'une diapo à
l'autre. Montrer une autre partie de l'image relève du recadrage de
la diapo.


| Besoin Diyapo | Réponse actuelle |
| --- | --- |
| Redresser une photo prise au téléphone | `image-orientation: from-image` est le comportement par défaut des navigateurs. |
| Remplir le cadre ou montrer l'image entière | `object-fit: cover` ou `contain`. |
| Garder le sujet visible quel que soit le ratio du cadre (le « cerne ») | La boîte du sujet, générée par segmentation : le rendu en déduit `object-position` et le zoom maximal qui garde le sujet entier. Une seule donnée vaut pour tous les ratios ; plus de proxy par zone. |
| Montage flou quand l'image ne remplit pas le cadre | Une copie de l'image en fond, floutée par `filter: blur()`, et l'image principale bordée par un `mask-image` radial. Tout se fait au rendu. |
| Vignettes pour l'éditeur | Le même fichier, réduit par le navigateur, ou un dérivé de petite largeur. |

Côté serveur, une seule opération reste utile : produire des **dérivés de
diffusion par largeur** (par exemple 1280 et 1920 px, en WebP ou AVIF) pour
alléger ce que la TV télécharge. Ces dérivés dépendent de la taille de l'écran,
pas de la zone ni du cadrage. Le masque du sujet est un autre dérivé, généré
par segmentation (section 7) : l'auteur n'a plus à dessiner de zone.

### Fonctions désormais prises en charge par CodPlay et Sighty

Le projecteur de Diyapo écrivait lui-même sa lecture : boucle, minuteurs,
annulation de la diapo suivante, file de chargement ordonnée, transitions,
télécommande. Ces fonctions ne sont plus à écrire : le projet les appelle
dans les librairies.

| Fonction proposée par Diyapo | Prise en charge | Référence |
| --- | --- | --- |
| Boucle de lecture, minuteurs, temps de chaque diapo | Player CodPlay : lecture déterministe, rejouable par Seek | [Player](../../packages/codplay/specs/engine-player-v2-spec.md) |
| File de chargement ordonnée, préchargement de la diapo suivante | Service `preload` de CodPlay (images décodées, vidéos, CSS) | [Preload](../../packages/codplay/specs/preload-v2-spec.md) |
| Vidéo dans une diapo, calée sur la lecture | Composant `media` et sa synchronisation d'horloge | [Synchronisation des médias](../../packages/codplay/specs/media-sync-v2-spec.md) |
| Transitions entre diapos | Presets `replace` (texte, média, slot) et courbes ACE | [Presets](../../packages/codplay/specs/replace-presets-v2-spec.md), [média](../../packages/codplay/specs/replace-media-v2-spec.md), [texte](../../packages/codplay/specs/replace-text-v2-spec.md) |
| Enchaînement de diapos dans une séquence, « goto » | Navigation Sighty : vues, routes `go`, `next` | [Sighty](../../packages/sighty/specs/authoring-library-spec.md) |
| Annuler la diapo suivante en cours de passage | Transition Sighty : les événements de la sélection sortante sont invalidés avant toute modification | [Sighty, § 6.2](../../packages/sighty/specs/authoring-library-spec.md) |
| « Tick / tac » : la diapo signale sa fin, le contrôleur décide de la suite | Signal `scene:end`, distinct du démontage ; Sighty décide de la suite | [Sighty, § 3.4](../../packages/sighty/specs/authoring-library-spec.md) |
| Modes `continue` et `rewind` d'une séquence | Proches de `showMode` (`maintain`, `rewind`, `reset`) à la réadmission d'une scène ; `step` reste propre à Diyapo | [Sighty, § 3.5](../../packages/sighty/specs/authoring-library-spec.md) |
| Zones d'une vue composite jouant des séquences filles | Composant `slot` de CodPlay et slots du scénario Sighty, une occurrence par slot | [Slot](../../packages/codplay/specs/slot-component-spec.md), [Sighty, § 3.2](../../packages/sighty/specs/authoring-library-spec.md) |
| « Feu vert » : attendre la fin de toutes les zones | Partiel : `scene:end` par scène ; l'attente de toutes les zones reste à composer avec les actions et gardes Sighty | [Sighty, § 6.3](../../packages/sighty/specs/authoring-library-spec.md) |
| Télécommande : play, pause, goto | Telco CodPlay (`play`, `pause`, `seek`, `rewind`, `togglePlay`, `setRate`) ; couplage déclaré d'une scène télécommande dans Sighty | [Façade](../../packages/codplay/specs/facade-v2-spec.md), [Sighty, § 6.3](../../packages/sighty/specs/authoring-library-spec.md) |
| Retour de la diapo affichée vers la télécommande | État telco (`getState`, `onChange`, `onProgress`) et état courant du scénario Sighty | [Façade](../../packages/codplay/specs/facade-v2-spec.md), [Sighty, § 4.4](../../packages/sighty/specs/authoring-library-spec.md) |
| Masquer, afficher, ajouter, retirer une diapo de la séquence en diffusion | `runtime.mutate()` de Sighty : ajout, modification, retrait, masquage et affichage d'une vue, version validée avant remplacement, retour à la version précédente en cas d'échec | [Sighty, § 7.5](../../packages/sighty/specs/authoring-library-spec.md) |
| Lecture hors ligne d'un ensemble livré | Paquet scène CodPlay et paquet Sighty autonome (`loadSightyPackage`) | [Paquet scène](../../packages/codplay/specs/scene-package-export-v1-spec.md) |

La spécification Sighty est encore au statut *En cours* ; les comportements
cités sont ceux qu'elle décrit comme exécutés.

Restent propres à Diyapo : le mode `step`, l'attente de toutes les zones, le
calendrier de diffusion, la synchronisation de plusieurs écrans et la donnée
live pilotée depuis la télécommande.

### Variété et motifs de publication

Diyapo voulait déjà éviter la monotonie, par deux moyens :

- **varier l'animation** d'une diapo à l'autre, au hasard ou en changeant
  « une fois toutes les x itérations » ;
- **varier la publication**. Par exemple, « afficher un message une fois toutes
  les cinq itérations, en plus des autres ou à leur place ». La réponse
  esquissée était une séquence contenant quatre fois la même vue et une
  cinquième différente, lue en mode `step`.

Ces deux besoins ont deux propriétaires différents :

| Besoin | Propriétaire | Appui |
| --- | --- | --- |
| Varier l'animation | Résolveur d'intentions (section 6, règle 4) | Catalogue de presets, graine |
| Motifs de publication : alternance, insertion périodique, répétition, tirage | Règles du programme d'Elcé TV | [Plan calendrier et programmes](../../packages/elce/mods/plan/2026-11-11-digital-signage-calendar-program-plan.md) : suites, répétitions, alternance, tirage pseudo-aléatoire |

Dans les deux cas, le hasard est pseudo-aléatoire et tiré d'une graine, selon
la règle du dépôt : la graine reste stable en édition, pour que l'auteur voie
le motif qu'il règle, et se renouvelle en diffusion.

Un **motif de publication** décrirait l'ordre de passage sans dupliquer les
diapos. L'exemple Diyapo s'écrirait « A, B, C en boucle ; D inséré tous les
cinq passages », au lieu de recopier la même vue quatre fois. Cette notion est
à porter dans l'étude des règles de programme d'Elcé TV ; Diyapo la reprendra.
Les formes possibles sont à étudier :

- insertion périodique (« tous les N passages ») ;
- alternance entre deux groupes ;
- tirage pondéré (« D une fois sur cinq en moyenne ») ;
- règle d'écart minimal (« jamais deux fois D de suite »).

## 3. Structure de données d'époque — analyse

Cette section analyse la structure dans son état le plus abouti, compilé à
partir de l'ensemble des notes. Elle la décrit en entités, attributs et
relations, comme on le ferait pour un modèle relationnel.

### Ses entités

| Entité | Attributs principaux | Relations |
| --- | --- | --- |
| **Utilisateur** | e-mail, rôle, limites (nombre de projections, de diapos) | 1—n Écran, Projection, Séquence, Source, Image ; 1—n Skin et Template privés |
| **Écran** | nom, emplacement (« vitrine gauche »), orientation, x, y, largeur, hauteur | n—1 Utilisateur ; 1—n Zone ; 1—n Projection |
| **Zone** | nom, x, y, largeur, hauteur, orientation | n—1 parent : un Écran, ou une Diapo de modèle composite ; 1—n Séquence projetée dans la zone |
| **Projection** | vignette, paramètres, état de diffusion (`onAir`), agenda de publication | n—1 Écran ; n—1 Skin ; n—n Séquence (liste ordonnée) |
| **Séquence** | nom, vignette, tempo, vitesse (rythme) | n—1 Zone ; n—1 Skin ; n—n Projection ; 1—n Diapo ; 0—1 Telco |
| **Diapo** | position, durée, visible | n—1 Séquence ; n—1 Source ; n—1 Modèle ; n—n Badge (ceux de la source qu'elle affiche) |
| **Modèle** | famille (élémentaire, composite, liste, combiné, widget), type élémentaire (titre, message, portfolio, affiche, produit), placement des éléments, champs requis | n—1 Template pour composite, liste et combiné ; 1—n Zone pour un composite ; référencé par n Diapo |
| **Source** | type (produit, liste de séquences, liste de produits, autres), titre, description, mots-clés | n—1 Utilisateur ; 1—n Offre ; 1—n Image ; 1—n Badge ; n—n Séquence pour une liste de séquences ; n—n Source pour une liste de produits ; référencée par n Diapo |
| **Offre** | devise, prix, promo, réduction | n—1 Source |
| **Badge** (accroche) | rôle (promotion, condition, légal), aspect (badge, bandeau), position, forme, texte | n—1 Source ; affiché par n Diapo |
| **Image** | fichier source, largeur, hauteur, cerne, vignette, proxies, état du transfert | n—1 Source ; 1—n Preview |
| **Preview** (placement) | position, rotation, échelle, pivot (miroir) | n—1 Image ; n—1 Zone |
| **Telco** | état demandé (play, pause, goto vers une diapo, play_all, pause_all), variables réactives (compteur) | n—1 Séquence |
| **Skin, Template** | feuilles CSS, gabarits HTML et JS ; privés ou du catalogue public | n—1 Utilisateur ou catalogue ; référencés par Projection, Séquence et Modèle |

Les relations forment deux chaînes qui se rejoignent sur la diapo :

```mermaid
erDiagram
    UTILISATEUR ||--o{ ECRAN : possede
    UTILISATEUR ||--o{ SOURCE : possede
    UTILISATEUR ||--o{ SKIN_TEMPLATE : possede
    ECRAN ||--o{ ZONE : decoupe
    ECRAN ||--o{ PROJECTION : diffuse
    PROJECTION }o--|| SKIN_TEMPLATE : habille
    PROJECTION }o--o{ SEQUENCE : enchaine
    ZONE ||--o{ SEQUENCE : projette
    SEQUENCE }o--|| SKIN_TEMPLATE : habille
    SEQUENCE ||--o{ DIAPO : contient
    SEQUENCE ||--o| TELCO : pilotee_par
    DIAPO }o--|| SOURCE : montre
    DIAPO }o--|| MODELE : suit
    DIAPO }o--o{ BADGE : affiche
    MODELE }o--o| SKIN_TEMPLATE : gabarit
    MODELE ||--o{ ZONE : "decoupe (composite)"
    SOURCE ||--o{ OFFRE : propose
    SOURCE ||--o{ IMAGE : illustre
    SOURCE ||--o{ BADGE : accroche
    SOURCE }o--o{ SEQUENCE : "liste de sequences"
    SOURCE }o--o{ SOURCE : "liste de produits"
    IMAGE ||--o{ PREVIEW : placee_par
    PREVIEW }o--|| ZONE : dans
```

- La **diffusion** descend de l'écran vers la diapo : Écran → Projection →
  Séquence → Diapo.
- Le **contenu** remonte de la source vers la diapo : Source → Offre, Image,
  Badge.
- La **Diapo** est l'association entre une séquence et une source : elle
  porte la position, la durée et la visibilité, et choisit le modèle.
- Le **composite** referme la boucle : un modèle composite découpe la diapo
  en zones, et chaque zone projette une séquence, qui contient des diapos.

### Points forts à garder

- La **séparation en trois couches** : contenu, réglages de présentation,
  rendu compilé. Le rendu n'est jamais la source.
- La **référence plutôt que la copie** : une source sert à plusieurs diapos,
  une séquence à plusieurs projections.
- L'**ordre et la visibilité portés par l'association**, pas par le
  contenu : la diapo relie une séquence et une source, avec ses
  propres attributs.
- Les **accroches typées par leur rôle** (action, condition, légal) plutôt que
  par leur forme.
- Le **cerne** : la zone utile de l'image est décrite une fois, indépendamment
  de l'écran.
- Les **profils** : un modèle liste ses champs, et un seul éditeur se configure
  selon le profil.
- Les **zones nommées par leur lieu physique** (« vitrine gauche »).

### Faiblesses

**1. Des données dupliquées.** Séquence et Projection stockent une vignette
tirée de leur première diapo, pour afficher les listes sans jointure. Deux
sources pour la même donnée : un risque de désynchronisation. Ces valeurs se
dérivent par jointure.

**2. Une zone à deux parents.** Une zone appartient soit à un écran, soit à
une diapo composite. Ce parent alternatif ne s'exprime pas par une seule
relation contrôlée : il faut deux relations exclusives, ou deux entités. Le
placement d'image, lui, est rattaché au couple image-zone et non à la diapo :
deux diapos qui montrent la même image dans la même zone ne peuvent pas la
cadrer différemment.

**3. Des listes rangées dans les entités.** Offres, images, badges, previews
et proxies sont des listes imbriquées dans leur entité parente. Ce sont des
entités filles, avec leur propre identité et leurs contraintes.

**4. Des frontières floues entre auteur, compilé et exécution.**
- Projection mélange l'ordre, donnée auteur, et `onAir`, état d'exécution ; il
  faut y ajouter `pointeur`, `nextID` et `abortNext`, propres au lecteur.
- « Instance » désigne à la fois le rendu compilé pour l'écran et des
  réglages enregistrés.
- `pristine`, un état d'interface, est enregistré dans les réglages d'image.

**5. Un vocabulaire instable.** Diapo, vue et instance désignent tour à tour
la même chose ; séquence, diffusion et projection se recouvrent. Ces
hésitations signalent des concepts qui n'étaient pas encore séparés.

**6. Un placement d'image lié aux zones.** Un réglage par zone, puis par type
de zone (cinq ratios interpolés), en pixels. Le nombre de réglages croît avec
les zones. Le sujet généré et le cadrage de la section 2 suppriment ce problème.

**7. Un média qui mélange trois natures.** Image contient l'état du transfert
(en cours, progression, jeton), une donnée métier (le cerne) et des dérivés
(proxies, vignette). Les dérivés y sont enregistrés comme s'ils étaient la
source.

**8. Un contenu polyvalent, mais fermé.**
- Ses champs sont fixes et pensés pour le produit. Les listes, menus, horaires
  et documents n'y entrent pas : il faudra d'autres types de contenu.
- Le modèle déduit des champs remplis est fragile : un caractère de plus peut
  faire basculer un message vers « message long ». Il faut une marge entre les
  seuils, ou un modèle verrouillable par l'auteur.

**9. Des durées qui se recouvrent.** Durée sur la diapo, tempo sur la séquence
(une durée relative) : aucun ordre de priorité n'est écrit. La durée inconnue (vidéo, composite) n'est pas représentée.

**10. Une composition récursive sans contrainte.** Une diapo composite a des zones
qui projettent des séquences, qui contiennent des diapos. La règle « une séquence qui contient
un composite ne peut pas entrer dans un composite » est vérifiée en deux
endroits de l'interface. Le modèle ne l'interdit pas : les cycles restent
possibles. Le graphe des références doit être contrôlé à l'enregistrement.

**11. Copie ou référence : jamais tranché.** Les clones (`aliasFor`), les diapos
recopiées et l'option « détacher » sont décrits ; leurs règles de mise à jour
ne sont pas fixées.

**12. Des états éparpillés.** `visible`, « vide/effacé », archivé (« le
frigo »), supprimé, `pristine` : autant de booléens sans cycle de vie commun.

**13. Un ordre sans contrainte.** L'ordre est un entier sur la diapo, ce qui
est juste, mais aucune unicité n'est déclarée : deux diapos peuvent
avoir la même position.

**14. Ni révisions ni versions.** Les modifications s'appliquent directement,
sans historique. Les skins et profils n'ont pas de version : le rendu compilé
dépend pourtant de ces ressources.

**15. Des ressources chargées à la demande sans contrat.** Templates HTML, CSS
et JS par client, chargés dynamiquement : ni validation, ni isolation, ni
version.

**16. Le temps à peine esquissé.** Le planning n'a ni fuseau horaire, ni
récurrence, ni règle de démarrage tardif. L'étude DGS traite ces points.

### Ce que l'analyse change pour le modèle proposé

Chaque faiblesse a sa correction dans le modèle de la section 4 :

| Faiblesse | Correction |
| --- | --- |
| 1. Données dupliquées | Aucune donnée recopiée : vignettes et titres se dérivent par jointure |
| 2. Zone à deux parents ; placement lié au couple image-zone | Une zone n'a qu'un parent, son layout ; l'imbrication passe par les affectations. Sujet généré (dérivé du média), cadrage (et recadrage éventuel) sur la diapo, placement calculé au rendu |
| 3. Listes rangées dans les entités | Entités filles : Offre, Accroche, Dérivé, Passage, Zone |
| 4. Frontières floues | Document auteur, rendu compilé et état d'écran séparés (« Hors du document auteur ») ; aucun état d'interface enregistré |
| 5. Vocabulaire instable | Un terme par concept : Contenu, Diapo, Passage, Séquence, Programme, Écran |
| 6. Placement d'image par zone | Sujet généré par segmentation et cadrage sur la diapo, valables pour tous les ratios ; placement calculé au rendu |
| 7. Média aux trois natures | Média (l'original seul) et Dérivé (recalculable : diffusion, vignette, masque du sujet, découpe) ; l'état du transfert reste hors du modèle |
| 8. Contenu fermé ; modèle déduit fragile | Offres multiples ; marge sur les seuils et modèle imposable ; autres types de contenu en point à trancher |
| 9. Durées qui se recouvrent | Reprise des solutions retenues par Elcé TV ; en attendant, une règle de priorité des durées et une durée inconnue représentée |
| 10. Récursion sans contrainte | Affectations contrôlées sans cycle à l'enregistrement |
| 11. Copie ou référence | Instances, overrides déclarés, détachement explicite et variantes de présentation (« Instances, overrides et variantes ») |
| 12. États éparpillés | Un seul état de cycle de vie par entité ; visibilité du passage à part |
| 13. Ordre sans contrainte | Position unique dans son parent (passage, offre) |
| 14. Ni révisions ni versions | Révisions du document, version des skins, catalogues versionnés avec l'application |
| 15. Ressources sans contrat | Une skin est une donnée de thème validée, jamais du code chargé par client |
| 16. Temps à peine esquissé | Calendrier avec fuseau, créneaux récurrents, exceptions et démarrage tardif |

## 4. Modèle de données proposé

C'est la différence de fond avec Elcé. Diyapo ne compose pas des pages à
partir de blocs typés : il range des **contenus courts et polyvalents**, les
présente en **diapos** dont le modèle se déduit des champs remplis, et les
enchaîne en **séquences** diffusées sur des **écrans**.

Le modèle est décrit en entités, attributs et relations, sans tables ni types
de colonnes. Chaque entité a un identifiant propre et appartient à un compte.

### Contenu

| Entité | Attributs | Relations et contraintes |
| --- | --- | --- |
| **Contenu** | titre, description, mots-clés, état (actif, archivé) | 0..1 Média principal ; 1—n Offre |
| **Offre** | libellé (« 33 cl », « le pack de 6 »), prix, prix promo, devise, position | n—1 Contenu ; position unique dans le contenu |
| **Média** | fichier original, dimensions, format | 1—n Dérivé |
| **Dérivé** | nature (diffusion, vignette, masque du sujet, découpe), largeur, fichier ; pour le masque : boîte englobante du sujet | n—1 Média ; recalculable, jamais source |

### Présentation

| Entité | Attributs | Relations et contraintes |
| --- | --- | --- |
| **Diapo** | nom de variante, modèle (déduit ou imposé), position du bloc message, lien titre-message, cadrage (`cover`, `contain`, recadrage facultatif en % de l'image), intentions (allure, énergie), état | n—1 Contenu ; 1—n Accroche ; une variante de présentation de son contenu |
| **Accroche** | rôle (action, condition, légal), aspect (badge, bandeau), texte | n—1 Diapo ; au plus une accroche par rôle et par diapo |
| **Skin** | nom, version, valeurs de thème (couleurs, typographies, presets d'apparence), intentions par défaut | référencée par les séquences ; données validées, jamais de code |

### Diffusion

| Entité | Attributs | Relations et contraintes |
| --- | --- | --- |
| **Séquence** | nom, mode (continue, rewind, step), répétition, intentions | 1—n Passage ; n—1 Skin |
| **Passage** | position, visible ; overrides facultatifs : durée imposée, intentions (allure, énergie) | n—1 Séquence, n—1 Diapo ; position unique dans la séquence ; instance de la diapo |
| **Layout** | nom | 1—n Zone ; une zone principale |
| **Zone** | nom, x, y, largeur, hauteur (en %) | n—1 Layout ; nom unique dans le layout |
| **Programme** | nom, durée propre (facultative), règles d'enchaînement | n—1 Layout ; 1—n Affectation |
| **Affectation** | règle (auto, sync, délai, alternance, tirage) | n—1 Programme, n—1 Zone ; cible : une Séquence ou un Programme ; une seule affectation par zone ; aucun cycle de programmes |
| **Calendrier** | nom, fuseau, période de validité | 1—n Créneau ; 0..1 Programme d'interlude |
| **Créneau** | début, fin ou durée, récurrence, démarrage tardif (reprendre au temps écoulé ou depuis le début) | n—1 Calendrier, n—1 Programme ; 0—n Exception (occurrence neutralisée ou remplacée) |
| **Écran** | nom, emplacement (« vitrine gauche »), orientation | n—1 Calendrier ; identité technique du diffuseur |

### Instances, overrides et variantes

Le modèle suit les pratiques établies pour la référence et la copie
(composants Figma, prefabs Unity, composition USD), recensées dans la
[note des stories réutilisables de l'Editor](../../packages/editor/plan/notes/finalisation/scenes-et-stories-reutilisables.md#pratiques-établies).
Deux niveaux de maître s'emboîtent : le **contenu** porte les données, la
**diapo** porte une présentation de ce contenu, le **passage** place une
diapo dans une séquence.

| Pratique | Dans le modèle |
| --- | --- |
| 1. Référence par défaut, un seul maître | Un passage référence une diapo, une diapo référence un contenu. Corriger un prix dans le contenu le corrige dans toutes ses diapos et tous leurs passages |
| 2. Deux gestes distincts | **Placer** une diapo dans une séquence crée un passage (instance). **Dupliquer** crée une nouvelle entité : dupliquer une diapo donne une nouvelle variante du même contenu ; dupliquer un contenu donne un contenu indépendant |
| 3. Overrides locaux limités | Chaque niveau ne remplace que ce qui est déclaré remplaçable. Le passage remplace la durée et les intentions de la diapo. Un override vide hérite. La diapo n'est pas une instance du média : son cadrage est sa propre présentation, pas un override du sujet. La visibilité appartient au passage lui-même |
| 4. Rupture explicite, à sens unique | **Détacher** un passage crée une variante de la diapo qui reprend ses overrides, puis fait pointer le passage vers elle. Aucun lien n'est conservé avec la diapo d'origine |
| 5. Variantes plutôt que copies | Les diapos d'un même contenu sont ses variantes de présentation (« vitrine », « portrait », « promo de printemps »). Elles partagent les données et divergent par la présentation seule |

**Priorité.** Pour une valeur donnée, la plus précise l'emporte : passage,
puis diapo, puis séquence, skin et compte (la cascade des intentions,
section 6). Les données du contenu ne sont jamais remplacées par une diapo ou
un passage : une donnée différente fait un autre contenu.

**Partage visible.** L'éditeur affiche, pour un contenu, ses variantes, et
pour une diapo, le nombre de passages qui la montrent ; il avertit avant une
modification qui se propagera. Supprimer un maître référencé suit la règle
de suppression ci-dessous.

### Hors du document auteur

| Donnée | Nature |
| --- | --- |
| Révision | Numéro et date de chaque état confirmé du document |
| Rendu compilé | SceneDoc produit depuis une révision ; recalculable |
| État d'un écran | Diapo affichée, lecture ou pause, révision chargée ; non persisté comme donnée auteur |

### Règles

Le modèle d'affichage se déduit des champs remplis (règles Diyapo) :

| Champs remplis | Modèle |
| --- | --- |
| image | visuel |
| image + description | portfolio |
| titre (+ image ou couleur) | titrage |
| titre + description | message |
| titre + description + image | affiche |
| titre + offre avec prix (+ le reste) | produit |

- Changer de modèle en cours d'édition conserve les données. Le modèle déduit
  peut être imposé par l'auteur. Un modèle déduit ne bascule qu'au-delà d'une
  marge sur ses seuils (longueur de texte) : un caractère de plus ne change
  pas la diapo.
- **Durées.** Elcé TV traite aussi cette question ; les solutions qu'il
  retiendra seront reprises. En attendant, la règle proposée : la durée imposée d'un
  passage l'emporte, sinon la durée d'exposition calculée par le résolveur
  (section 6) ; une durée inconnue d'avance (vidéo, programme imbriqué) se
  termine sur le signal de fin du contenu.
- **Référence ou copie.** Voir la sous-section « Instances, overrides et
  variantes » de cette section : référence par défaut, overrides déclarés, détachement explicite,
  variantes de présentation d'un même contenu. Il n'existe pas de clone lié.
- **Cycle de vie.** Chaque entité porte un seul état (actif, archivé) ;
  supprimer est une suppression réelle. La visibilité d'un passage est un
  choix de diffusion, distinct de ce cycle de vie.
- **Composition.** Une zone n'a qu'un parent, son layout. L'imbrication passe
  par les affectations (une zone joue une séquence ou un programme), contrôlées
  sans cycle à l'enregistrement.
- **Versions.** Le document a des révisions ; une skin a une version ; le
  catalogue des modèles et celui du résolveur sont de la configuration,
  versionnée avec l'application.
- Supprimer une diapo référencée par des passages, ou un programme placé dans
  un calendrier, se décide dans un seul geste : refus, ou retrait des
  références dans la même transaction.
- Les intentions (section 6) se résolvent du plus général au plus précis :
  compte, skin, séquence, diapo, puis valeur saisie (une durée de passage).

### Points à trancher

- Un seul type de contenu ou plusieurs (listes, menus, horaires).
- La frontière entre séquence et programme quand un programme n'a qu'une zone.
- La place des widgets (horloge, calendrier externe).
- Un niveau « projet » entre le compte et ses entités, si un compte gère
  plusieurs lieux.

## 5. Principe d'architecture

### Le système actuel

Diyapo reprend le système déjà en place dans ce dépôt : **une ou plusieurs
apps métier construisent un rendu SceneDoc, exécuté par un player embarqué
avec CodPlay.** Dans Diyapo, ces apps sont l'éditeur desktop et l'éditeur
mobile. Le player est embarqué dans leur preview, et dans une app TV.

```text
                      ┌────────────────── Serveur ──────────────────┐
                      │ Comptes, document auteur et révisions        │
                      │ Médias : originaux et dérivés                │
                      │ Calendrier → description servie par écran    │
                      │ Écrans, annonce des révisions                │
                      └──────┬─────────────────┬────────────┬────────┘
                             │                 │            │ données
   ┌─────────────────────────┴──┐   ┌──────────┴─────────┐  │
   │ App métier desktop          │   │ App métier mobile  │  │
   │ document → build SceneDoc   │   │ retouche,          │  │
   │ preview : player CodPlay    │   │ télécommande       │  │
   └─────────────────────────────┘   └──────────┬─────────┘  │
                                                │ commandes  │
                                                │ ↔ état     │
                                   ┌────────────┴────────────┴───────┐
                                   │ App TV (native, Flutter probable)│
                                   │ kiosque, données, télécommande   │
                                   │ ┌──────────────────────────────┐ │
                                   │ │ Webview : player CodPlay     │ │
                                   │ └──────────────────────────────┘ │
                                   └──────────────────────────────────┘
```

### L'app TV

La diffusion prendra sans doute la forme d'une **app TV native**, probablement
écrite avec Flutter. Elle se compose de deux couches :

| Couche | Rôle |
| --- | --- |
| **Hôte natif** | Passer et rester en mode kiosque (démarrage automatique, plein écran, pas de sortie accidentelle) ; récupérer et mettre à jour les données reçues du serveur ; les garder en local pour diffuser hors ligne ; recevoir la télécommande de l'app mobile et lui renvoyer l'état |
| **Webview** | Lire le rendu CodPlay : le même player que la preview des apps métier |

L'hôte natif ne connaît ni les scènes ni les animations. Le player ne connaît
ni le réseau, ni le stockage, ni la télécommande. Les deux échangent par un
**pont** entre le natif et la page (canal de messages JavaScript de la
webview) :

| Sens | Messages |
| --- | --- |
| Hôte → player | Révision du document à construire, commandes de transport, données live, échéances |
| Player → hôte | Prêt, révision chargée, diapo affichée, lecture ou pause, erreurs |

Ce découpage donne à chaque flux de la section suivante un seul point
d'entrée dans le player : le pont.

Le projet appelle CodPlay comme une librairie : scènes, animations, presets
`replace`, courbes ACE, médias et télécommande `telco`. Elcé y ajoute Sighty
pour l'enchaînement de plusieurs scènes ; Diyapo pourrait faire de même.
Diyapo n'importe ni les builders ni les BDC d'Elcé. Si une ressource d'Elcé
devait servir aux deux projets (formule de taille de texte, catalogue
d'apparence), il faudrait l'extraire dans une librairie partagée. Cette
extraction modifierait Elcé : elle relève d'une décision à part.

### Principes repris du dépôt

1. **Un document, un propriétaire.** L'app desktop et l'app mobile sont deux
   surfaces sur le même document, avec les mêmes façades et le même historique.
   Le mobile est un sous-ensemble choisi : ajouter, retirer ou réordonner un
   passage, corriger un texte, remplacer une photo, et piloter.
2. **Une construction déterministe.** Une révision du document produit toujours
   le même SceneDoc. La preview et la TV exécutent la même production.
3. **Trois états distincts** : le document auteur, le rendu compilé, et l'état
   d'exécution de chaque écran.
4. **Commande et édition ne se confondent pas.** Ajouter ou détruire un
   passage est une édition : persistée, annulable, diffusée à la révision
   suivante. Play, pause, stop et goto sont des commandes d'exécution : non
   persistées, hors historique. Masquer ou afficher un passage est entre les
   deux : la visibilité est un champ du passage, mais elle s'applique sur-le-champ,
   sans reconstruction, et sans toucher au contenu (voir le contrôle
   d'urgence).
5. **Le player n'écrit jamais le document.**
6. **Quatre temporalités séparées** : l'heure civile du calendrier, le temps
   écoulé du programme, le temps logique de la scène et le temps des médias.
7. **Machines d'état explicites et classes métier** : l'interface affiche et
   transmet ses intentions par des façades.

### Point commun : la circulation des informations vers le player

C'est le sujet commun à Elcé TV et à Diyapo. Quatre flux arrivent au player ;
ils n'ont ni la même source, ni le même effet, et ne doivent pas emprunter le
même chemin.

| Flux | Origine | Persisté | Effet sur le player | Appui existant |
| --- | --- | --- | --- | --- |
| **Révision du contenu** | Commit d'une édition, confirmé par le serveur | Oui (document) | Reconstruire les scènes touchées | Preview Elcé synchronisée ; rebuild de l'Editor |
| **Commande de transport** | Télécommande : play, pause, goto, suivant | Non | Agir sur la lecture, sans reconstruire | `telco` CodPlay |
| **Donnée live** | Compteur, score, horloge, source externe | Selon le cas | Mettre à jour un élément affiché, sans reconstruire | Événements émis dans le player ; [étude live sans reconstruction](../live-without-reconstruction/2026-09-23-construction-live-non-reconstructible.md) |
| **Échéance du calendrier** | Description de diffusion servie par le serveur | Non (dérivée) | Changer de programme à l'heure prévue | Étude DGS |

Dans l'autre sens, le player renvoie son **état** : révision chargée, diapo
affichée, lecture ou pause. La télécommande l'affiche ; l'éditeur peut
surligner le passage diffusé, comme le prévoyait Diyapo.

**Révision du contenu.** Le circuit existe déjà sur une même machine. La
[preview Elcé](../../packages/elce/specs/player-preview-spec.md#synchronisation-automatique--vérification-du-30-octobre-2026)
suit chaque commit : elle reconstruit la page éditée et laisse intacte une
page non touchée. Sa vidéo continue alors sans interruption. L'Editor
reconstruit son instance seulement quand une scène différente a été commitée.
Pour la TV, il manque trois choses :

- **Le transport.** Le serveur annonce la nouvelle révision à l'app TV (canal
  ouvert en continu), au lieu d'attendre un rechargement. L'hôte natif la
  télécharge avec ses médias, la garde en local, puis la transmet au player
  par le pont.
- **Le lieu de construction.** Dans la webview pour le POC : voir
  [Rendu sur l'app TV](#rendu-sur-lapp-tv--recommandation-pour-le-poc-android-tv).
- **Le moment d'application.** Une diapo non affichée est remplacée tout de
  suite. Pour la diapo à l'écran, il faut choisir : la reconstruire
  immédiatement, ou attendre sa fin. Diyapo retirait la diapo modifiée de la
  rotation tant qu'elle n'était pas prête, puis la réinsérait.

**Commande de transport.** Dans le player, elle passe par `telco`, comme dans
la preview Elcé. L'app mobile l'envoie à l'hôte natif de l'app TV, directement
sur le réseau local ou par le serveur ; l'hôte la relaie au player par le pont.
Une app native peut ouvrir un canal local, ce qu'une simple page web ne peut
pas faire.

**Donnée live.** Un compteur qui change ne doit pas déclencher une révision ni
une reconstruction. C'est un événement émis dans le player. Reste à choisir si
cet événement entre dans le journal de lecture (rejouable par Seek) ou non :
c'est exactement la question de l'étude « live sans reconstruction ».

**Règles communes aux quatre flux :**

- Chaque message porte l'identité de ce qu'il vise (révision, écran,
  occurrence). Une réponse tardive d'une révision ou d'une exécution remplacée
  est ignorée.
- Hors ligne, l'hôte natif garde la dernière révision confirmée et les médias
  de la prochaine période ; le player continue de diffuser.
- Une intention envoyée n'est pas un résultat : l'état renvoyé par le player
  fait foi.

### Rendu sur l'app TV : recommandation pour le POC Android TV

Le POC part d'Android TV ; la diffusion multiplateforme est lointaine. Deux
voies sont possibles : envoyer à l'app TV la scène déjà compilée, ou lui
envoyer les données et compiler sur place.

| Envoi | Verdict | Raison |
| --- | --- | --- |
| **Données (révision du document), compilées dans la webview** | **Retenue pour le POC** | Un seul chemin de construction, celui de la preview ; révisions légères ; RI et graine exécutés sur place |
| **Scène compilée au serveur (paquet scène)** | Cible de production ou d'appareils trop lents | Frontière vérifiée, TV plus légère ; mises à jour plus lourdes, build au serveur à chaque révision |

**Voie retenue.** Le serveur envoie la révision du document à diffuser ;
l'hôte natif la garde en local avec ses médias et la transmet par le pont. La
webview exécute le builder Diyapo, le RI, `CodPlay.build`, puis le player.
C'est le circuit de la [preview réseau d'Elcé](../../packages/elce/specs/player-preview-spec.md),
qui relit le document confirmé sur le serveur et construit dans le player
avec un builder sans DOM.

- La TV rend exactement ce que montre la preview de l'éditeur.
- Une révision ne pèse que ses données ; seules les scènes touchées sont
  reconstruites, comme dans l'auto-sync de la preview.
- Le RI et sa graine tournent sur la TV : faire varier l'animation d'un
  passage à l'autre ne demande ni build serveur ni nouvel envoi.
- Le serveur stocke et distribue ; il n'a pas d'étape de build.
- Le bundle de la webview est servi par le serveur, à la même version que les
  données, puis mis en cache par l'hôte. Builder et données ne peuvent pas se
  désaccorder.

**Porte de sortie.** Le builder reste une fonction pure, document → SceneDoc.
Si l'appareil cible est trop lent, ou pour le multiplateforme, le même builder
tourne au serveur et produit un paquet scène (`codplay.scene-package.v1`),
chargé par `CodPlay.load(scenePath, { root })`. C'est déjà la forme de
l'[export Sighty d'Elcé](../../packages/elce/specs/sighty-export-spec.md). Le
passage d'une voie à l'autre ne réécrit ni le builder ni le player.

**Première mesure du POC.** Durée de construction d'une séquence type sur
l'appareil d'entrée de gamme visé, et fluidité de la lecture pendant cette
construction.

#### Appareils lents : reconstruire, puis permuter

Une révision ne remplace jamais une scène en cours de lecture par une scène
inachevée. La nouvelle version est construite en arrière-plan pendant que
l'existante continue de jouer ; elle ne prend sa place qu'une fois prête,
médias compris. Si la construction échoue, l'existante reste à l'écran et
l'erreur remonte à l'hôte. Une révision plus récente remplace une
construction en attente : seule la dernière est permutée.

C'est la règle de Diyapo (retirer la diapo modifiée tant qu'elle n'est pas
prête) appliquée à la construction. Elle rend la lenteur de l'appareil
invisible au public : seule la mise à jour arrive plus tard.

#### Contrôle d'urgence : l'usage visé

Ce qui suit exprime des priorités d'usage, pas une fonctionnalité cadrée ;
c'est à l'app de les traduire en système. Deux parties portent cette vision de
l'usage : la télécommande (`telco`) pour le contrôle de la diffusion, et le
[résolveur d'intentions](#6-résolveur-dintentions) pour le ressenti de
l'animation.

Un afficheur public doit pouvoir être corrigé sur-le-champ, dans un contexte
agité, depuis la télécommande. Le contrôle d'urgence couvre :

- les commandes classiques de lecture : play, pause, stop, aller à une vue ;
- la possibilité de désigner une vue de la séquence comme visible ou masquée,
  instantanément, indépendamment de la décision de la détruire.

**Exemple.** Une vue montre un produit qui n'est plus disponible. On doit la
masquer immédiatement et facilement. La décision de la supprimer vient plus
tard, et c'est une autre réflexion : réassort attendu ou rupture définitive.

Priorités qui en découlent :

- **Immédiat et facile.** Ces actions passent avant tout le reste ; une
  construction en cours ne doit jamais les retarder.
- **Masquer n'est pas détruire.** Masquer laisse la vue intacte et
  réaffichable d'un geste ; détruire est une décision distincte, prise plus
  tard.

Pistes de réalisation, à titre de proposition :

| Action | Effet proposé | Exécutée par |
| --- | --- | --- |
| Play, pause, stop | Lancer, figer ou arrêter la diffusion | Player, `telco` |
| Aller à une vue, suivant | Changer la vue affichée | Player, `telco` |
| Masquer / afficher une vue | Le passage n'est plus montré, ou l'est de nouveau ; la diapo et son contenu restent intacts | Sighty, `runtime.mutate()`, dans le rendu déjà construit |

- **Masquer, sans reconstruire.** La visibilité serait le champ `visible` du
  passage (section 4). Sighty fournit déjà le masquage et l'affichage d'une
  vue par `runtime.mutate()` (section 2), sans reconstruire les scènes ni
  passer par le circuit des révisions. Détruire, à l'inverse, est une édition
  du document : reconstruire, puis permuter.
- **Une construction ne bloque pas les commandes.** Pour qu'une commande
  passe avant un build en cours, le build ne doit pas occuper le fil de la
  webview : le découper scène par scène, ou le déplacer dans un worker si le
  builder et ses fonctions le permettent (le build ne crée pas de DOM). À
  vérifier au POC.
- **L'état renvoyé fait foi.** La télécommande affiche l'état confirmé par le
  player, pas l'intention envoyée.
- **Questions pour plus tard :**
  - le canal : `telco` ne porte pas de commande de visibilité ; le masquage
    d'une vue passerait par `runtime.mutate()` de Sighty, si la séquence est
    jouée par Sighty ;
  - la portée : un écran, ou tous les écrans qui diffusent la séquence ;
  - l'effet sur la rotation : la vue masquée serait sautée, sans temps mort.

Ce contrôle relève du projet Diyapo. Les parties jugées pertinentes pourront
être reprises par Elcé TV.

### Répartition des responsabilités

| Composant | Possède | Ne possède pas |
| --- | --- | --- |
| Serveur | Comptes, document et révisions, médias et dérivés, calcul de diffusion par écran, annonce des révisions, relais éventuel des commandes | Le rendu |
| App desktop | Édition complète, construction du SceneDoc, preview | L'état d'un écran |
| App mobile | Retouches et télécommande, sur le même document | Une copie divergente du document |
| Résolveur d'intentions | Paramètres d'animation concrets (section 6) | Le document |
| App TV — hôte natif | Kiosque, téléchargement et stockage local des révisions et médias, réception des commandes, relais de l'état | Les scènes, les animations |
| App TV — player en webview (CodPlay) | Exécution, préchargement, `telco`, retour d'état par le pont | Le réseau, le stockage, les décisions éditoriales |

### Points ouverts

- Durée de construction sur l'appareil cible, et moyen de ne pas bloquer la
  webview pendant un build (découpage par scène ou worker).
- Contrat du pont entre l'hôte natif et le player.
- Plateformes TV au-delà du POC Android TV. À vérifier : Flutter cible surtout
  Android TV et Google TV ; tvOS n'offre pas de webview ; Tizen (Samsung) et webOS (LG) ont
  leurs propres environnements d'app.
- Capacités de la webview sur les TV visées : version du moteur, fluidité des
  animations, codecs vidéo.
- Moyens du mode kiosque selon la plateforme.
- Moment d'application d'une révision sur la diapo à l'écran.
- Canal des commandes : par le serveur ou en direct sur le réseau local.
- Journal ou non pour les données live.
- Moment de la séparation en repo, et forme de consommation des librairies
  (paquets publiés ou dépendances locales).

## 6. Résolveur d'intentions

Formes courtes : « résolveur » ou « RI ».

Le résolveur reçoit des **intentions** de l'auteur (« posé », « dynamique ») et
produit des **paramètres de construction** concrets. Il porte la même démarche
que le contrôle d'urgence : l'utilisateur exprime ses priorités et le ressenti
qu'il attend, et l'app les transforme en système. Il est à étudier
maintenant, pour servir à Elcé TV puis à Diyapo.

### Un module commun, indépendant des deux modèles de données

Elcé TV et Diyapo n'ont pas la même structure de données. Pour servir aux deux,
le résolveur ne lit ni le document Elcé ni le document Diyapo. Chaque projet
lui fournit une description minimale de ce qu'il faut construire :

| Entrée | Exemple |
| --- | --- |
| Intentions résolues | `{ allure: 'vif', energie: 'vivant' }` |
| Éléments à animer, par rôle | `image`, `titre`, `message`, `prix`, `badge`, `bandeau` |
| Mesures du contenu | Nombre de mots par élément, présence d'un badge |
| Contexte de la zone | Zone principale ou secondaire, distance de lecture |
| Contraintes du programme | Durée imposée ou libre |
| Graine | Pour les tirages pseudo-aléatoires |

Il rend, pour chaque élément, des valeurs concrètes : preset, durée, courbe,
délai, découpage, ainsi que la durée d'exposition calculée. Chaque app métier
place ensuite ces valeurs dans son SceneDoc.

Le résolveur serait une classe métier pure : pas d'état, pas de DOM, une config
pour le catalogue, le même résultat pour les mêmes entrées. Il peut donc vivre
dans Elcé TV d'abord, puis être extrait en librairie quand Diyapo en aura
besoin.

Le même principe pourrait plus tard s'appliquer à d'autres intentions que le
mouvement : la densité, la présence de la typographie, le contraste. Cette
note ne traite que l'animation.

### Le principe

L'auteur choisit un mot ; un catalogue le résout en valeurs ; le résolveur
applique ces valeurs. Elcé fait déjà ainsi pour la densité (Compact, Normal,
Large) et ses presets d'apparence. C'est le modèle à suivre, avec un catalogue
propre au résolveur.

Diyapo avait deux axes : le *tempo* (durée d'affichage) et le *rythme*
(registre d'animation, de Lento à Presto). L'étude garde ces deux axes,
renommés et réduits à trois crans visibles : peu de décisions pour l'auteur.

| Axe | Question pour l'auteur | Crans proposés |
| --- | --- | --- |
| **Allure** | Combien de temps chaque diapo reste-t-elle, et à quelle vitesse change-t-elle ? | Posé · Normal · Vif |
| **Énergie** | Combien de mouvement à l'écran ? | Sobre · Vivant · Dynamique |

Les deux axes sont indépendants. Une galerie d'art peut être *posée et
dynamique* (longues expositions, entrées marquées) ; un snack *vif et sobre*
(rotation rapide de fondus simples).

### Chaîne de résolution

```text
intentions de l'auteur (du plus général au plus précis)
  → profil d'allure + profil d'énergie          (catalogue en config)
  → modulations par le contexte                 (texte, badge, zone, distance)
  → paramètres concrets par élément             (preset, durationMs, ease, délai…)
  → SceneDoc                                    (valeurs ACE déjà calculées)
```

- Les **données auteur** ne contiennent que des mots : `allure: 'pose' |
  'normal' | 'vif'`, `energie: 'sobre' | 'vivant' | 'dynamique'`.
- Le **catalogue** est un fichier de config. Une référence inconnue lève une
  erreur ; aucune valeur n'est substituée en silence.
- La **résolution** a lieu dans le résolveur, appelé par l'app métier pendant
  la construction. Le SceneDoc ne contient que des valeurs concrètes : des noms
  du [catalogue `replace`](../../packages/codplay/specs/replace-presets-v2-spec.md),
  des courbes nommées d'[ACE](../../packages/codplay/specs/ace-calculation-v2-spec.md),
  des durées en millisecondes. Ni `calc()` ni variable CSS dans la scène.
- **Aucune extension de CodPlay** : presets, `ease`, `duration`, `delay` et
  `stagger` existent déjà.
- **Ordre de priorité** : du plus général au plus précis, puis la valeur saisie
  explicitement. Chaque projet résout ce niveau avant d'appeler le résolveur :
  compte, skin, séquence, diapo pour Diyapo ; projet, programme, page pour
  Elcé TV. Une durée saisie l'emporte toujours.

### Profil d'allure — valeurs de départ, à calibrer

| Paramètre | Posé | Normal | Vif |
| --- | --- | --- | --- |
| Exposition de base d'une diapo | 10 s | 7 s | 5 s |
| Durée d'entrée d'un élément | 900 ms | 600 ms | 400 ms |
| Durée de sortie | 600 ms | 400 ms | 250 ms |
| Délai entre éléments en cascade | 250 ms | 150 ms | 80 ms |
| Courbe d'entrée (ACE) | `inOutSine` | `out(2)` | `out(3)` |
| Transition entre diapos | `fade` | `swipe-soft-*` | `swipe-*` |

La sortie est plus courte que l'entrée : une diapo qui part ne doit pas faire
attendre la suivante.

### Profil d'énergie — valeurs de départ, à calibrer

| Paramètre | Sobre | Vivant | Dynamique |
| --- | --- | --- | --- |
| Éléments animés séparément | Le bloc entier | Image, puis bloc texte | Chaque élément : titre, message, prix, badge |
| Familles de presets permises | `fade` | `fade`, `swipe-soft`, `scale` | Ajoute `fly`, `swipe-zoom`, `bounce`, `zoom` (`pop`) |
| Mouvement lent de l'image pendant l'exposition | Aucun | Zoom de 1 à 1,04 | Zoom de 1 à 1,08 et léger décalage |
| Courbes à dépassement | Non | Non | `outBack(1.2)` sur le badge et le prix |
| Découpage du texte (`split`) | Aucun | `line` | `word` |

Diyapo décrivait cinq registres, de « opacité seule » à « chaque élément avec
zoom, translation et rotation ». Les trois crans en reprennent les deux bouts
et le milieu. Une échelle interne de 0 à 1 laisserait passer à cinq crans plus
tard sans changer le modèle.

### Modulations par le contexte

Ces règles viennent de Diyapo. Le résolveur les applique après les profils :

1. **La lisibilité prime sur l'allure.** L'exposition n'est jamais plus courte
   que le temps de lecture :
   `exposition = max(exposition de base, entrée + mots ÷ débit + respiration)`.
   Par exemple, avec un titre de 6 mots, un message de 20 mots et un débit de
   2,5 mots/s, la lecture prend environ 10,4 s : une diapo en allure *Vif*
   reste alors 10,4 s et non 5 s. Le débit sur TV est à mesurer. Quand le texte
   fait dépasser l'allure choisie, l'éditeur le signale (Diyapo prévoyait déjà
   l'alerte « texte long »).
2. **Le badge porte l'accent.** Si un badge est présent, les autres éléments
   descendent d'un cran d'énergie.
3. **La zone secondaire ne concurrence pas la principale.** Un bandeau ou une
   zone secondaire est plafonné à *Sobre*.
4. **Cohérence dans une séquence.** Les diapos d'une séquence tirent leurs
   transitions dans la même famille de presets. En *Dynamique*, le tirage évite
   de répéter la transition précédente. Il suit une graine stable en édition et
   renouvelée en diffusion, selon la règle de hasard du dépôt. Le résolveur ne
   choisit que l'animation ; l'ordre de publication relève des règles du
   programme (section 2, motifs de publication).
5. **Durée imposée par le programme.** Si le programme fixe les durées,
   l'allure ne règle plus que les transitions et les cascades.
6. **Mouvement réduit.** Si l'écran demande moins de mouvement, l'énergie tombe
   à *Sobre* et toutes les transitions deviennent `fade`. Le moyen d'obtenir
   cette information sur une TV reste à vérifier.

### Exemple résolu

Une séquence « Snack » est réglée en *Vif* / *Vivant*. Une diapo porte un titre
(5 mots), un prix, une photo et aucun badge ; son modèle déduit est *produit*.

| Élément | Paramètres produits |
| --- | --- |
| Transition de diapo | `swipe-soft-left`, 400 ms |
| Photo | Entrée `fade` 400 ms, courbe `out(3)` ; zoom de 1 à 1,04 sur toute l'exposition |
| Bloc texte | Entrée `swipe-soft-up` 400 ms, délai de 80 ms après la photo, `split: 'line'` |
| Exposition | `max(5 s, 0,4 s + 5 ÷ 2,5 + 1 s)` = 5 s |
| Sortie | `fade` 250 ms |

### Dans l'éditeur

- Deux réglages à trois crans, présentés comme des onglets soulignés et non
  comme de gros boutons : au niveau le plus général par défaut, puis
  surchargeables sur la séquence et la diapo.
- La preview applique le réglage tout de suite.
- Le temps d'exposition calculé reste visible sur chaque passage : l'auteur
  voit l'effet de la règle de lisibilité sans régler de valeur.

### Questions ouvertes

- Les mots exacts : Posé, Normal, Vif ; Sobre, Vivant, Dynamique.
- Trois crans ou cinq.
- Le débit de lecture sur TV, et son lien avec le réglage de distance de vision.
- Les intentions viennent avec la skin, ou se règlent séparément. Une skin
  pourrait proposer une allure et une énergie par défaut.
- La validation : une même diapo construite avec les neuf combinaisons,
  comparée en preview.

## 7. Segmentation d'image par IA — pour le projet mobile

À étudier avec le projet mobile, plus tard. Diyapo voulait déjà distinguer
l'**image de fond**, qui couvre la diapo, et l'**image libre**, détourée et
placée dans une composition. Le détourage demandait alors un PNG préparé à la
main, ou un masque grossier dessiné par l'utilisateur, dont Diyapo notait
lui-même que le résultat restait confus. La segmentation par IA le rend
accessible depuis une simple photo prise au téléphone.

### Ce qu'elle apporterait

| Besoin | Apport |
| --- | --- |
| Isoler le produit ou la personne d'une photo | Un masque du sujet, puis une découpe avec transparence |
| Composer : sujet détouré sur un décor, une texture ou un dégradé de la skin | Une image libre utilisable par le modèle *produit* |
| Remplacer le cerne dessiné par l'utilisateur | Le masque et sa boîte englobante, générés |
| Montage flou plus propre | Le flou s'applique au décor, et le sujet reste net selon son vrai contour |
| Réserver la place du texte | La boîte du sujet indique où le bloc message ne doit pas aller |

### Pistes techniques à vérifier au moment de l'étude

- **Sur l'appareil** : l'extraction de sujet d'iOS (Vision, masque d'instance
  de premier plan, iOS 17 et suivants) et MediaPipe Image Segmenter (Android
  et web).
- **Dans le navigateur** : des modèles de détourage exécutés par ONNX Runtime
  Web ou Transformers.js, comme RMBG ou BiRefNet.
- **Interactif** : SAM 2, où l'utilisateur touche le sujet pour guider la
  découpe. Ce geste correspond à l'ancien « cerner le sujet » de Diyapo.
- **À contrôler** : la licence de chaque modèle (certains interdisent l'usage
  commercial), le poids téléchargé, la vitesse sur un téléphone moyen, et la
  qualité des bords (cheveux, verre, reflets).

### Place dans le modèle de données

Le masque du sujet et la découpe sont des **dérivés** du média (entité Dérivé,
natures « masque » et « découpe ») : ils se recalculent depuis l'original et
ne deviennent jamais la source. Aucune donnée auteur n'est ajoutée au média :
le cerne que Diyapo faisait dessiner devient une donnée générée.
