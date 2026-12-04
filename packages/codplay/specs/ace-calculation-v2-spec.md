# CodPlay V2 — calculs préparés ACE

> Version de référence : CodPlay V2 — 2026-11-10.

## Périmètre vérifié

Cette spécification décrit les primitives de calcul pur exportées par ACE et
vérifiées dans ses tests isolés. Elle ne transforme pas chaque primitive en
syntaxe auteur ou en comportement de scène V2. Les contrats auteur de `move`,
des unités et des couleurs restent respectivement dans leurs
[spécifications dédiées](./move-v2-spec.md),
[unités](./unit-values-v2-spec.md) et [couleurs](./color-values-v2-spec.md).
L'interprétation logique des `TweenAction` est décrite dans la
[spécification des actions temporelles](./action-sequence-tween-v2-spec.md).

ACE prépare les données de calcul hors résolution temporelle, puis évalue les
valeurs à un instant fourni. Ces primitives ne possèdent ni horloge, ni DOM, ni
cible de rendu. Le runtime les appelle depuis le pipeline existant ; la
présentation reste possédée par le matérialiseur ou le host concerné.
ACE utilise ses propres primitives, sans dépendance au paquet Anime.js.

## Valeurs et tweens

`prepareInterval` prépare une paire de valeurs avant leur interpolation.
`resolveInterval` évalue l'intervalle à une progression fournie. Les valeurs
numériques, les structures composées et les couleurs prises en charge sont
détaillées par les spécifications dédiées ci-dessus.

`prepareTween` prépare un intervalle avec sa durée, son délai, ses répétitions,
son sens, son easing et, le cas échéant, un chemin préparé. Une durée nulle,
négative ou non finie est refusée. `resolveTween` reçoit un instant relatif au
tween : avant la fin du délai, la valeur source est tenue ; après la fin, la
valeur terminale est tenue. Les options `loop`, `loopDelay`, `reversed` et
`alternate` sont évaluées sans état mutable et le même instant produit la même
progression quelle que soit la direction d'appel.

`resolve` évalue à un instant une liste ordonnée de tweens ou de séquences de
keyframes préparées. Il ne définit pas une politique de composition entre
actions concurrentes.

## Courbes et séquences temporelles

`parseEase` résout les courbes nommées, y compris les formes paramétrées.
Un nom inconnu provoque une erreur. Le catalogue reprend l'ensemble des
définitions d'anime.js v4 :
- `none`, et les puissances `in`, `out`, `inOut`, `outIn` (exposant en
  paramètre), déclinées avec `Quad`, `Cubic`, `Quart`, `Quint`, `Sine`, `Circ`,
  `Expo`, `Bounce`, `Back(dépassement)` et `Elastic(amplitude, période)` ;
- les fonctions qu'anime.js importe à part, résolues ici en chaîne puisqu'une
  scène compilée ne porte que des chaînes : `linear(…points)` (points répartis,
  ou abscisse en pourcentage), `steps(nombre, start|end)`,
  `cubicBezier(x1, y1, x2, y2)` et `irregular(longueur, hasard)`. Le hasard
  d'`irregular` est graine par le texte de la déclaration : une même
  déclaration donne toujours la même courbe, en Play comme en Seek.
`spring` reste une construction à part (ci-dessous), comme dans anime.js.

`spring` construit un easing déterministe à partir de paramètres physiques ou
perceptuels et expose sa durée de stabilisation. Ses évaluations sont pures et
peuvent dépasser la valeur finale pendant le rebond. Le raccord automatique de
cette durée à `TweenInput.duration` n'est pas établi ici.

`prepareKeyframes` accepte une liste non vide d'intervalles explicites avec
`from`, `to`, `duration`, et éventuellement `delay` et `ease`. La préparation
place ces intervalles dans l'ordre ; `resolveKeyframes` tient la valeur
terminale précédente pendant le délai d'une frame suivante. Cette surface
accepte des intervalles explicites, sans raccourcis d'écriture supplémentaires.

## Géométrie pure

Les chemins ACE préparés décrivent une géométrie normalisée et peuvent être
résolus dans le repère défini par deux points numériques. `preparePath` prépare
une courbe quadratique ; le parcours par longueur d'arc est le défaut testé et
le parcours paramétrique est également disponible. Les extrémités sont
conservées et la transformation vers le segment réel applique la même échelle
aux deux axes. Les entrées auteur de chemins SVG et leur compilation avant le
runtime sont définies par la spécification `move`.

`resolvePathFrame` retourne le même point que `resolvePath` et la tangente avant
normalisée au même instant et sur le même sous-segment préparé. Si la dérivée
est nulle à une extrémité, la résolution utilise la direction unilatérale ; à
un coin exactement partagé par deux segments, elle suit le sous-segment choisi
par la résolution du point.

