# Calcul — composition des transformations en couches

Étape 1 de l'étude du [plan de composition des transformations en couches](./transform-layer-composition-plan.md) :
formules et cas chiffrés. Toutes les grandeurs sont des longueurs logiques ; les px n'apparaissent qu'à la
projection HTML (dernière section).

## Notations

Transformation affine 2D notée comme la fonction CSS `matrix(a, b, c, d, e, f)` :
`x' = a·x + c·y + e`, `y' = b·x + d·y + f`. `T(x, y)` translation, `R(θ)` rotation en degrés, `S(sx, sy)`
échelle, produit de droite à gauche (le facteur de droite s'applique en premier). Les primitives existent dans
ACE (`multiplyMatrix`, `invertMatrix`) et `motion-pose.ts`.

| Symbole | Sens | Source |
|---|---|---|
| `w(t)`, `h(t)` | taille présentée | `move` par défaut, action simultanée si elle déclare la taille (Q7) |
| `p_c = (w/2, h/2)` | centre de la boîte locale | |
| `p_o` | pivot : `transform-origin` en % de `(w, h)` ou en longueurs logiques (Q6) | état |
| `c(t)` | centre visuel du porteur, dans le repère du parent | `move` : chemin ou interpolation entre bornes |
| `L_C(t)` | partie linéaire du porteur (rotation, échelle) | `move` : interpolation des bornes, cap de la tangente si `orientToPath` |
| `L_k(t)`, `d_k(t)` | partie linéaire et translation de la couche `k` (action `composition: 'add'`) | canaux de l'action, résolus par ACE |
| `α_k(t)` | orientation des axes de la couche `k` | `0` par défaut ; cap de la tangente `φ(t)` avec `orientToPath` (Q2) |

## Porteur

```
P(t) = T(c(t)) · L_C(t) · T(−p_c)
```

Le porteur place le centre de la boîte sur `c(t)`. C'est le modèle de `interpolateMotionPose` : centre visuel
sur le chemin ou interpolé, partie linéaire interpolée entre les bornes, cap de la tangente et `rotateOffset`
avec `orientToPath`. Le `move` géométrique fournit le même porteur depuis sa géométrie déclarée (Q4).

**Bornes.** La pose de chaque borne compose : l'emplacement de mise en page et l'effet de la classe appliquée
avec `move`, mesurés (condition 1, Q8) ; les canaux de l'état à l'instant de la borne, connus de CodPlay, dont
les `x`/`y` de l'action qui porte le `move`. Les couches n'entrent jamais dans une borne.

**Valeurs intentionnelles (Q7, P1).** Une action ordinaire active pendant le segment, autre que celle du `move`,
qui déclare `width`/`height`, `rotate` ou `scale`, impose sa valeur à chaque instant. Ces canaux sont retirés
des bornes et appliqués directement :

```
L_C(t) = L_move(t) · R(rotate_a(t)) · S(scale_a(t))      w(t), h(t) = valeurs de l'action si déclarées
```

`L_move(t)` interpole les bornes sans ces canaux (cap de la tangente, classe mesurée, canaux non déclarés par
une action simultanée). En fin de segment, la valeur de l'action est celle que la borne aurait captée : pas de
saut.

**Sans `move` actif**, le porteur reproduit la projection CSS des canaux de l'état : la boîte est à l'origine de
mise en page `o`, puis `translate(x, y)` et la partie linéaire s'appliquent autour du pivot :
`P = T(o + p_o + (x, y)) · R(rotate) · S(scale) · T(−p_o)` (`createChannelCarrier`).

## Couches

Une couche `k` agit autour du pivot `q(t) = P(t) · p_o`, sur des axes tournés de `α_k` :

```
G_k(t) = R(α_k) · L_k(t) · R(−α_k)          partie linéaire dans les axes de la couche
D(t)   = Σ_k R(α_k) · d_k(t)                  translations, ramenées aux axes du parent
G(t)   = G_n · … · G_1                        ordre des actions actives (ordre de Seek)
```

## Composition

```
M(t) = T(D(t)) · T(q(t)) · G(t) · T(−q(t)) · P(t)
```

- Sans couche : `M = P`.
- Le pivot ne dépend pas des couches linéaires : `M · p_o = q(t) + D(t)`. Avec le pivot au centre (cas par
  défaut), le centre visuel reste sur la trajectoire, décalé seulement par les translations des couches.
- Les translations commutent ; les rotations et échelles uniformes autour du même pivot aussi. L'ordre `G_n … G_1`
  ne compte que pour une échelle non uniforme combinée à une rotation.
- Une rotation ou une échelle uniforme donne le même `G_k` quel que soit `α_k` ; `orientToPath` sur une couche ne
  change que ses translations et ses échelles non uniformes.

## Projection HTML

Le composant écrit une fois. Le `transform-origin` est le pivot `p_o` : celui que déclare l'auteur, sinon la
valeur initiale CSS (`50% 50%`), sans rien écrire. La matrice est exprimée autour de ce pivot :

```
X(t) = T(−p_o) · T(−o_now) · M(t) · T(p_o)        o_now : origine de mise en page courante (mesurée)
transform: matrix(a, b, c, d, e·k, f·k) ; width: w·k ; height: h·k        k : échelle du runner (logique → px)
```

`a, b, c, d` sont sans unité ; seules les translations et les tailles sont converties. Aucune autre propriété
de transformation n'est écrite (`translate`, `rotate`, `scale` absentes), aucune formule CSS. Hors segment et
sans couche, `X` est exactement `translate(x, y) rotate(…) scale(…)` de l'état (cas E) ; une classe qui pose
`rotate` ou `scale` tourne autour du même pivot que l'auteur.

## Cas chiffrés

Item `10 × 6`, pivot au centre sauf mention, progression `u` linéaire sur le segment. Chemin courbe
illustratif : demi-cercle de centre `(30, 10)` et de rayon `20`, de `(10, 10)` à `(50, 10)` par `(30, −10)`
(`y` vers le bas) ; point `(30 − 20 cos πu, 10 − 20 sin πu)`, cap `φ` de −90° à +90°. ACE résout point et
tangente par `resolvePathFrame` ; les formules n'en dépendent pas. Valeurs calculées par script, arrondies au
millième.

### A — trajectoire droite + pulse d'échelle

`move` de `(10, 10)` à `(50, 10)` ; couche `scale` de 1 à 1,2 sur la première moitié, valeur tenue ensuite.

| u | échelle | `M` | centre |
|---|---|---|---|
| 0 | 1 | (1, 0, 0, 1, 5, 7) | (10, 10) |
| 0,25 | 1,1 | (1.1, 0, 0, 1.1, 14.5, 6.7) | (20, 10) |
| 0,5 | 1,2 | (1.2, 0, 0, 1.2, 24, 6.4) | (30, 10) |
| 1 | 1,2 | (1.2, 0, 0, 1.2, 44, 6.4) | (50, 10) |

Le centre reste sur la trajectoire ; l'échelle agrandit autour de lui.

### B — courbe orientée (`move` avec `orientToPath`) + pulse de rotation

Couche `rotate` de 0 à 20°.

| u | cap `φ` | couche | angle présenté | centre | point du chemin |
|---|---|---|---|---|---|
| 0 | −90° | 0° | −90° | (10, 10) | (10, 10) |
| 0,25 | −45° | 5° | −40° | (15.858, −4.142) | (15.858, −4.142) |
| 0,5 | 0° | 10° | 10° | (30, −10) | (30, −10) |
| 0,75 | 45° | 15° | 60° | (44.142, −4.142) | (44.142, −4.142) |
| 1 | 90° | 20° | 110° | (50, 10) | (50, 10) |

Angle présenté = cap + rotation de la couche ; le centre ne quitte pas le chemin.

### C — courbe non orientée + saut, sans et avec `orientToPath` sur la couche

`move` sans `orientToPath` (aucune autre rotation) ; couche `y` de 0 à −8 puis retour (`−8 sin πu`).

| u | cap `φ` | saut | centre, axes du parent | centre, `orientToPath` | point du chemin |
|---|---|---|---|---|---|
| 0 | −90° | 0 | (10, 10) | (10, 10) | (10, 10) |
| 0,25 | −45° | −5.657 | (15.858, −9.799) | (11.858, −8.142) | (15.858, −4.142) |
| 0,5 | 0° | −8 | (30, −18) | (30, −18) | (30, −10) |
| 0,75 | 45° | −5.657 | (44.142, −9.799) | (48.142, −8.142) | (44.142, −4.142) |

Axes du parent : le saut monte à l'écran. `orientToPath` : il part perpendiculairement au chemin, vers
l'extérieur de la courbe. Les deux coïncident là où le cap est nul (`u = 0,5`).

### D — taille déclarée par une action simultanée (Q7)

`move` de `(10, 10)` à `(50, 10)` ; la mise en page fait passer la hauteur de 6 à 12. Une action simultanée
anime `width` de 10 à 14 sur la première moitié ; la borne d'arrivée capturée porte donc `w = 14`.

| u | `w_move` | `w` présentée | `h` (move) | centre | coin |
|---|---|---|---|---|---|
| 0 | 10 | 10 | 6 | (10, 10) | (5, 7) |
| 0,25 | 11 | 12 | 7.5 | (20, 10) | (14, 6.25) |
| 0,5 | 12 | 14 | 9 | (30, 10) | (23, 5.5) |
| 0,75 | 13 | 14 | 10.5 | (40, 10) | (33, 4.75) |
| 1 | 14 | 14 | 12 | (50, 10) | (43, 4) |

La largeur suit l'horloge de l'action, la hauteur celle de `move` ; l'item reste centré sur la trajectoire.
En fin de segment les deux largeurs coïncident : pas de saut.

### E — continuité sans `move`

Origine de mise en page `(20, 40)`, état `x = 5`, `y = 3`, `rotate = 15`, `scale = 1.1`, pivot `50% 50%`.

| Calcul | Matrice |
|---|---|
| projection CSS actuelle (`translate` `rotate` `scale` autour du pivot) | (1.063, 0.285, −0.285, 1.063, 25.542, 41.389) |
| modèle (porteur sans `move`) | (1.063, 0.285, −0.285, 1.063, 25.542, 41.389) |
| matrice écrite `X` (`transform-origin` = pivot `50% 50%`) | (1.063, 0.285, −0.285, 1.063, 5, 3) = `translate(5, 3) rotate(15) scale(1.1)` |

Le modèle reproduit exactement la projection actuelle (condition 2).

### F — pivot décentré

Pivot `0% 0%`, trajectoire droite, couche `rotate` de 30° à `u = 0,5`, centre du porteur `(30, 10)` : le pivot
reste en `(25, 7)` et le centre visuel passe en `(27.83, 12.098)`. Avec un pivot décentré, c'est le pivot qui
suit la trajectoire ; le centre tourne autour de lui, comme l'auteur l'a déclaré.

### G — rotation déclarée par une action simultanée (P1)

`move` droit de 3 s, sans `orientToPath` ; une action ordinaire simultanée anime `rotate` de 0 à 45° en 1 s.

| t | rotation présentée | rotation interpolée par `move` seul (comportement antérieur) |
|---|---|---|
| 0 | 0° | 0° |
| 0,5 s | 22,5° | 7,5° |
| 1 s | 45° | 15° |
| 2 s | 45° | 30° |
| 3 s | 45° | 45° |

La rotation suit l'horloge de l'action ; avec `orientToPath` sur le `move`, l'angle présenté est le cap plus
cette valeur.

## Décision issue du calcul

- **P1.** `rotate` et `scale` déclarés par une action ordinaire simultanée suivent la règle de la taille (Q7) :
  leur valeur prime à chaque instant ; `move` n'interpole que ce qui lui est propre.
