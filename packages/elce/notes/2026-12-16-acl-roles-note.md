# Elcé — contrôle d'accès par rôle et par mod

Note de discussion préalable à un plan. Elle décrit le modèle d'accès d'Elcé
dans un contexte où l'utilisateur arrive depuis l'application hôte
(e-prev-v3), puis propose un modèle de code.

Les ACL citées dans cette note (styles, chapitre, gestion des pages, quotas…)
sont des exemples. Elles illustrent le modèle sans en fixer la liste.

Vocabulaire :

- **ACL** (_Access Control List_, liste de contrôle d'accès) : règles qui disent
  qui peut faire quoi sur quoi.
- _capacité_ (terme proposé) : une action d'Elcé soumise au contrôle d'accès,
  par exemple « modifier le style d'un BDC ». Le mot « droit » est évité parce
  qu'Elcé l'emploie déjà pour le bail d'édition d'une fenêtre.
- _portée_ (terme proposé) : la partie du compte sur laquelle porte une règle —
  le compte, un document, un chapitre, une page ou un BDC.
- _compte_ (terme proposé) : l'espace Elcé d'une entreprise cliente, qui
  regroupe ses documents, ses paramètres et ses membres.
- _délégation_ (terme proposé) : ce qu'un auteur confie à un contributeur,
  une portée, un niveau d'accès et des capacités.

## 1. Principe : la co-construction

L'accès simultané n'est pas un travail collaboratif sur une même page. C'est
une co-construction : chacun travaille sur sa partie du document, avec son
rôle et ses limites. Une page n'est éditée que par une personne à la fois ;
les autres la voient en lecture seule.

## 2. Les niveaux d'accès

L'accès effectif d'une personne à une action résulte de trois niveaux
successifs. Chacun ne fait que restreindre ce que le précédent permet.

| Niveau | Décidé par | Porte sur |
| --- | --- | --- |
| Entrée dans Elcé et rôle | L'application hôte | Qui entre dans Elcé, et avec quel rôle Elcé |
| Mod | Le contrat de l'entreprise, géré par root | Ce que la variante d'Elcé propose à toute l'entreprise |
| Capacités et délégations | Elcé : capacités par rôle, délégations de l'auteur | Ce qu'une personne fait dans le compte |

Exemple : une entreprise sous contrat Learning n'a pas le BDC Avatar. Aucun
auteur de cette entreprise ne peut en insérer, et aucune délégation ne peut
l'ouvrir à un contributeur.

### 2.1 Entrée dans Elcé — application hôte

Un utilisateur accède d'abord à l'application hôte, puis vient dans Elcé.
L'hôte désigne qui entre dans Elcé et avec quel rôle Elcé. Elcé reçoit un
utilisateur, son entreprise et son rôle Elcé (par exemple « auteur ») ; il
n'a pas à savoir comment l'hôte a obtenu ce rôle, ni à connaître les rôles et
permissions propres à l'hôte.

L'attribution du rôle appartient à l'hôte ; ce que chaque rôle permet dans
Elcé est défini et géré par Elcé.

### 2.2 Mod — contrat de l'entreprise

Chaque entreprise cliente a accès à un mod selon son contrat. Le mod de
référence est Learning. Les mods complémentaires en sont dérivés : d'abord un
mod démo, plus tard un mod avancé. Le BDC Avatar est le candidat d'un mod
avancé.

Ces mods partagent le même modèle de document : un document créé dans l'un
s'ouvre dans les autres. Ce que l'un propose et l'autre non relève de l'accès,
pas du format.

Un mod fixe, par exemple :

- les BDC et modules accessibles ;
- les options d'un même BDC (moins de transitions proposées) ;
- des quotas (un nombre de pages maximal par document).

**Changement de mod.** Un document ne perd rien lors d'un changement de mod.
Une limite de mod porte sur l'action, jamais sur le contenu existant :

- vers un mod plus riche : tout ce qui existait reste disponible ;
- vers un mod plus restreint : les réglages et contenus déjà réalisés sont
  conservés et lus, mais ne sont plus modifiables.

Exemples :

- Un document a 30 pages, et le mod démo en autorise 10. Après le passage en
  démo, les 30 pages restent dans le document et se lisent. L'auteur ne peut
  pas en ajouter.
- Un document du mod avancé contient un Avatar. Ouvert sous contrat Learning,
  l'Avatar reste en place et se lit ; il n'est plus modifiable.

### 2.3 Rôles Elcé

| Rôle | Périmètre |
| --- | --- |
| root | Propriétaire de la plateforme. Gère la plateforme, les mods et le mod attribué à chaque entreprise. |
| auteur | Administre le compte de l'entreprise. Gère les documents, leurs réglages généraux, leurs réglages de style et l'ordre de leurs pages. Confie des délégations aux contributeurs. |
| contributeur | Agit seulement dans le cadre de ses délégations. |

Un compte compte plusieurs auteurs et plusieurs contributeurs. La liste des
rôles est de la configuration : d'autres rôles pourront s'y ajouter.

### 2.4 Niveaux d'accès à une portée

| Niveau | La personne peut |
| --- | --- |
| visionnage | Voir la partie telle qu'elle sera lue, dans la preview. |
| lecture | Voir la partie dans l'éditeur, avec ses réglages, sans rien modifier. |
| édition | Modifier la partie, dans la limite des capacités accordées. |

Une partie sans aucun niveau n'est pas présentée à la personne.

### 2.5 Délégations

Une délégation confie à un contributeur :

- **une portée** : le document entier, ou une partie, par exemple un seul
  chapitre ;
- **un niveau d'accès** sur cette portée et un autre pour le reste du document
  (par exemple : édition du chapitre 2, lecture du reste) ;
- **des capacités** dans la portée éditée.

Le rôle contributeur fixe les capacités par défaut d'une délégation et celles
que l'auteur peut y ajouter. Par exemple, un contributeur n'a pas accès par
défaut aux styles d'un BDC ; l'auteur peut le lui ouvrir. Un contributeur
limité à un chapitre peut aussi recevoir la gestion des pages de ce chapitre :
les créer, les éditer, les supprimer, les ordonner.

Une délégation ne dépasse ni ce que permet le mod, ni ce que l'auteur peut
faire lui-même. Une portée plus petite qu'un document désigne une partie d'un
document précis : les délégations sont enregistrées avec leur document.

## 3. Exclusivités d'édition

Les ACL disent qui peut éditer une partie ; une exclusivité dit qui l'édite en
ce moment. Ce sont deux mécanismes distincts.

### 3.1 Une page, un éditeur

Exemple : A édite la page 3 et B la page 5 du même document. Les deux
travaillent en même temps. Si B ouvre la page 3, il la voit en lecture seule,
avec l'indication que A l'édite, et suit ses modifications confirmées.

### 3.2 Le sommaire, par portée

L'accès au sommaire couvre l'ordre du scénario : ordre des pages et des
chapitres. Il est découpé par portée :

- **le sommaire du document** (ordre de la racine : pages autonomes et
  chapitres) est réservé à l'auteur ; avec plusieurs auteurs, le premier qui
  le prend se le réserve ;
- **le sommaire d'un chapitre** (ordre de ses pages) peut être pris par un
  contributeur qui gère ce chapitre, ou par un auteur.

Ce découpage suit l'évolution prévue du Sommaire en BDC, employable à divers
endroits, par exemple comme sommaire de chapitre.

Exemple : l'auteur A réorganise les chapitres. Le contributeur C gère le
chapitre 2 : pendant ce temps, il y crée une page et la place en tête du
chapitre. A voit le sommaire du chapitre 2 en lecture seule tant que C le
tient.

Une opération qui touche deux portées (déplacer une page du chapitre 2 vers
le chapitre 3, ou vers la racine) demande l'exclusivité des deux sommaires.

### 3.3 Ce qui existe aujourd'hui

- Le bail d'édition porte sur le **document entier** : une seule fenêtre à la
  fois édite un projet (Web Lock du navigateur et bail serveur de 12 s).
- La persistance SQLite stocke déjà le document en **lignes séparées** :
  `pages`, `chapters`, `sections`, `content_blocks`, `cards`, `carousels`…
- Mais l'enregistrement **remplace le document entier**
  (`PUT …/document`, `saveDocument`) à une **révision unique** du projet,
  contrôlée par `If-Match`. Deux personnes enregistrant chacune sa page
  entreraient en conflit de révision.
- Le serveur diffuse déjà les révisions confirmées à l'éditeur ouvert
  (`GET …/events`, flux SSE, c'est-à-dire _Server-Sent Events_, notifications
  envoyées par le serveur au navigateur).

### 3.4 Ce que la co-construction demande

1. **Une exclusivité par page et par sommaire** (document, chapitre) au lieu
   d'un bail par document. Le mécanisme existant (demande, renouvellement,
   expiration, reprise) se transpose à ces portées.
