# Elcé — unités du document, magasin et lots de changements

## Rôle

Le noyau tient le document d'un mod comme un ensemble d'_unités_ indexées par
clé. Une unité est la plus petite partie du document qui a une identité et une
valeur propres. Un geste de l'auteur modifie des unités dans une _transaction_
et produit un _lot de changements_ : la liste des unités touchées, avec la
valeur avant et la valeur après. L'historique conserve ces lots.

Code : [`core/units/`](../src/core/units/).

## Clés et définitions

- Une clé est `<type>` pour une unité unique (`document`, `catalog`) ou
  `<type>:<id>` (`page:p1`). `unitKindOf` et `unitIdOf` lisent ses deux parties.
- Un `<id>` suit `UNIT_ID_PATTERN` : lettres, chiffres, `-` et `_`, sans
  commencer par `-` ni `_`. Il ne contient donc ni `:` ni caractère à sens en
  HTML ou en CSS, et les générateurs l'interpolent sans échappement. Il est
  contrôlé une seule fois, à la lecture du document (`assertUnitId`) ; la forme
  est déjà garantie en aval.
- Une `UnitDefinition` décrit un type : son nom et une validation de la
  valeur, faite sur l'unité seule. Écrire une unité d'un type inconnu, ou dont
  la validation échoue, lève une erreur.

## Magasin et transaction

`UnitStore` est mutable. Il n'est modifiable que par `transact(travail)` :

- le travail lit et écrit par clé (`read`, `write`, `remove`) ;
- `transact` renvoie le résultat et le lot. Le lot ne contient que les unités
  dont la valeur finale diffère de la valeur initiale (comparaison par
  référence) ;
- si le travail lève une erreur, toutes les unités écrites sont remises dans
  leur état initial, version comprise, puis l'erreur est relancée ;
- chaque unité réellement modifiée reçoit une version qu'aucune unité n'a eue :
  une unité supprimée puis recréée n'est jamais confondue avec son état passé ;
- hors transaction, le magasin n'expose que des lectures (`read`, `has`,
  `version`, `keysOfKind`, `currentRevision`) ;
- `revert(lot)` applique les valeurs avant, `replay(lot)` les valeurs après ;
  chacun produit son propre lot sur les mêmes clés ;
- `counters` compte les unités lues et écrites par les transactions, pour
  mesurer un geste.

`composeBatches(premier, second)` réunit deux lots successifs : chaque unité
garde sa valeur avant du premier et sa valeur après du second ; une unité qui
revient à sa valeur initiale disparaît.

## Règles d'unités

Une `UnitRule` déclare un nom, les types d'unités qui la déclenchent et un
contrôle. `UnitRuleSet.evaluate(lecteur, lot)` n'exécute que les règles dont un
type déclencheur figure dans le lot, et leur transmet les seuls changements de
ces types, avec valeurs avant et après : une règle peut ignorer la partie
qu'elle garde quand celle-ci n'a pas changé. Les autres unités se lisent par le
lecteur. `evaluatedCount` compte les contrôles exécutés. Évaluées dans la
fonction de travail d'une transaction, une règle qui lève une erreur annule les
écritures. Les mods qui n'ont pas encore migré leurs commandes gardent leur
contrôle global.

## Magasin d'un document

`DocumentUnitStore<TDocument>` associe un `UnitStore` à un `DocumentUnitCodec`
fourni par le mod :

| Membre du codec | Rôle |
| --- | --- |
| `definitions` | Les types d'unités du mod |
| `writeAll` | Écrit toutes les unités d'un document |
| `read` | Assemble le document à partir des unités |
| `rebaseMediaMerge` | Réécrit un lot après la fusion d'un média en double |
| `createdMediaIds` | Liste les médias qu'un lot a ajoutés |

`view()` assemble et met en cache le document complet à la révision courante
du magasin. Le codec n'est relu qu'après un changement d'unité et à la
prochaine demande explicite de cette vue. Les traitements de commandes,
l'historique et l'application d'un patch travaillent directement sur les
unités ; ils ne demandent pas `view()`. `applyPatch()` applique les unités
publiées par le serveur en un seul geste, sans historique.

## Prévisualisation

