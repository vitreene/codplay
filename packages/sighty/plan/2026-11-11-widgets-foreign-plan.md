# Widgets autonomes — présentation foreign et échanges Sighty

**Statut : En cours.** Pour le Sommaire de Learning, le plugin remplace le
contenu de la scène menu actuelle, à la même place visuelle (la région aside du
layout). Il est accueilli par un composant externe CodPlay que Sighty dérive de la
définition de plugin fournie par Elcé (provider), et porté par une scène minimale
que produit l'aide de création de Sighty ; aucune intervention dans
`packages/codplay`. Le circuit des sections 1.1 et 1.2 est retenu. D5 est acceptée
avec l'exécution du plan. L'étape A1 le qualifie avant toute autre étape du lot A ;
le rendu pur B1 peut commencer sans l'attendre. Le
détail figure dans « Plan d'exécution » (sa section 6 pour les décisions, sa
section 7 pour les étapes, précédées des points d'ancrage vérifiés).

## Objectif

Normaliser l'accueil de widgets JavaScript autonomes, dont le fonctionnement
interne n'appartient pas au récit CodPlay. Un même widget doit pouvoir être
présenté comme une illustration et, selon sa configuration, servir de menu
en émettant des événements vers Sighty. Le Sommaire global de l'aside et le
Calendrier sont les premiers consommateurs de ce raccord commun.

Le plan prolonge la [décision sur les composants standard](../../../prospective/sighty-widgets/2026-10-07-composants-standard-scenario.md).
Les recherches propres au renderer Calendrier restent dans
l'[étude existante](../../../prospective/sighty-tv/2026-10-20-sequence-scheduler-study.md#rendre-le-bdc-calendrier-dans-codplay--étude-du-composant).
Le calendrier métier et les programmes restent dans leur
[plan Sighty-TV](../../elce/mods/plan/2026-11-11-digital-signage-calendar-program-plan.md).

## Dépendances et place dans l'ordre commun

L'[ordre commun des cinq chantiers](../../elce/mods/plan/2026-11-11-digital-signage-calendar-program-plan.md#liens-entre-chantiers-et-ordre-de-réalisation)
coordonne ce plan avec le moteur, le BDC, le mod Sighty-TV et le sélecteur.

- Le raccord foreign et la migration du Sommaire global utilisent les
  données du parcours existant. Ils n'attendent ni le moteur calendaire,
  ni les programmes, ni l'ajout du mod Sighty-TV au sélecteur.
- Le Calendrier illustratif reçoit la projection du moteur commun et le
  raccord BDC. Son rendu complet attend donc ces données et le raccord
  widgets qualifié avec le Sommaire. Ses maquettes et tests de renderer
  peuvent être préparés plus tôt avec leurs propres fixtures.
- Le BDC est une ressource partagée ; Learning est son premier consommateur
  à intégrer. Sa livraison dans Learning n'attend pas le scheduler ou les
  programmes, qui restent propres à `digital-signage`.
- Le Calendrier-menu reprend le renderer illustratif qualifié et les
  échanges Sighty déjà exercés par le Sommaire. Il peut viser une scène
  existante ; aucun programme Sighty-TV factice n'est nécessaire.

Les lots ci-dessous s'insèrent dans cet ordre ; ils ne forment pas une
chaîne qui attendrait la fin de tout le projet digital-signage.

## Deux usages du même principe

| Usage | Présentation et comportement |
| --- | --- |
| Illustration | Le widget affiche ses données dans un hôte. Par exemple, un planning hebdomadaire dans une page. Il peut recevoir une mise à jour de données sans devenir un élément de la chronologie. Aucune navigation n'est attachée à ses items. |
| Menu | Le widget affiche ses données et émet une intention lorsqu'un item est activé. L'intégration transmet l'événement à Sighty ; les actions et guards du scénario choisissent la réponse, par exemple ouvrir une scène. |

Ces usages ne demandent pas deux implémentations du même renderer. Le
Sommaire représente l'organisation du parcours ; le Calendrier représente
des occurrences datées. Ils partagent le raccord, pas leur modèle métier.
Le widget peut aussi recevoir les données ou commandes de présentation
prévues par son profil : état actif/verrouillé du Sommaire, période et
occurrences du Calendrier, par exemple.

## Périmètre et décisions retenues

- Le widget possède son DOM interne, son rendu et ses ressources. Ses items
  ne sont ni des persos ni des parts CodPlay. Une boîte hôte peut participer
  à la présentation du récit sans y faire entrer les mécanismes du widget.
- Le mode illustratif fonctionne sans imposer Sighty. Le raccord Sighty
  fournit les échanges et la coordination lorsqu'ils sont nécessaires.
- Un clic produit une intention configurable. Le widget ne choisit pas une
  occurrence CodPlay, ne lance pas un player et ne contourne pas les guards.
  Le nom d'un item ou d'un événement ne porte aucune action implicite.
- La gestion auteur du calendrier reste séparée de sa diffusion. La vue
  illustrée et le menu ne proposent pas les gestes d'édition du scheduler.
- CodPlay accepte un objet étranger sans le gérer : seul son conteneur (la boîte
  hôte) relève de CodPlay. Le plugin échange avec Sighty par le port que l'aide de
  création lui fournit, sans autre canal.
- Le plugin Sommaire est exportable sans dépendance : il n'appelle aucune
  bibliothèque externe. Sighty le voit comme il voit le Sommaire actuel : par
  des messages. Le plugin émet des messages nommés avec leurs données (par
  exemple la sélection d'une page) et reçoit ceux qui portent l'état du
  parcours (page active, entrées accessibles ou verrouillées). Les noms et les
  données sont ceux du protocole d'événements actuel du Sommaire ; le
  port du plugin relie ce canal de messages aux actions du scénario et aux
  événements publics, sans second bus d'événements.
- Le plugin Sommaire reprend exactement la présentation et les fonctions
  du Sommaire de l'aside actuel (rendu des entrées et des chapitres, états
  actif, verrouillé et lu, tiroir mobile, clavier, focus).
- Il est orienté rendu, non calcul : il reçoit d'Elcé le graphe des pages que
  le circuit actuel d'Elcé fournit déjà au Sommaire de scène, sans changement
  du côté d'Elcé. Le plugin n'évalue ni accès, ni profil, ni progression
  et ne recalcule pas le graphe. L'optimisation éventuelle de ce circuit
  vient ensuite, selon les mesures.
- Il lit sans contrainte un grand nombre de pages (cible : 1500) et porte la
  gestion visuelle des hiérarchies. Le repliement des chapitres et
  sous-chapitres est une option : une case à cocher à ajouter aux réglages du
  Sommaire dans l'interface d'Elcé, dont le plugin tient compte. Par défaut, les
  chapitres sont dépliés ; la configuration indique le repliement. Une mise à
  jour ne reconstruit que ce qui a changé.
- Les icônes SVG ne sont pas reconstruites à chaque rendu : elles sont
  rendues comme images ou comme symboles référencés, définis une seule fois.
- Le premier Sommaire concerné est celui de l'aside global, indépendant des
  pages. La page Sommaire et le BDC Sommaire ne sont pas inclus dans sa
  migration par simple assimilation de leur nom.
- L'accueil foreign, l'alimentation, les émissions et le nettoyage suivent
  une approche commune. Ne pas créer un montage distinct pour chaque widget,
  un second bus d'événements ou un registre de plugins ouvert à des types
  arbitraires : l'option `plugins` (1.2) est une déclaration explicite de
  l'application, au format des capacités de l'engine.
- Les besoins futurs de `Perso.emit`, de parts dans les cellules ou de
  reconstruction temporelle fine restent une évolution de composant intégré,
  à décider à partir de l'usage. Ils ne conditionnent pas ce premier accueil.

## Contrats et circuits existants

Lire ces références avant toute réalisation :

- [Slot CodPlay](../../codplay/specs/slot-component-spec.md) : boîte hôte,
  contenu opaque, surface `foreignContent`, séparation entre détachement et
  destruction. La façade `instances.mount` vérifiée monte une instance
  CodPlay enfant ; elle ne certifie pas déjà un widget arbitraire.
- Circuit existant d'un contrôle extérieur piloté par Sighty : des démos
  Sighty exercent déjà un contrôle DOM hors scène qui envoie ses intentions par
  `runtime.dispatch` ([`demo3/page-controls.ts`](../../demos/src/sighty/demo3/page-controls.ts),
  [`demo3/sighty-composition.ts`](../../demos/src/sighty/demo3/sighty-composition.ts))
  et suit le parcours par `runtime.onSlotChange` et `getMountedSceneKey`
  ([`demo4/telco-controller.ts`](../../demos/src/sighty/demo4/telco-controller.ts)).
  Le Sommaire n'est ni lu par une télécommande ni lié à une timeline : c'est un
  plugin d'interface piloté par l'état du parcours, sans telco ni Seek
  propres.
- [Plan foreign propriétaire](../../codplay/plan/foreign-scene-component-plan.md) :
  représentation générique et disponibilité asynchrone encore à formaliser.
  Ce plan n'en dépend pas : la scène minimale qui porte le plugin est une scène
  ordinaire du scénario, montée par le graphe de vues ; ce n'est ni une scène
  enfant factice ni un montage manuel dans Sighty.
