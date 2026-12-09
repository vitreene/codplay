# CodPlay V2 — contrat auteur de `move`

> Version de référence : CodPlay V2 — 2026-11-10.

## Périmètre vérifié

Cette spécification fixe la forme auteur de `move`, sa compilation et les
informations de placement ou de présentation qu’elle transmet au runtime. La
présentation temporelle, le retarget et le DnD ont leurs spécifications
[motion](./motion-frame-v2-spec.md),
[dépendance à la cible](./move-target-dependency-v2-spec.md) et
[DnD/list](./list-dnd-v2-spec.md).

## Déclaration auteur

`move` est un champ commun aux états initiaux et aux actions d’un perso. Il
accepte une chaîne de destination ou un objet dont `target` est obligatoire.

```ts
type Move = string | Readonly<{
  target: string
  mode?: 'auto' | 'first' | 'last' | 'append' | 'prepend' | number
  reparent?: boolean
  reorder?: boolean
  resize?: Readonly<{
    width?: 'auto' | 'preserve' | 'container'
    height?: 'auto' | 'preserve' | 'container'
  }>
  transition?: Readonly<{
    duration?: number
    delay?: number
    ease?: string
    path?: string
    orientToPath?: boolean
    rotateOffset?: Readonly<{ from: number; to: number }>
  }>
}>
```

La chaîne `target` est équivalente à `{ target }`. `@root` désigne la racine de
montage de la scène ; `@off` détache le perso. Une autre chaîne nomme une cible
de placement résolue par le registre runtime.

## Placement et présentation