Le protocole de prévisualisation applique les patchs à un magasin initialisé
depuis l’instantané d’ouverture. Les lecteurs Learning et Quiz Hunt lisent
les unités concernées pour préparer les scènes. Learning utilise aussi
l’organisation du scénario pour préparer les opérations de vues. La vue
complète est réservée aux ouvertures, reprises et exports.
Les règles de reprise sont décrites dans les spécifications
[Learning](player-preview-spec.md#mises-à-jour-par-unités) et
[Quiz Hunt](quiz-hunt-mod-spec.md#prévisualisation-par-unités).

## Unités de Learning

Définies par [`learning-unit-definitions.ts`](../src/mods/learning/units/learning-unit-definitions.ts),
réparties par [`learning-unit-projection.ts`](../src/mods/learning/units/learning-unit-projection.ts) :

| Clé | Contenu |
| --- | --- |
| `document` | Tout ce qui n'est pas une liste : nom, apparence, sommaire, profil, transitions, couleurs |
| `scenario:root`, `scenario:<chapterId>` | Entrées ordonnées de la racine, d'un chapitre |
| `catalog` | Identifiants des pages et BDC du catalogue |
| `chapter:<id>` | Un chapitre sans ses entrées |
| `page:<id>`, `bdc:<id>`, `media:<id>` | Une page, un BDC, les métadonnées d'un média |

Les listes de pages, BDC, chapitres et médias suivent l'ordre de création des
unités. Un chapitre non modifié garde son identité d'objet entre deux vues.

Quiz Hunt utilise les mêmes familles d'unités, propres au mod :
`document`, `scenario:root`, `scenario:<chapterId>`, `catalog`,
`chapter:<id>`, `page:<id>`, `bdc:<id>` et `media:<id>`. Le document porte
l'identité, le nom, l'apparence et les réglages du jeu ; les unités de scénario
portent les listes ordonnées. Le codec est
[`quiz-hunt-unit-codec.ts`](../src/mods/quiz-hunt/units/quiz-hunt-unit-codec.ts)
et sa projection est
[`quiz-hunt-unit-projection.ts`](../src/mods/quiz-hunt/units/quiz-hunt-unit-projection.ts).

## Commandes sur unités (Learning)

[`LearningCommandProcessor`](../src/mods/learning/commands/processing/learning-command-processor.ts)
applique une commande dans une seule transaction : le traitement lit et écrit
des unités par `LearningTransaction` (`document()`, `page(id)`, `bdc(id)`,
`catalog()` et leurs écritures), puis `UnitRuleSet` évalue les règles des types
d'unités écrits ; une règle qui échoue annule la transaction. Chaque type de
commande a son traitement : le processeur reçoit une table
(`CompleteLearningCommandHandlers`) que le compilateur refuse si un type manque.

| Famille | Unités écrites | Traitements |
| --- | --- | --- |
| Réglages du document : nom, sommaire, profil, transitions, apparence, palette | `document`, ou la page ou le BDC ciblé pour l'apparence | [`document-settings-handlers.ts`](../src/mods/learning/commands/handlers/document-settings-handlers.ts) |
| Section : texte, transitions, suppression | La Section, les BDC qu'elle possède et que son texte retire, la page ou le catalogue qui les portait | [`section-handlers.ts`](../src/mods/learning/commands/handlers/section-handlers.ts) |
| Chapitres : création, renommage, réglages d'évaluation, déplacement, suppression | Le chapitre (`chapter:<id>`, `scenario:<id>`) et la liste d'entrées de son parent (`scenario:root` ou `scenario:<parent>`) | [`chapter-handlers.ts`](../src/mods/learning/commands/handlers/chapter-handlers.ts) |
| BDC : création, déplacement, retrait au catalogue, suppressions (Question, Résultat, Carousel, Sommaire, Carte, Graphe, Avatar, catalogue) | Le BDC, les BDC qu'il possède, et le seul porteur qui le tenait ou le reçoit (page, catalogue ou Carousel parent) | [`bdc-handlers.ts`](../src/mods/learning/commands/handlers/bdc-handlers.ts), [`bdc-creation.ts`](../src/mods/learning/commands/handlers/bdc-creation.ts), [`bdc-placement.ts`](../src/mods/learning/commands/handlers/bdc-placement.ts) |
| Ancres : création, rattachement, déplacement, retrait, retour au catalogue | La Section (par `updateSectionUnits`), la Carte ou le Graphe ancré, et le catalogue ou le média concerné | [`anchor-handlers.ts`](../src/mods/learning/commands/handlers/anchor-handlers.ts) |
| Contenu d'un BDC : Question, Résultat, Carousel, Carte (contenu, disposition), Graphe (contenu, disposition), Liste | Le BDC ; une Carte dont le message cesse de citer une Liste supprime cette Liste | [`content-handlers.ts`](../src/mods/learning/commands/handlers/content-handlers.ts) |
| Avatar : contenu, prise, mot associé à une carte | L'Avatar, les Carousels de sa page dont les associations changent, le média de la prise | [`avatar-handlers.ts`](../src/mods/learning/commands/handlers/avatar-handlers.ts) |
| Médias : ajout, illustration de Carte ou de Question, fond du Sommaire, fusion | Le média, et le BDC ou le sommaire qui le désigne ; la fusion lit tous les BDC pour trouver ceux qui désignent un doublon | [`media-handlers.ts`](../src/mods/learning/commands/handlers/media-handlers.ts) |
| Pages : création, renommage, sortie anticipée, déplacement, retrait au catalogue, suppression | La page seulement si elle change ; la liste d'entrées de l'ancien et du nouveau parent (ou le catalogue) ; à la suppression, les BDC de la page | [`page-handlers.ts`](../src/mods/learning/commands/handlers/page-handlers.ts) |

Un chapitre garde l'index de ses pages directes (`pageIds`) aligné sur ses
entrées ; [`scenario-entries.ts`](../src/mods/learning/commands/handlers/scenario-entries.ts)
lit et écrit les entrées de la racine ou d'un chapitre en maintenant cet index.
`LearningTransaction.scenarioTree()` assemble les seuls chapitres et les entrées
de la racine, ce que lisent les contrôles de profondeur et de parenté : son coût
suit le nombre de chapitres, jamais celui des pages.`page.create` écrit la page, son premier BDC et la liste qui la porte ;
sans nom, le nom automatique se déduit des noms des pages existantes, seul cas
où une commande lit toutes les pages.

La suppression d'un BDC (`deleteBdcUnits`) retire son unité et celles qu'il
possède (vues d'un Carrousel, cartes d'un Résultat, ancres et Listes référencées
par son contenu), puis ne modifie que la page ou le catalogue qui le portait, le
Carrousel parent et, pour un Avatar, les Carrousels de sa page.

Règles de [`learning-unit-rules.ts`](../src/mods/learning/commands/rules/learning-unit-rules.ts) :

| Règle | Type déclencheur | Contrôle |
| --- | --- | --- |
| `document-appearance` | `document` | Palette personnalisée et apparence du projet, si elles ont changé |
| `page-appearance`, `bdc-appearance` | `page`, `bdc` | Apparence locale, si elle a changé ; seule une Carte accepte un dégradé |
| `bdc-payload` | `bdc` | Contenu conforme au type du BDC, et ce qu'il désigne (page, média, Avatar) existe et convient |
| `bdc-children` | `bdc` | Les BDC qu'il possède existent, ont le bon type et le désignent comme parent |
| `bdc-placement` | `bdc` | Une page, le catalogue ou le parent qui le possède le tient |
| `bdc-profile-references` | `bdc` | Ses textes ne nomment que des propriétés du profil |
| `scenario-structure` | `scenario`, `chapter` | Chaque chapitre a une entrée unique ; l'index des pages directes d'un chapitre suit ses entrées ; dans une liste d'entrées, rien n'est en double, et chaque entrée ajoutée désigne une page du scénario qui pointe son parent et n'est pas au catalogue, ou un chapitre dont le sous-arbre respecte la profondeur maximale et l'imbrication des chapitres Évaluation ; une page sortie de la liste a un autre emplacement |
| `page-placement` | `page`, `catalog` | Une page est au catalogue sans chapitre, ou listée une fois par son parent ; ses BDC existent, lui appartiennent et n'ont pas de parent BDC ; un BDC ajouté au catalogue existe et n'a ni page ni parent |
| `page-content` | `page`, `bdc` | Une seule Question par page, contenu accepté par une Diapo, validité de la Question et de son média, pour les pages écrites et celles des BDC écrits |
| `summary-profile` | `document` | Sommaire et profil cohérents ; évaluée sur le document assemblé seulement si le sommaire ou le profil ont changé |
| `profile-targets` | `scenario`, `chapter`, `page`, `bdc`, `media` | Média de fond du Sommaire présent et image ; cibles des règles de visibilité présentes après une suppression ; règles de lecture (cibles, unicité, absence de cycle) après une suppression ou un changement d'ordre, si le profil en définit |
| `name-profile-references` | `chapter`, `page` | Le nom d'un chapitre ou d'une page, s'il a changé, ne nomme que des propriétés du profil |

Les contrôles par unité (BDC, page, apparence, profil) sont aussi ceux de la
passe globale `assertDocumentInvariants`, qui valide un document lu depuis le
disque ou le serveur et sert d'oracle aux tests ; aucune commande ne l'appelle.

## Commandes sur unités (Quiz Hunt)

`QuizHuntCommandProcessor` applique chaque commande dans une transaction sur
les unités qu'elle possède. Il initialise à l'ouverture ses index de
relations, évalue les règles d'unités avant validation et vérifie les lots
reçus avec ces mêmes règles. Les commandes et la fusion de média n'assemblent
pas le document ; les listes et enregistrements ciblés se lisent par clé.
[`quiz-hunt-command-units.test.ts`](../src/mods/quiz-hunt/commands/quiz-hunt-command-units.test.ts)
vérifie notamment le renommage d'une page sans appel à `view()` et les lots de
chaque famille de commande.

## Contrôleur et historique

Le contrôleur XState garde uniquement le `DocumentUnitStore` dans son contexte
(`units`), sans document assemblé courant. Une commande, une fusion de média
confirmée par le serveur, Annuler, Rétablir et un patch reçu écrivent dans ce
magasin. Le remplacement du document (ouverture, restauration, synchronisation)
en crée un nouveau. Les opérations qui prennent explicitement un document
complet obtiennent leur vue au point d'appel.

L'historique ([`document-history.ts`](../src/core/history/document-history.ts))
conserve, par geste, le lot, la sélection avant et la sélection après. Annuler
applique les valeurs avant du lot, Rétablir les valeurs après. Les saisies
regroupées dans les 500 ms fusionnent leurs lots par `composeBatches`. Un geste
dont le lot est vide n'est pas enregistré. Les médias à garder pour Annuler et
Rétablir sont ceux que les lots de l'historique ont ajoutés. Une fusion de
média réécrit les lots de l'historique par `rebaseMediaMerge`.

## Abonnement aux lots et rendu par région

Chaque lot validé par le contrôleur est publié avant son instantané. Un
consommateur qui se limite à certaines unités n'a donc pas à comparer des
documents :

- [`ControllerUnitChangeSource`](../src/core/units/controller-unit-change-source.ts)
  expose les lots du magasin du contrôleur courant (`UnitChangeSource`) ;
  un lot nul signale un remplacement du magasin (ouverture, restauration,
  synchronisation) ;
- [`RelevantUnitChanges`](../src/core/units/relevant-unit-changes.ts) retient
  qu'un lot a touché une des familles d'unités suivies (`unitKindOf` de la clé),
  une clé suivie exactement, ou qu'il est nul, puis rappelle son abonné après
  l'instantané suivant du contrôleur, quand les unités lues sont à jour. Un lot
  qui ne touche aucune sélection suivie ne coûte rien.

Une région isolée
([`isolated-region.tsx`](../src/core/authoring/layout/isolated-region.tsx),
[`isolated-region-facade.ts`](../src/core/authoring/layout/isolated-region-facade.ts))
est un sous-arbre de rendu propre : elle a sa racine Remix, qu'un rendu du
parent ne redessine pas. Ses propriétés sont les familles d'unités et les clés
exactes suivies, une signature (les valeurs d'interface hors document dont
dépend l'affichage), un abonnement optionnel à un état d'interface sélectionné
et la fonction de rendu, qui lit la vue courante chez son propriétaire. Une
famille suit toutes les unités de son type ; une clé, par exemple `bdc:b1`, ne
suit que cette ressource. La région rebinde ces sélections si ses clés, ses
types ou son abonnement changent. Elle se redessine seulement quand un lot
touche une sélection suivie, quand l'état sélectionné change ou quand la
signature change. Le panneau Scénario suit `document`, `scenario`, `chapter` et
`page`, de sorte qu'une frappe dans un BDC (lots `bdc:`) ne coûte aucun rendu de
la liste. Une vue d'une ressource unique peut suivre `bdc:b1` sans suivre les
autres unités `bdc`.

## Tests de référence

- [`unit-store.test.ts`](../src/core/units/unit-store.test.ts) : lot, versions,
  retour arrière, validation, annuler/rétablir, compteurs.
- [`learning-document-identifiers.test.ts`](../src/mods/learning/document/learning-document-identifiers.test.ts) :
  refus à la lecture d'un identifiant de document, de chapitre, de page, de BDC ou
  de média qui n'a pas la forme d'identifiant d'unité.
- [`learning-unit-codec.test.ts`](../src/mods/learning/units/learning-unit-codec.test.ts) :
  aller-retour exact du document, identité des chapitres, unités écrites par
  une mise à jour de Section et par la création d'un chapitre et d'une page.
- [`document-history.test.ts`](../src/mods/learning/integration/document-history.test.ts) :
  regroupement, abandon de Rétablir, Annuler et Rétablir par le magasin.
- [`isolated-region.test.tsx`](../src/core/authoring/layout/isolated-region.test.tsx)
  vérifie l'abonnement aux familles et clés exactes, leur rebinding et le rendu
  d'un état d'interface sélectionné.
- [`learning-workspace.test.tsx`](../src/mods/learning/authoring/learning-workspace.test.tsx)
  vérifie dans le workspace assemblé qu'une mise à jour de Section garde le
  Scénario et les lignes BDC sœurs, tandis que le Style ciblé par la clé de
  Section reçoit la nouvelle valeur.
- [`learning-document-settings-units.test.ts`](../src/mods/learning/commands/learning-document-settings-units.test.ts) et
  [`learning-section-units.test.ts`](../src/mods/learning/commands/learning-section-units.test.ts) :
  unités écrites par commande, indépendance de la taille du document, rejet sans écriture.
- [`learning-page-units.test.ts`](../src/mods/learning/commands/learning-page-units.test.ts) :
  unités écrites par chaque commande de page et de chapitre, nombre d'unités lues
  indépendant du nombre de pages, réordonnancement sans réécriture de la page,
  rejets sans écriture.
- [`learning-bdc-units.test.ts`](../src/mods/learning/commands/learning-bdc-units.test.ts) :
  unités écrites par la création, le déplacement, le retrait et la suppression
  de BDC et par `page.create`, nombre d'unités lues indépendant du nombre de
  pages, rejets sans écriture.
- [`learning-anchor-media-units.test.ts`](../src/mods/learning/commands/learning-anchor-media-units.test.ts) :
  unités écrites par les opérations d'ancre et de média, fusion de médias.
- [`learning-content-units.test.ts`](../src/mods/learning/commands/learning-content-units.test.ts) :
  mise à jour de Question sur une unité, refus sans écriture.
- [`unit-rules.test.ts`](../src/core/units/unit-rules.test.ts) : déclenchement par
  type, comptage, annulation des écritures, valeurs avant et après.
- [`change-batch.test.ts`](../src/core/units/change-batch.test.ts) :
  composition de deux lots.
- [`relevant-unit-changes.test.ts`](../src/core/units/relevant-unit-changes.test.ts) :
  rappel après l'instantané seulement pour une famille suivie ou un lot nul.
- [`controller-unit-change-source.test.ts`](../src/core/units/controller-unit-change-source.test.ts) :
  lots du contrôleur courant, remplacement du magasin.
- [`controller-machine.test.ts`](../src/mods/learning/integration/controller-machine.test.ts) :
  sur 1500 pages, commande, Undo, Redo et patch reçu n'appellent pas le lecteur
  complet du codec ; les valeurs visibles et la sélection restent cohérentes.
- [`isolated-region.test.tsx`](../src/core/authoring/layout/isolated-region.test.tsx) :
  redessin pour une famille suivie ou une signature modifiée, aucun redessin sinon.
