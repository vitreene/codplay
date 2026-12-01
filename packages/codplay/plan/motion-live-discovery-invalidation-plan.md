# Plan — préparation motion déclenchée par occurrence `move`

## Statut

> Status: En cours — direction de migration acceptée ; application et gates
> d'acceptation restent ouvertes.
> CodPlay version: V2 foundation

La note de cadrage
[`2026-09-07-motion-reparent-event-driven-preparation.md`](./notes/2026-09-07-motion-reparent-event-driven-preparation.md)
conserve le motif de cette direction. Ce plan ne garde que l'architecture
acceptée qui reste à appliquer et les gates ouvertes ; le comportement déjà
implémenté et vérifié est dans les spécifications citées ci-dessous.

Les comportements vérifiés sur le temps absolu et la capture des frontières
sont décrits dans la [spécification motion](../specs/motion-frame-v2-spec.md) ;
la dépendance à une target déplacée est décrite dans sa
[spécification retarget](../specs/move-target-dependency-v2-spec.md). Ce plan
garde la préparation par occurrence, la partition des ressources et les
validations motion qui ne sont pas encore acceptées.

## But et limites

Le runner ne doit préparer des positions et un graphe motion que lorsqu’il
matérialise une occurrence résolue de `move` qui nécessite une présentation
visuelle. Il ne doit ni anticiper les moves futurs sans dépendance de capture,
ni rescanner le journal à chaque présentation normale. Une fermeture locale
des ancêtres nécessaires au LAST d’une occurrence déjà résolue reste autorisée.

La forme auteur et les capacités structurelles de `move` sont définies dans la
[spécification `move`](../specs/move-v2-spec.md). Ce plan porte sur la
préparation motion déclenchée par occurrence et ses validations runtime.

Le plan ne crée ni second player, ni second journal, ni API de visibilité de
story. Les démos restent des fixtures de validation : elles révèlent les cas que
le core doit traiter, mais ne fournissent aucune condition de runtime.

## Invariants à préserver

- `SolvedGraph` et le journal restent les seules sources de structure et de
  faits logiques ; la géométrie capturée est une donnée de présentation.
- Un événement sans action `move` ne déclenche pas la découverte, la capture ou
  l’overlay du graphe de positions traité par ce plan. Une action de pose qui
  relève d’un autre contrat conserve son traitement propre.
- Un `move` local conserve son host local. Lorsqu’il porte une transition
  temporisée (`duration > 0`), il engage néanmoins la capture FIRST/LAST et les
  keyframes requis ;
  il ne passe pas par le host d’overlay `reparent`.
- Un `move` structurel sans présentation animée reste immédiat et ne lit pas la
  géométrie.
- Les événements compilés, live, issus d’une cascade et reconstruits par Seek
  empruntent le même circuit interne.
- `play(t)` et `seek(t)` publient la même frame pour le même journal, viewport
  et état auteur.
- Les nœuds auteur, composants, services, player et runner survivent à un Seek
  et à un reset ; seules les ressources de présentation sont temporaires.

## Architecture cible

### Occurrence résolue, non catalogue global

Lorsque le player traite un événement, il résout déjà l’action, les items
concernés, les états structurels avant et après, ainsi que les stories de ces
états. À ce point, il transporte au runner une occurrence interne et éphémère
si l’action contient un `move`.

L’occurrence porte au minimum l’identité du fait ou de l’événement compilé,
l’instant absolu, le `move` résolu, les items concernés et l’appartenance de
story avant/après. Ses noms de champs restent internes au circuit player/runner.
Elle n’est ni exposée au public, ni stockée dans un second journal, ni
reconstruite par un scan du journal.

```text
événement traité
  -> action résolue et structure before / after
  -> occurrence interne de move
  -> décision local / reparent et besoin de présentation
  -> préparation du seul groupe nécessaire
  -> commit atomique du delta de graphe
  -> présentation de la frame demandée
```

Les trois origines doivent produire la même occurrence : franchissement d’un
événement compilé pendant Play, append live ou cascade, et reconstruction lors
d’un Seek. Un Seek ne prépare que les groupes nécessaires à sa frame cible ou à
la fermeture dont dépend cette frame ; un groupe déjà terminé et sans dépendance
de présentation n’est pas préparé par anticipation.

