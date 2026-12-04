# CodPlay V2 — canaux de transformation et projection HTML

> Version de référence : CodPlay V2 — 2026-11-10.

## Périmètre vérifié

Cette spécification couvre les canaux de transformation scalaires vérifiés par
ACE, leur sérialisation par le service HTML et leur composition avec les
couches de transformation et le porteur de `move`. Les unités logiques et leur
conversion vers `px` sont détaillées dans la [spécification des unités](./unit-values-v2-spec.md).
Seuls les canaux et valeurs par défaut décrits ci-dessous sont couverts par
ce contrat.

## Normalisation ACE

Dans la forme testée, `x` et `y` normalisent respectivement vers `translateX` et
`translateY`. ACE ordonne les canaux de transformation reconnus et conserve une
opération `matrix` distincte après les canaux. Déclarer simultanément `x` et
`translateX` produit un diagnostic de doublon sur le canal canonique.

`transform` brut et la propriété CSS `translate` ne sont pas des canaux de cette
normalisation ACE : `normalizeTransformProperties` les signale comme non
reconnus. Leur traitement HTML suit la frontière décrite ci-dessous.

Les identités testées utilisent l'unité de la borne cible pour une translation
ou une rotation : `translateX` vers `50%` commence à `0%`, et `rotate` vers
`20deg` commence à `0deg`. L'identité de `scaleX` est `1`. Aucune identité
n'est produite pour `matrix` ou `perspective`; une interpolation `matrix` sans
borne source explicite est refusée.

## Projection HTML

Le service HTML sérialise les canaux présents dans un ordre canonique. Pour les
canaux exercés, `x` et `y` ensemble donnent `translate(x, y)` ; un seul axe
donne `translateX(...)` ou `translateY(...)`, sans axe nul ajouté. Les chaînes
d'unités présentes sont conservées et une rotation numérique est rendue en
degrés.

La chaîne auteur `style.transform` reste opaque : le service la conserve sans
parser ni réordonner ses fonctions, puis l'ajoute après les canaux scalaires.
La propriété CSS `translate` reste séparée de `style.transform`.

Le runner réévalue la frame logique au Seek et en lecture Play. Le test runner
exerce la même valeur de transformation dans les deux parcours ainsi que sa
réapplication après `resize`; la conversion des longueurs structurées au point
HTML est couverte par la spécification des unités.

## Composition en couches

La géométrie de la racine d'un perso — `transform`, `width`, `height`,
`transform-origin` — a un seul écrivain, le service de transformation de ce
nœud. Il compose, dans le repère du parent et en longueurs logiques :

- les canaux de l'état, qui forment la pose de base de l'item ;
- les [couches](./action-sequence-tween-v2-spec.md#couche-de-transformation)
  actives du perso, dans leur ordre ;
- les canaux imposés et le porteur d'un segment `move`, selon la
  [spécification `move`](./move-v2-spec.md#composition-avec-les-couches).

La pose présentée suit le [calcul ACE](./ace-calculation-v2-spec.md#composition-des-couches-de-transformation) :
`M = couches · P`, où le porteur `P` est la pose de `move` pendant un segment,
sinon la pose que projettent les canaux de l'état. Le pivot est le
`transform-origin` auteur, en pourcentages, mots-clés ou longueurs sans unité
traitées comme longueurs logiques ; une autre unité provoque l'erreur
`RUNTIME_LAYER_UNIT`.

- **Continuité** : sans couche ni porteur, l'écrivain garde la sérialisation
  des canaux décrite ci-dessus, sans changement.
- **Projection** : avec une couche ou un porteur, il écrit
  `transform: matrix(a, b, c, d, e, f)`, relative à l'origine de mise en page
  et au pivot, la taille présentée, et le pivot auteur en `transform-origin`
  (rien sans pivot auteur : valeur initiale CSS `50% 50%`). Il n'écrit ni
  `translate`, ni `rotate`, ni `scale`, ni formule CSS (`calc`, variable).
- **Canaux composés** : tous les canaux 2D de l'état (`x`, `y`, `rotate`,
  `scale`, `scaleX`, `scaleY`, `skew`, `skewX`, `skewY`) entrent dans la
  composition, dans l'ordre canonique ACE. Les canaux 3D (`perspective`,
  `translateZ`, `rotateX`, `rotateY`, `scaleZ`) n'y entrent pas : tant que
  l'écrivain compose une matrice, ils ne sont pas écrits et le runtime émet
  `RUNTIME_TRANSFORM_3D_UNCOMPOSED`.
- **Chaîne opaque** : une chaîne `style.transform` sur un perso qui a des
  couches n'entre pas dans la composition et n'est pas écrite tant que les
  couches sont actives ; le runtime émet `RUNTIME_LAYER_TRANSFORM_STRING`.
  Ce conflit relève de l'auteur ; un outil auteur ne propose pas cette chaîne.
- **Une écriture par frame** : un nœud dont le porteur vient de la capture d'un
  `move` attend ce porteur, remis par la présentation motion après la mise à
  jour des composants, et n'est écrit qu'une fois par frame.

Les transformations d'un item passent par les propriétés déclarées du perso.
La classe appliquée avec `move` peut porter une transformation : elle fait
partie de la pose mesurée par `move`. Toute autre règle CSS qui pose
`transform`, `rotate`, `scale`, `translate` ou `transform-origin` sur un item
est hors contrat. Dans la cascade CSS, la propriété `transform` de cette classe
est remplacée par le `transform` inline dès que le perso a un canal de
transformation ; seules ses propriétés `translate`, `rotate` et `scale` se
combinent avec lui.

## Preuves

- [`transform.spec.ts`](../tests/ace/transform.spec.ts) couvre les alias `x` et
  `y`, l'ordre observé des canaux, les doublons, les identités et la borne
  source nécessaire à `matrix`.
- [`component-materializer.spec.ts`](../tests/runtime/runner-html/component-materializer.spec.ts)
  couvre la sérialisation des axes, l'ordre des canaux exercés, les unités, les
  rotations numériques, la chaîne `transform` opaque et la propriété `translate`.
- [`player-runner.spec.ts`](../tests/runtime/runner-html/player-runner.spec.ts)
  couvre la projection d'une scène par Seek, Play et `resize`.
- [`scene-builder.spec.ts`](../tests/scene/compiled/scene-builder.spec.ts)
  vérifie que les chaînes `transform` auteur sont conservées au build.
- [`node-transform-writer.spec.ts`](../tests/runtime/runner-html/node-transform-writer.spec.ts)
  vérifie la sérialisation inchangée sans couche ni porteur, la composition de
  tous les canaux 2D sous une couche, la matrice autour du pivot CSS sans
  formule, le pulse sur un porteur `move`, la taille imposée centrée, l'écriture
  unique par frame, le pivot sans unité, la couche tournée au cap du porteur,
  et les avertissements de chaîne opaque et de canaux 3D.
- [`runtime-component-runtime.spec.ts`](../tests/runtime/components/runtime-component-runtime.spec.ts)
  vérifie la remise des données de composition au composant avec son état, et
  sa mise à jour quand elles seules changent.
- [`transform-layers-demo.spec.ts`](../tests/facade/transform-layers-demo.spec.ts)
  exerce un pulse et un saut composés par le runner réel, sur la démo
  `transform-layers`.

## Limite de certification

La liste complète des canaux et leur ordre intermédiaire, l'alias `z`, les
identités des autres axes et opérations, ainsi que les interactions
`loop`/`alternate` ne sont pas couverts par cette validation ciblée. La
conversion `numericLengthScale` reste spécifiée avec les unités, pas comme une
propriété de transformation.
