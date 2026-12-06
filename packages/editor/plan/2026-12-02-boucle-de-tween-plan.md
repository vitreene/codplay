# Boucle de tween dans Editor — plan

Statut : **Fixe** (accepté par l'utilisateur, 2 déc.). Les décisions L-1 à L-8, L-10 et L-12 sont
acceptées ; L-9 et L-11 sont **provisoires** : on les implémente, on les essaie, puis on corrige leurs
limites et impasses. Le code suit le modèle de segments.

Prérequis : le [plan du modèle de segments](./2026-12-02-modele-de-segments-plan.md) (découpage par
propriété, coupe, réunion, registre des valeurs de segment). La boucle et `turns` en sont deux
entrées ; ce plan ne répète ni ses règles ni ses cas chiffrés.

Contrats propres à ce plan : [action de style ACE](../../codplay/specs/ace-calculation-v2-spec.md)
(options `loop`, `alternate`), [easing de mouvement](../specs/motion-easing-spec.md) (vocabulaire
ACE, E-4 du [plan trajectoire](./2026-12-01-trajectoire-et-cadrage-plan.md)). Principe CodPlay
(backlog des évolutions) : pas d'émetteur d'évènements `loop` ; la répétition se porte par le
**tween**, dont un évènement peut commander l'interruption. Ce « tween » est la `TweenAction` (action
à fonction, interruptible par `tween:stop`). Ce plan emploie `loop` et `alternate` sur des **tweens de
style** (valeurs déclaratives d'une action de style, calculées par ACE), sans interruption :
répétition bornée seulement (L-4).

## Décisions acceptées

- **L-1.** Les noms sont ceux d'ACE : `loop` (répétitions après la première) et `alternate`.
  `loopDelay` et `reversed` viendront plus tard. Aucune définition propre à Editor.
- **L-2.** L'auteur saisit un **nombre de répétitions** (`loop` d'ACE ; utilisateur, 5 déc.) ; le
  cycle vaut la durée du segment ÷ (répétitions + 1). Aucun KF ne bouge, aucun cycle n'est coupé.
- **L-3.** La boucle porte sur **des propriétés**, non sur le segment entier : transformations
  (`scale`, `rotate`…), couleurs, opacité. C'est une **valeur de décor**. Un item peut pulser (échelle
  bouclée) tout en suivant une trajectoire (position non bouclée) : chaque propriété d'une action
  porte ses propres options.
- **L-4.** **Bornée seulement** en v1. Une répétition non bornée attend l'interruption par évènement
  d'un tween de style (`tween:stop` ne couvre aujourd'hui que les `TweenAction`,
  `materialize.ts:214-221`) et la réflexion sur la boucle d'évènements.
- **L-5.** La timeline n'est pas adaptée en v1 ; une version adaptée sera pensée après.

## Décisions acceptées (suite)

- **L-6. Modèle.** `Decor.loop?: Record<propriété, { loop: number; alternate?: boolean }>`,
  capacité **segment-locale** portée par le décor du KF **cible** de la chaîne qui possède la
  propriété, comme `Decor.path` : hors cascade, copy-on-write si le décor est partagé
  (`item-decor-commands.ts`). Clés : une clé de `style` (`opacity`, `background-color`…) ou un canal
  de pose (`rotate`, `scale`) ; le Builder développe `scale` en `scaleX` / `scaleY`.
