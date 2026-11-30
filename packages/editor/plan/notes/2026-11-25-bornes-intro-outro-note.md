# Bornes d’existence, KF virtuels et transitions d’apparition — note de référence

Synthèse au 2026-11-25 des specs, des notes historiques, du code et des décisions de
l’utilisateur sur l’entrée et la sortie d’un item. Elle sert de base au
[plan d’application](../2026-11-25-bornes-intro-outro-plan.md). Les comportements
vérifiés restent décrits par les specs citées ; cette note rassemble, compare et
signale les écarts.

## 1. Bornes et fenêtre d’existence

- Intro et outro ne sont pas des types : ce sont le premier et le dernier KF de
  canal `pose` selon `timeMs`. Les noms `intro`/`outro` sont des étiquettes
  d’outillage ([modèle de document](../../specs/editor-document-model-spec.md),
  [distribution §2](../../../authoring/capsule-automation/specs/capsule-distribution-spec.md)).
- Les KF `decor` restent dans la fenêtre et ne la créent ni ne la prolongent.
- Hors de ses bornes, l’item n’existe pas (D-NAISS) ; la fenêtre effective est
  l’intersection de ses bornes et de la fenêtre calculée par sa capsule parente.
- Un item sans KF de pose est présent sur toute la fenêtre héritée ; avec un seul
  KF réel, celui-ci fixe l’entrée et la capsule fournit la sortie (pas de fenêtre de
  durée nulle).
- La capsule racine implicite (`rootCapsule`, comportement `card`) n’est pas un item
  affiché ; sa fenêtre est `[0, durée de la scène]`.
- Un item naît à la tête de lecture avec ses deux bornes : l’intro, KF verrouillé à
  cet instant sur le décor initial, et l’outro, KF lié à décor vide (D-NAISS,
  [plan de revue](../2026-11-24-revue-interface-items-plan.md)).
- Entrer dans une capsule à placement temporel automatique désactive le placement
  temporel propre de l’item (ses bornes deviennent liées) ; une seconde action
  intentionnelle l’en libère. Le dépôt place aussi l’item dans la zone par défaut de
  la capsule. Une création dans une telle capsule fait naître l’intro liée. Exception :
  capsule à placement libre, c’est-à-dire le mode « Libre » (grille 1 × 1) et sa
  variante à grille fine (90 × 160, cellules trop petites pour un item, placement par
  spans) — les deux modes de la racine (utilisateur, 2026-11-25).
- Quand la fenêtre d’un item est recalculée, ses KF intermédiaires gardent leur position
  relative (compression ou élargissement à proportion). Un KF rattaché à un marqueur
  garde son lien et son instant ; hors de la fenêtre, il devient indisponible (conservé,
  ignoré au build, signalé), jamais effacé (utilisateur, 2026-11-25).

## 2. Trois attributs d’une borne

Décision de l’utilisateur (2026-11-25) : une borne n’est jamais entièrement
« virtuelle ». Elle porte trois attributs indépendants, chacun hérité de la capsule
parente (qui peut elle-même hériter) ou fixé par l’auteur :

| Attribut | Hérité | Fixé par l’auteur | Modèle actuel |
| --- | --- | --- | --- |
| Placement temporel | calculé par la distribution de la capsule | instant verrouillé (« enfant locké » sur cette borne) | seul « fixé » existe : tout `Keyframe` stocké a un `timeMs` et verrouille la borne |
| Décor | celui que montre l’item à cet instant (KF réel voisin ou décor initial) | décor propre | seul possible avec un KF stocké, donc verrouillé |
| Transition d’apparition/disparition | défaut de la capsule (réglage, sinon type, sinon global) | `transitionIn` (intro) / `transitionOut` (outro) explicite | existe |

Conséquence : le modèle ne sait pas représenter « décor propre, placement hérité ».
La matérialisation (glisser, double-clic) produit un KF verrouillé ; la décision du
2026-11-25 dissocie décor propre et verrouillage (borne liée, B-2).