`preparePolarTween` prépare ensemble un angle et une distance, puis
`resolvePolarTween` produit une paire ordonnée de coordonnées. Les angles CSS
testés sont convertis en radians ; l'origine conserve l'unité de la distance,
et un zéro sans unité peut adopter cette unité. Dans les coordonnées écran
testées, l'angle nul pointe vers `+x` et un angle positif tourne vers `+y`.

Les fonctions de matrice 2D créent, composent, inversent et appliquent des
matrices affines aux points. La composition testée `translate × scale` applique
d'abord l'échelle au point, puis la translation. Une matrice singulière n'a pas
d'inverse et retourne `null`.

## Composition des couches de transformation

Ces fonctions pures composent la pose présentée d'un item à partir d'un porteur
et de couches. Les longueurs sont des longueurs logiques dans le repère du
parent, les angles des degrés. Le contrat auteur des couches est dans la
[spécification des actions](./action-sequence-tween-v2-spec.md#couche-de-transformation),
leur projection HTML dans la
[spécification des transformations](./transform-properties-v2-spec.md#composition-en-couches).

- Le **porteur** `P` est la pose affine de la boîte locale de l'item (point
  local → point du parent) : celle de `move`, ou celle que projettent les
  canaux de l'item. `createChannelCarrier(origine, pivot, translation, linéaire)`
  construit la seconde comme CSS la projette :
  `P = T(origine + pivot + translation) · linéaire · T(−pivot)`.
- Une **couche** porte une partie linéaire, une translation et l'angle de ses
  axes `α` (0 pour les axes du parent, cap de la tangente avec `orientToPath`).
  `createTransformLinear` construit la partie linéaire `R(rotate) · S(scaleX, scaleY)`.
- `composeTransformLayers(P, pivot, couches)` retourne la pose présentée :

```text
q = P · pivot
M = T(Σₖ R(αₖ)·dₖ) · T(q) · Πₖ R(αₖ)·Lₖ·R(−αₖ) · T(−q) · P
```

  Les couches s'appliquent dans l'ordre du tableau ; sans couche, `M = P`. Le
  pivot suit le porteur, décalé seulement par les translations des couches :
  `M · pivot = q + Σₖ R(αₖ)·dₖ`, quelles que soient les parties linéaires.
  Translations, rotations et échelles uniformes commutent autour du même pivot.
- `projectTransformAroundOrigin(M, origine, pivotCss)` exprime une pose comme
  la matrice écrite sur l'élément, appliquée autour de son `transform-origin` :
  `X = T(−pivotCss) · T(−origine) · M · T(pivotCss)`. Pour un item placé par ses
  seuls canaux, `X` égale `translate(x, y)` suivi de sa partie linéaire.
- `isolateTransformContribution(mesurée, connue)` retourne `mesurée · connue⁻¹`,
  la part d'une matrice mesurée qui ne vient pas d'une matrice connue, ou `null`
  si la matrice connue est singulière.

## Limites de ce contrat

Les tests isolés des primitives ne certifient pas leur exposition comme
contrat auteur, leur sérialisation dans `CompiledScene`, ni leur parcours
complet à travers Player, Seek et un matérialiseur. En particulier, cette
spécification n'établit pas de comportement ACE `blend`, de composition
pondérée entre actions, ni l'emploi de `spring`, `polar` ou de keyframes par un
`TweenAction` auteur. La composition des couches est affine et 2D ; elle ne
compose pas les canaux 3D.

## Preuves

- Tweens et temps : [`tween.spec.ts`](../tests/ace/tween.spec.ts).
- Rejet des courbes inconnues : [`easings.spec.ts`](../tests/ace/easings.spec.ts).
- Ressorts : [`spring.spec.ts`](../tests/ace/spring.spec.ts).
- Keyframes : [`keyframes.spec.ts`](../tests/ace/keyframes.spec.ts).
- Chemins et tangentes : [`path.spec.ts`](../tests/ace/path.spec.ts) et
  [`svg-path.spec.ts`](../tests/ace/svg-path.spec.ts).
- Coordonnées polaires : [`polar.spec.ts`](../tests/ace/polar.spec.ts).
- Matrices 2D : [`matrix-2d.spec.ts`](../tests/ace/matrix-2d.spec.ts).
- Composition des couches : [`transform-layers.spec.ts`](../tests/ace/transform-layers.spec.ts)
  (trajectoire droite sous un pulse, rotation sur un porteur orienté courbe,
  saut sur les axes du parent ou de la tangente, largeur imposée centrée,
  projection identique aux canaux autour du pivot, pivot excentré,
  commutation, contribution isolée).