2. **Des écritures par portée** : enregistrer une page ou un sommaire sans
   réécrire le reste du document, avec un contrôle de version propre.
3. **La diffusion par portée** : chacun reçoit les modifications confirmées
   des parties qu'il regarde.
4. **Un historique (annuler / rétablir) par personne**, limité à ce qu'elle
   édite.

### 3.5 Points à étudier

- Les réglages généraux, les styles du document et les variables touchent
  toutes les pages ; leur exclusivité reste à fixer (sommaire du document, ou
  portée propre).
- Un lien interne ou une variable relie une page à une autre ou au document ;
  modifier la cible pendant qu'une autre personne édite la source est un cas
  à identifier, avec un avertissement, sans décision préalable.
- Le travail hors ligne prévu par la stratégie de synchronisation locale doit
  se raccorder aux exclusivités par portée.

### 3.6 Proposition : un bail par portée

Proposé, à valider. Cette section précise comment passer du bail unique du
document aux exclusivités de 3.1 et 3.2, et à quel moment le faire.

**Vocabulaire.** Une _clé de portée_ (terme proposé) désigne ce qu'un bail
réserve. Elle reprend la clé d'une unité de l'enregistrement granulaire, celle
qui ancre la portée ; aucune nouvelle notion de nommage n'est introduite.