- **L-7. Builder.** `buildStyleTransition` écrit `loop` et `alternate` sur le tween de chaque
  propriété bouclée, avec `duration = durée du segment ÷ (loop + 1)` ; le départ et la durée totale
  du segment ne changent pas. `decor-resolution.ts:76` ajoute `loop` à la liste des champs hors
  style. Diagnostics, sans scène partielle :
  - propriété bouclée absente des tweens du segment (identique des deux côtés, discrète, non
    interpolable, `x` / `y` d'un segment à trajectoire chronométrée : simples affectations) ;
  - `alternate` avec un nombre pair de passes : la valeur à l'instant du KF cible ne serait pas
    celle de son décor.
  Le chemin (`move`) n'est jamais bouclé ; il reste dans la même action que les tweens bouclés.
- **L-8. Un seul calcul.** La valeur d'une propriété bouclée à un instant vient de `SegmentChain`,
  donc d'ACE (`prepareTween` / `resolveTween`), jamais d'un recalcul Editor.
- **L-9 (provisoire). Un KF qui définit la propriété bouclée à l'intérieur de son segment est
  refusé en v1** (entrée `loop` du registre ; cas chiffré dans le modèle de segments), avec un message
  qui demande de retirer d'abord la répétition. Un KF qui ne la définit pas ne coupe pas la boucle :
  un point de passage (`translate`) laisse le pulse courir. Valeur de crête et phase de reprise :
  hors v1.
- **L-10. Interface v1.** Section « Répétition » de la palette Décor, pour le segment qui aboutit
  au KF sélectionné : une ligne par propriété bouclable (interpolée entre les deux KF, quelle que
  soit sa chaîne), un curseur de répétitions, une bascule « aller-retour » qui n'offre que les
  nombres valides. Construite sur les briques de la refonte de l'interface (actions 1 à 3 de son
  [plan](./2026-12-01-refonte-interface-plan.md)) pour n'être écrite qu'une fois. Aucune adaptation
  de la timeline.
- **L-11 (provisoire). Tours : `turns` sur `rotate`, en v1.** `OffsetData.turns?: number`, entier
  signé, **0 par défaut** (positif : sens horaire, comme un angle CSS positif). Valeur de pose
  **segment-locale** comme `Decor.path` : portée par le KF cible, hors cascade (`mergeOffsetData`),
  sinon chaque segment suivant tournerait encore. `rotate` reste l'angle d'arrivée normalisé ; le
  tween va de la source à `source + arc le plus court + 360 × turns`. L'orientation finale est donc
  toujours celle du décor cible. L'easing est celui du segment, sur tout le parcours ; N tours à
  vitesse constante : `turns` N avec `linear`.
  - 0° → 0°, `turns` 1 : 360° dans le sens horaire (un tour sur place).
  - 0° → 90°, `turns` 1 : 450°.
  - 0° → 270° (soit −90°), `turns` 1 : 270° horaire au lieu de 90° antihoraire.
  - 0° → 0°, `turns` −2 : −720° (deux tours antihoraires).
  - Le Builder doit forcer le tween de `rotate` quand `turns` ≠ 0, même si les angles source et
    cible sont égaux (le diff est alors vide).
  - **Pas de `turns` en mode tangent** (décidé, utilisateur, 2 déc.) : la rotation y suit la
    trajectoire. La palette n'offre pas le champ ; une valeur présente dans le document est refusée
    par un diagnostic du Builder.
  - Coupe et réunion : entrée `turns` du registre (table du modèle de segments).
- **L-12. Une seule échelle.** `offset.scale` reste le seul stockage de l'échelle auteur ; la
  boucle d'échelle (L-6) porte sur lui. Aucune échelle d'effet dans `style.scale` : deux échelles,
  sur et hors pose, obligeraient le cadre, les cadres fantômes, la capture de pose, le
  redimensionnement en zone et la palette à les fusionner chacun. Vérifié : avec une échelle d'effet,
  un item rendu à 1,829 (effet 1,219 × pose 1,5) avait un cadre à 1,5 ; la transition nommée `zoom`,
  seule autre échelle (canal scalaire du perso, non auteur), a déjà perdu sa sortie dans le mode de
  transformation scindé. Le cadre ne change pas l'échelle par défaut ; la palette, quand elle
  exposera l'échelle, écrira cette même propriété.

## Hors v1

- Valeur de crête et phase de reprise pour couper une boucle (L-9).
- Boucle non bornée ; boucle d'évènements ; timeline adaptée.

## Prérequis et gates

- Plan CodPlay [propriétés de transformation](../../codplay/plan/transform-properties-plan.md) : item
  « vérifier `loop` et `alternate` à travers ACE, la résolution logique et le runner HTML, y compris
  Play/Seek » encore non coché. À réaliser avant d'accepter la fonction dans Editor.
- Aucune modification du cœur CodPlay n'est prévue. Si la vérification ci-dessus révèle un défaut du
  cœur, il suit sa propre procédure (démonstration de nécessité, autorisation, plan accepté).

## Actions ordonnées (après validation)