### Aucun travail motion à `init()` ni dans une présentation ordinaire

`HtmlPlayerRunner.init()` initialise le runner et les nœuds auteur, sans
compiler un catalogue de moves et sans appeler de capture générale pour ce
graphe.
`present()` et son équivalent appelé après une matérialisation normale se
contentent de résoudre et d’appliquer des données déjà préparées. Ils ne lisent
ni le journal pour retrouver un move, ni la géométrie DOM, ni une frontière de
reset pour la branche `move`/`reparent`. Une action de pose qui relève d’un
contrat distinct conserve son propre cycle de préparation et de présentation.

Le mécanisme actuel de `rebuildMotionBoundaries()` est donc remplacé par deux
responsabilités distinctes :

1. la préparation ciblée d’un groupe à partir de l’occurrence qui vient d’être
   résolue ;
2. la présentation d’un graphe déjà committé.

Il n’existe plus de rebuild général à l’initialisation ou à chaque frame. Une
révision du journal n’est pas un signal suffisant pour déclencher une découverte
motion.

### Rappel du contrat de capture locale et des états `className`/`style`

Le contrat existant dissocie le choix `local`/`reparent` de la capture des
positions. Une occurrence `move` munie d’une transition temporisée (`duration >
0`) capture FIRST avant `startAt`, puis LAST à son endpoint, même lorsque la
target et le parent restent identiques. Dans ce cas, le host reste local et
aucune ressource d’overlay n’est créée. La migration doit conserver cette règle.

Les propriétés `className` et `style` de la même action sont appliquées lors des
matérialisations `before`, `afterStart`, keyframes et `after`. Leur effet de
layout ou de transform entre donc dans les positions mesurées. Un tween de style
reconnu par le materializer conserve aussi son chemin de capture FIRST/LAST,
sans reflow structurel ni overlay par défaut.

Exception nécessaire pour les tweens de style répétés : lorsque la déclaration
porte `loop` ou `alternate` et que sa durée totale dépasse sa première itération,
ACE reste l'autorité de la valeur du style sur le nœud auteur. Le graphe
géométrique ne transforme pas cette séquence en un unique segment FIRST/LAST,
car cela supprimerait les retours successifs et pourrait créer un overlay
induit. Le nœud reste donc dans son parent pendant toute cette animation ; seuls
les `move` qui demandent réellement `reparent` utilisent l'overlay.

Le but d’interpoler une position doit donc être exprimé par une transition
temporisée du `move` ou par un tween de style reconnu. Une attribution directe de
classe ou de style sans cette durée ne donne pas de borne d’interpolation : elle
reste une mutation immédiate et ne crée pas à elle seule une frontière motion.
Le runner ne déduit pas une transition CSS calculée.

### Groupe de capture et commit unique

Les moves qui partagent une même frontière et une même fermeture de composition
sont préparés comme un groupe. Le regroupement emploie les données structurelles
déjà résolues, jamais une convention de démo. Les segments locaux et reparent
restent séparés selon leur régime de présentation.

La préparation produit un delta immuable : snapshots nécessaires, segments,
ressources de présentation et ensemble des stories touchées. Le système motion
ajoute ou remplace ce delta en une seule opération. Frontières, partitions de
reset et graphe ne sont donc plus affectés par plusieurs appels qui reconstruisent
successivement le même graphe.

La sortie de capture live `endEmit`, la frontière `persist-only`, les retargets
et les événements simultanés utilisent ce même regroupement ordonné. Le FIRST
live garde sa sémantique particulière de pose visible avant le commit ; il ne
devient pas un fait logique ni une trajectoire de relecture distincte.

## Transaction synchrone de Seek

Un `Seek` n’est pas une lecture ralentie. Il calcule entièrement la projection
de l’instant demandé, puis la présente une seule fois. Le navigateur ne repeint
pas au milieu d’un appel JavaScript synchrone ; aucune frame intermédiaire n’est
donc publiée et l’horloge CodPlay n’avance pas pendant l’opération.

```text
seek(t)
  -> valider toutes les cibles
  -> reconstruire les scènes et préparer les modules
  -> capturer synchroniquement les groupes motion nécessaires
  -> commit atomique des frontières, resets et graphe
  -> présenter la scène cible une seule fois
```

