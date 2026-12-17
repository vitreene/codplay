# Sighty — audit de structure du code

Note d'audit. Elle confronte le code de `packages/sighty/src` (42 fichiers,
environ 6 700 lignes) au contrat de construction du dépôt et classe les écarts
par priorité. Les défauts ponctuels, les duplications et le code mort relevés
avant la refonte des mutations restent dans le
[diagnostic du 25 novembre](../plan/2026-11-25-diagnostic-sighty.md), qui n'est
pas repris ici.

Hors périmètre : les tests, les spécifications, les démos, les outils d'export
et les dépendances. La règle `frontieres` du contrôle d'architecture n'est pas
évaluée, faute de propriétaires de dossiers définis pour Sighty.

## 1. Contrat de référence

- le métier est porté par des classes ;
- un état est tenu par une classe ou une machine, pas par une fermeture
  (_closure_ : variables capturées par une fonction) ;
- chaque classe, chaque membre et chaque fonction exportée porte un commentaire
  JSDoc ;
- DRY, SOLID, KISS, pas de fichier géant (le seuil de 400 lignes repère un
  fichier à examiner, ce n'est pas une limite).

## 2. Mesures

Contrôle d'architecture du dépôt, règles `jsdoc`, `taille` et
`etat-hors-fermeture`, avec une configuration tenue en mémoire (aucun fichier
de configuration n'existe encore pour Sighty), puis lecture des classes.

| Mesure | Résultat |
| --- | --- |
| Fichiers de production | 42 |
| Écarts `jsdoc` | 82, tous des membres sans commentaire, presque tous des champs privés de collaborateurs |
| Fichiers au-delà de 400 lignes | 4 : `scene-preparation.ts` 457, `navigation-manager.ts` 444, `controller.ts` 416, `mutation-manager.ts` 407 |
| États tenus par une fermeture | 1 : `packageLoadCounter` dans `scenario-package-loader.ts` |
| Casts `as unknown as` | 5, tous dans `view-mutations.ts` |
| `@ts-ignore`, `eslint-disable`, `TODO`, `FIXME` | 0 |

Collaborateurs injectés au constructeur : `RuntimeMutationManager` 12,
`RuntimeNavigationManager` 7, `RuntimeCompositionManager` 6,
`RuntimeSceneReplacement` 5.

Écritures sur l'état d'exécution partagé (`SightyRuntimeState`, 24 champs dont
10 réassignables), relevées par recherche textuelle (affectation, `set`,
`delete`, `clear`) :

| Fichier | Écritures |
| --- | --- |
| `mutation-manager.ts` | 33 |
| `controller.ts` | 14 |
| `scene-occurrences.ts` | 12 |
| `composition-manager.ts` | 9 |
| `binding-manager.ts` | 4 |
| `navigation-manager.ts`, `transition-manager.ts`, `scene-replacement.ts` | 2 chacun |

## 3. Écarts au contrat

### 3.1 Un état d'exécution sans propriétaire

`SightyRuntimeState` est un objet unique que huit classes modifient. Aucune
classe n'en répond. Les règles de cohérence entre ses parties (une instance
détruite et la relation de montage qui la désigne, la composition active et les
liaisons ouvertes) ne sont écrites nulle part : elles résultent de l'ordre dans
lequel les gestionnaires s'appellent.

Un défaut de cette nature a été trouvé pendant l'audit. Quand une vue sortante
ne laissait aucune vue entrante, sa relation de montage restait enregistrée
dans `RuntimePresentationManager` pendant que l'instance était détruite plus
tard (`detachUnavailableMounts` s'exécute avant `pruneUnusedScenes`). Comme les
identifiants d'instance sont déterministes, la nouvelle instance du même
identifiant était prise pour la relation laissée et n'était pas montée. Le
chemin existait avant la refonte ; il n'était pas atteignable tant qu'un slot
vide était refusé. Il est corrigé.

### 3.2 `RuntimeMutationManager` : trop de rôles, 12 collaborateurs

407 lignes, 12 collaborateurs, 33 écritures sur l'état partagé. Il réunit
l'application d'une demande de mutation, la reconstruction de l'index des vues,
le choix de la cible conservée, la capture et la restauration de l'état
physique (annulation), la réinitialisation (`reset`), le rechargement des
ressources et l'élagage des scènes. Il reçoit aussi `ensureInstanceIds` comme
fonction passée au constructeur, signe d'une responsabilité qui n'a pas de
propriétaire.

### 3.3 `RuntimeScenePreparation` : cinq responsabilités

457 lignes, une vingtaine de méthodes. Elle compile les scènes, tient le cycle
de vie des entrées (ajout, retrait, remplacement, élagage, oubli du paquet),
précharge les ressources, installe et efface les feuilles de style, et planifie
les libérations après validation. Les cinq groupes se lisent dans la liste des
méthodes et n'ont de commun que l'entrée de catalogue qu'ils manipulent.

### 3.4 `RuntimeNavigationManager` : 444 lignes

Le fichier faisait déjà 441 lignes avant la refonte. Il réunit la répartition
des événements, l'admission d'une requête, le pointeur actif, la lecture du
contexte et des données, l'application d'un patch de contexte et des `reset`.

### 3.5 `SightyRuntimeController` : façade et câblage ensemble

416 lignes. Il expose l'API publique du runtime et construit en même temps tous
les gestionnaires avec leurs dépendances. La construction (qui connaît tout)
et l'exposition (qui ne devrait connaître que des intentions) sont dans la même
classe.

### 3.6 Écarts mineurs

- `view-mutations.ts` contient les 5 casts `as unknown as`, tous liés au clonage
  et au remplacement d'entrées de graphe génériques.
- Trois fonctions énumèrent les entrées directes d'un graphe à trois niveaux
  (`getAuthoredGraphEntries`, `getDirectGraphEntries`, `getDirectEntries`) ;
  les deux dernières répètent la construction du chemin d'une entrée.
- `packageLoadCounter` est tenu par une fermeture dans le chargeur de paquet.

### 3.7 JSDoc

82 membres sans commentaire. Ce sont presque tous les champs privés de
collaborateurs des gestionnaires (`state`, `registry`, `preparation`,
`occurrences`…). Les 61 écarts antérieurs à la refonte sont de la même nature.

## 4. Causes

1. **Pas de propriétaire pour l'état d'exécution.** Un objet partagé, huit
   écrivains. La cohérence tient à l'ordre des appels. C'est la source du
   défaut de montage de 3.1 et ce qui rend chaque nouveau gestionnaire
   dépendant de tous les autres (12 collaborateurs pour la mutation).
2. **Un découpage par étape d'exécution plutôt que par donnée possédée.**
   Composition, présentation, mutation et navigation sont des étapes ; chacune
   touche aux mêmes données. Les classes grossissent à chaque capacité
   ajoutée (mutation de scène, annulation, remplacement) parce qu'aucune
   donnée n'a de classe qui la garde.

## 5. Priorisation

Priorité = (impact + risque) × (6 − effort), chaque terme de 1 à 5. Efforts
estimés en jours de travail d'une personne, à titre indicatif.

| Priorité | Écart | Impact | Risque | Effort | Estimation |
| --- | --- | --- | --- | --- | --- |
| 21 | 3.2 `RuntimeMutationManager` | 4 | 3 | 3 | 2 à 3 j |
| 18 | 3.3 `RuntimeScenePreparation` | 3 | 3 | 3 | 2 j |
| 16 | 3.1 état d'exécution sans propriétaire | 4 | 4 | 4 | 4 à 5 j |
| 16 | 3.5 `SightyRuntimeController` | 2 | 2 | 2 | 1 j |
| 16 | 3.6 casts de `view-mutations.ts` | 2 | 2 | 2 | 1 j |
| 15 | 3.7 JSDoc (82) | 2 | 1 | 1 | 0,5 j |
| 15 | 3.4 `RuntimeNavigationManager` | 3 | 2 | 3 | 2 j |
| 10 | 3.6 fermeture du chargeur de paquet | 1 | 1 | 1 | 0,25 j |
| 10 | 3.6 énumérateurs de graphe | 1 | 1 | 1 | 0,25 j |

Justification : les écarts 3.1 à 3.3 portent les chemins d'annulation, de
remplacement et de montage, là où un défaut produit une page affichée dans un
slot vidé ou un état à moitié annulé. Les autres écarts coûtent surtout de la
lecture et de la relecture.

## 6. Phasage possible

1. **Sans risque, avant tout découpage** : JSDoc des 82 membres, fermeture du
   chargeur de paquet, configuration du contrôle d'architecture de Sighty et
   écriture de sa référence.
2. **Découpage par responsabilité** : `RuntimeScenePreparation`, puis
   `RuntimeMutationManager`. Chacun demande un plan qui nomme les classes
   cibles avant d'écrire du code.
3. **La machine possède son état** : voir §10. Le propriétaire de l'état
   d'exécution est la machine de Sighty ; il faut d'abord écrire son modèle
   (états, événements, contexte, ce qui peut changer quoi) dans la spécification,
   puis un plan.

## 7. Corrections de la phase 1

Faites après l'audit, avec le typecheck, les 132 tests Sighty et le build au
vert, et le contrôle `jsdoc`, `taille` et `etat-hors-fermeture` relancé :

- les 82 membres sans commentaire sont documentés : 0 écart `jsdoc` ;
- `packageLoadCounter` est tenu par une classe (`PackageLoadCounter`) :
  0 écart `etat-hors-fermeture` ;
- les 5 casts `as unknown as` de `view-mutations.ts` sont supprimés (deux
  casts à une étape subsistent, dans le clonage d'une vue) ;
- la construction du chemin d'une entrée est écrite une fois
  (`joinGraphPath`).

Restaient les quatre fichiers au-delà de 400 lignes (460, 453, 432 et 419 après
l'ajout des commentaires) et les écarts 3.1 à 3.5.

## 8. Corrections de la phase 2 : trois découpages

Comportement conservé, vérifié par le typecheck, les 132 tests Sighty, les 9
tests de l'outil d'export et le build :

| Classe ou fonction nouvelle | Fichier | Ce qu'elle prend en charge | Fichier d'origine |
| --- | --- | --- | --- |
| `RuntimeSceneStyles` | `runtime/scene-styles.ts` (83 lignes) | installation et effacement des feuilles de style de scène, et l'ensemble des feuilles installées | `scene-preparation.ts` 460 → 410 |
| `RuntimeRollback` | `runtime/rollback.ts` (207 lignes) | capture et restauration de l'état physique, retour arrière d'une initialisation | `mutation-manager.ts` 419 → 268 (11 collaborateurs au lieu de 12) |
| `createRuntimeServices` | `runtime/services.ts` (165 lignes) | construction des gestionnaires et de leurs dépendances | `controller.ts` 432 → 370 |

Le contrôle d'architecture de Sighty est configuré
(`architecture.config.mjs` : règles `jsdoc`, `etat-hors-fermeture` et `taille`
à 400 lignes) et sa référence est écrite, vide : 0 écart `jsdoc`, 0 écart
`etat-hors-fermeture`, 45 fichiers de production. Aucune règle de composant
n'est activée ; `frontieres` attend la définition des propriétaires de
dossiers.

Restent au-delà de 400 lignes : `navigation-manager.ts` (454) et
`scene-preparation.ts` (410). Le découpage des styles ne ramène pas ce dernier
sous le repère : il garde le cycle de vie des entrées, le préchargement des
ressources et la planification des libérations.

Restent aussi les écarts 3.1 (état d'exécution sans propriétaire : neuf
classes l'écrivent après les découpages, `RuntimeRollback` s'ajoutant aux huit
de l'audit, car la restauration réécrit ce que la mutation modifie) et 3.4 (`RuntimeNavigationManager`). Les deux demandent
une décision de conception avant tout code.

Vérifié aussi hors du paquet : `sighty-scorm` (55 tests), Elcé (typecheck et
47 tests SCORM), démos (typecheck), et dans le navigateur les démos « Scènes
modifiables · zones » (retirer C, remettre C, remplacer A en gardant le temps
ou en repartant de zéro, ajouter D, remplacer la mise en page) et « Démo 4 ·
navigation » (scène B, suivante, précédente), sans erreur en console.

## 9. Points d'appui

- Un journal d'annulation unique (`RuntimeUndoLog`) porte tout le retour arrière
  d'une demande, avec les effets de validation retenus jusqu'au succès.
- Le registre des scènes (`SceneRegistry`) possède clairement les entrées, leurs
  versions et le décompte des adresses de ressources.
- Un coordinateur d'opérations unique sérialise les demandes.
- Les identifiants d'instance sont déterministes, ce qui rend les relations de
  montage vérifiables.
- Le typage est strict, sans suppression de contrôle ni `TODO` dans les sources.

## 10. Révision : la machine est le cœur de Sighty

Sources relues : les notes fondatrices
([première intention](./2026-07-28-sighty-premiere-intention.md) : « Sighty est
une machine à états, pas une fonction du temps » et « c'est la seule forme
compatible » ; [composition](./2026-08-01-composition-et-avancement-evenementiel.md) :
« Le modèle de machine à états »), la spécification (§ 6.2, 6.3, 7.5), le
[plan d'unification du circuit](../plan/2026-09-16-sighty-circuit-unification-plan.md)
(§ 4.1 à 4.3) et le diagnostic du 25 novembre.

La proposition initiale d'un « propriétaire de l'état d'exécution » (§ 4,
cause 1, et § 6.3) est remplacée : le propriétaire est la machine, et personne
n'écrit son état autrement que par ses transitions, sans contournement. Sighty
reprend les concepts d'une machine XState (état, événement, transition, garde,
action, contexte, acteurs invoqués) sans être construit avec XState.

**But visé**

- Une transition ou une mutation est atomique : la composition, les occurrences,
  les montages, les liaisons et les ressources sont publiés entiers ou
  restaurés (spec § 6.2 et 7.5).
- Une seule voie d'admission : un verrou, puis une file
  (`RuntimeOperationCoordinator`).
- Un état de la machine est ce qui est monté à cet instant ; la sortie d'un état
  arrête, conserve ou remplace les scènes qu'il avait invoquées.

**Correspondance entre les concepts de la machine et le code, au moment du
diagnostic** (l'application est décrite au § 9 de la
[note du modèle](./2026-12-17-modele-machine-sighty.md))

| Concept | Où il vit dans le code | Écart |
| --- | --- | --- |
| État de parcours actif | `state.composition` (sélections et révision) | assigné directement par quatre fichiers : composition, mutation, contrôleur, restauration |
| Contexte | `state.context` | assigné par la navigation, la mutation et la restauration |
| Phase de vie (phases déduites du code : non initialisée, prête, en transition, détruite) | trois booléens `initialized`, `transitioning`, `destroyed`, et la phase de `RuntimeNavigationStateMachine` | la même notion écrite deux fois ; `transitioning` est posé par six classes ; `isChanging()` n'a aucun appelant |
| Acteurs invoqués à l'entrée d'un état, arrêtés ou conservés à sa sortie | occurrences (`state.instances`), liaisons (`activeBindings`), relations de montage (table de `RuntimePresentationManager`) | trois collections tenues à jour par des classes différentes, dans un ordre d'appels ; rien ne lie la sortie d'un état à l'abandon de ses relations : c'est le défaut du slot vide |
| Transition entière ou sans effet | capture et restauration à la main (`restoreComposition`, `RuntimeRollback`, `catch` de la mutation) | la composition est vidée puis remplie sur place avant la fin de la transition, d'où la restauration à la main |

Ces cinq lignes décrivent une seule cause : la machine n'existe pas comme
construction qui possède son état. `RuntimeNavigationStateMachine` n'en était que
le verrou d'admission, à deux phases, et l'état réel était un objet partagé que
neuf classes assignaient directement.

**Détail sur le drapeau `transitioning`.** Il n'existait pas dans la conception.
Il refusait les événements de la scène de mise en page et des sélections
conservées tant qu'il valait vrai, alors que la spec n'abandonne que les
événements d'une scène sortie (S4 du diagnostic ; S5 : il doublait la machine
d'admission). Un test a mesuré la perte (`tests/events-during-transition.spec.ts`,
avec un test témoin) ; la garde est maintenant conforme à la spec et le drapeau
est supprimé : personne ne le lisait plus.

**Ce qui manquait à la spécification.** Elle ne décrivait la machine que par son
verrou d'admission (§ 6.2). Le modèle écrit de la machine
([note du modèle](./2026-12-17-modele-machine-sighty.md)) est appliqué au code,
et la spécification le porte maintenant au § 6.4.

## 11. Achèvement

Les écarts de la phase 2 qui restaient sont traités.

| Écart | Traitement |
| --- | --- |
| 3.1 état d'exécution sans propriétaire | chaque partie a un seul écrivain ; `SightyRuntimeState` n'a plus de champ réassignable (voir le § 9 de la note du modèle) |
| 3.3 `RuntimeScenePreparation` | `RuntimeSceneResources` en sort (préchargement et libération des adresses) : 410 → 355 lignes, et 96 lignes pour le nouveau service |
| 3.4 `RuntimeNavigationManager` | `RuntimeNavigationGuards` en sort (conditions d'accès et de sortie, données et état d'une condition) : 453 → 330 lignes, et 156 lignes pour la nouvelle classe |
| spécification | § 6.4 « Machine à états du runtime » |

Le mutation manager compte un collaborateur de plus, `RuntimeNavigationGuards`
(`allowsExit` en vient), et un de plus, `RuntimeSceneResources`
(`releaseAll` et `preloadEntries` en viennent) : 13 collaborateurs au lieu de 11.
Le fichier, lui, fait 259 lignes. Le § 3.2 reste donc partiellement ouvert : sa
cause (un seul gestionnaire pour la demande de mutation, le reset, le
rechargement et l'élagage) n'a pas été traitée.

**Mesures au dernier passage** : 48 fichiers de production, aucun au-dessus de
400 lignes (le plus grand : `authoring-validation.ts`, 378) ; 0 écart `jsdoc`,
0 écart `etat-hors-fermeture`, référence vide ; 136 tests Sighty, 9 tests de
l'outil d'export, build ; `sighty-scorm` 55 tests ; Elcé typecheck et 47 tests
SCORM ; démos typecheck.

Dans le navigateur, démo « Scènes modifiables · zones » : retirer C, remettre C
(repart de 1 s), remplacer A en gardant le temps (version 2, même seconde que B),
remplacer A en repartant de zéro (version 3, 1 s), ajouter D, remplacer la mise
en page (version 2, les quatre zones). Démo 4 : le journal de navigation donne
`scene-c`, `scene-b`, `scene-a` par « Précédente », retour au menu à la première
scène, puis `scene-b`, `scene-c`, retour au menu, `scene-a`. Seule erreur de
console : le 404 de `favicon.ico`.

**Ce qui reste sur Sighty, vérifié contre le code du 17 décembre.**

Diagnostic du 25 novembre :

- réglés : S4 (test et correction) ; S3 pour l'existence des actions et des
  guards (un seul circuit : `runtime/scenario-validation.ts` est supprimé et
  `validate()` vérifie l'existence) ; S5 pour le doublon de mécanisme (plus de
  `transitioning`, `isChanging()` supprimé) ; S9 (`index.ts` n'exporte plus
  `createSightyRuntime`) ; la capture de lecture écrite trois fois (`playback.ts`) ;
- restent à décider : S1, S2, S3 pour `onDenied` (validé nulle part), S5 pour le
  classement de l'intention à l'entrée de la file, S6, S7, S8 (`destroy()` n'attend
  pas la file), S10, S11 ;
- duplications et code mort restants : la garde `hidden` de
  `resolvePreservedTarget`, `if (keys.length === 0)` dans `applyReset`, la clé du
  layout `layoutEntry?.path ?? 'layout'` écrite sept fois, la garde « détruit /
  non initialisé » répétée dans le contrôleur ;
- optimisation : `ensureScenesForComposition` rappelle `ensureScene` pour la
  layout et chaque sélection à chaque transition ;
- documentation : l'en-tête « Statut » et le § 8 de la spécification, et le tri
  des plans anciens.

Plan « scènes modifiables » : les étapes 1 à 7 sont faites. Restent son critère
de clôture (la preview d'Elcé et l'export SCORM sur un projet réel : seuls leurs
tests automatiques ont été exécutés) et la décision d'un index incrémental, que
le plan conditionne au coût d'une reconstruction de l'index sur 1500 vues ; le
banc compte une reconstruction par demande de vue et ne mesure aucune durée.
