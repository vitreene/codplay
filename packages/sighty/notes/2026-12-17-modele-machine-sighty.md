# Sighty — modèle de la machine à états

Note de conception. Elle rassemble ce que la conception de Sighty dit déjà de sa
machine et le met sous une forme que le code peut suivre ligne à ligne. Elle ne
crée aucune règle : chaque énoncé renvoie à sa source. Elle n'est pas la
spécification : celle-ci porte les règles au § 6.4 (voir « Ce que la
spécification porte »).

Sources : [première intention](./2026-07-28-sighty-premiere-intention.md)
(« Sighty est une machine à états, pas une fonction du temps »),
[composition et avancement](./2026-08-01-composition-et-avancement-evenementiel.md)
(« Le modèle de machine à états »), la
[spécification](../specs/authoring-library-spec.md) (§ 6.2, 6.3, 7.5) et le
[plan d'unification du circuit](../plan/2026-09-16-sighty-circuit-unification-plan.md)
(§ 1, 4.1 à 4.3).

## 1. Principe

La machine est le cœur de Sighty. Personne n'écrit son état autrement que par ses
commandes : pas de contournement. Sighty reprend les concepts d'une machine
XState sans être construit avec XState :

- un **état** est ce qui est monté à cet instant ; le scénario déclare les états
  et les transitions, un « strap » ne choisit que parmi les sorties déclarées ;
- un **événement** déclenche une transition ; un **contexte** porte les données
  de la machine ; une **garde** est la condition qui autorise ou refuse une
  transition ;
- les scènes sont des **acteurs invoqués** : l'entrée dans un état les invoque,
  la sortie les arrête, les conserve ou les remplace.

## 2. Ce qui est la machine et ce qui ne l'est pas

| Élément | Rôle | Propriétaire |
| --- | --- | --- |
| Scénario et index des vues | définition : états et transitions déclarés ; `mutate` l'édite | le scénario (hors de cette note) |
| Cycle de vie, admission | phases de la machine | la machine |
| Composition active | état de parcours : sélections, révision, chemin du layout | la machine |
| Contexte | données de la machine | la machine |
| Occurrences, liaisons, relations de montage | acteurs invoqués par l'état | leurs registres, liés à la composition par les règles du § 5 |

## 3. Les deux régions de phase

Une **région** est une sous-machine qui évolue indépendamment des autres dans la
même machine (en XState, les états parallèles). Chaque région a ses états, et
chacune est l'unique propriétaire de sa phase.

**Cycle de vie** : `created`, `initialized`, `destroyed`.

- `created` → `initialized` : l'initialisation, un reset ou une restauration
  réussissent (commande `markInitialized`).
- `initialized` → `created` : une initialisation ou une restauration échoue
  (commande `markCreated`).
- tout → `destroyed` : la destruction (commande `destroy`). `destroyed` est
  final : aucune commande n'en sort.
- Gardes : `initialized`, `destroyed`.

**Admission** : `ready`, `changing` (spec § 6.2, plan § 4.1).

- `ready` → `changing` : une intention qui peut modifier la composition obtient
  le verrou (`acquireTransition`). Si la région est déjà `changing`, l'intention
  est rejetée avec `false` ; elle n'est ni mise en attente ni rejouée.
- `changing` → `ready` : le détenteur du verrou le libère
  (`releaseTransition`), et lui seul.
- Les commandes discrètes qui ne changent pas de vue n'entrent pas dans cette
  région ; elles attendent dans la file unique.

## 4. Les données de la machine

**Composition active** : l'état de parcours. Elle est publiée entière ou pas du
tout (spec § 6.2 et 7.5 ; plan § 4.2 : le réconciliateur « commit la map de
composition » et « restaure l'état précédent en cas d'erreur »).

- `commitComposition(next)` publie une composition. La révision ne décroît pas.
- `clearComposition(layoutPath)` publie une composition vide, de révision
  suivante.
- `restoreComposition(previous)` remet une composition antérieure, sans règle de
  révision : c'est l'annulation.

**Contexte** : fourni à la construction, fusionné par les mises à jour de l'hôte,
remis à sa valeur initiale par `reset` (spec § 6.3 et 7.4).

- `patchContext(patch)`, `resetContext()`, `restoreContext(previous)`.

Lecture : `composition` et `context` sont lisibles par tous, jamais assignables.

## 5. Les acteurs invoqués et leurs règles

Règles posées par le plan (§ 1.4, § 4.3) :

1. Une occurrence est créée, liée et montée par un même cycle de vie. Sa
   destruction est une décision explicite de ce cycle, distincte du reset.
2. Une sortie logique ferme la liaison. Elle ne détache pas le montage par
   défaut : un montage reste tant que son hôte n'est pas repris par une entrée,
   remplacé par CodPlay, ou reconstruit.
3. Une occurrence compte quatre états distincts : préparée ou conservée ; active
   dans la composition ; conservée hors composition avec sa relation de montage ;
   effectivement détruite.
4. **Conséquence des états 3 et 4** : une relation de montage ne survit pas à
   l'instance qu'elle désigne. La destruction d'une instance abandonne donc,
   dans le même geste, les relations qui la désignent.
5. Un slot sans vue visible n'a pas de sélection : rien n'y est monté, même
   quand l'instance de sa scène reste vivante parce qu'une autre vue l'emploie
   (spec § 3). Cette règle porte sur la composition, pas sur la destruction ; elle
   n'est pas couverte par la règle 4.

## 6. Les gardes sur les événements de scène

Spec § 6.3 : un événement d'une scène **sortie** est abandonné avant publication
et avant tout effet. Une demande issue d'une liaison devenue obsolète est
abandonnée avant son effet (§ 6.2).

Une liaison est obsolète quand sa génération, sa sélection ou son occurrence ne
sont plus celles de la composition. Rien d'autre ne l'abandonne : une
transition en cours n'est pas un motif d'abandon. L'événement reçu pendant
qu'une transition prépare sa cible est publié, puis mis dans la file ; la
vérification de l'exécution décide de son effet.

## 7. Qui peut demander quoi

Les classes sont les actions et les services de la machine. Elles lui demandent
des transitions ; elles n'assignent rien. Cette table décrit ce que le code
demande aujourd'hui ; chaque commande n'a que les demandeurs listés.

| Classe | Commandes autorisées |
| --- | --- |
| Contrôleur (API publique) | `markInitialized`, `destroy`, `acquireTransition`, `releaseTransition`, `clearComposition` (à la destruction) |
| Gestionnaire de composition (réconciliateur) | `commitComposition`, `clearComposition`, `restoreComposition` |
| Gestionnaire de mutation | `markInitialized`, `markCreated`, `clearComposition`, `resetContext` |
| Restauration (retour arrière) | `markInitialized`, `markCreated`, `clearComposition`, `restoreComposition`, `resetContext`, `restoreContext` |
| Gestionnaire de navigation | `patchContext`, `resetContext` |
| Toutes les autres | lecture seule |

## 8. Ce que la spécification porte

Le § 6.4 de la [spécification](../specs/authoring-library-spec.md) reprend les
§ 1 à 6 de cette note : les concepts, les deux régions de phase, la composition
active publiée entière ou pas du tout, le contexte, les deux règles des acteurs
invoqués et la garde des événements de scène. Le § 6.2 y renvoie pour le verrou
d'admission.

Reste hors de la spécification le § 7 (qui peut demander quoi) : il décrit le
code, pas le comportement.

## 9. Application

Appliquée au code par étapes, chacune avec le typecheck et les tests Sighty
(136 tests au dernier passage).

| Étape | Contenu | État |
| --- | --- | --- |
| 1 | régions de phase dans la machine (§ 3) ; plus de booléen de phase dans l'état partagé | faite |
| 2 | composition et contexte possédés par la machine (§ 4) | faite : aucune écriture hors de ses commandes |
| 3 | une relation de montage ne survit pas à son instance (§ 5.4) | faite : toute destruction passe par `RuntimeSceneOccurrences`, qui fait abandonner les relations par `RuntimePresentationManager.releaseInstance` |
| 4 | garde sur les événements de scène conforme à la spec (§ 6), avec un test | faite : `tests/events-during-transition.spec.ts` |
| 5 | publication de la composition atomique par construction (§ 4) | faite : `synchronizeComposition` ne publie plus de composition vide entre deux ; la composition publiée reste la précédente jusqu'à `commitComposition`. Tests : `tests/composition-publication.spec.ts` |
| 6 | un propriétaire pour chaque groupe d'état restant | faite : voir ci-dessous |
| 7 | spécification enrichie | faite : § 6.4 |

**Propriétaires de l'état partagé.** `SightyRuntimeState` ne contient plus aucun
champ réassignable. Chaque partie a un seul écrivain.

| Partie | Propriétaire |
| --- | --- |
| phases, composition, contexte | `RuntimeNavigationStateMachine` |
| index des vues, scènes désignées, vue de départ, ancre initiale | `RuntimeViewIndex` (nouveau) : une dérivation immuable, publiée entière par `rebuild`, remise par `restore` |
| données des scènes | `SceneRegistry` |
| tables des occurrences | `RuntimeSceneOccurrences`, qui tient aussi ses abonnements de trace (`stopObserving`) |
| tables des liaisons | `RuntimeBindingManager` |
| générations déjà employées par slot | `RuntimeCompositionManager` (`forgetGenerations`, `captureGenerations`, `restoreGenerations`) |
| observateurs de slot | le contrôleur |

La génération du layout n'est plus un champ : elle n'a jamais pris d'autre valeur
que 0 (non monté) et 1 (monté), et la liaison du layout est rouverte, jamais
versionnée, par un reset ou un rechargement. C'est la constante
`LAYOUT_GENERATION` de `binding-manager.ts`.

**Découpages.** `RuntimeSceneResources` (préchargement et libération des
adresses, plan § 4.4 : « le preload reste dans un service de ressources
distinct ») sort de `scene-preparation.ts`, et `RuntimeNavigationGuards`
(conditions d'accès et de sortie, données et état lus par une condition) sort de
`navigation-manager.ts`. Aucun fichier de production ne dépasse 400 lignes.

**Écarts entre cette note et le premier état du modèle, constatés à
l'application.**

- La région de réconciliation (`transitioning` dans l'ancien code) est supprimée.
  Sa seule lecture était la garde des liaisons ; une fois celle-ci conforme au
  § 6, personne ne la lisait plus. Un état que personne ne lit n'a pas sa place
  dans la machine.
- Le test d'événement a mesuré la perte relevée en novembre (S4) : un événement
  de la scène de mise en page, émis pendant la résolution d'une scène à source
  différée, n'était pas publié. Un test témoin vérifie que le même événement,
  hors transition, l'est.
- `detachUnavailable`, qui abandonnait après coup les relations dont l'instance
  avait disparu, est supprimé : la règle 4 le remplace à la source.
  `detachEmptiedSlot` reste : il porte la règle 5.
- La composition n'est plus vidée puis remplie sur place pendant la
  réconciliation. Le double positionnement vide de `restoreComposition` dans
  `RuntimeCompositionManager` est supprimé avec elle.

**Ce que l'application ne change pas.** Le retour arrière d'une mutation reste
écrit à la main : `RuntimeRollback` capture et remet chaque partie une à une. Les
tables `instances`, `instanceSceneKeys`, `activeBindings` et `bindingCleanups`
restent des `Map` du type de l'état : leur écrivain unique est une convention
vérifiée par recherche des écritures, pas par le type.