| Clé de portée | Ce qu'elle réserve | Unités concernées |
| --- | --- | --- |
| `page:<id>` | La page et ses BDC | `page:<id>` et les `bdc:*` placés sur la page, enfants de Carousel compris |
| `scenario:<chapterId>` | Le sommaire d'un chapitre | `scenario:<chapterId>` et `chapter:<chapterId>` |
| `scenario:root` | Le sommaire du document | `scenario:root`, `document`, `catalog`, `media:*` |
| `*` | Tout le document | Toutes les unités ; réservé aux opérations qui remplacent le document |

La portée d'une unité est déterminée par un résolveur déclaratif propre au
mod : `scopeOfUnit(key, lecteur)`. Un BDC suit son placement (page, parent de
proche en proche, ou catalogue, donc `scenario:root`). Un geste réclame
l'ensemble des portées de ses unités : le lot de changements suffit à le
calculer, côté éditeur comme côté serveur. Déplacer une page du chapitre 2 au
chapitre 3 réclame `page:<id>`, `scenario:<2>` et `scenario:<3>` (3.2).
Quiz Hunt n'a qu'une unité `document` : il ne réclame que `*`.

**Fonctionnement.** Le bail existant (demande, renouvellement, expiration,
reprise, forçage, identifiant de droit) est conservé tel quel et s'applique à
chaque clé de portée. Une fenêtre tient au plus une page à la fois, plus les
sommaires qu'elle opère ; elle relâche une page après avoir enregistré. Un seul
renouvellement porte toutes les clés tenues. Le serveur refuse tout envoi dont
une portée n'est pas tenue par le couple (fenêtre, identifiant de droit) qui
écrit. `*` exclut toutes les autres clés, et réciproquement.

