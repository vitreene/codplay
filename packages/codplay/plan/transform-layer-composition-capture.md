# Étude — capture limitée à la mise en page

Étape 2 de l'étude du [plan de composition des transformations en couches](./transform-layer-composition-plan.md).
Objet : ce que la capture des bornes de `move` lit dans le DOM, ce qu'elle doit en retenir (condition 1, Q8), et
d'où vient le reste.

## Circuit de capture

`captureHtmlMotionBoundaries` (`runner-html/motion-capture/capture-boundaries.ts`) présente dans le DOM la scène
de chaque borne (`presentSceneForGeometryCapture` : avant, après le départ, instants intermédiaires, source
manquante, arrivée), puis appelle `captureHtmlLayoutSnapshot` (`runner-html/layout-snapshot.ts`). Celle-ci reçoit
la **scène résolue de la borne** (`SolvedScene`, état de chaque perso à cet instant) et mesure chaque perso
sélectionné par `captureHtmlPose` (`motion/html-pose.ts`), en remontant ses ancêtres DOM jusqu'à la racine de
capture.

L'état de la borne est donc déjà disponible au moment de la mesure : la capture n'a pas besoin du DOM pour ce
que l'état déclare.

## Lectures DOM recensées

Par nœud (le perso et chacun de ses ancêtres DOM jusqu'à la racine de capture) :

| # | Lecture | Fonction | Nature | Décision |
|---|---|---|---|---|
| M1 | `offsetLeft`, `offsetTop`, `offsetParent`, `clientLeft`, `clientTop` | `captureLayoutOffset`, `captureOffsetToOffsetParent` | emplacement de mise en page, indépendant des transformations | **garder** |
| M2 | `scrollLeft`, `scrollTop` du parent ; `scrollX`, `scrollY` de la fenêtre | `captureLayoutOffset`, `captureHtmlPose` | état de défilement | **garder** |
| M3 | `position` calculée (cas `fixed`) | `captureLayoutOffset` | mise en page | **garder** |
| M4 | `width`, `height` calculées ; repli `offsetWidth/Height`, `clientWidth/Height` | `measureLocalBox` | taille utilisée : résultat de mise en page, même pour une taille déclarée (flex, `min`/`max`, zone, `box-sizing`) | **garder** |
| M5 | `transform`, `rotate`, `scale`, `translate` calculés | `captureNodeOwnMatrix`, `captureOwnTransform` | transformation propre | **remplacer** (voir ci-dessous) |
| M6 | `transform-origin` calculé | `captureOwnTransform` | pivot | **remplacer** par l'état (Q6) pour un perso |
| M7 | `getBoundingClientRect` de la racine de capture, une fois ; `box-sizing`, `padding`, `border` de la racine | `captureRootWorldOrigin` | ancrage de la racine | **garder** (seul ancrage) |

Hors capture : `placeOverlayLayerOnRoot` (`overlay-presenter.ts`) lit une fois `position`, `offsetLeft/Top`,
`clientLeft/Top` de la racine à la création de la couche overlay : mise en page, **garder**.

## Transformation propre d'un perso (M5, M6)

CodPlay sait ce que le composant a écrit sur sa racine à l'instant de la borne : la matrice `M` du
[calcul](./transform-layer-composition-calculation.md), couches comprises. Tout autre apport au style calculé
vient d'une règle CSS : la classe appliquée avec `move` (Q8), hors contrat sinon (condition 5).

```
apport de classe  K = (matrice calculée lue en M5) · inverse(matrice écrite par le composant)
pose de la borne  = emplacement mesuré (M1–M4) · K · base de l'état à la borne
```

- **Base de l'état à la borne** : canaux de l'état (`x`, `y`, `rotate`, `scale`, `transform-origin`) à l'instant
  de la borne, **sans** les couches et **sans** les canaux imposés par une action simultanée (Q7, P1), qui
  s'appliquent directement pendant le segment.
- `K` vaut l'identité quand aucune classe ne transforme l'item : la lecture M5 sert alors seulement à le
  constater.
- La lecture M5 reste donc, justifiée par la seule chose que le calcul ne connaît pas : l'apport d'une règle CSS.

## Ancêtres

| Ancêtre | Transformation | Source |
|---|---|---|
| perso CodPlay | matrice écrite par son composant (+ apport de classe éventuel) | état, comme ci-dessus |
| part interne d'un composant (`data-part`, structure rendue par `render()`) | posée par le composant, absente de l'état du perso | mesurée (M5), tant que le composant ne l'expose pas |
| racine de capture | ancrage M7 | mesurée une fois |

Les parts internes transformées sont le cas des imbrications Editor (cadre, ancre) que le plan permet de
retirer ; les composants natifs (`tag`, `img`, `media`) n'en transforment pas.

## Données nécessaires à la capture

1. La matrice écrite par chaque composant concerné, à la borne : produite par la même fonction pure que la
   présentation (composition du calcul), appelée sur la scène de la borne. Aucune mémoire de l'écriture DOM.
2. La base de l'état à la borne, privée des couches et des canaux imposés : la résolution doit indiquer, pour
   chaque canal, s'il vient d'une action simultanée au segment (autre que celle du `move`) ou d'une couche.
   Les actions actives et leur temps écoulé sont dans `MaterializedPerso.actions` ; le segment est connu par
   l'occurrence `move`.

## Limites relevées

- **Pivot d'une classe.** Le `transform-origin` écrit est le pivot de l'auteur (`50% 50%` par valeur initiale
  CSS) : une classe qui pose `rotate` ou `scale` tourne autour du même pivot, et `K` le mesure tel quel.
- **`transform` de classe** : remplacé par le `transform` inline (limite CSS acceptée, condition 5).
- **Présentation des scènes historiques** (C1 du plan `move`) : nécessaire pour obtenir le résultat de mise en
  page d'une borne ; hors périmètre de cette étude.