Pour un Seek groupé, toutes les instances terminent `validate` et `prepare`
avant le moindre `commit`, puis sont présentées après le commit de l’ensemble.
Une erreur avant la fin restaure la présentation précédente avant que l’appel
ne rende la main. Les mesures `FIRST`, `afterStart`, keyframes et `LAST` d’un
groupe sont capturées dans la même opération synchrone ; elles ne sont jamais
assemblées sur plusieurs frames.

La préparation peut bloquer brièvement le thread principal si la scène est
lourde. C’est le coût assumé de l’atomicité et de l’égalité `play(t) = seek(t)`.
Il n’existe pas de budget coopératif, de yield multi-frame ou d’attente interne
à ajouter au contrat de Seek. La promesse publique de `telco.seek()` reste une
enveloppe de commande ; elle se résout après cette transaction synchrone.

## Portée de l’overlay

Le conteneur est choisi à partir des stories logiques résolues avant et après la
frontière, jamais à partir de l’ascendance DOM ni d’un état de présentation.

| Situation résolue | Conteneur d’overlay | Règle de coût |
|---|---|---|
| Même story, racine visuelle unique | conteneur de cette story | chemin normal et fermeture locale |
| Même story, plusieurs racines visuelles | repli existant sous la racine de scène, identifié par story | conserve le parentage et l’ordre de `flip-stress` |
| Stories différentes | racine de scène, identifiée par transaction | exception de dernier ressort, fermeture élargie |

Un `reparent: true` interne à une story ne monte jamais à la racine par
commodité. Un reparent structurel inter-story est le seul cas courant qui exige
un repère commun. L’identité de groupe doit donc porter les stories touchées et
une clé de scope ; `motion-container.ts` ne peut plus décider avec un seul
`storyId` lorsqu’une occurrence traverse deux stories.

## Reset chaud

Le reset restaure les valeurs initiales compilées de sa story dans l’instance
existante. Il ne recrée ni player, ni runner, ni composant, ni service, et ne
déclenche aucune découverte ou capture motion.

Le journal conserve le fait de reset. Le graphe de présentation, lui, doit être
partitionné par groupe et stories touchées : le reset libère les ressources
overlay et retire tout groupe qui touche la story réinitialisée, y compris un
groupe inter-story. Il ne masque pas des segments historiques à l’aide d’une
barrière temporelle. Les données de position retirées ne sont plus retenues par
le graphe.

Un Seek avant le reset reconstruit l’état logique sur la même instance et prépare
à nouveau seulement un move qui doit être présenté. Ce comportement remplace la
conservation de graphes précédents sous `resetTimesByItem`.

### Ordre avec une préparation et acceptation du reset

Une préparation qui touche la story réinitialisée doit être annulée ou
committée avant le reset ; elle ne peut publier ses captures ou son graphe
après lui. Ses ressources provisoires sont libérées. La vérification doit
retirer géométrie, frontières et overlays d’un groupe local comme inter-story.

Le cas local reset→retrait→Seek avant/restauration→Seek frontière/retrait est
couvert par `facade.spec.ts`. Restent le reset pendant move/reparent, les
groupes inter-story, les resets à temps égal, Seek à froid et après capture,
resize paresseux, persistance, lifecycle et destruction sans ghost ni capture
tardive. Le reset seul ne doit provoquer aucune mesure. La matrice intégrée
reste portée une seule fois par le plan runner HTML.

## Invalidation géométrique

Un resize invalide les poses capturées, sans réintroduire un catalogue global ni
une recapture immédiate de tous les moves. Les groupes devenus invalides sont
recapturés lorsqu’ils doivent à nouveau être présentés par Play ou Seek. Une
destruction finale libère leurs ressources comme aujourd’hui.

### Dépendance d’une trajectoire à sa target