**La garde d'écriture est le bail, pas la révision.** Avec un bail par portée,
deux auteurs écrivent en même temps des portées différentes. Le contrôle
`If-Match` sur la révision du document refuserait alors à tort l'un des deux.
L'exclusion mutuelle est déjà assurée par l'identifiant de droit : un détenteur
qui a perdu sa portée voit ses écritures refusées, comme aujourd'hui pour le
document. La révision du document reste un compteur publié, et son `If-Match`
ne garde plus que le remplacement complet (`*`).

**La révision par portée n'a qu'un usage : le retour après une absence.** Une
fenêtre reprend une portée après avoir travaillé hors ligne ; elle doit savoir
si cette portée a changé depuis sa dernière lecture, sans que les écritures
des autres portées ne comptent. Il faut alors une révision par clé de portée.

**Tables et colonnes**

| Livraison | Serveur (SQLite) | Navigateur (IndexedDB) |
| --- | --- | --- |
| E1 — baux par portée | Table `project_scope_leases` : `project_id`, `scope_key`, `window_id`, `grant_id`, `member_id` (nul tant que l'identité n'existe pas), `lease_expires_at` ; clé `(project_id, scope_key)`. Les colonnes `projects.edit_page_id`, `edit_grant_id`, `edit_lease_expires_at` migrent vers la ligne `*` puis sont retirées. | Le droit en mémoire devient une liste `(clé de portée, identifiant de droit)` ; aucun changement de schéma. |
| E2 — retour après absence | Table `scope_revisions` : `project_id`, `scope_key`, `revision` ; clé `(project_id, scope_key)`. | `DocumentSyncState` garde `scopeRevisions` (clé de portée → révision) ; l'objet est un enregistrement libre, sans migration de la base. |
| E3 — rôles et délégations | Tables `accounts`, `account_members` (compte, membre, rôle), colonne `projects.account_id`, table `document_delegations` (projet, membre, portée, niveau, niveau hors portée, capacités), table `contribution_log` (section 7). `project_scope_leases.member_id` est alors renseigné. | Aucun schéma ; l'identité vient du contexte d'entrée. |

Une portée de délégation (« le chapitre 2 et ses pages ») n'est pas une clé de
portée de bail : `decide` déduit des délégations les clés qu'un membre peut
demander (`scenario:2` et les `page:*` du chapitre 2).

**Quand l'ajouter.** Pas dans l'enregistrement granulaire : le `PATCH` y
contrôle le bail existant en un seul point (`hasEditAccess`), c'est ce point
que E1 remplace. E1 vient après la refonte des cycles de vie en machines
(étape 10 du réalignement), parce que le bail par portée est un cycle de vie de
la session : demande, renouvellement, relâchement, reprise, affichage d'une
page tenue par un autre. Il vient aussi après le rendu par unité (étape 9), qui
permet de montrer une page en lecture seule sans la recharger. E1 ne dépend ni
du rôle ni des délégations : deux fenêtres d'un même auteur en profitent. E2
suit E1 et le plan de travail hors ligne. E3 suit E1 et dépend de l'identité
fournie par l'hôte.

**Ce que la refonte doit laisser ouvert** : le lot de changements nomme les
unités par clé ; le `PATCH` contrôle le bail en un seul point ; la diffusion
publie les clés écrites. Rien d'autre n'est préparé avant E1.

**Points à décider avant E1**

- `chapter:<id>` suit-il le sommaire du chapitre (proposé) ou celui de son
  parent ?