## 3. KF virtuels : calcul et matérialisation

- **Propriétaire attendu** (utilisateur, 2026-11-25) : le calcul des bornes est censé
  être assuré par Capsule Automation, qui porte déjà ce que la capsule pousse sur ses
  enfants (grille, placement, transitions par défaut, catalogue).
- **État actuel** : le plan de réconciliation du 2026-07-08 a fait l’inverse. Il a
  retiré le calcul temporel de Capsule Automation (`resolveAutoCapsuleTiming` n’est
  plus qu’une recopie du `timeRange` fourni) et désigné `CapsuleDistribution`
  (`@codplay/scene-factory`) comme seule référence, parce que la timeline l’utilisait
  déjà pour l’aperçu. Historique : `git show 090e87fe^:packages/editor/plan/modules/2026-07-08-capsule-automation-reconciliation-plan.md`.
- `CapsuleDistribution.compute()` calcule les bornes des enfants à partir de la durée
  du clip, du mode (`sequential`/`stagger`), de l’ordre et des bornes verrouillées
  (`lockedIntroMs`/`lockedOutroMs`, indépendantes par borne, §9). Fonction pure.
  `TransitionTiming` (retranche la durée d’entrée : une intro « se termine » à son KF)
  et `CapsulePreset` sont aussi purs. Depuis le 2026-11-25, ces trois modules et
  leur spec sont dans Capsule Automation (`src/timing/`,
  [spec de distribution](../../../authoring/capsule-automation/specs/capsule-distribution-spec.md)),
  hors de `scene-factory`, qui dépend de `codplay-v1` (obsolète).
- Depuis le 2026-11-25, `CapsuleBounds.resolve` résout une seule fois toutes les
  bornes (fenêtres, verrous, transition effective, fusion) ; la timeline et le Builder
  la lisent via l’adaptateur `scene-bounds.ts`. Avant, chacun préparait ses entrées de
  `compute()` (racine, ordre, durée d’entrée, défauts) — d’où E8, l’écart de durée
  d’entrée et des enfants de capsule imbriquée placés sur `[0, dernier KF des
  enfants]` par le Builder.
- Matérialisation existante : glisser ou double-cliquer une borne virtuelle
  (`materializeVirtualKeyframe`, `mount.ts`) crée un KF réel verrouillé ; Échap avant
  le lâcher annule. Play, Seek, rebuild, resize et sélection ne matérialisent jamais.
- Le runtime ne voit que des bornes résolues (distribution §7).

## 4. Transitions

- **Nommée** (`kind: 'named'`, `name`, `durationMs`) : apparition/disparition sur
  le premier/dernier KF de pose. `transitionIn` se termine au KF, `transitionOut`
  commence au KF. Les propriétés animées vivent dans le preset, jamais dans le décor.
- **Interpolée** (`kind: 'interpolated'`, `durationMs`, `easing`, `direction`
  `before`/`after`) : transition d’état entre deux événements d’un même canal,
  raccourcissable d’un côté. Une première intro interpolée est refusée
  (`EDITOR_V2_FIRST_INTRO_UNSUPPORTED`).
- Exclusivité : sur un même segment, `transitionOut` de la source et `transitionIn`
  de la destination ne coexistent pas.
- Défauts : Capsule Automation synthétise l’événement manquant aux bornes du
  `timeRange` de l’enfant avec la transition de la capsule — réglage de la capsule
  (`defaultTransitionIn`/`Out`), sinon défaut du type, sinon défaut global
  ([spec Capsule Automation](../../../authoring/capsule-automation/specs/capsule-automation-spec.md)).
  Défauts par type (spec capsule historique) : `carousel`, `grille`, `card`
  `fade`/`fade` ; `rangee`, `liste` `fade`/aucune sortie.
- Catalogue (`DEFAULT_AUTO_CAPSULE_EVENT_DEFINITIONS`) : `cut` (0 ms), `fade`,
  `swipe-left|right|top|down`, `zoom` (300 ms) ; `--` est la sentinelle « aucune ».