Le sous-ensemble vérifié du retarget du graphe est normatif dans la
[spécification dédiée](../specs/move-target-dependency-v2-spec.md). Le plan
[d'acceptation target](./move-target-dependency-plan.md) garde les validations
runner, Play/Seek et cycle de vie encore ouvertes. Ce plan traite seulement le
raccord de ces occurrences au regroupement et à la préparation motion ; il ne
réouvre ni ne reformule le contrat déjà certifié.

## Travail restant

La rupture de présentation après Seek introduite par `333b5327` est corrigée :
le raccord runtime est restauré et les tests facade/flip-stress associés
passent. Le comportement vérifié est décrit dans la
[spécification motion](../specs/motion-frame-v2-spec.md) et la cause historique
est consignée dans la
[note d’analyse éditeur](../../editor/plan/notes/2026-10-29-editor-path-playback-analysis.md).
Le reste de ce plan conserve les gates distinctes de composition, partition,
resize, persistance et lifecycle.

Le transport des occurrences et les comportements de temps absolu et de capture
vérifiés sont décrits dans la [spécification motion](../specs/motion-frame-v2-spec.md).
Le plan ne garde que les gates d’application encore ouvertes :

- [x] Prouver qu’une présentation sans occurrence move ne déclenche ni
      capture géométrique ni construction du graphe de positions. Vérifié le
      2026-09-26 par la présentation HTML runner d’une scène à animation de
      styles seule : aucun snapshot géométrique, aucune lecture de rectangle et
      aucun graphe motion n’est créé ; voir
      [`player-runner.spec.ts`](../tests/runtime/runner-html/player-runner.spec.ts).
- [x] Transmettre le `hostRoot` du slot comme racine effective de la scène
      enfant pour `@root` et le fallback motion, puis restaurer la racine de
      création au détachement. Le runner détruit les ressources motion de
      l'ancienne racine ; le montage suivant prépare le nouvel overlay dans son
      slot. Vérifié dans `tests/facade/foreign-mount.spec.ts` avec une scène
      multi-racines créée sans `root`, un move compilé et un move live, puis
      détachement/remontage ; l'instance à `root` explicite vérifie la
      restauration. Le rebinding du résolveur est aussi couvert par
      `tests/runtime/runner-html/motion-container.spec.ts`.
- [x] Aligner l'overlay fixed sur la racine motion effective et vérifier
      l'interpolation Safari après montage dans un slot. Avant correction,
      Safari mesurait le slot à `(285, 137)`, la couche absolute à `(0, 0)` et
      la pose cible à `(-285, -137)`. Le présentateur applique maintenant la
      transformation racine→couche fixed ; `motion-presentation-host.spec.ts`
      vérifie la racine static décalée et l'endpoint viewport. Les tests host,
      montage enfant et position passent (`45/45`). Le 14 octobre, Safari visible
      mesure la cible à `(0, 0)`, `1024 × 664 px` et montre le clone parcourir
      l'aller et le retour jusqu'aux rectangles source et cible, sans cadre
      isolé ni saut observé ; les frames et mesures sont dans la
      [note d'enquête Elcé](../../elce/notes/2026-10-14-elce-viewport-expansion-enquete.md).
- [ ] Valider les non-régressions parent/enfant et reparent, puis le resize.
      La mesure Safari couvre le déplacement dans le slot Elcé, pas encore ces
      cas de composition ni la recapture géométrique après resize.
- [x] Rétablir la préparation motion des présentations finales Seek sans
      assimiler Seek à `geometry-capture`. Les tests facade et flip-stress
      couvrent les seeks sans montage ; Play après Seek initial et l'arc sont
      aussi vérifiés dans Editor au navigateur. Les compositions parent/enfant,
      resize, reset, persistance et lifecycle restent les gates ci-dessous et
      au [plan runner HTML](./runner-flip-integration-study.md).
- [ ] Achever et valider la partition des groupes par toutes les stories
      touchées : un reset retire entièrement les groupes concernés et leurs
      ressources ; un Seek antérieur ne les reconstruit que si la frame le
      requiert.
- [ ] Valider l’invalidation paresseuse après resize : ne recapturer que les
      groupes requis par la frame active et conserver les occurrences futures
      pour leur présentation.

L’acceptation intégrée sur position et flip-stress — Play/Seek, reset,
resize, persistance, lifecycle, destruction et Safari — reste au
[plan runner HTML](./runner-flip-integration-study.md), qui porte cette matrice
une seule fois.

## Validation ciblée restante

La correction de capture affine du 28 octobre 2026 est vérifiée dans la
[spécification motion](../specs/motion-frame-v2-spec.md#capture-affine-des-items-html).
Pour le raccord Seek restauré le 29 octobre, les suites ciblées facade,
flip-stress, runner, méthodes HTML et géométrie passent : 12 fichiers, 142
tests. La validation complète a deux erreurs `localStorage` de teardown dans
Sighty et un cas éditeur préexistant ; ils ne sont pas attribués à cette
restauration.

Les validations restantes doivent établir que :

- les événements compilés, live et reconstruits par Seek transmettent les
  occurrences au même chemin de préparation ; le témoin Seek initial → Play
  passe depuis la restauration du 29 octobre ;
- le reset retire les groupes touchés sans capture, et le resize invalide les
  poses pour une recapture paresseuse.

Le retarget ciblé suit sa
[spécification](../specs/move-target-dependency-v2-spec.md) et son plan
d'acceptation. Les tests intégrés parent/enfant, Play/Seek, reset, resize,
persistance, lifecycle et navigateur sont centralisés dans le
[plan runner HTML](./runner-flip-integration-study.md).

## Occurrence `move` active à l’instant 0 — création d’instance refusée

Statut : **En cours** — correction du cœur autorisée par l’utilisateur (30 nov.) ;
exécution selon les actions ci-dessous.

### Constat

`codplay.instances.create` lève « Geometry capture requires an initialized
runtime player. » dès qu’une action `move` avec `transition.duration > 0` est
déclenchée à `startAt: 0`, avec ou sans `path`. La même action à `startAt: 1`
crée l’instance. Aucune spécification n’interdit une action à l’instant 0.

Reproduction par la seule API publique (`new CodPlay`, `build`,
`instances.create`) : une racine `list` montée sur `@root`, un perso `tag`
placé dans la racine, une action `{ move: { target: 'root', transition: {
duration: 2000 } } }` et un `eventimes` `{ name, startAt: 0 }`. Constaté dans
Editor : un enfant de capsule né avec elle est fusionné au début de la fenêtre
de la capsule, soit l’instant 0 du runtime pour une capsule née à 0 ; la scène
ne se lance plus.

### Cause

Pile : `RuntimePlayerLifecycleController.init()`
(`lifecycle-controller.ts`, l. 147-149) reconstruit la scène à 0, l’enregistre
puis la présente alors que le cycle de vie vaut encore `idle` (il passe à
`ready` l. 160). `RuntimePlayerPresentation.present()` collecte les occurrences
actives à 0 (`collectMoveOccurrences` sans scène précédente) ;
`HtmlPlayerMotionController.presentMotion()` → `rebuildMotionBoundaries()` →
`captureHtmlMotionBoundaries()` demande `presentSceneForGeometryCapture()`, que
`RuntimePlayerPresentationController` refuse tant que
`isReadyForPresentation()` exclut `idle`. À `startAt: 1`, l’occurrence n’est pas
active pendant `init()` : elle est préparée au premier Play ou Seek, lecteur
prêt.

### Contrats appliqués

- Une occurrence `move` à transition temporisée capture FIRST avant `startAt`
  puis LAST (« Rappel du contrat de capture locale » ci-dessus).
- La préparation est déclenchée par l’occurrence résolue, sans catalogue ni
  rebuild général à `init()` (« Aucun travail motion à `init()` »).
- `play(t)` et `seek(t)` publient la même frame ; la reconstruction de `init()`
  à 0 est l’une des origines qui doivent produire la même occurrence.
- Exigence de l’utilisateur (30 nov.) : avant tout Play, l’instance créée est
  construite et présente ce qui doit l’être à l’instant 0 ; `seek(0)` présente
  la même frame, quel que soit l’état d’où il part.

### Décision proposée

Autoriser la présentation pour capture géométrique dès que `init()` a
enregistré la scène résolue, au lieu d’attendre l’état `ready`. L’occurrence
active à 0 est alors préparée par le circuit existant, comme le ferait un Seek
à 0. Le garde de `prepareExternalPresentation` ne change pas.

Écartées :

- Différer la préparation au premier Play ou Seek : l’occurrence active à 0 est
  déjà appliquée par `init()` ; un Play depuis 0 ne la recollecte pas, l’item
  sauterait sans interpolation.
- Décaler les instants dans Editor : masque le défaut pour tout autre
  appelant de CodPlay.

### Actions ordonnées

1. Test de régression façade, fixture propre :
   `tests/facade/move-at-initial-boundary.spec.ts`. Cas : `move` temporisé à
   `startAt: 0` vers la racine, avec et sans `path` ; témoin à `startAt: 1` ;
   un second perso dont seul un style change à 0.
   Attendus :
   - `instances.create` réussit ;
   - frame initiale, avant tout Play : l’item est dans le DOM, à sa pose FIRST ;
     son entrée de présentation porte un segment actif à progression 0 ; les
     styles du second perso sont ceux de l’instant 0 ;
   - après `telco.play()` et `engine.advance(1000)`, progression strictement
     entre 0 et 1 ;
   - `telco.seek(0)` depuis cet état, puis depuis un Seek à 1 500 ms, redonne la
     frame initiale : mêmes entrées de présentation (segment, progression, pose)
     et mêmes styles appliqués ;
   - témoin à `startAt: 1` : même exigence de frame initiale et de `seek(0)`.
   Le test doit échouer avant la correction.
   **Fait (30 nov.).** La « frame » comparée est ce qui est montré : conteneur et
   style appliqué de l’item, segment actif (progression, pose) et style du
   second perso. Constat à l’écriture : après un Seek, le graphe motion garde
   l’item au repos (représentation `source`, sans segment) là où la frame de
   `init()` n’a pas de graphe ; l’image est identique, seul le port numérique
   diffère. L’horloge est amorcée par `engine.advance(0)` avant Play, comme dans
   `flip-stress-motion.spec.ts`. Avant correction : les deux cas à 0 échouent
   sur l’erreur, le témoin passe.
2. **Fait (30 nov.).** Correction, `src/runtime/player/runtime-player/` :
   - `runtime-player.ts` : nouveau prédicat privé
     `canPresentForGeometryCapture()` — vrai si `state.solvedScene` est défini
     et si le cycle de vie n’est pas `destroyed` ; transmis au contexte du
     contrôleur de présentation à côté de `isReadyForPresentation`.
   - `presentation-controller.ts` : `presentSceneForGeometryCapture()` utilise
     ce prédicat ; message d’erreur inchangé pour un lecteur non initialisé ou
     détruit. `prepareExternalPresentation()` garde `isReadyForPresentation()`.
3. Spécification, après validation : section « Occurrence active à l’instant
   initial » dans [motion](../specs/motion-frame-v2-spec.md), avec le test de
   l’étape 1 en preuve.

### Invariants

- Aucune capture à `init()` sans occurrence active à 0 ; aucun catalogue.
- Avant `init()` (pas de scène résolue) et après `destroy()`, la capture reste
  refusée.
- La présentation externe des modules reste refusée avant `ready`.
- La phase `geometry-capture` et la collecte des occurrences ne changent pas.
- Après `instances.create`, sans Play, la frame présentée est celle de
  l’instant 0 ; `seek(0)` la reproduit à l’identique.

### Validation

- CodPlay : test de l’étape 1 ; suites `tests/facade`, `tests/runtime/motion`,
  `tests/runtime/runner-html`, `tests/runtime/player` ; typecheck ; build.
  **Fait (30 nov.)** : test de l’étape 1, 3/3 (échoue sans la correction) ;
  suites ciblées 61 fichiers, 454 tests + 1 échec attendu ; suite complète
  120 fichiers, 1 019 tests + 1 échec attendu ; `tsc --noEmit` propre ;
  `build:player` réussi (`build:engine` exige `--engine-config` et `--output`,
  ce n’est pas un build général).
- Editor (branche `editor`) :
  - enfant de grille né avec une capsule née à 0 (intro liée dans le pré-roll) —
    **fait** : `capsule-editor/child-born-with-capsule.spec.ts`, 2/2 (échoue avec
    l’erreur d’origine sur les sources antérieures) ;
  - suite complète — **fait** : 78 fichiers, 694 tests ; typecheck ; build ;
  - Safari, même case avec trajectoire, puis changement de case — **fait** : la scène se lance et montre
    l’instant 0 avant Play ; après Seek autour de 0 et Play, le retour à 0 redonne
    les mêmes poses, item dans sa case ;
  - **reste** — revue de l’utilisateur.

## Clôture

Retirer ce plan quand ces gates sont closes et que la spécification motion
couvre les comportements nouvellement implémentés et vérifiés.