- `document`, `catalog` et `media:*` dans `scenario:root` (proposé, donc
  réservés à l'auteur) ou dans des baux brefs propres, pris le temps d'un
  geste ? Les réglages généraux restent le point ouvert de 3.5.
- Un geste qui ne touche que `media:*` (légende) : réclame-t-il `scenario:root`
  ou la page qui emploie ce média ?
- Un lien ou une variable entre deux pages : avertissement seul (3.5).

**Vérification d'E1** : tests à deux sessions sur une vraie base SQLite
(deux auteurs sur deux pages ; sur la même page ; sur un sommaire partagé ;
perte de bail en cours d'écriture ; reprise forcée), dont le critère est une
base identique, ligne à ligne, à celle d'un seul auteur ayant fait les mêmes
gestes.

## 4. Ce qu'Elcé doit porter

1. **Un contexte d'identité** reçu au point d'entrée : l'utilisateur, son
   entreprise, son rôle Elcé.
2. **Un compte par entreprise** : ses membres et ses documents. Les documents
   appartiennent au compte, et plus à un catalogue global (`GET /api/projects`
   liste aujourd'hui tous les projets).
3. **Le mod du compte**, et pour chaque mod ses BDC, options et quotas.
4. **Les capacités par rôle**, et les capacités déléguables du rôle
   contributeur.
5. **Les délégations**, enregistrées avec leur document.
6. **Les exclusivités par page et par sommaire** (section 3).
7. **Un point de contrôle** : le serveur Elcé décide ; l'interface reflète
   (masque une commande, rend une surface inerte, montre un contenu hors mod
   en lecture seule) sans être la garantie.

### Transmission de l'identité

Le contexte d'identité est reçu par un point d'entrée unique d'Elcé. Sa forme
est définie avec le modèle ; le transport réel (jeton signé par l'hôte,
session partagée…) dépend du déploiement. En développement, une configuration
locale fournit ce contexte. L'hôte en est aujourd'hui la seule source ; une
autre source, avec sa propre création de compte (par exemple pour le mod
démo), resterait possible sans changer le modèle d'accès.

## 5. Modèle de code proposé

### 5.1 Exigences

- **Déclaratif** : les règles sont des données lisibles, pas des branches
  dispersées dans le code. Aucun composant, contrôleur ou route ne teste un
  rôle, un mod ou une délégation.
- **Exhaustif** : aucune action ne peut échapper au contrôle. Une commande
  ajoutée sans déclarer ce qu'elle exige ne compile pas.
- **Amendable** : ajouter une capacité, ouvrir un BDC dans un mod, changer les
  défauts du contributeur se fait en un endroit identifié, sans toucher au
  moteur.
- **Une seule décision** : l'interface et le serveur appellent la même
  fonction de décision. Le serveur fait autorité ; l'interface en déduit ce
  qu'elle montre.

### 5.2 Les quatre pièces

**1. Le registre des capacités.** Une liste nommée, déclarée une fois, par
exemple `content.edit`, `style.edit`, `pages.manage`, `summary.reorder`,
`document.settings`, `export.scorm`. Chaque ressource ou mod peut y
contribuer ses capacités propres (le BDC Avatar déclare les siennes).

**2. L'exigence de chaque action.** Toutes les modifications du document
passent déjà par une union fermée de commandes typées,
`LearningDocumentCommand` (`page.move`, `bdc.section.update`,
`appearance.property.set`…), dont les cibles sont explicites (`pageId`,
`chapterId`, `bdcId`, cible d'apparence `document` / `page` / `bdc`). Chaque
commande déclare la capacité qu'elle exige et la portée qu'elle touche, dans
une table indexée par son `type` et typée de façon exhaustive :

```ts
/** Ce qu'une action exige : une capacité sur une portée. */
type AccessRequirement = Readonly<{ capability: CapabilityId; scope: AccessScope }>

/** Portées : chaque nœud de l'arbre compte > document > chapitre > page > BDC. */
type AccessScope =
  | Readonly<{ kind: 'account' }>
  | Readonly<{ kind: 'document' }>
  | Readonly<{ kind: 'chapter'; chapterId: ChapterId }>
  | Readonly<{ kind: 'page'; pageId: PageId }>
  | Readonly<{ kind: 'bdc'; bdcId: BdcId }>

/** Une entrée par type de commande ; un type oublié est une erreur de compilation. */
type CommandAccessTable = {
  readonly [Type in LearningDocumentCommand['type']]: (
    command: Extract<LearningDocumentCommand, { type: Type }>,
    document: LearningDocument,
  ) => readonly AccessRequirement[]
}

const learningCommandAccess: CommandAccessTable = {
  'page.move': (command, document) => [
    { capability: 'summary.reorder', scope: summaryScopeOf(document, command.pageId) },
    { capability: 'summary.reorder', scope: summaryScopeOfPlacement(command.placement) },
  ],
  'appearance.property.set': (command) => [
    { capability: 'style.edit', scope: scopeOfAppearanceTarget(command.target) },
  ],
  // … une entrée par commande
}
```

Comme pour les commandes, chaque ressource BDC fournit la table de ses propres
commandes (`SectionCommand`, `CarouselCommand`…) et le mod compose ces tables.
Les actions hors document (créer un projet, exporter, gérer les membres)
déclarent leur exigence dans une table du même genre.

**3. Les politiques, en données.** Trois sources, une par niveau d'accès :

```ts
/** Ce que le contrat ouvre à toute l'entreprise. */
type ModPolicy = Readonly<{
  capabilities: readonly CapabilityId[]
  bdcTypes: readonly BdcType[]
  options: Readonly<Partial<Record<BdcType, BdcOptionLimits>>>
  quotas: readonly Quota[]           // ex. { kind: 'max-count', of: 'page', per: 'document', limit: 10 }
}>

/** Ce que permet un rôle, et ce qu'il peut recevoir par délégation. */
type RolePolicy = Readonly<{
  grants: readonly Readonly<{ capability: CapabilityId; scope: 'account' | 'delegation' }>[]
  delegationDefaults?: readonly CapabilityId[]
  delegable?: readonly CapabilityId[]
}>

/** Ce qu'un auteur confie à un contributeur, enregistré avec le document. */
type Delegation = Readonly<{
  memberId: MemberId
  scope: AccessScope
  level: 'visionnage' | 'lecture' | 'edition'
  outsideLevel: 'aucun' | 'visionnage' | 'lecture'
  capabilities: readonly CapabilityId[]
}>
```

Les politiques de mods et de rôles sont des fichiers de configuration.
Exemples d'amendement : ouvrir l'Avatar au mod avancé ajoute `'avatar'` à
`bdcTypes` de sa politique ; ouvrir l'export SCORM aux délégations ajoute
`'export.scorm'` à `delegable` du rôle contributeur.

**4. La fonction de décision.** Une seule fonction pure :

```ts
decide(subject, requirement, context) → Decision
// Decision = { allowed: true } | { allowed: false; reasons: readonly DenialReason[] }
// DenialReason : 'hors-mod' | 'hors-role' | 'hors-delegation' | 'quota' | …
```

Elle évalue les trois niveaux dans un ordre fixe, chacun ne pouvant que
restreindre le précédent. La portée d'une exigence est comparée à celle d'une
délégation par l'appartenance dans l'arbre du document : une page du
chapitre 2 est dans la portée « chapitre 2 ». Les raisons de refus servent à
l'interface (« hors du contrat », « hors de votre délégation »).

Les quotas et la règle de changement de mod sont évalués sur l'effet de la
commande : une commande est refusée si elle dépasse un quota **et** augmente
le compte. Un document déjà au-delà se lit et se modifie ailleurs, sans
pouvoir croître.

### 5.3 Où le contrôle s'applique

- **Dans l'éditeur** : avant d'appliquer une commande, le contrôleur appelle
  `decide` avec les exigences de la table. L'interface interroge la même
  décision pour chaque commande proposée et en déduit son état (masquée,
  inerte, en lecture seule, avec la raison).
- **Sur le serveur** : il refait la décision sur ce qu'il reçoit. La forme de
  ce contrôle dépend de la forme de l'enregistrement (section 6).

### 5.4 L'exclusivité, à côté de l'ACL

L'exclusivité ne fait pas partie de `decide`. Une édition est possible quand
la décision l'autorise **et** que la personne détient le bail des clés de
portée que le geste réclame (3.6). La table des exigences donne aussi la
portée dont l'exclusivité est requise : les deux mécanismes partagent la même
description des portées.

## 6. Rapport avec l'enregistrement granulaire

Le [plan d'enregistrement granulaire](../plan/2026-12-16-elce-enregistrement-granulaire-plan.md)
est une opération distincte : il corrige l'enregistrement du document pour
lui-même, sans rien supposer de l'ACL. Cette section examine en quoi sa
structure rejoint celle de l'ACL.

### Ce que l'ACL attend de l'enregistrement

Le contrôle serveur suppose que le serveur sache ce qu'une personne modifie.
Avec le remplacement complet actuel, l'enregistrement d'un contributeur
limité au chapitre 2 transporterait tout le document : le serveur ne pourrait
distinguer ce qu'il a changé qu'en comparant le document entier. Un
enregistrement par unités donne directement cette information.

### Points de rencontre

- **Unités et portées.** Les unités du plan (document, liste du scénario,
  chapitre, page, BDC) portent les mêmes identifiants que les portées de
  l'ACL. Le découpage du scénario par liste (racine, chapitre) coïncide avec
  le sommaire par portée (3.2). Les deux notions restent distinctes : une
  portée « chapitre » contient ses pages et leurs BDC, alors que l'unité
  `chapter:<id>` n'est que la ligne du chapitre. L'appartenance d'une page à
  un chapitre est résolue par l'ACL, pas par l'enregistrement. L'unité
  `media:<id>` n'a pas de portée propre.
- **Contrôle serveur sur les unités.** Le serveur reçoit des unités, pas des
  commandes : Annuler et Rétablir restaurent des états sans commande, et un
  envoi regroupe plusieurs gestes. Le contrôle serveur porte donc sur les
  unités reçues. La portée de chaque unité est connue ; la capacité se déduit
  des champs modifiés de l'unité (par exemple `appearance` d'une page ou d'un
  BDC relève de `style.edit`), par une seconde table déclarative, indexée par
  les champs de chaque type d'unité. Connaître les champs modifiés demande de
  lire l'unité stockée, et elle seule. Les deux tables emploient le même
  registre de capacités et les mêmes portées.
- **Portée réelle d'un geste.** Le plan relève, à chaque geste, les unités
  touchées. Dans l'éditeur, ce relevé peut être confronté aux exigences
  déclarées par la table des commandes : un geste qui touche une unité hors
  des portées déclarées révèle une déclaration incomplète.
- **Exclusivités par portée.** Le plan garde une seule révision et un seul
  bail par document ; chaque unité y écrit ses lignes indépendamment des
  autres. Les baux par clé de portée (3.6) remplacent le contrôle du bail en
  un point de la route d'écriture, sans revoir l'écriture ; la révision par
  unité n'en est pas un préalable.
- **Journal des contributions.** Chaque envoi d'unités donne une entrée du
  journal : son auteur, sa date et les unités modifiées (section 7).

## 7. Hors ACL : journal des contributions

Un journal des contributions dit qui a modifié quoi et quand. Il découle du
contexte d'identité, sans en faire partie. Avec l'enregistrement par unités,
chaque envoi donne une entrée : son auteur, sa date et les unités modifiées.
Le détail au niveau de la commande demanderait un enregistrement distinct.
Ce journal relève d'une étude séparée.

## 8. Relevé : ce que l'application hôte fournit

Source : `e-prev-v3/api/prisma/schema.prisma` et ses migrations.

- `User` : `id` (UUID), `firstname`, `lastname`, `email`, `enabled`,
  `roleId` (un seul rôle), `hierarchyElementId` (entreprise de rattachement).
- `Role` : rôles de base `ROLE_ROOT`, `ROLE_ADMIN`, `ROLE_MANAGER`,
  `ROLE_TUTOR`, `ROLE_LEARNER`, `ROLE_ET`, et rôles propres à un client
  dérivés d'un rôle de base (`originIdentifier`).
- `Permission` et `Grant` : permissions par rôle côté hôte.
- `HierarchyElement` : arbre des entités ; le client commercial est un nœud
  de cet arbre (`CustomerPlan.customerId`).
- `Plan`, `Feature`, `CustomerFeature` : fonctionnalités par client selon
  l'offre.
- `HierarchyOwnedCourse` : un cours appartient à un nœud de l'arbre.

La façon dont l'hôte représentera le rôle Elcé d'un utilisateur (rôle hôte
dédié, permission, autre table) relève de l'hôte.
