# Note — trajectoire `move` et animation propre de l'item (pulse)

Discussion du 3 déc., à l'origine du [plan de composition des transformations en couches](../transform-layer-composition-plan.md), qui remplace le plan de composition additive par canal.

## Besoin

Un item se déplace par `move` (trajectoire droite, courbe, orientée sur la tangente) et porte en même temps sa
propre animation de `scale` et de `rotate` (un « pulse »). La trajectoire n'est pas modifiée par l'animation
propre ; l'animation propre suit l'item sur la trajectoire. Tout est résolu en JS ; le DOM reçoit un résultat,
sans `calc` ni variable CSS.

## Termes introduits

- _porteur_ : la transformation produite par `move` à l'instant `t` — centre visuel sur le chemin, taille
  interpolée, matrice linéaire interpolée et orientation (tangente + `rotateOffset`). C'est ce que calcule déjà
  `interpolateMotionPose` (`src/runtime/motion/motion-pose.ts`).
- _couche locale_ : la transformation des canaux auteur de l'item (`rotate`, `scale`, éventuellement `x`/`y`),
  exprimée dans le repère propre de l'item, autour de son pivot.

## Formalisation

Repère du parent, longueurs logiques. Notations affines 2D (`T` translation, `L` partie linéaire 2×2) :

```
c(t)      centre visuel sur le chemin              (porteur)
L_C(t)    matrice linéaire interpolée + cap         (porteur)
w(t),h(t) taille interpolée                         (porteur)
L_A(t)    R(θ_A(t)) · S(s_A(t))                     (couche locale, valeurs auteur résolues par ACE)
p         pivot dans la boîte locale (centre : (w/2, h/2))

M(t) = T(c(t)) · L_C(t) · L_A(t) · T(−p)
```

- Le centre reste exactement sur la trajectoire : `M(t) · p = c(t)`, quelle que soit `L_A`. Le pulse ne touche
  pas la trajectoire.
- L'ordre est fixe : porteur à l'extérieur, couche locale à l'intérieur. Le pulse se fait donc dans les axes de
  l'item, déjà orientés sur la tangente.
- « Accumulation » = cette composition, pas une somme de canaux. Elle coïncide avec une somme (`θ_C + θ_A`,
  `s_C · s_A`) seulement si pivot commun et échelles uniformes ; dès qu'il y a échelle non uniforme ou pivot
  différent, seule la composition de matrices est juste.
- Résultat projeté : `matrix(a, b, c, d, e, f)` + `width`/`height`, `transform-origin: 0 0`, écrits une fois.

## Conditions à tenir

1. **Capture sans couche locale.** Les poses FIRST/LAST de `move` doivent être celles du placement, sans
   l'animation propre ; sinon la valeur du pulse à l'instant de capture est figée dans le porteur et comptée
   deux fois. Aujourd'hui `captureHtmlPose` lit le `transform` calculé, donc l'inclut.
2. **Continuité en fin de segment.** À la fin, `M(t)` doit égaler la projection normale des canaux auteur
   (`translate/rotate/scale` + `transform-origin` auteur). Le pivot `p` doit donc être le `transform-origin`
   auteur, converti en longueurs logiques.
3. **Seek = Play** : `M(t)` est une fonction pure de `t` (porteur et canaux auteur le sont déjà).

## Plusieurs couches (trajectoire + pulse + saut déclenché par l'utilisateur)

Généralisation : une pile de couches, chacune une fonction pure de `t` (ou de `t − t_événement` pour une couche
déclenchée par un événement matérialisé sur la piste, donc rejouée par Seek).

```
M(t) = T(c(t) + Σ_j d_j(t)) · L_C(t) · Π_k A_k(t) · T(−p)

d_j(t)   couches exprimées dans le repère du parent : translations (ex. saut vertical)
A_k(t)   couches exprimées dans le repère de l'item : T(p_k) · L_k(t) · T(−p_k)
```

- Chaque couche déclare son repère : parent (le saut reste vertical même si l'item suit une tangente) ou item
  (le saut suit l'orientation de l'item).
- Translations du repère parent : elles s'additionnent au centre, l'ordre est indifférent.
- Couches du repère item : l'ordre est indifférent tant qu'elles partagent le pivot et n'ont que rotation et
  échelle uniforme (cas courant : pulse, tremblement). Sinon un ordre déterministe est nécessaire : ordre
  d'activation sur la piste (instant, puis insertion), qui est aussi celui de Seek.
- Fin d'une couche : retour à l'identité (saut) → la couche disparaît ; valeur tenue → elle reste dans la pile.

Lien avec le plan `add` : aujourd'hui deux actions sur une même propriété → la dernière remplace. Une couche,
c'est une action dont les canaux de transformation se **composent** au lieu de remplacer. `composition: 'add'`
pourrait porter ce sens au niveau de l'action (composition de matrices), plutôt qu'une somme scalaire par canal
(hypothèse à discuter, Q4).

## Questions ouvertes

- Q1. Un `x`/`y` auteur pendant le segment : dans le repère de l'item (suit la tangente, dans `L_A`) ou du parent
  (s'ajoute à `c(t)`) ?
- Q2. Le `composition: 'add'` par canal reste-t-il utile pour ce besoin ? D'après la formalisation, non : le pulse
  reste en `replace` sur ses canaux, et c'est `move` qui compose sa couche autour d'eux.
- Q3. Même composition pour le `move` géométrique (prototype, `geometric-move.ts`), qui écrit aujourd'hui
  `x`, `y`, `width`, `height`, `rotate` dans les canaux auteur et entre donc en concurrence avec le pulse.
- Q4. Où se déclare une couche : `composition: 'add'` au niveau de l'action (une action = une couche) ou par
  tween ? Et comment l'auteur choisit le repère (parent / item) ?