- [Intégration Sighty](../specs/authoring-library-spec.md#4-api-dintégration-publique) :
  `runtime.dispatch` admet les intentions extérieures et
  `runtime.events.onEvent` expose les événements publics. Un `dispatch`
  n'est pas automatiquement diffusé aux abonnés. Une action d'intégration
  peut porter une commande explicite vers le propriétaire du widget.
- [Sommaire Elcé](../../elce/specs/summary-profile-spec.md) : navigation,
  visibilité, états d'accès et présentation à conserver lors de la migration.
- [Export de scénario](../specs/authoring-library-spec.md#paquet-de-diffusion) :
  chargement et composition de diffusion à qualifier aussi avec les widgets.

Le Sommaire actuel fournit l'inventaire concret à préserver :

| Rôle | Fichiers actuels |
| --- | --- |
| Région aside et slot | `packages/elce/src/mods/learning/reading/learning-layout-scene-builder.ts` |
| Sélection persistante du menu | `packages/elce/src/mods/learning/reading/learning-scenario-builder.ts` |
| Rendu et émissions du Sommaire | `packages/elce/src/mods/learning/organization/reading/learning-summary-scene-builder.ts` |
| Projection des états du parcours | `packages/elce/src/mods/learning/reading/learning-scenario-actions.ts` et `learning-presentation-service.ts` |
| Tiroir mobile, focus et abonnements | `packages/elce/src/mods/learning/reading/learning-menu-drawer.ts` |

La [preview par lots d'Elcé](../../elce/plan/2026-12-16-elce-realignement-domaine-plan.md)
(étape 8) a ajouté des dépendances au menu tenu comme scène. Le circuit d'Elcé
n'est pas modifié par ce plan : elles restent en place, le plugin recevant les
mêmes événements. Leur retrait ou leur réécriture éventuels sont décidés après la
mesure de B4 et font l'objet d'un lot distinct :

| Dépendance | Fichiers | Sort |
| --- | --- | --- |
| Répartiteur de présentation (mémoire de l'état affiché par entrée de menu ; clé de contexte `elcePresentationDispatcher`) | `reading/learning-presentation-dispatcher.ts` et son test | Conservé. |
| Événements de diffusion `PRESENTATION_MENU_ALL_LOCKED` et `PRESENTATION_MENU_ALL_AUTHORED`, leurs actions statiques et `menuPageStateAttributes` | `reading/learning-reading-events.ts` | Conservés ; les deux diffusions sont des messages reçus par le plugin (section 5), et les actions statiques du perso actuel disparaissent avec lui (B3). |
| Actualisation par entrée avec choix de la diffusion majoritaire | `reading/learning-scenario-actions.ts` | Conservée. |
| Remplacement des scènes Sommaire et menu à chaque changement structurel ou renommage de page (`summaryScenesChanged`) | `reading/learning-scene-update-planner.ts` | Conservé ; la source de la scène menu vient de l'aide. |
| Pages qui portent un BDC Sommaire (`summaryPageIds`) | `reading/learning-scene-dependency-index.ts` | Inchangé. |
| Scène non page comptée comme devant être restituée par l'actualisation (`restoresPresentation`) | `reading/learning-player.ts` | Inchangé. |
| Calcul d'accès de chaque entrée à chaque navigation et rafraîchissement (≈ 0,05 ms par page, ≈ 55 ms à 1500 pages) et décision ouverte « accès incrémental du menu » | plan de réalignement, étape 8 | Inchangé ; décision après mesure (B4). |
| Spécification de l'actualisation de la présentation et du remplacement des scènes Sommaire et menu | [`player-preview-spec.md`](../../elce/specs/player-preview-spec.md) | Mise à jour de la seule source de la scène menu (B6). |
| Mesure « 1501 entrées de menu, 1499 verrouillées » | plan de réalignement, étape 8 | À refaire avec le plugin (B4). |

Ce qui ne dépend pas du menu reste valable : patchs d'unités (`applyDocumentChange`,
`ViewGraphDiff`), remplacement des scènes de page, `showPage`, `PreviewSession`.

## Propriétaires à respecter

| Propriétaire | Responsabilité |
| --- | --- |
| Widget autonome | Présentation de données typées, mises à jour et intentions ; aucune dépendance nécessaire au runtime CodPlay ou au modèle d'un mod. |
| CodPlay | Racine matérialisée du composant externe, placement et cycle de cette racine. |
| Intégration Sighty | Contrat de dialogue et aide de création de la scène portant le plugin ; montage de cette scène par le graphe de vues, traduction des intentions par les routes et gardes existantes. Aucun DOM de scène fabriqué ou déplacé par le routeur. |
| Fournisseur (Elcé le premier) | Définition de plugin déclarée dans les options de Sighty, port de dialogue, fabrique de scène construite avec l'aide de Sighty. |
| Sommaire/navigation standard | Présentation de l'organisation et des états du parcours. Le Sommaire global occupe la région aside du layout. |
| Ressource Calendrier Elcé | Moteur commun et BDC partagé, données et raccord du renderer ; Learning le compose en premier, sans dépendance au scheduler/programmes de `digital-signage`. |
| Composition d'un mod | Sélection/configuration des ressources et adaptation de son document au raccord commun. |

Le renderer Calendrier peut employer EventCalendar et sa bibliothèque tierce.
Cette dépendance ne devient pas celle du Sommaire ni du mécanisme de montage.
Le fournisseur possède le chargement de son code et de ses styles. Un simple
slot ne fait pas dériver automatiquement un requirement de bibliothèque.

## Décisions à arrêter avant le code concerné

| Sujet | Décision et dépendance |
| --- | --- |
| Montage public, cycle commun, échanges | Fixés en 1.2 (plugin accueilli par un composant externe CodPlay dans une scène minimale produite par l'aide de Sighty ; déclaration par le `type` du perso et par l'option `plugins` de Sighty ; cycle lié à la scène ; provenance par la clé de la scène porteuse ; validation à la frontière). Confirmation par l'étape A1 ; aucune dépendance sur le plan foreign propriétaire de CodPlay. |
| Données | Pour le Sommaire : le graphe et les états que le circuit actuel d'Elcé calcule déjà pour la scène, transmis tels quels, sans recopier un document métier mutable ni l'index du routeur. Aucune modification du calcul d'Elcé dans ce plan ; son optimisation éventuelle est décidée après mesure du plugin. Les projections Sommaire et Calendrier restent séparées. |
| Mise à disposition | Choisir les exports et dossiers de l'intégration commune et des widgets standard ; composition TypeScript explicite, sans dépendance entre mods. |
| Transport et publication | Comportement de la racine hôte au reset et au Seek de sa scène porteuse (A1 point 1), livraison des styles du plugin, chargement du fournisseur dans l'export (1.2). Le contenu opaque ne promet pas un rewind. |

La finalisation de ces décisions précède les lots dépendants. Ce plan n'est
pas une autorisation implicite de modifier `packages/codplay`.

## Ordre de réalisation proposé

1. **Fixer le raccord commun.** Qualifier les surfaces existantes avec un
   fournisseur minimal possédant ses fixtures de test ; arrêter les décisions
   ci-dessus et les changements nécessaires dans les plans propriétaires.
   Garder le besoin commun Sommaire/Calendrier comme critère de simplicité.
2. **Migrer le Sommaire de l'aside** (détail : « Plan d'exécution » plus bas).
   Remplacer le contenu de la scène menu par un perso de type plugin, dont la
   définition est fournie par Elcé. Conserver la région aside du layout, la présence persistante, les
   intentions de navigation, les guards et les états projetés. Adapter le tiroir,
   le clavier et le focus au même cycle. Supprimer les chemins remplacés après
   vérification, sans maintenir deux Sommaires globaux.
3. **Raccorder le Calendrier illustratif.** Après qualification du raccord
   avec le Sommaire, employer le même accueil foreign avec la projection du
   moteur commun et le BDC partagé intégré à Learning. Conserver son édition
   séparée. Tester son rendu réel sans raccorder ses clics au journal ou aux
   actions de la scène CodPlay. Ce lot n'attend pas les programmes Sighty-TV.
4. **Qualifier le Calendrier-menu.** Sur le même renderer, configurer une
   activation d'item vers Sighty et une action de scénario ouvrant une scène.
   Vérifier aussi le refus par une garde et une commande de présentation
   reçue par le widget. Le comportement du scheduler n'est pas ce menu.
5. **Plugin à lecteur propre.** Reporté à son propre plan, à écrire avant son
   exécution ; il prolonge le contrat de 1.1 sans le modifier.

Les commandes de navigation autonomes prévues par la note Sighty rejoindront
le même raccord ; leur migration complète n'est pas un préalable artificiel
au premier calendrier. Aucun lot ne recrée un moteur calendaire ou un routeur.

## Plan d'exécution — Sommaire de l'aside en plugin

**Statut : En cours.** Le Sommaire de l'aside devient un plugin. Son accueil
passe par un composant externe CodPlay : Elcé, fournisseur (provider), déclare la
définition du plugin dans les options de Sighty, qui la dérive en composant de
l'engine ; Sighty fournit l'aide de création (factory) qui produit la scène minimale
portant ce plugin et la monte comme n'importe quelle scène, selon son graphe de
vues ; CodPlay ne voit qu'un objet foreign dans son conteneur. Le lot A étend
`packages/sighty` (contrat, déclaration, aide de création, qualification), le lot B
remplace le contenu de la scène menu d'Elcé. Aucun fichier de `packages/codplay`
n'est modifié. L'étape A1 qualifie le circuit avec des fixtures propres : si un
échange ou un montage exige une modification de CodPlay, le lot s'arrête et le
rapport est apporté avant toute autre étape. B1 (rendu pur du plugin) peut
commencer sans attendre. Un écart constaté pendant l'exécution est signalé dans ce
plan avant d'être contourné. Ce plan doit suffire à un agent qui n'a pas suivi la
conception ; la discussion reste dans les notes.

**Vocabulaire.** Trois mots distincts. Un *plugin* est un élément injecté dans
Sighty, qui dialogue avec lui par l'API que l'aide de création lui fournit (le
Sommaire ; un jeu ; un lecteur d'animation d'un autre projet). Un *composant*
CodPlay est une `RuntimeComponentDefinition` de l'engine : ici, le seul porteur de
la racine d'accueil du plugin. Un *BDC* est un bloc de contenu d'Elcé. Le titre et
les sections précédentes emploient « widget » pour le même élément vu de
l'extérieur, Calendrier compris ; l'exécution dit « plugin ».

### 1. Principe de substitution

Le Sommaire de l'aside reste une scène montée dans le slot `MENU_SLOT`
(`SUMMARY_MENU_SCENE`, vue persistante du graphe). Ce qui change est le **contenu**
de cette scène : au lieu de dizaines de persos CodPlay (tiroir, entrées,
boutons), elle ne porte plus qu'un perso d'un type de composant externe,
`elce-summary-menu`, qui rend lui-même son DOM.

- **CodPlay n'est pas concerné.** Aucun changement dans `packages/codplay`. Un
  composant externe est une `RuntimeComponentDefinition` inscrite dans l'engine
  (`engine.components.register`), comme l'avatar, Rive et Three.js ; ici, Sighty la
  dérive de la définition de plugin que l'application déclare (1.2).
  CodPlay lui donne sa racine matérialisée (l'hôte) et ne gère que ce
  conteneur ; le plugin possède son DOM interne.
- **Sighty ne change ni le montage ni le graphe de vues.** Il monte la scène du
  plugin comme toute scène : le graphe de vues désigne la scène, Sighty décide où
  et quand la monter, la résout (directe, comme `scenes`) et la détruit. Il ajoute :
  l'aide de création, l'option `plugins` et son registre de ports, la nature
  « plugin » d'une clé, la remise des messages au port (`scene-event-gateway`) et
  la publication de ceux que le port émet (1.1, 1.2).
- **Elcé est un fournisseur.** Il fournit la définition du plugin et la
  fabrication de sa scène par l'aide de Sighty. D'autres fournisseurs pourront
  faire de même sans changer Sighty : un fournisseur livre des définitions de
  plugin, que l'application déclare dans les options de Sighty (1.2), et des
  fabriques de scène construites avec l'aide.
- **Ce qui ne change pas dans Elcé.** Le layout (`<aside>` et slot `MENU_SLOT`),
  la vue persistante, les routes `elce:menu:select:<pageId>`, les gardes, le calcul
  de la présentation (`createPresentation`, `menuPageStates`), `sendMenuStates`, le
  répartiteur de présentation, `bindLearningMenuDrawer`, l'export. Le plan ne
  demande aucune modification du circuit d'Elcé ; son optimisation éventuelle se
  décide après mesure du plugin.
- **Plugin d'interface, hors timeline.** Le Sommaire n'est ni une animation, ni
  une narration, ni lu par une télécommande. Son état est celui du parcours
  (page active, accès) et de son tiroir. La transition du tiroir est une
  transition d'interface (CSS), non une animation de la timeline.
- **Pas de nouveau bus.** L'interlocuteur de Sighty est le plugin lui-même, par
  l'API (le port) que l'aide de création lui fournit ; CodPlay n'est pas dans
  l'échange (1.2).

Hors périmètre : la page Sommaire racine (`SUMMARY_SCENE`), le BDC Sommaire, le
calcul du graphe et des accès par Elcé, le Calendrier. La page racine et le BDC
gardent leur scène.

### 1.1 Cadre général : contrat de plugin et aide de création (retenu)

Sighty doit pouvoir accueillir dans un projet des plugins injectés, de deux
sortes : ceux qui pilotent l'interface (le Sommaire) et ceux qui sont des
éléments indépendants qui n'échangent que des messages (un jeu vidéo placé sur
la scène layout qui envoie score, temps, succès, échec ; un plugin `url`
qui affiche une page web dans une iframe).

Ce cadre se limite, pour l'instant, au strict minimum pour que le plugin et
Sighty dialoguent. Il s'appuie sur l'existant ; toute convention ci-dessous est
modifiable et se règle en configuration.

- **Message.** Celui de Sighty : `{ name, data? }`, la forme de
  `runtime.dispatch` et de l'événement public `SightyPublicEvent`
  (`public-events.ts`). Pas de type nouveau, pas de DOM ni de fonction dans
  les données.
- **Contrat de dialogue.** Un plugin est accepté par Sighty s'il sait
  recevoir et émettre des messages, et rien de plus :
  ```ts
  interface SightyPluginPort {
    receive(message: { name: string; data?: unknown }): void
    onEmit(listener: (message: { name: string; data?: unknown }) => void): () => void
  }
  ```
  Ce port est l'API que l'aide de création apporte au plugin : Sighty lui
  parle directement, CodPlay n'est pas l'interlocuteur. Ce qui entre vient du
  scénario (1.2) ; ce qui sort est publié par Sighty comme événement du
  circuit existant. Aucun bus, aucune timeline.
- **Interface déclarée à l'initialisation.** À l'initialisation de l'aide, le
  plugin connaît les informations dont il a besoin et ce qu'il demandera et
  enverra à Sighty ; le fournisseur les déclare :
  ```ts
  type MessagePattern = Readonly<{ name: string } | { prefix: string }>
  type SightyPluginInterface = Readonly<{
    receives: readonly MessagePattern[]  // messages dont il a besoin
    emits: readonly MessagePattern[]     // messages qu'il enverra à Sighty
  }>
  ```
  Un nom exact ou un préfixe (le Sommaire émet `elce:menu:select:<pageId>` pour
  chaque page). C'est Sighty qui filtre : il remet au port les
  messages qui correspondent à `receives` et n'admet de lui que ceux qui
  correspondent à `emits`. Un message entrant hors `receives` (contrôle excepté)
  lève une erreur explicite à l'envoi, comme l'envoi à une scène absente ; un
  message sortant hors `emits` n'est pas publié et déclenche un avertissement de
  diagnostic, sans lever d'erreur dans le plugin. Cette déclaration
  remplace toute liste d'événements écrite à la main dans le projet. Les messages
  de contrôle ci-dessous sont toujours admis.
- **Messages de contrôle par défaut.** Sighty a besoin de trois ordres : activer,
  mettre en pause, neutraliser. Leurs noms par défaut reprennent le vocabulaire
  existant : `on` et `off` (événements d'activation volontaire du couplage,
  `authoring-library-spec.md` § 4.3) et `pause` (nom de commande telco,
  `SightyTelcoCommand`). Ces noms sont lus dans une table de configuration
  réglable ; le plugin les reçoit comme n'importe quel message et ignore
  ceux qui ne le concernent pas. À côté, un message de données porte vers le
  plugin les informations traitées par Sighty ; son nom suit la convention
  `domaine:verbe` déjà employée (`navigation:next`) et se règle de même.
- **Plugin à lecteur propre (reporté à son propre plan).** Un plugin peut
  embarquer son propre lecteur ; le précédent est la démo V2
  `?demo=external-course-page` de la branche `course-motion-import`, pas encore
  raccordée à Sighty. Sa conception n'est pas dans ce plan. Le contrat actuel ne
  doit pas l'empêcher : noms de messages réglables en configuration, données de
  message libres mais sérialisables, et message sortant fréquent (progression)
  hors timeline et hors journal CodPlay, puisque l'échange ne passe pas par CodPlay.
- **Aide de création (factory).** Aide associée à Sighty : appelée comme on
  produit une source de scène, elle reçoit les options du plugin et renvoie la
  scène minimale qui le porte (1.2). Elle standardise la couche d'API dont Sighty a
  besoin et raccorde le plugin à cette API ; Sighty ne connaît que le contrat.
- **Fournisseur.** Module qui livre des définitions de plugin (déclarées dans les
  options de Sighty) et des fabriques de scène construites avec l'aide. Elcé est le
  premier fournisseur ; d'autres pourront exister sans changer Sighty.
- **Exemples.** `summary-menu` : options = modèle du Sommaire (section 5) ; il
  reçoit les états d'entrée, émet les intentions de navigation. `url` : reçoit un
  message de données portant une adresse et l'affiche dans une iframe ; ses
  détails d'implémentation n'appartiennent pas à la définition de l'aide. Un jeu
  indépendant n'émet que `score`, `time`, `success`, `failure`.

### 1.2 Circuit : plugin accueilli par un composant externe CodPlay (retenu)

Chaque convention ci-dessous est une valeur de configuration réglable ; les noms
par défaut s'alignent sur l'existant (`authoring-library-spec.md`) : clés
`<rôle>:<domaine>:<nom>`, événements `domaine:verbe`.

**Exemple type.** Une scène layout a deux slots : `MENU_SLOT` pour le plugin
Sommaire, `MAIN_SLOT` pour la scène principale. Le graphe de vues désigne, dans
chaque slot, une clé : `SUMMARY_MENU_SCENE` (source produite par l'aide) et la page
courante. Sighty connaît les deux comme des vues du scénario.
1. L'utilisateur clique « page-2 » : le plugin émet, par son port,
   `{ name: 'elce:menu:select:page-2' }`.
2. Sighty publie ce message comme événement du circuit existant, avec la clé
   `SUMMARY_MENU_SCENE` pour provenance ; la route l'envoie à l'action « aller à la
   page-2 », sous ses gardes ; `MAIN_SLOT` change de scène.
3. Sighty envoie à la clé `SUMMARY_MENU_SCENE` le message
   `{ name: 'elce:presentation:menu-page:page-2', data: { attr: … } }` (« déverrouille
   la page 2 maintenant ») ; il appelle `receive` du port, et le plugin ne met à
   jour que cette entrée.
CodPlay ne fournit, dans cet échange, que la racine du slot où le plugin dessine.

**Fournisseur.** Un fournisseur est un module qui livre (1) une ou plusieurs
définitions de plugin, que l'application déclare dans les options de Sighty (voir
« Déclaration des plugins »), (2) des fabriques de scène construites avec l'aide de
Sighty. Elcé est le premier : sa liste de plugins est passée à Sighty par `LearningPlayer`
(preview et SCORM) et par le module engine-config (export), voir les points
d'ancrage de la section 7.

**Déclaration par le document.** Le document entrant dans Sighty déclare le
plugin comme CodPlay déclare ses composants externes : par le `type` du perso
dans la scène, que CodPlay valide à la compilation contre les définitions
enregistrées (type inconnu = diagnostic de compilation) ; pour l'export, les
définitions de composant dérivées des plugins déclarés voyagent avec la
configuration engine (`--engine-config`). Le graphe de vues désigne la scène comme
n'importe quelle autre. Aucun champ nouveau n'est ajouté au scénario Sighty.

**Déclaration des plugins.** Elle reprend le système de déclaration de l'engine
CodPlay (`CodPlayCapabilityGroup` : `register`, `override`, première définition
enregistrée gagnante, remplacement par `override` explicite), adapté à Sighty :
```ts
new Sighty({ scenario, runtime: { …, plugins: { register: [summaryMenuPlugin] } } })
```
L'option `plugins` appartient à `SightyRuntimeConfiguration` : elle existe donc
dans la forme auteur (`runtime`) et dans la forme propriétaire (`runtime`). Chaque
entrée est une définition de plugin produite par `createPluginDefinition`. Avant
de construire l'owner CodPlay, Sighty : (1) crée son registre de ports
(`PluginPortRegistry`) ; (2) dérive de chaque définition la
`RuntimeComponentDefinition` correspondante, liée à ce registre ; (3) l'ajoute aux
options CodPlay : dans `engine.components.override` si un composant de même `type`
figure déjà dans `engine.components.register` (cas d'Elcé : la définition de
compilation seule de l'engine-config, voir « Export »), sinon dans
`engine.components.register` (CodPlay refuse `register` d'un type existant et
`override` d'un type absent) ; (4) retient `type` → interface. Le port créé par
`createPort(host, options, id)` à `initialize()` est remis au registre par ce
lien, sans canal global ni module partagé. Un `type` déclaré deux fois dans
`plugins` est refusé sauf `override`. Cette composition a lieu aux deux endroits
où Sighty construit l'owner (points d'ancrage) par une seule fonction.

**Aide de création (factory) de Sighty.** Dossier `packages/sighty/src/plugins/`.
Elle est appelée comme on produit une source de scène : elle reçoit les options du
plugin et renvoie une `SightySceneSourceValue` directe. Elle standardise la couche
d'API dont Sighty a besoin et raccorde le plugin à cette API :
```ts
createPluginScene({
  sceneId: string,
  type: string,                       // type de la définition enregistrée
  initial: Readonly<Record<string, unknown>>, // options sérialisables du plugin
}): SightySceneSourceValue
```
La scène produite est une scène directe ordinaire : une story `main`
(`initial.move: '@root'`) et un perso unique `{ id, type, initial }`, où `id` est
dérivé de `sceneId` (identifiant du plugin, voir « Rattachement du port »). Elle ne porte ni
`listen`, ni action, ni règle `emit`, puisque les messages ne passent pas par la
timeline (voir « Messages »). Elle ne contient que des données.

Une seconde aide, `createPluginDefinition({ type, interface, createPort,
validateInitial? })`,
fabrique la définition de plugin que l'application déclare dans les options de
Sighty. Le plugin connaît ainsi, dès l'initialisation de l'aide, ce dont il a besoin
et ce qu'il enverra (`interface`, 1.1). À l'enregistrement, Sighty en tire la
`RuntimeComponentDefinition` qui relie le port de dialogue (1.1) à CodPlay. Sa
classe ne fait que transmettre l'hôte : à `initialize()`, elle appelle
`createPort(host, options, id)` et inscrit le port dans le registre de Sighty ; à
`destroy()`, elle le détruit. Elle n'emploie ni `update`, ni les
crochets de Seek ou de reset : le plugin n'est lié ni à l'horloge de l'engine ni à
la timeline.

**Hôte.** `createPort(host, options, id)` reçoit la racine matérialisée du perso,
que CodPlay fournit à la classe de définition (`BaseHTMLComponent`), les options
(`initial`) et l'identifiant du perso. Le plugin s'en sert comme conteneur de son
DOM ; il n'a pas à y écrire en dehors de ce qu'il possède, et ne lit rien d'autre.
Aucune limite supplémentaire n'est posée pour l'instant. Seul ce conteneur relève
de CodPlay.

**Rattachement du port à la clé de scène.** Le composant ne connaît que
`ComponentInput` (`perso.id`, `perso.storyId`, `perso.initial`) ; il ne connaît ni
la clé de scène, ni l'identifiant d'instance, que Sighty fixe à la création de
chaque occurrence. Le rattachement passe donc par l'identifiant du perso :
1. `createPluginScene` donne au perso un `id` stable, dérivé de `sceneId`.
2. À l'enregistrement des scènes, Sighty lit les scènes compilées et établit
   `id de perso de plugin → SceneKey`. Un `id` de plugin en doublon entre deux
   scènes est refusé avec un message explicite.
3. À `initialize()`, la classe de définition inscrit le port dans le registre de
   Sighty sous `perso.id` ; à `destroy()`, elle retire son propre port. Le
   registre admet plusieurs ports sous un même `id` : `replace-scene` crée la
   nouvelle occurrence avant de détruire l'ancienne (`replaceInstance`,
   `scene-occurrences.ts`), et une occurrence annulée retire seulement son port.
4. L'envoi à une clé de plugin résout `SceneKey → id → port` : le port le plus
   récemment inscrit parmi ceux qui sont encore vivants. La résolution de
   l'occurrence active reste celle de `sendToActiveScene` : plusieurs
   occurrences actives pour une même clé lèvent l'erreur d'ambiguïté existante.
   Sans port inscrit (scène non montée), l'erreur est celle d'une scène inactive.
   Si la scène est active mais que le port n'est pas encore inscrit, les messages
   sont mis en file dans l'ordre et remis à l'inscription.
Le moment où `initialize()` s'exécute par rapport à `runtime.initialize()` et au
premier `PRESENTATION_REFRESH` d'Elcé est qualifié par A1 point 3.

**Messages.** L'échange se fait entre Sighty et le plugin, par le port que
l'aide fournit ; il ne passe ni par une action de perso, ni par `update()`, ni par
un événement CodPlay. CodPlay n'intervient que pour la racine d'accueil.
- *Entrants.* Sighty appelle `receive` du port. Ils viennent des actions du
  scénario (Elcé : `sendMenuStates`, `openMenuDrawer`, `closeMenuDrawer`, qui
  envoient aujourd'hui `context.send(sceneKey, …)` à la scène menu). Noms exacts
  ou préfixes, selon `interface.receives`. Un plugin qui doit réagir à un
  événement public d'une scène le reçoit comme le Sommaire : par une action du
  scénario, route puis `send` ; aucune remise automatique d'événements publics
  n'est prévue dans ce plan.
  Le plugin est adressé par la clé de sa vue, comme une scène (exemple type,
  étape 3). *Nature du destinataire.* Elle est déclarée une seule fois, avec la
  définition : celle que produit `createPluginDefinition` porte l'interface et est
  déclarée dans l'option `plugins` de Sighty, qui en dérive le composant de
  l'engine sous la clé `component.type`. Au chargement d'une scène, Sighty la
  reconnaît comme scène de plugin quand le `type` de son perso unique est une
  définition de plugin enregistrée, et conserve cette nature avec la clé dans son
  registre des scènes. `send` consulte ce registre et jamais la forme du
  message. Une clé absente ou ambiguë lève une erreur à l'envoi.
  *Forme du message.* L'entrée reste l'`eventime` de `context.send`
  (`CodPlayEventime`), dont `name` et `data` sont les champs du message du plugin.
  Pour une clé de scène, il part en entier vers CodPlay, comme aujourd'hui. Pour
  une clé de plugin, Sighty n'en lit que `name` et `data` ; il refuse, avec un
  message explicite, tout autre champ renseigné (`startAt`, `events`, `mode`,
  `visibility`) plutôt que de l'ignorer en silence. Le `target` de
  `context.send` est ignoré : un plugin n'a ni story ni piste, et Elcé passe
  aujourd'hui `{ scope: 'story', storyId: 'main' }` à la scène menu. Les actions d'Elcé ne changent pas. Une fonction explicite
  `sendToPlugin(key, { name, data? })`, vérifiée par TypeScript, peut s'ajouter pour
  du code neuf sans remplacer ce chemin.
- *Sortants.* Un message émis par le port (`onEmit`) entre dans le chemin que
  suivent déjà les événements publics des scènes : `RuntimeBindingManager.receivePublicEvent`
  (`binding-manager.ts`) construit le `SightyPublicEvent` avec la `sourceSceneKey`
  de la binding, le publie à `runtime.events.onEvent` et le met en file de routage ;
  les routes et gardes s'appliquent. La binding de la scène du plugin s'abonne au
  port dès qu'il est inscrit (à l'ouverture de la binding si le port existe déjà,
  sinon à l'inscription) et se désabonne à la fermeture de la binding ; un message
  émis par une binding qui n'est plus courante est écarté, comme pour un événement
  CodPlay (`isCurrentBinding`). Seuls les noms de `interface.emits` sont admis. Le
  champ `timeMs` de l'événement n'est pas renseigné : le plugin n'a pas
  d'horloge, et le type `SightyPublicEvent` l'admet absent. A1 point 4 vérifie
  qu'aucun consommateur (garde, action, route) ne l'exige.

**Provenance.** La clé de la scène qui porte le plugin, fournie par Sighty à
l'événement publié ; aucun champ nouveau.

**Validation.** À la frontière qui possède la valeur : chaque aide valide son entrée
(noms non vides et uniques, `initial` sérialisable, aucun nœud DOM ni fonction)
et échoue avec un message explicite. Les options propres au plugin sont validées
par la fonction `validateInitial` que le fournisseur passe à
`createPluginDefinition` (champ facultatif) ; la définition dérivée la transmet à
CodPlay, qui l'applique à la compilation de la scène. Le plugin n'est pas
revalidé à l'intérieur.

**Cycle de vie.** Le port est créé à l'initialisation du composant de la scène.
La liaison de messages sortants suit la sélection logique : elle s'ouvre à
l'entrée et se ferme à la sortie. Une occurrence que la présentation conserve
peut donc garder son port après la fermeture de cette liaison. Le port se détruit
au remplacement de la scène ou à la destruction réelle du composant/runtime ; A1
vérifie ces limites ainsi que la stabilité de sa racine pendant reset, Play, Seek
et redimensionnement. Le plugin ne reçoit aucun cycle automatique de transport.
Les messages de contrôle
`on`, `off` et `pause` sont des messages comme les autres : Sighty les remet au
port quand le scénario les envoie ; le plugin les ignore s'il n'en a rien à
faire.

**Export.** Il suit le format existant (`scene-package-export-v1-spec.md`,
`authoring-library-spec.md` § export) : la scène est compilée en `scene/scene.json`
(données seules) et les fonctions éventuelles sont extraites dans
`scene/functions.mjs`, référencées par `{ ref, path }` depuis le JSON. Le paquet ne
contient aucune définition de composant : le site les fournit par son engine
(`--engine-config` à l'export), sous la clé `component.type`. La scène produite
par `createPluginScene` ne contient que des données. Le module engine-config
Learning (`packages/elce/src/mods/learning/reading/learning-player-engine.ts`)
compose l'engine partagé `packages/elce/src/player/elce-player-engine.ts` et
exporte deux choses : `engineCapabilities`, qui contient, pour chaque plugin, une définition
de composant de compilation seule (type et `validateInitial`, classe jamais
instanciée) produite par la fonction de Sighty décrite en A3 ; et
`runtimeOptions = { plugins: { register: [...] } }`, que le chargeur autonome
généré par `tools/scenario-export/cli.mjs` fusionne déjà dans les options
`runtime` de `Sighty` (`runtime: { ...engineConfiguration.runtimeOptions,
...runtime }`) : le générateur ne change pas. Au chargement, Sighty remplace la
définition de compilation par la sienne (règle `override` de « Déclaration des
plugins »). Le format du paquet Sighty (`sighty.scenario-package.v2`) ne change
pas. Les sources paresseuses restent refusées par l'exporteur V2 : l'aide renvoie
une source directe.

**Qualification.** Les points que l'étape A1 vérifie avant toute autre étape du lot A
(hôte, adressage et nature du destinataire, rattachement du port, émission, export)
sont listés en A1 (section 7) ; aucun ne concerne l'horloge, le Seek ou `update`. Si
l'un d'eux n'est pas atteignable sans modifier `packages/codplay`, le lot s'arrête
et le rapport (preuve, circuit examiné) précède toute proposition, conformément aux
règles du dépôt.

### 2. Lectures préalables (spec d'abord, code ensuite)

1. [`summary-profile-spec.md`](../../elce/specs/summary-profile-spec.md)
   (« Collecte et projection de lecture ») ;
   [`player-preview-spec.md`](../../elce/specs/player-preview-spec.md)
   (« Actualisation de la présentation », « Mises à jour par unités »).
2. [`authoring-library-spec.md`](../specs/authoring-library-spec.md) § 4.2 et
   4.3 : `dispatch` admet les intentions de l'hôte ; seuls les événements
   publics des scènes actives sont publiés aux abonnés `onEvent`
   (`runtime/binding-manager.ts`) ; un `dispatch` n'est pas republié.
3. Composants externes CodPlay (lecture seule, aucune modification) :
   [`component-materialization-v2-spec.md`](../../codplay/specs/component-materialization-v2-spec.md)
   (définition, cycle de vie, racine matérialisée),
   [`scene-package-export-v1-spec.md`](../../codplay/specs/scene-package-export-v1-spec.md)
   (fonctions séparées du JSON, définitions fournies par l'engine du site,
   `--engine-config`), ainsi que la spécification de façade qui décrit
   l'enregistrement par `components.register`.
4. [`sighty-export-spec.md`](../../elce/specs/sighty-export-spec.md) et
   [`scorm-export-spec.md`](../../elce/specs/scorm-export-spec.md).
5. Circuit de définitions enregistrées par l'application :
   `packages/sighty/tests/runtime-features.spec.ts` (`components: { register: [...] }`),
   `packages/elce/src/player/elce-player-engine.ts` (engine partagé) et
   `packages/elce/src/mods/learning/reading/learning-player-engine.ts` (plugins Learning).
   Code de Sighty que le lot A modifie, à lire avant A3 et A4 :
   `runtime/scene-event-gateway.ts`, `runtime/binding-manager.ts`,
   `runtime/scene-occurrences.ts` (création et remplacement des occurrences),
   `runtime/scene-registry.ts` et `src/sighty.ts` (construction de l'owner).
6. Règles du dépôt (AGENTS) : composants de rendu seul, JSDoc sur chaque
   fonction et classe, état dans des champs de classe (pas de fermeture),
   identifiants et fonctions en anglais, fichiers en kebab-case, un dossier par
   fonctionnalité, pas de `getBoundingClientRect` pour une scène, longueurs
   auteur en `cqw`, aucun mot `shell`, 400 lignes = alerte.

### 3. Fonctionnement actuel, pas à pas (à reproduire)

Chaque flux indique ce qui le déclenche, qui agit et ce que l'utilisateur voit.

**F1 — Construction** (`createElcePlayerScenario`, `learning-scenario-builder.ts`).
La scène layout (`learning-layout-scene-builder.ts`) contient
`<aside id="${documentId}-menu-region" class="elce-player-layout__menu">` qui
héberge un perso `slot` nommé `MENU_SLOT` (`createLayoutSlot`). Le graphe de
vues déclare, dans la vue racine, le slot `MENU_SLOT` qui montre en
permanence la scène `SUMMARY_MENU_SCENE` (`createMenuSceneSlot`,
`createPersistentSceneSlot`). Cette scène est produite par
`buildSummaryScene(document, 'menu', summaryDrawerMotion, mediaSources)`.
Le bouton d'ouverture est un perso du **layout** (`createMenuTogglePerso`), hors
de l'aside, dans l'en-tête.

**F2 — Démarrage** (`LearningPlayer.initialize`). `runtime.initialize()` monte
layout et scène menu ; `play(LAYOUT_SCENE)` ; `bindLearningMenuDrawer(stage,
api)` (échoue si bouton d'ouverture, croix ou tiroir sont absents) ; enfin
`dispatch(PRESENTATION_REFRESH)` envoie les états aux scènes.

**F3 — Ouverture du tiroir.** Clic sur le bouton d'ouverture : événement public
`elce:menu:drawer:open`. (a) Dans la scène menu, le perso du tiroir applique
`data-open=true`, `aria-hidden=false`, opacité animée, le panneau translate
(durée 260 ms, `outCubic`, valeurs de `summaryDrawerMotion`). (b) Le bouton
d'ouverture passe `aria-expanded=true` (action du perso). (c) La route racine
`MENU_DRAWER_OPEN` exécute `openMenuDrawerAction`, qui renvoie l'ouverture à la
scène puis `refreshPresentation` (états d'accès à jour au moment d'ouvrir).
(d) `bindLearningMenuDrawer` règle l'accessibilité : en mobile (≤ 800 px)
`role=dialog`, `aria-modal`, retrait de `inert`, focus sur la croix à la frame
suivante ; en desktop rien n'est modal.

**F4 — Clic sur une entrée.** Le bouton de l'entrée émet l'événement public
`elce:menu:select:<pageId>`. Le tiroir (perso à actions sur ces noms) se ferme
aussitôt, sans attendre le résultat de la navigation. La route racine de cet
événement (`createScenarioActions`) fait `go.path = chemin de la page` puis
l'action `REFRESH_EVALUATION_RESULT` ; les gardes `PAGE_ACCESS`/`PAGE_EXIT`
décident (par le **nom** de l'événement, pas par sa source). En fin de
`refreshPresentation`, l'événement commençant par `elce:menu:select:` ou égal à
`elce:menu:summary` déclenche `closeMenuDrawer` (envoi de
`elce:menu:drawer:close` à la scène). `bindLearningMenuDrawer`, qui écoute les
mêmes événements publics, rend `aria-hidden=true`, `inert` en mobile, et
restitue le focus au bouton d'ouverture.

**F5 — Bouton « Sommaire » du tiroir** (seulement si `summary.showAtRoot`).
Émet `elce:menu:summary` ; la route racine mène à la page Sommaire ; même
fermeture que F4.

**F6 — Fermeture manuelle.** Clic sur le fond (`.elce-player-menu-backdrop`) ou
sur la croix, ou touche Échap dans le tiroir : événement public
`elce:menu:drawer:close` ; le tiroir se ferme (opacité et translation animées,
260 ms, `inCubic`), le bouton d'ouverture repasse `aria-expanded=false`, le
focus revient au bouton d'ouverture (mobile).

**F7 — Rafraîchissement des états** (`refreshPresentation`, route racine
`PRESENTATION_REFRESH` et après chaque navigation). `createPresentation` calcule
`menuPageStates` (`{ id, title, active, allowed }` par entrée) ; pour la scène
menu, `sendMenuStates` envoie un message
`elce:presentation:menu-page:<pageId>` `{ attr: menuPageStateAttributes(page) }`
par entrée dont l'état change (répartiteur et diffusion de base
`PRESENTATION_MENU_ALL_LOCKED/AUTHORED`), et `elce:presentation:menu`
`{ className: { add, remove } }`. Les attributs posés sur le bouton :
`data-page-id`, `data-active`, `data-locked`, `aria-label` (titre, suffixé
« , verrouillé » si verrouillé), `aria-disabled`, `disabled`.

**F8 — Passage mobile → desktop.** `bindLearningMenuDrawer` observe
`matchMedia('(max-width: 800px)')`, `dispatch('elce:menu:drawer:close-request')`
(route racine → `closeMenuDrawer` → scène), puis remet l'état accessible
desktop.

**F9 — Changement de document** (`LearningPlayer.applyDocumentChange`). Une
unité `document` (réglages : `showInMenu`, titre, description, `showAtRoot`,
`displayMode`, mouvement du tiroir) fait reconstruire tout le lecteur (le
planificateur renvoie `undefined`). Un changement de structure ou de nom de
page met `summaryScenesChanged` à vrai : `summaryScenes()` remplace
`SUMMARY_SCENE` **et** `SUMMARY_MENU_SCENE` (`replace-scene`), le répartiteur
oublie leur état, puis `PRESENTATION_REFRESH` rejoue les états.

**F10 — Destruction** (`LearningPlayer.destroy`). Retire les écouteurs du
tiroir, puis `runtime.destroy()` détruit les scènes.

### 4. Fonctionnement cible : ce qui change, ce qui reste

Les flux F1 à F10 de la section 3 se déroulent comme aujourd'hui ; seul change ce
qui rend le tiroir et la liste. Pour chaque flux :

**F1 — Construction. Change.** Dans `learning-scenario-builder.ts`,
`summaryScenes()` produit l'entrée `SUMMARY_MENU_SCENE` par la fabrique d'Elcé
(`createSummaryMenuScene`, appel de l'aide de Sighty, 1.2) au lieu de
`buildSummaryScene(document, 'menu', …)`. Reste : l'`<aside>` et le slot
`MENU_SLOT` du layout, la vue persistante, le bouton d'ouverture (perso du layout),
`SUMMARY_SCENE` (page racine).

**F2 — Démarrage. Reste.** `runtime.initialize()` monte layout et scène menu ;
`bindLearningMenuDrawer` cherche `.elce-player-menu-toggle`,
`.elce-player-menu-close` et `.elce-player-menu-drawer` et lève une erreur s'ils
manquent : le plugin rend ces classes dans son hôte et son DOM doit exister
quand le binder s'exécute (après `play(LAYOUT_SCENE)`). À vérifier par A1 point 3
(moment de `initialize()`) et par B3.

**F3 — Ouverture. Reste côté Sighty, change côté rendu.** Même événement public et
même route `OPEN_MENU_DRAWER` ; `openMenuDrawer` envoie toujours
`elce:menu:drawer:open` à la scène ; Sighty l'adresse au port et le plugin passe
à l'état `ouvert`, pose `data-open`, `aria-hidden` et sa transition (opacité du
tiroir, translation du panneau, valeurs de `summaryDrawerMotion`).

**F4 — Clic sur une entrée. Change côté émission.** Le plugin émet
`elce:menu:select:<pageId>` par son port, publié par Sighty comme événement ; la route racine et
les gardes sont inchangées (elles dépendent du nom). Il ferme son tiroir tout de
suite, comme le perso le faisait. À la fin de
`refreshPresentation`, `closeMenuDrawer` reste.

**F5 — Bouton « Sommaire ». Change côté émission.** Même mécanique, avec
`elce:menu:summary`.

**F6 — Fermeture manuelle. Change côté rendu.** Fond, croix et Échap sont gérés par
le plugin (le perso gérait Échap par `emit.keydown`) ; il émet
`elce:menu:drawer:close`.

**F7 — États. Reste.** `refreshPresentation`, `sendMenuStates` et le répartiteur
envoient les mêmes événements (`elce:presentation:menu-page:<pageId>` avec
`{ attr }`, `PRESENTATION_MENU_ALL_LOCKED/AUTHORED`, `elce:presentation:menu`) à
`SUMMARY_MENU_SCENE` ; Sighty les adresse au port et le
plugin applique les attributs à l'entrée visée, seulement si une valeur change.
Tout retrait ou regroupement de ces envois est décidé après mesure (B4), non dans ce plan.

**F8 — Passage mobile → desktop. Reste.** `bindLearningMenuDrawer` envoie
`MENU_DRAWER_CLOSE_REQUEST`, la route exécute `closeMenuDrawer`, la scène reçoit
`elce:menu:drawer:close`.

**F9 — Changement de document. Reste.** `summaryScenesChanged` remplace
`SUMMARY_MENU_SCENE` (`replace-scene`) avec la source produite par la fabrique ;
le plugin est détruit et recréé ; le répartiteur oublie l'état de la scène ;
`PRESENTATION_REFRESH` rejoue les états.

**F10 — Destruction. Reste.** `runtime.destroy()` détruit la scène, donc le
plugin (`destroy()`).

### 5. Contrat du rendu du Sommaire

Dossier : `packages/elce/src/mods/learning/organization/reading/summary-menu/`.
Le rendu n'importe ni Elcé, ni CodPlay, ni Sighty ; le port du fournisseur (B2)
l'enveloppe. Signatures proposées (l'agent peut ajuster les noms si les
contraintes ci-dessous restent vraies).

```ts
/** Canal de messages : mêmes noms et mêmes données que le protocole actuel. */
export type SummaryMenuMessage = Readonly<{ name: string; data?: unknown }>

/**
 * Texte court (D5). `html` est le balisage déjà échappé que produit Elcé, limité
 * aux éléments `strong`, `em` et `br` ; le rendu le convertit en nœuds par une
 * liste blanche de ces trois éléments et ignore tout autre élément.
 */
export type SummaryMenuText = readonly (
  | Readonly<{ kind: 'text'; html: string }>
  | Readonly<{ kind: 'link'; pageId: string; label: string; presentation: 'text' | 'button'; marks: readonly string[] }>
)[]

export type SummaryMenuNode =
  | Readonly<{ kind: 'page'; id: string; pageId: string; label: string }>
  | Readonly<{ kind: 'chapter'; id: string; heading: SummaryMenuText; target?: Readonly<{ pageId: string; label: string }>; children: readonly SummaryMenuNode[] }>

export type SummaryMenuModel = Readonly<{
  documentId: string
  title: SummaryMenuText
  description: SummaryMenuText
  showSummaryLink: boolean
  nodes: readonly SummaryMenuNode[]
  motion: SummaryDrawerMotion /* défini dans `summary-menu-model.ts`, de même forme que `ElceResolvedPlayerSettings['navigation']['summaryDrawerMotion']` */
}>

export class SummaryMenuRenderer {
  readonly element: HTMLElement                // racine DOM, montée par le port du fournisseur dans l'hôte
  setModel(model: SummaryMenuModel): void
  receive(message: SummaryMenuMessage): void   // états, ouverture/fermeture
  onEmit(listener: (message: SummaryMenuMessage) => void): () => void
  onClosed(listener: () => void): () => void
  open(): void
  close(): void
  destroy(): void
}
```

**Interface déclarée par la définition du Sommaire.** Le protocole existe déjà sous
forme de scène ; ses noms sont repris tels quels (`learning-reading-events.ts`).
Noms exacts ou préfixes (`<pageId>`).

| Sens | Message | Données |
| --- | --- | --- |
| `emits` | préfixe `elce:menu:select:` (+ `pageId`) ; `elce:menu:summary` ; `elce:menu:drawer:close` ; préfixe `elce:page-link:open:` (+ `pageId`) | aucune |
| `receives`, commandes d'ouverture et de fermeture | `elce:menu:drawer:open` ; `elce:menu:drawer:close` | aucune |
| `receives`, commandes | préfixe `elce:presentation:menu-page:` (+ `pageId`) | `{ attr: menuPageStateAttributes(page) }` |
| | `elce:presentation:menu` | `{ className: { add, remove } }` |
| `receives`, diffusions d'état | `elce:presentation:menu-all-locked` ; `elce:presentation:menu-all-authored` (`PRESENTATION_MENU_ALL_LOCKED` et `_AUTHORED`) | aucune |
| contrôle (toujours admis) | `on`, `off`, `pause` | aucune |

Les deux diffusions d'état appliquent à toutes les entrées l'état verrouillé, ou
l'état du mode auteur, avec les attributs que posent aujourd'hui leurs actions
statiques (B1 les relève).

Le tiroir se ferme au clic sur une entrée ou sur le bouton Sommaire sans attendre
l'écho des messages `elce:menu:select:` et `elce:menu:summary`, qui ne figurent donc
pas dans `receives`.

Le modèle est transmis par les options initiales du perso (`initial`), non par un
message : un changement de document remplace la scène (F9). `receive` et `onEmit`
sont le port de dialogue de 1.1 ; `element`, `setModel`, `onClosed`, `open`, `close`
et `destroy` sont propres au rendu et utilisés par le port du fournisseur,
qui monte `element` dans l'hôte matérialisé.

Contraintes, vérifiées par tests :

- **Même présentation.** Mêmes éléments, classes (`elce-player-menu*`) et
  identifiants (`${documentId}-menu-drawer-root`, `-menu-panel-root`,
  `-menu-root`, `-menu-scroll`, `-menu-title`, `-menu-description`,
  `-menu-close`, `-menu-close-icon`, `-menu-backdrop`, `-menu-summary-button`,
  `${documentId}:summary:menu-entries`) que `learning-summary-scene-builder.ts`
  (présentation `menu`) ; le CSS de `learning-layout-style.ts` n'est pas touché
  (le bouton d'ouverture référence `aria-controls="${documentId}-menu-drawer-root"`).
- **Transition du tiroir.** Ce n'est pas une animation de timeline : un
  changement d'état (`data-open`) accompagné d'une transition d'interface.
  Opacité du tiroir et translation du panneau suivent `motion` (durée en ms,
  valeurs `from`/`to`, accélération) par transitions CSS posées sur les
  éléments, sans bibliothèque ni API de lecture. Traduire les noms
  d'accélération en `cubic-bezier` (`outCubic` = `0.215, 0.61, 0.355, 1`,
  `inCubic` = `0.55, 0.055, 0.675, 0.19`) ; un nom inconnu lève une erreur à
  `setModel` (validation à la frontière). L'état final `data-open` est posé dès
  la demande ; la transition ne conditionne aucun état. `aria-hidden` et
  `inert` restent pilotés par le binder existant.
- **Sans reconstruction.** Registre `pageId → bouton`. `receive` d'un état ne
  touche que l'entrée visée et seulement si une valeur change. `setModel`
  réconcilie par `id` de nœud. La croix SVG est définie une fois
  (`<symbol>` du rendu, référencée par `<use>`), jamais recréée à une mise à
  jour. Aucun nœud créé pour un message d'état.
- **Accessibilité.** `bindLearningMenuDrawer` reste l'unique propriétaire de
  `aria-expanded`, du rôle et `aria-modal` en mobile, de `aria-hidden` et `inert`, du focus sur la
  croix à l'ouverture, du piège Tab/Maj+Tab, du changement de breakpoint et de
  la fermeture par Échap et après la sélection du Sommaire. Le binder traite
  aussi `elce:menu:summary` comme une fermeture accessible. Le renderer garde les mêmes sélecteurs DOM
  (`.elce-player-menu-drawer`, `.elce-player-menu-close` et les classes des
  boutons) et ne pose pas ces attributs ni ces écouteurs. Les tests exercent le
  binder existant sur le DOM du plugin.
- **Texte.** Titre, description et titres de groupe construits en nœuds à partir
  des segments : le `html` des segments texte passe par la liste blanche
  `strong`, `em`, `br` (marques que `inlineSegments` produit aujourd'hui) ; liens de page : bouton ou lien
  qui émet `elce:page-link:open:<pageId>` (`ELCE_EVENTS.PAGE_LINK_PREFIX` + `pageId`).
  Les libellés d'entrées restent du texte brut (`plainTextFromValue`).

### 6. Décisions

| Id | Décision | Statut |
| --- | --- | --- |
| D1 | Hôte : la racine matérialisée du perso, fournie par CodPlay à la classe de définition qui la transmet au plugin ; Sighty monte la scène par le graphe de vues et le slot existants. Pas d'`update` ni de cycle de transport propre au plugin ; le port survit aux resets/Seek de l'occurrence et se détruit au remplacement ou à la destruction réelle du composant. | Retenue ; qualifiée par A1 (point 1) |
| D2 | Messages : acheminés par Sighty entre le port du plugin et le circuit d'événements existant, sans CodPlay ni timeline ; entrants remis au port par Sighty depuis les actions du scénario (pas de remise automatique d'événements publics) ; sortants publiés par `receivePublicEvent`, même chemin que les événements CodPlay ; noms exacts ou préfixes ; hors interface : erreur à l'envoi (entrant), avertissement (sortant) ; `target` de `context.send` ignoré pour un plugin ; `timeMs` non renseigné ; pas de bus. | Retenue ; qualifiée par A1 (points 2 et 4) |
| D3 | Données : le modèle est produit par `buildSummaryEntries` + `createSummaryTree` (exportée sans autre changement) et `menuPageStates`, tels que le circuit d'Elcé les produit ; mêmes déclencheurs de recalcul. Optimisation éventuelle après mesure. | Retenue |
| D4 | Repliement des chapitres : option dans les réglages du Sommaire d'Elcé (case à cocher), chapitres dépliés par défaut ; la configuration indique le repliement. | Fixée |
| D5 | Texte riche : segments issus de la projection pure existante `inlineSegments` (`inline-text/learning-inline-text-scene.ts`), exportée sans changement de comportement ; ses segments `text` portent déjà un `html` échappé limité à `strong`, `em`, `br`, et ses segments `link` sont repris tels quels ; les segments `list` et `evaluation-result` n'ont pas de sens dans un titre ou une description du Sommaire et sont ignorés. Le plugin ne reçoit donc aucun HTML libre. Alternative écartée : texte brut, qui change la présentation. | Acceptée pour l'exécution |
| D6 | Export : scène directe compilée par l'exporteur V2 (données seules) ; définitions de composant dérivées des plugins déclarés, fournies par l'`--engine-config` et la configuration du site. SCORM passe par `LearningPlayer`. | Retenue ; qualifiée par A1 (point 5) et A6 |
| D7 | Provenance : clé de la scène porteuse, fournie par Sighty à l'événement publié ; aucun champ nouveau. | Retenue |
| D8 | Noms des messages de contrôle et de données : valeurs par défaut `on`, `off`, `pause` et `sighty:data` (convention `domaine:verbe`), lues dans `plugin-config.ts`, réglables par option. | Retenue ; testés dans `plugin-scene.spec.ts` |
| D9 | Déclaration des plugins : option `plugins: { register, override }` de `SightyRuntimeConfiguration`, au format des capacités de l'engine CodPlay ; Sighty dérive les `RuntimeComponentDefinition`, les ajoute aux options CodPlay (`override` si le type y figure déjà, sinon `register`) et tient le registre des ports. | Retenue ; qualifiée par A1 (points 2 et 3) |

### 7. Étapes

Chaque étape lit d'abord les spécifications applicables, ajoute ses tests avec
ses propres fixtures et met à jour la spécification propriétaire dans le même
travail.

#### Points d'ancrage vérifiés (pour ne pas les rechercher)

Chemins relatifs à `packages/`. Tout ce qui suit a été relevé dans le code ; un
écart constaté en exécution est signalé dans ce plan avant d'être contourné.

**CodPlay (lecture seule, aucune modification).**
- `RuntimeComponentDefinition` (`codplay/src/runtime/catalog/runtime-capability-catalog.ts`,
  exportée par `codplay`). Champs requis : `type`, `component`, `modules`
  (`[]` pour le plugin), `validateInitial`. Utiles : `runtimeProfile?`,
  `libraries?`, `sanitizeInitial?`. `component` est une classe au constructeur
  `(input: ComponentInput)` et à propriété statique `declaredServices`
  (liste sans doublon ; le plugin reprend `['className', 'style', 'attr']`
  comme `RiveDocumentComponent` et les déclare par `this.services.declare(...)`).
- `BaseHTMLComponent<Initial>` (exportée par `codplay`) : la classe écrit
  `render(): string` (balisage de la racine, par exemple
  `<div data-sighty-plugin></div>`) et `update(input)` (abstraite : corps vide pour
  un plugin). `initialize()` est appelé après `_materialize` : `this.node` est alors
  la racine matérialisée. Disponibles : `this.perso.id`, `.storyId`, `.initial`.
  Modèle d'écriture : `authoring/component-v2/src/rive/core/rive-document-component.ts`
  et sa déclaration `RIVE_COMPONENTS` dans `rive-core.ts`.
- Capacités : `CodPlayEngineOptions.components = { register?, override? }`.
  `register` lève si le type existe déjà, `override` lève s'il n'existe pas ;
  dans un groupe, tous les `register` précèdent les `override`
  (`codplay/src/facade/engine-facade/capability-registry.ts`).
- `validateInitial` a le type `RuntimeComponentDefinition['validateInitial']`,
  `(value: unknown, context) => void` ; modèle : `validateInputInitial`
  (`codplay/src/runtime/components/input/input-validation.ts`).
- La scène compilée est lue par Sighty à `entry.build.compiledScene.scene`
  (`stories[storyId].persos[*]` porte `id` et `type`) ; le moteur de compilation
  vérifie que le `type` du perso existe dans l'engine.

**Sighty (`sighty/src`).**
- L'owner CodPlay est construit à deux endroits : `sighty.ts`, constructeur du mode
  propriétaire (`new CodPlay(options.codplay)`), et `runtime/state.ts`,
  `createRuntimeState` (`options.owner ?? new CodPlay(options.codplay)`, forme
  auteur). Les options CodPlay y arrivent par `SightyOwnerOptions.codplay` et
  `SightyRuntimeConfiguration.codplay` (`runtime/types.ts`). Les options
  `runtime` du mode propriétaire sont `Partial<Omit<SightyRuntimeConfiguration,
  'root' | 'instanceIds' | 'codplay'>>` : `plugins` y est donc admis.
- Pour le mode propriétaire, le registre de ports est créé dans le constructeur de
  `Sighty` avec l'owner, puis passé au runtime (`SightyRuntimeOptions`, à côté de
  `owner`) ; pour la forme auteur, il est créé dans `createRuntimeState` avant
  `new CodPlay`. Le runtime et les services le lisent par `state`.
- Envoi : `context.send(sceneKey, eventime, target)` (`types.ts`, `target`
  obligatoire) appelle `RuntimeSceneEventGateway.sendToActiveScene`
  (`runtime/scene-event-gateway.ts`), qui choisit la binding unique de la clé et
  lève « ambiguë » ou « n'est pas active ».
- Publication : `RuntimeBindingManager.openBinding` abonne la binding à
  `instance.events.onEvent` ; `receivePublicEvent(binding, event)` construit
  `SightyPublicEvent = { name, sourceSceneKey?, timeMs?, data? }`, le publie et le
  met en file de routage ; `closeBinding` appelle le nettoyage enregistré dans
  `state.bindingCleanups`.
- Registre des scènes : `SceneRegistry` (`runtime/scene-registry.ts`), entrées
  immuables `SceneEntry` remplacées par `put` ; c'est là que s'ajoute la nature
  « plugin » et l'`id` du perso.
- Occurrences : `runtime/scene-occurrences.ts`, `replaceInstance` crée la nouvelle
  occurrence avant de détruire l'ancienne.
- Exports publics : `src/index.ts` (voir `public-events.ts` pour la forme).

**Elcé (`elce/src`).**
- `core/reading/reading-runtime.ts` construit `new Sighty({ scenario, runtime:
  configuration })` ; `LearningPlayer` (`mods/learning/reading/learning-player.ts`,
  construction du runtime vers les lignes 104-128) fournit `codplay.engine = {
  ...ELCE_ENGINE_CAPABILITIES, idle: false, diagnosticOutput }`. La liste de
  plugins s'ajoute à ces options `runtime` (clé `plugins`).
- `player/elce-player-engine.ts` reste l'engine partagé Rive/HTML et exporte
  `ELCE_ENGINE_CAPABILITIES`, `engineCapabilities` et `codplayOptions`.
  `mods/learning/reading/learning-player-engine.ts` ajoute les capacités de
  compilation du plugin Learning, `runtimeOptions` et le même `codplayOptions`.
  `LearningPlayer` et `learning-scenario-exporter.ts` utilisent cette config
  Learning ; `QuizHuntPlayer` et `quiz-hunt-sighty-exporter.ts` gardent l'engine
  partagé sans dépendance au mod Learning.
- Messages vers la scène menu : `openMenuDrawer` et `closeMenuDrawer`
  (`reading/learning-scenario-actions.ts`, ≈ l.92-122) envoient avec le `target`
  `{ scope: 'story', storyId: 'main' }` ; `sendMenuStates` (≈ l.665-715) envoie
  `elce:presentation:menu-page:<pageId>` `{ attr }` et, pour la scène menu seulement
  (`withChapters` faux), jamais d'état de chapitre.
- Données du modèle : `buildSummaryEntries(document, scope)` (exportée) et
  `createSummaryTree(document, entries, scope)` (privée à exporter, ainsi que son
  type `SummaryTreeEntry` = page `{ entry }` | chapitre `{ id, title, entry?,
  children }`), dans `mods/learning/organization/reading/learning-summary-scene-builder.ts` ;
  `SummaryEntry = { id, title, pageId, kind, parentChapterId }` ; `title` est une
  `ElceTextValue` (texte brut ou texte riche). `plainTextFromValue` donne le
  libellé brut. `menuPageStateAttributes(page)` est exportée.
- `inlineSegments(nodes, …)` (`mods/learning/inline-text/learning-inline-text-scene.ts`,
  privée à exporter) renvoie `InlineSegment` : `text { html }`, `link { pageId,
  label, presentation, marks }`, `evaluation-result`, `list`.
- Réglages : `editorSettingsResolver.resolvePlayer().navigation.summaryDrawerMotion`
  (déjà lu par `summaryScenes`) et `document.data.summary` (`title`, `description`,
  `showAtRoot`, `displayMode`).

#### Lot A — Sighty (`packages/sighty`)

**A1 — Qualifier le circuit (prototype jetable) — Fini.** Le prototype des points d'entrée
de Sighty (registre de ports, remise, publication) n'est pas conservé : il est refait
proprement en A2 à A4, seul le test reste. Dans
`packages/sighty/tests/plugin-circuit.spec.ts` : une définition de composant externe minimale
dont la classe étend `BaseHTMLComponent`, une scène à un perso de ce type
(`initial.move: '@root'`) montée dans un slot du layout par le graphe de vues, un
test qui joue le rôle du scénario. Vérifier cinq points (aucun ne concerne
l'horloge, le Seek ou `update`) :
1. **Hôte.** La classe de définition reçoit la racine matérialisée à `initialize()` ;
   elle y reste tant que la scène est montée, y compris après un reset Sighty de la
   scène porteuse (`sendToExistingSceneOccurrences`), un `play` ou un Seek de cette
   scène et un redimensionnement ; la destruction de la scène détruit le plugin ;
   si la racine est recréée, arrêt et rapport.
2. **Adressage et nature du destinataire.** Sighty appelle `receive` du port depuis
   une action du scénario, par la clé de la vue ; la nature « plugin » vient de la
   définition enregistrée (le `type` du perso de la scène compilée) ; un champ
   d'`eventime` autre que `name` et `data`, ou un nom hors `receives`, est refusé
   avec un message explicite (tests : clé de plugin, clé de scène, clé absente,
   champ ou nom refusé) ; les actions d'Elcé restent inchangées.
3. **Rattachement du port.** Sighty connaît les définitions de plugin par l'option
   `plugins` (1.2) et rattache le port à la clé par l'`id` du perso (« Rattachement
   du port ») ; `initialize()` a inscrit le port quand `runtime.initialize()` se
   termine, sinon la mise en file livre dans l'ordre les messages qui précèdent ;
   pendant un `replace-scene`, deux ports coexistent et le plus récent reçoit ; le
   tout dans `packages/sighty` seulement.
4. **Émission.** Un message émis par le port est publié à `runtime.events.onEvent`
   avec la clé de la scène du plugin, route une action et traverse une garde, avec
   ses données ; un nom hors `emits` est écarté avec avertissement ; aucun
   consommateur (garde, action, route) n'exige `timeMs`.
5. **Export.** Un export autonome (`--standalone --engine-config`) charge la scène
   (données) et la définition (engine du site), et Sighty reconnaît la clé comme
   plugin depuis le paquet chargé ; le plugin fonctionne.
Consigner chaque résultat dans la section 6. Si un point n'est pas atteignable sans
modifier `packages/codplay`, arrêt : rapport (preuve, circuit consommateur examiné,
raison pour laquelle l'appelant ne peut pas corriger) avant toute autre étape.

**A2 — Contrat, configuration et déclaration — Fini.** `src/plugins/plugin-port.ts`
(message, port de dialogue, interface déclarée), `plugin-config.ts` (noms par
défaut des messages de contrôle et de données, réglables par option) ; option
`plugins: { register?, override? }` de `SightyRuntimeConfiguration`
(`src/runtime/types.ts`, relayée par `src/sighty.ts`), au format de
`CodPlayCapabilityGroup` ; exports dans
`src/index.ts` comme `public-events.ts`.

**A3 — Définition et enregistrement — Fini.** `src/plugins/plugin-definition.ts` :
`createPluginDefinition({ type, interface, createPort, validateInitial? })` renvoie
la définition de plugin. `src/plugins/plugin-components.ts` :
`createPluginComponents(plugins, registry?)` dérive de chaque définition la
`RuntimeComponentDefinition` (`modules: []`, `declaredServices` des trois
services, classe étendant `BaseHTMLComponent` dont `render()` renvoie la racine,
`initialize()` appelle `createPort(this.node, this.perso.initial, this.perso.id)`
et inscrit le port dans `registry`, `destroy()` le détruit et le retire, `update`
vide). Sans `registry`, la définition est de compilation seule : type et
`validateInitial` valides, classe jamais instanciée ; c'est celle que le module
engine-config du site place dans `engineCapabilities`. Avec `registry`, c'est celle
que Sighty ajoute aux options CodPlay (règle `register` / `override` de « Déclaration
des plugins »), par une fonction unique appelée aux deux endroits de construction de
l'owner (points d'ancrage). `src/plugins/plugin-port-registry.ts` :
`PluginPortRegistry`, classe tenant les ports par `id` de perso. Un `type` en doublon
dans `plugins` est refusé sauf `override`.

**A4 — Aide de scène et destinataire — Fini.** `src/plugins/plugin-scene.ts` :
`createPluginScene(...)` (1.2) qui produit la scène minimale (un perso `{ id, type,
initial }`, `id` dérivé de `sceneId`), valide son entrée à la frontière et renvoie une
`SceneDoc<string>` directe (forme de `SightySceneSourceValue`), sans marque ni interface. Le registre des scènes
de Sighty déduit la nature « plugin » du `type` du perso unique de la scène
compilée, par rapport aux définitions de plugin connues (A3), établit la
correspondance `id` de perso → clé de scène (doublon refusé) et tient le registre
des ports (inscription à `initialize()`, retrait du seul port qui se détruit,
plusieurs ports par `id` le temps d'un remplacement, port le plus récent vivant
pour l'envoi, file d'attente avant inscription). Deux points d'entrée :
`runtime/scene-event-gateway.ts` (`sendToActiveScene`) s'y réfère pour les messages
entrants : pour une clé de plugin il appelle `receive` du port avec `name` et
`data`, refuse les autres champs de l'`eventime` et les noms hors `receives`, et ignore
`target` ;
pour une clé de scène il garde son comportement. `runtime/binding-manager.ts`
(`openBinding`, `closeBinding`, `receivePublicEvent`) reçoit les messages sortants
(abonnement au port, filtre `emits`, même chemin de publication et de routage que
les événements CodPlay). Tests dans
`plugin-scene.spec.ts` : forme de la scène, noms dupliqués,
données non sérialisables, `id` de plugin en doublon entre deux scènes, deux ports
sous un même `id` pendant un remplacement, message en file avant inscription,
destinataire plugin et scène, champ ou nom refusé, message sortant publié, routé
et écarté après fermeture de la binding.

**A5 — Tests d'intégration — Fini.** `plugin-integration.spec.ts` : deux plugins
indépendants dont le retrait d'un seul laisse l'autre ; un plugin d'illustration
qui n'émet que `score`, `time`, `success`, `failure` et dont une action de scénario
réagit ; un plugin `url` d'illustration qui reçoit une adresse par un message de
données. Ces tests prouvent le circuit commun, pas le Sommaire.

**A6 — Export et spécification — Fini.**
`tools/scenario-export/tests/plugin-package.spec.mjs` exporte avec le vrai CLI
une scène produite par l'aide, charge le paquet autonome avec la définition en
configuration engine et vérifie la réception après `runtime.initialize()`.
`authoring-library-spec.md` est le contrat propriétaire de l'API et de l'export
Sighty ; aucun `packages/sighty/specs/sighty-export-spec.md` n'existe, donc aucun
second contrat n'est créé.

#### Lot B — Sommaire d'Elcé (`packages/elce`)

**B1 — Rendu pur — Fini.** (aucun import Elcé, CodPlay ni Sighty). Dossier
`packages/elce/src/mods/learning/organization/reading/summary-menu/` : fichiers
`summary-menu-model.ts`, `summary-menu-renderer.ts`, `summary-menu-drawer.ts`
(tiroir et transition CSS), `summary-menu-icons.ts`. Le binder existant reste
l'unique propriétaire du focus, de l'ARIA et du breakpoint ; le bouton du layout
émet l'ouverture sans écrire lui-même `aria-expanded`. Le renderer conserve
ses sélecteurs DOM et ne crée pas de second circuit. Avant de
coder, relever le DOM de la scène menu actuelle sur un document de test (tiroir,
panneau, titre, description, bouton Sommaire, une entrée par type, un chapitre non
cliquable, une entrée verrouillée, une active) et le consigner, normalisé, dans le
test comme référence (le test possède sa fixture). Relever aussi : l'effet net de
`elce:presentation:menu` (`add` et `remove` valent tous deux
`elce-player-menu-state`), la durée et l'accélération réelles du tiroir, le
comportement d'un clic sur une entrée refusée par une garde (le tiroir se ferme),
les attributs posés par `elce:presentation:menu-all-locked` et `menu-all-authored`.
Le rendu produit les mêmes classes et identifiants que la scène, y compris ceux que
`bindLearningMenuDrawer` et `learning-layout-style.ts` emploient. Tests : parité de
structure et d'attributs avec la référence ; clic → message ; messages d'état →
attributs sans création de nœud ; un message reçu n'émet jamais (l'émission suit
seulement un geste de l'utilisateur, y compris pour `elce:menu:drawer:close` reçu
alors que le tiroir est déjà fermé) ; tiroir ouvert/fermé, Échap, piège de focus et
seuil 800 px sont exercés avec `bindLearningMenuDrawer` sur le DOM du plugin ;
1500 nœuds : une mise à jour de cinq entrées modifie cinq entrées
(`MutationObserver`) et ne recrée ni l'icône ni les entrées inchangées.

**B2 — Fournisseur Elcé — Fini.** (A1 à A4 réalisées ; D5 appliquée).
`summary-menu-provider.ts` : `createPort(host, options, id)` qui monte le rendu de
B1 dans l'hôte et le relie au port ; définition de plugin `elce-summary-menu`
(`createPluginDefinition`, avec l'interface du Sommaire de la section 5 et son
`validateInitial`). Dans `mods/learning/reading/learning-player-engine.ts` :
`LEARNING_PLUGINS`, `LEARNING_ENGINE_CAPABILITIES.components` complété par
`createPluginComponents(LEARNING_PLUGINS)` (définitions de compilation seule) et
`runtimeOptions = { plugins: { register: LEARNING_PLUGINS } }`. Cet engine
compose les capacités de `player/elce-player-engine.ts` sans ajouter de
dépendance Learning à Quiz Hunt. `LearningPlayer` utilise les deux options.
`summary-menu-scene.ts` : `createSummaryMenuScene(document, motion)`, qui appelle
`createPluginScene` avec les options du modèle. `summary-menu-model-builder.ts` :
document → options du plugin (D3, D5) : un nœud `page` par
`SummaryTreeEntry` page (`id` = `entry.id`, `pageId`, `label` =
`plainTextFromValue(entry.title)`), un nœud `chapter` par chapitre (`id`,
`heading` = segments de `inlineSegments` sur `title` quand c'est un texte riche,
sinon un segment `text` échappé ; `target` = `{ pageId, label }` de `entry` quand
le chapitre est cliquable ; `children`), `title` et `description` de
`document.data.summary` convertis de même, `showSummaryLink` =
`summary.showAtRoot`, `motion` = `summaryDrawerMotion`. Exporter
`createSummaryTree`, `SummaryTreeEntry` et `inlineSegments` sans changer leur code.

**B3 — Remplacement de la source de scène — Fini.** (après B2 ; A1 à A6
réalisées et vérifiées).
1. `learning-scenario-builder.ts` : l'entrée `SUMMARY_MENU_SCENE` de
   `summaryScenes()` vient de `createSummaryMenuScene` ; `SUMMARY_SCENE` garde
   `buildSummaryScene(document, 'root', …)`.
2. `learning-summary-scene-builder.ts` : supprimer la présentation `menu`
   (`createMenuDrawerPersos`, `createMenuClosePerso`, `createMenuSummaryPerso`,
   `createEntryListMarkup`, branches `menu` de `buildSummaryScene`,
   `createSummaryMarkup`, `createEntryPerso`, `createEntryMarkup`, paramètre
   `drawerMotion`) après vérification qu'aucun autre appelant ne les emploie.
3. Tests existants à adapter à la nouvelle racine DOM du menu :
   `learning-player.test.ts`, `learning-scenario-builder.test.ts`,
   `learning-player-document-change.test.ts`, `learning-preview-session.test.tsx`,
   `popup-player-auto-sync.test.tsx` ; `learning-presentation-dispatcher.test.ts`
   reste. `bindLearningMenuDrawer` garde l'unique propriété du focus, de l'ARIA
   et du breakpoint ; il traite aussi `MENU_SUMMARY` comme une fermeture.
   `learning-layout-scene-builder.ts` ne projette pas `aria-expanded`, pour éviter
   un second propriétaire lors des messages responsive.
   `learning-scenario-actions.ts`, `learning-presentation-service.ts`, le
   planificateur et le répartiteur ne sont pas modifiés.

**B4 — Parité et mesure — En cours.** Les tests de B1 couvrent 1500 nœuds et le
lecteur réel a été exercé sur le document « Histoire de l’amiante », qui contient
12 pages. La mesure navigateur à 1500 pages (ouverture, rafraîchissement de
quelques entrées et coût) manque ; l’ancienne mesure « 1501 entrées, 1499
verrouillées » reste à remplacer dans le plan de réalignement, étape 8. Ne pas
déduire cette mesure du test de renderer. `npm run check:architecture` passe.
Si la mesure le justifie, ouvrir un lot distinct pour alléger le circuit d'envoi
des états ; il n'est pas dans ce plan.

**B5 — Repliement (D4 : déplié par défaut) — A relire.** D4 retient la case de
configuration, mais ne précise pas le geste dans le menu qui replie un chapitre
ni si l'état est indépendant pour chaque chapitre. Clarifier ce comportement
avant de modifier le profil, l'éditeur, le modèle du plugin ou leurs tests.
Après clarification : spécifier l'option dans `summary-profile-spec.md` et
`organization-editor-spec.md`, ajouter la case par le circuit de commandes et
d'unités existant (unité `document`), passer l'indicateur dans les options du
plugin et tester les états replié/déplié, le focus et 1500 pages.

**B6 — Spécifications et plans — En cours.** Les contrats vérifiés sont à jour
dans `summary-profile-spec.md`, `player-preview-spec.md` et `sighty-export-spec.md`.
Après B4, mettre à jour le plan de réalignement ; après B5, compléter
`organization-editor-spec.md`. Retirer ce plan seulement quand ces étapes et
leurs critères d'acceptation sont clos. Une spécification ne décrit que le
comportement implémenté et vérifié.

### 8. Validation

- Depuis `packages/sighty` (jamais depuis la racine) : `plugin-circuit.spec.ts`,
  `plugin-scene.spec.ts`, `plugin-integration.spec.ts`, `tools/scenario-export/tests/cli.spec.mjs` et
  `tools/scenario-export/tests/plugin-package.spec.mjs`, puis typecheck, suite
  complète et build du paquet.
- Depuis `packages/elce` : tests ciblés `summary-menu/*`, les cinq fichiers listés à
  l'étape B3.3, `learning-presentation-dispatcher.test.ts` ; puis
  `npm run typecheck`, `npx vitest run`, `npm run check:architecture`,
  `npm run build`.
- `packages/codplay` : aucun fichier modifié (`git diff` vide sur ce dossier).
- Navigateur : Brave MCP connecté, application au premier plan, onglet
  sélectionné, `document.visibilityState` et `document.hasFocus()` vérifiés avant
  toute édition ; un seul onglet Elcé. Parcours : ouverture et fermeture du tiroir
  (souris, clavier, Échap), clic d'une entrée accessible, entrée verrouillée,
  bouton Sommaire, mobile et desktop, changement de taille à travers 800 px, Seek
  de la page, renommage et déplacement de page dans l'éditeur, preview, export
  SCORM, paquet Sighty exporté.

## Acceptation

- Deux widgets indépendants utilisent le même mécanisme d'accueil ; retirer
  ou remplacer l'un conserve l'autre et ne laisse aucun abonnement actif.
- Le Sommaire global garde ses états, ses refus d'accès, son comportement
  desktop/mobile et son focus ; les pages et leurs Sommaires ne régressent pas.
- Le Sommaire widget est visuellement et fonctionnellement identique au
  Sommaire de scène actuel sur un même document ; sur 1500 pages, son
  ouverture et une mise à jour de quelques entrées ne reconstruisent ni ses
  icônes ni les entrées inchangées.
- Le Calendrier illustratif affiche ses occurrences sans action d'item ; la
  même présentation en menu émet une seule intention par activation.
- Une action Sighty ouvre la scène attendue par le parcours normal, avec ses
  guards ; la réception d'un état met à jour le plugin sans qu'il émette de message.
- La racine hôte du plugin survit au resize, au masquage, au reset et au Seek de
  sa scène porteuse ; le retrait, le remplacement et la destruction de la scène
  détruisent le plugin (cycle de 1.2). Aucun état n'est reconstruit depuis le DOM.
- Preview et publication autonome livrent les styles et fournisseurs utiles.
  Les tests possèdent leurs fixtures, sans dépendre de démos.

Depuis chaque package modifié, lancer les tests ciblés du raccord, puis les
typechecks, tests et builds requis. Pour Elcé, ajouter `check:architecture`.
Les suites existantes à prolonger comprennent
`packages/sighty/tests/runtime-features.spec.ts` et les tests Sommaire/scénario
Elcé. Aucun test ne s'exécute depuis la racine du dépôt.
Valider ensuite le vrai parcours dans le navigateur connecté en suivant les
règles MCP/focus d'AGENTS. Les tests isolés ne certifient pas le montage.

Après réalisation et vérification, consolider les spécifications propriétaires
Sighty et Sommaire Elcé (aucune spécification CodPlay n'est modifiée). Les
décisions ouvertes restent dans ce plan ; la présente conception ne devient pas une
spécification de comportement livré.