- **Fusion aux bords d’une capsule** (précisée par l’utilisateur le 2026-11-25) :
  quand la borne d’un enfant coïncide avec la borne de même nom de sa capsule (écart
  de temps nul), la transition de la capsule couvre l’enfant ; l’enfant ne reçoit
  pas, par défaut, de transition propre. Exemple : un fondu d’entrée sur la capsule
  la fait apparaître avec son premier enfant, qui démarre avec elle. Un enfant qui
  démarre plus tard (mode séquentiel, décalage de stagger) garde la transition
  héritée. Une transition explicite posée par l’auteur sur l’enfant est conservée :
  un choix de l’auteur prime sur un défaut (décision du 2026-11-25 ; la spec de
  grille historique l’annulait en `cut`). La règle relève des réglages de Capsule
  Automation, pas d’une condition codée dans le Builder. Implémentée par
  `CapsuleBounds` (2026-11-25) ; la racine ne fusionne pas (B-12).
- Décidé mais non implémenté (spec de grille historique) : `Sustain` (comportement
  continu entre deux KF, hors décor).

## 5. Représentation dans la timeline

- Voulue : chaque transition dessinée en rampe (triangle et surface reliant
  l’extrémité de la transition au KF) ; « existant dans la version d’origine de
  l’éditeur (hors de ce dépôt), à reconstruire » (spec de grille historique, §2.2).
- Actuelle (`render/track-row.ts`) : un rectangle semi-transparent, seulement pour les
  transitions explicites des KF stockés ; rien pour les transitions héritées ni pour
  les bornes virtuelles. Bornes : demi-losanges, pleins pour une borne réelle, creux
  pour une virtuelle ([spec d’intégration](../../specs/editor-v2-integration-spec.md)).

## 6. Écarts constatés

- **E8 et transition effective** : corrigés le 2026-11-25 par la résolution unique
  (§3) ; la fusion aux bords (§4) est appliquée, hors racine.
- **D-HORS-PLAGE** : une action hors de la fenêtre doit recaler la tête sur la borne la
  plus proche ; aujourd’hui elle écrit le décor initial ou celui du dernier KF réel.
- **Édition des transitions** : le type et les commandes existent
  (`setKeyframeTransitionIn/Out`), sans interface.

## 7. Retour d’implémentation de B-8 et B-9 (30 nov.)

Remarques pour la reprise ; décisions et actions restantes : [plan Capsules et zones](../2026-11-25-capsules-zones-plan.md), action 2.

- **Instant négatif d’une borne liée.** Un enfant lié qui démarre avec une capsule née
  à 0 s est fusionné au début de la fenêtre de celle-ci, dans le pré-roll : son intro
  vaut −300 ms (projection exacte, spec de distribution §5 et §6). La validation du
  Builder refusait tout instant négatif ; elle ne contrôle plus que les instants
  saisis. Autres lecteurs de `timeMs` non revus : affichage de la timeline (la ligne
  part du bord gauche), bridage du glisser, matérialisation. Relève de B-15 (étape 4b).
- **Critère du recalage.** Une fenêtre est « recalculée » quand une borne déplacée par
  la commande n’est pas verrouillée après elle. Limites : si l’auteur déplace une
  borne verrouillée pendant que l’autre, liée, bouge aussi, rien n’est recalé ; un KF
  hors de l’ancienne fenêtre est extrapolé par la même règle linéaire ; une ancienne
  fenêtre de durée nulle donne une simple translation. Les instants recalés ne sont
  pas arrondis.
- **Lien durable.** Seul `markerId` garde l’instant d’un KF. Noms de KF et cues ne
  sont pas des liens (B-10) : un KF posé sur une cue est recalé comme un autre.
- **Indisponibilité.** La timeline réutilise `seq-kf--out-of-bounds`, le même signal
  que « hors des bornes du parent » (action 3, qui lit encore les KF de la capsule et
  pas sa fenêtre résolue) : les deux cas ne se distinguent pas à l’écran. Seul le
  Builder retire les KF indisponibles ; la palette et la projection du pont Décor
  lisent encore tous les KF — divergence possible pour un style porté par un KF
  indisponible (non vérifié). Sélection et édition d’un KF indisponible non vérifiées.