- `target` choisit la destination structurelle.
- Un `target` nommé est résolu dans le registre commun à la scène : il peut
  désigner un perso ou une part de markup déclarée par un perso d'une autre
  story. Quand le propriétaire de la cible appartient à une autre story, le
  graphe de placement relie quand même les deux persos ; chacun conserve sa
  propre identité de story pour les événements et les actions. La story ne
  crée pas de conteneur visuel implicite. Voir
  [Stories et parenté visuelle](./scene-authoring-spec.md#stories-et-parenté-visuelle).
- `mode` choisit la position dans l’ordre de la cible ; il ne sélectionne pas
  le mode de présentation.
- `reorder` est transmis comme métadonnée de placement pour la politique
  d’ordre de la cible.
- `reparent: true` demande la présentation par overlay. Un changement de parent
  structurel produit aussi une présentation `reparent`, tandis qu’un placement
  local inchangé reste présenté localement par défaut.
- `resize` porte une option indépendante par axe. Les valeurs acceptées sont
  conservées jusqu’au schedule motion. La réservation de dimension de
  `height: 'preserve'` est vérifiée par le host HTML ; `width: 'preserve'` et
  les combinaisons d'axes sont exclus de ce périmètre certifié. L’effet
  géométrique de `container` n'est pas garanti par ce contrat.

La structure résolue ne contient pas `transition`. Le test du pipeline vérifie
que le solveur conserve les métadonnées structurelles sans verser la transition
dans le graphe de placement.

## Transition et chemin

`transition` accepte `duration`, `delay`, `ease` et `path`. Le builder prépare
une chaîne SVG `path` en valeur `Path` sérialisable avant que la scène soit
exécutée. Le runtime motion consomme cette valeur préparée en suivant sa
longueur cumulée (`arc-length`) et le centre visuel affine de l’élément
(`center`). Les paramètres d’intégration `traversal` et `pathAnchor` ne font
pas partie de la déclaration auteur.

Les exemples vérifiés couvrent les commandes SVG `M`, `L` et `A` : segments
droits et arcs elliptiques. Le compilateur refuse une commande cubique `C` ;
la déclaration `path` ne certifie donc pas la prise en charge de l'ensemble du
format SVG.

Quand `orientToPath` vaut `true`, `path` est obligatoire et le runtime oriente
l’axe local `+X` de l’item sur la tangente avant du chemin. `rotateOffset.from`
et `.to` sont des décalages en degrés aux deux extrémités ; ils sont interpolés
avec la progression eased du segment et ajoutés à la tangente. Une valeur
absente équivaut à `0°`. Sans `orientToPath`, la rotation garde sa sémantique
historique. La pose orientée reste la pose présentée au KF cible et après la
fin du segment.

## Composition avec les couches

Pendant un segment, `move` fournit le porteur de l'item : centre visuel sur le
chemin, taille interpolée entre les bornes, matrice interpolée, cap de la
tangente et `rotateOffset` avec `orientToPath`. Les
[couches](./action-sequence-tween-v2-spec.md#couche-de-transformation) de
l'item se composent sur ce porteur selon la
[spécification des transformations](./transform-properties-v2-spec.md#composition-en-couches) :
un pulse ou un saut suit l'item sans modifier sa trajectoire, et le pivot reste
sur le chemin, décalé seulement par les translations des couches.

**Canaux imposés.** `width`, `height`, `rotate`, `scale`, `scaleX` et `scaleY`
déclarés par une action ordinaire qui démarre pendant un segment actif du même
perso, autre que celle du `move`, priment à chaque instant jusqu'à la fin du
segment. `move` n'interpole alors que ce qui lui est propre : cap de la
tangente et effet de la classe mesurée. L'item reste centré sur le chemin à la
taille imposée. Sans telle action, la taille présentée est celle de `move`,
y compris quand le changement vient de la mise en page (classe, cible). En fin
de segment, la borne capturée porte déjà la taille finale. La taille est celle
que déclare l'auteur, dans le `box-sizing` qu'il choisit.

**`move` géométrique.** Un `move` vers une géométrie déclarée, sans cible, suit
le même modèle sans capture : pendant son segment, il fournit le porteur et
n'écrit pas dans les canaux de l'état, dont l'échelle et l'inclinaison
s'appliquent au porteur ; segment terminé, la géométrie finale est dans l'état.

**Cas laissés ouverts.** Le comportement présent est conservé et le runtime
émet un avertissement :

- `RUNTIME_MOVE_SIMULTANEOUS_TRANSLATION` : `x` ou `y` déclaré par une action
  ordinaire simultanée au segment, autre que celle du `move`, garde son effet
  sans être composé avec le porteur ;
- `RUNTIME_MOVE_FIRST_IMPOSED_CHANNEL` : un canal imposé de valeur non neutre
  à une borne FIRST qui ne le signale pas, alors que la borne LAST le signale
  (FIRST d'un `move` structurel, FIRST vivante, action simultanée qui démarre
  après le départ) ; la borne garde la valeur de l'état, et le canal imposé
  s'y ajoute pendant le segment.

## Invariants vérifiés

- La destination et l’ordre sont des données de placement ; la transition est
  une donnée de présentation.
- Les cibles racine et détachée sont résolues par le même circuit de placement
  que les autres destinations.
- Une destination nommée peut être publiée depuis une autre story ; le
  solveur utilise l'identité du propriétaire de cible pour construire la
  parenté visuelle inter-story.
- Un `reparent` explicite est transmis au schedule ; les changements de parent
  sont représentés dans le graphe motion par une présentation `reparent`.
- Les options `resize` validées par le compilateur sont transportées au schedule.
- `height: 'preserve'` réserve la hauteur naturelle de destination pendant la
  période active puis retire cette réservation. La largeur et les combinaisons
  d'axes sont exclues du périmètre certifié.
- Le chemin SVG déclaré est transformé en `Path` préparé avant l’exécution.
- `orientToPath` et ses décalages sont transportés avec le chemin jusqu’au
  graphe motion ; un segment sans chemin ne peut pas activer l’orientation.

## Références d’implémentation et de preuve

- Forme publique : [`scene/types.ts`](../src/scene/types.ts).
- Compilation du chemin :
  [`move-path-compiler.ts`](../src/scene/compiled/move-path-compiler.ts).
- Résolution de placement :
  [`move-policy.ts`](../src/runtime/move/move-policy.ts).
- Registre des cibles et graphe de parenté :
  [`mount-targets.ts`](../src/runtime/player/pipeline/mount-targets.ts) et
  [`solve.ts`](../src/runtime/player/pipeline/solve.ts).
- Schedule et présentation :
  [`motion-schedule.ts`](../src/runtime/motion/motion-schedule.ts) et
  [`graph-builder.ts`](../src/runtime/motion/motion-graph/graph-builder.ts).
- Les tests builder, solveur, schedule, graphe, pose et host HTML sont référencés
  dans [`scene-builder.spec.ts`](../tests/scene/compiled/scene-builder.spec.ts),
  [`pipeline.spec.ts`](../tests/runtime/player/pipeline.spec.ts),
  [`motion-schedule.spec.ts`](../tests/runtime/motion/motion-schedule.spec.ts),
  [`motion-graph.spec.ts`](../tests/runtime/motion/motion-graph.spec.ts),
  [`motion-pose.spec.ts`](../tests/runtime/motion/motion-pose.spec.ts) et
  [`motion-presentation-host.spec.ts`](../tests/runtime/runner-html/motion-presentation-host.spec.ts).

Le transport et la pose tangentielle sont également vérifiés par
[`motion-capture.spec.ts`](../tests/runtime/runner-html/motion-capture.spec.ts),
[`motion-pose.spec.ts`](../tests/runtime/motion/motion-pose.spec.ts),
[`motion-graph.spec.ts`](../tests/runtime/motion/motion-graph.spec.ts) et le
test d’intégration éditeur
[`motion-path.spec.ts`](../../editor/tests/builder-v2/motion-path.spec.ts).

La composition avec les couches est vérifiée par
[`transform-layers.spec.ts`](../tests/runtime/player/transform-layers.spec.ts)
(canaux imposés détectés pendant un segment et non détectés hors segment,
translation simultanée signalée, segment capturé distinct d'un segment
géométrique), [`node-transform-writer.spec.ts`](../tests/runtime/runner-html/node-transform-writer.spec.ts)
(pulse sur un porteur, taille imposée centrée, échelle et inclinaison de
l'état sur un porteur géométrique),
[`geometric-move.spec.ts`](../tests/facade/geometric-move.spec.ts) et
[`motion-capture.spec.ts`](../tests/runtime/runner-html/motion-capture.spec.ts)
(canal imposé non signalé à la borne FIRST).