0. Le modèle de segments d'abord (étapes 1 à 3 de son plan).
1. Entrée `loop` du registre (valeur de décor `Decor.loop`, copy-on-write, refus de L-9) et commande
   `setSegmentValue` de la façade (Undo) ; garde de persistance (JSON de décor déjà opaque, aucune
   migration).
2. Builder : écriture des options, durée par passe, diagnostics, exclusion de la cascade.
3. Palette (L-10) par le circuit du Décor existant.
4. Entrée `turns` du registre (L-11) : champ, exclusion de la cascade, cible du tween de `rotate`
   (diff forcé), palette (un entier à côté de l'angle).
   Fait le 4 déc. (voir le [modèle de segments](./2026-12-02-modele-de-segments-plan.md), étapes 3 et
   4) ; affichage sur un segment à chemin rétabli par D4 (tween à `path`). Vérification CodPlay de
   « Prérequis et gates » faite (`style-loop-alternate.spec.ts`, sans défaut).

## Exécution des actions 1 à 3 et 5 (5 déc.)

Fait ; suite verte (1 053), typecheck, build.
- **Modèle** : `Decor.loop` (`SegmentLoop`), lu sur le KF cible (`segmentLoop`, `loopKey` : `scale` pour
  les deux axes), hors cascade (`resolveEffectiveKeyframePatch`, base d'une cible temporaire), hors
  décoration (`carriesDecoration`). Persistance : JSON de décor opaque, sans migration.
- **Registre** : entrée `loop` ; un KF qui définit une propriété bouclée dans son segment est refusé
  (`propertyDefinedInsideLoop`). `SegmentOperations` rend un résultat typé (`ok` / `refused`) ; la
  façade fait d'un refus un échec de commande, montré à l'auteur, sans changer document ni historique.
- **Builder** : `applySegmentLoops` (durée par passe, `loop`, `alternate`) ; diagnostics
  `EDITOR_V2_LOOP_NOT_REALIZED` (position, propriété non interpolée, passes non entières, aller-retour
  sur un nombre pair) et `EDITOR_V2_LOOP_WITHOUT_SEGMENT`. Un seul calcul : `runningStyle` applique
  les mêmes options (`loopTween`).
- **Palette** : retirée (utilisateur, 5 déc.) ; l'interface de ce point est celle des
  [animations préconçues](./2026-12-05-animations-preconcues-plan.md). `Decor.loop`, son Builder et
  son registre sont gardés, sans interface, pour une version ultérieure.
- **Démo Anime.js** (action 5, par l'API) : remplacée par l'animation `pulse` (plan des animations).
- **Preuves** : `tests/segment-model/loop.spec.ts` (options, valeurs CodPlay au Seek et en Play,
  diagnostics, refus, réunion).
- **Reste** : revue manuelle, puis spec.
5. Réécriture du pulse de la scène de démo Anime.js : échelle bouclée sur `offset.scale` avec une
   trajectoire dans la même action : validation d'usage.

## Acceptation

Coupe, réunion et refus : acceptation du modèle de segments. Mode opératoire de cette
implémentation (pas une règle générale) : pour la boucle et `turns`, la même acceptation vérifie la
réalisation au build et l'édition par l'interface.

- Builder : tween bouclé dans la même action que le chemin non bouclé ; parité ; propriété non
  bouclable refusée ; cycle = durée ÷ passes.
- CodPlay réel : valeurs au Seek et pendant Play, aux frontières de passe et au KF cible.
- Gestes : pendant une boucle d'échelle, le cadre de sélection et les cadres fantômes suivent
  l'échelle rendue, axe par axe (échelle non uniforme comprise) ; capture de pose exacte.
- Interface, boucle : l'auteur crée, règle (passes, aller-retour) puis retire la répétition d'une
  propriété depuis la palette ; un Undo par geste ; rechargement.
- `turns` : les quatre cas chiffrés de L-11 au Seek et pendant Play ; angle final égal à celui du
  décor cible ; aucune rotation en trop au segment suivant. Interface : l'auteur règle `turns` depuis
  la palette ; en mode tangent, le Builder ne le réalise pas (diagnostic) et la palette ne l'offre
  pas.
- Persistance : aller-retour SQLite, rechargement.
- Safari : scène de démo rejouée avec la boucle ; revue manuelle avant mise à jour des specs.