- **Données antérieures.** Un item rattaché avant le 30 nov. garde ses bornes
  verrouillées et sa position directe (bloc orange de la copie de test) ; aucune
  migration : le sortir puis le redéposer applique la règle.
- **Item à trajectoire déposé dans une grille — l’instance n’est plus créée.** Le
  canvas « périmé » était l’ancienne instance restée affichée : chaque création
  d’instance échoue (« Geometry capture requires an initialized runtime player. »,
  `presentation-controller.ts`, appelé par la capture de mouvement du runtime). Le
  Builder émet un `move` vers une case dont la transition part de l’instant 0 du
  runtime (intro liée à −300 ms + pré-roll de 300 ms). Reproduit hors navigateur
  par le vrai pont du lecteur (jsdom) : la même scène échoue ; intro ramenée à 0 →
  succès ; trajectoires ou rotation sur la tangente retirées → échec inchangé. Un
  enfant de grille qui change de case dès l’instant 0, intro **verrouillée** à 0 ms
  et pré-roll nul (`cut`), échoue aussi : le défaut précède B-8, qui le rend
  fréquent. Un item racine qui se déplace dès 0 sans `move` n’échoue pas ; avec une
  trajectoire (`move` vers la racine) et un pré-roll nul, il échoue. Reproduction
  indépendante par la seule API publique de CodPlay (`new CodPlay`, `build`,
  `instances.create`) : une racine `list`, un item `tag`, une action `move` avec
  `transition.duration` déclenchée par un `eventimes` à `startAt: 0` → l’erreur, avec
  ou sans `path` ; à `startAt: 1` → succès. Aucune spec de CodPlay n’interdit une
  action à 0. Origine dans le runtime : à la première présentation, le contrôleur
  de mouvement (`motion-controller.ts`) traite les occurrences de `move` qui
  démarrent à l’instant courant et demande une présentation pour capture
  (`presentSceneForGeometryCapture`), refusée tant que le lecteur n’est pas prêt.
- **Sortie vers la racine — piste d’implémentation** (décision au plan). La
  géométrie présentée se compose par capture affine (`captureHtmlPose`, comme
  `composeRenderedItem` et `captureParentTransform`, `presentation-reading.ts`), non
  par un recalcul de la grille à partir du document (gouttières, padding, zones de la
  racine, rotation de la capsule : circuit parallèle). Le Builder émet un nœud
  `editor-cell-target:<capsule>:<ligne>:<colonne>` par case référencée : chaque pose
  qui référence une case peut prendre l’emprise capturée de ce nœud, plus son
  Décalage. Chemin du dépôt : `TRACK.MOVE` (machine du sequence-editor) émet
  `commandBatch`, relayé par `sequence-editor/controller.ts` ; la capture doit être
  faite par un pont qui accède à l’hôte de scène, puis transmise à `attachItem`.
  Limites : la capsule doit être présentée au moment du dépôt ; une capsule qui se
  déplace entre ses KF est capturée à l’instant courant.

## 8. Historique et sources

- Specs historiques retirées par le commit `090e87fe` (« nettoyage docs ») :
  `plan/2026-06-11-sequence-editor-grid-spec.md` (§2.2 transitions, §2.3
  copy-on-write, §2.4 bornes V2, §2.4.1 bornes virtuelles) et
  `plan/2026-07-08-capsule-spec.md` (sous-types, défauts, catalogue). Lecture :
  `git show 090e87fe^:<chemin>`.
- La « version qui fonctionnait » (rampes de transition) est hors de ce dépôt.
- Décisions utilisateur : D-NAISS, D-HORS-PLAGE et principe directeur « Décor et item »
  ([plan de revue](../2026-11-24-revue-interface-items-plan.md)) ; trois attributs
  d’une borne (2026-11-25, §2 ci-dessus).
