# Plan — trajectoire d’une animation de transform, hors `move`

Statut : **En cours** — implémenté et testé dans CodPlay (30 nov.) ; propriété
gardée, sans usage par Editor (utilisateur, 30 nov.) ; revue de l’utilisateur et
spec certifiée restantes.

## Objectif

Une trajectoire (`path`, `orientToPath`, `rotateOffset`) doit pouvoir animer la
position d’un perso sans `move`. `move` sert à calculer les positions de départ
et d’arrivée : assignation, démontage (`@off`), changement de parent, ou
trajectoire calculée parce qu’elle accompagne un changement discret de
placement (classe de grille, zone). Sans changement discret, le déplacement est
une animation de transform from/to ; elle n’engage ni occurrence `move`, ni
capture géométrique, ni graphe motion.

## Décisions de l’utilisateur (30 nov.)

- **D1 — aucune nouvelle API.** L’animation de transform existante
  (`style.x` / `style.y` : `{ from?, to, duration?, delay?, ease? }`) garde sa
  forme et accepte en plus les paramètres de chemin de `move.transition` :
  `path` (chaîne SVG `M`/`L`/`A`), `orientToPath`, `rotateOffset { from, to }`.
- Le déplacement est relatif à l’origine : le chemin normalisé (`M 0 0 … 1 0`)
  relie le point de départ `(x, y)` au point `to`. Le départ suit la règle
  existante des animations de transform : `from` explicite, sinon valeur
  courante résolue.
- **D4** : une même action ne porte pas `move` et une animation de transform à
  `path` ; le refus se fait à la compilation. Une trajectoire qui accompagne un
  changement de placement reste dans `move.transition`.

## Existant à réutiliser

- ACE : `prepareTween({ from: [x, y], to: [x, y], path })` et `resolveTween`
  résolvent le point sur le chemin entre deux points numériques, même échelle
  sur les deux axes ; `resolvePathFrame` donne la tangente au même instant
  ([spec ACE](../../specs/ace-calculation-v2-spec.md#géométrie-pure)).
- Compilation du chemin : `prepareSvgPath` par `move-path-compiler.ts`
  (`src/scene/compiled/`), même grammaire que `move`.
- Orientation : `orientToPath` et décalages en degrés interpolés sur la
  progression eased, décrits par la
  [spec motion](../../specs/motion-frame-v2-spec.md#orientation-sur-la-tangente).
- Résolution logique : `applyActionPayload` (`src/runtime/player/pipeline/resolve.ts`)
  résout chaque propriété de style séparément ; `x`/`y` passent par
  `resolveTransformStyleValue`, le timing par `resolveStyleTweenTiming`. Le
  couplage `x`/`y` sur un même point s’ajoute ici, dans le circuit commun
  Play/Seek ; la projection HTML de `x`, `y`, `rotate` existe
  ([spec transform](../../specs/transform-properties-v2-spec.md)).

## Emplacement (utilisateur, 30 nov.)

`path` est un champ de la déclaration de `x` et de `y`, à côté de `duration` et
`ease` ; `orientToPath` et `rotateOffset` suivent la même règle, avec la
sémantique de `move.transition`.

```ts
style: {
  x: { from: 10, to: 50, duration: 2000, ease: 'inOut', path: 'M 0 0 A 0.5 0.5 0 0 1 1 0' },
  y: { from: 10, to: 20, duration: 2000, ease: 'inOut', path: 'M 0 0 A 0.5 0.5 0 0 1 1 0' },
}
```

Chemin sur un seul axe, chemins ou timings différents sur `x` et `y` : cas
valides (utilisateur, 30 nov.), sans règle supplémentaire. Chaque axe reste
résolu par sa propre déclaration (chemin, `duration`, `delay`, `ease`), comme
aujourd’hui ; le brouillon de spec de l’action 1 décrit le calcul de la
coordonnée d’un axe sur son chemin.

Unités : `x` et `y` partagent la même unité aux deux bornes (règle des
[unités](../../specs/unit-values-v2-spec.md)) ; le chemin est résolu dans cet
espace numérique.

## Actions

1. **Brouillon de spec — fait (30 nov.)**, décrit l’implémentation :
   - Champs de la déclaration `style.x` / `style.y` (`{ from?, to, duration?,
     delay?, ease? }`) : `path` (SVG `M`/`L`/`A`, préparé à la compilation),
     `orientToPath` (booléen, exige `path`), `rotateOffset` (`{ from, to }`,
     nombres finis). Contrôles identiques à `move.transition`.
   - Refus à la compilation (erreur portant le chemin auteur) : champ invalide,
     chemin SVG invalide, action qui porte `move` et un chemin sur `x` ou `y`.
   - Résolution : la paire `(x, y)` a un point de départ et un point d’arrivée ;
     pour chaque axe, ses bornes d’animation (`from`, sinon valeur courante ;
     `to`), sinon sa valeur directe dans l’action, sinon sa valeur tenue ; une
     valeur absente vaut 0. Chaque axe à chemin prend sa coordonnée sur son
     propre chemin, avec son propre timing ; un axe sans chemin garde son
     interpolation actuelle. Valeur rendue dans la forme de son `to` (longueur
     logique ou nombre).
   - Orientation : la dernière déclaration de l’action avec `orientToPath` écrit
     `rotate`, en degrés = cap de la tangente avant + `rotateOffset` interpolé sur
     la progression eased, comme pour `move` ; appliquée après les autres
     propriétés de style de l’action ; sans tangente définie, `rotate` est
     inchangé.
   - Aucune occurrence `move`, aucune capture géométrique, aucun graphe motion.
   - Différence avec `move` : le chemin conduit la translation `(x, y)` ; la
     rotation de `orientToPath` pivote autour du `transform-origin`. `move`
     conduit le centre visuel entre les poses FIRST et LAST, interpole taille et
     matrice, et oriente autour de ce centre (`interpolateMotionPose`,
     `motion-pose.ts`). Les deux tracés coïncident seulement si la taille ne
     change pas pendant le segment, si le pivot est au centre ou la rotation
     constante, et si le parent n’est ni étiré inégalement ni cisaillé.
2. **Compilation — fait (30 nov.)** : `compileStylePaths`
   (`src/scene/compiled/move-path-compiler.ts`), appelée après `compileMovePath`
   sur chaque action (`scene-builder.ts`) ; préparation du SVG factorisée
   (`prepareAuthorPath`) avec `move`, messages de `move` inchangés.
3. **Résolution — fait (30 nov.)** : `src/runtime/player/pipeline/style-path.ts`
   (`isPathAxisTween`, `resolvePathAxisValue`, `resolvePathOrientation`),
   branché dans `applyActionPayload` (`resolve.ts`) ; ACE `prepareTween` avec
   `path`, `resolveTweenProgress`, `resolvePathFrame` ; timing par
   `resolveStyleTweenTiming`.
4. **Tests CodPlay — fait (30 nov.)** :
   `tests/scene/compiled/style-path-compiler.spec.ts` (5 : préparation, pas d’une
   séquence, action inchangée, contrôles, refus avec `move`) ;
   `tests/facade/style-path-tween.spec.ts` (4 : départ/milieu/arrivée sur l’arc
   comparés à l’ACE, orientation + décalage, axe seul avec l’autre tenu, Seek =
   Play, `presentation.get()` nul, instant 0 = `seek(0)`). Sans le branchement
   de l’étape 3, les trois tests de trajectoire échouent. Suite complète :
   122 fichiers, 1 028 tests + 1 échec attendu ; `tsc --noEmit` propre ;
   `build:player` réussi.
5. **Spec** après validation : section dans la
   [spec des actions temporelles](../../specs/action-sequence-tween-v2-spec.md)
   ou celle des [transformations](../../specs/transform-properties-v2-spec.md),
   renvoi depuis [`move`](../../specs/move-v2-spec.md) ; retrait de la question
   ouverte du [plan ActionSequence](../action-sequence-tween-plan.md) et du
   [backlog](./evolution-backlog.md).
6. **Editor — retiré (utilisateur, 30 nov.)** : la propriété `path` reste dans
   CodPlay, mais Editor ne s’en sert pas ; ses trajectoires restent portées par
   `move`, dont la trajectoire suit le centre visuel (voir « Différence avec
   `move` »). Le `move` vers la même cible qui démarre à l’instant 0 est corrigé
   par ailleurs ([plan motion](../motion-live-discovery-invalidation-plan.md)).

## Prototype — `move` vers une géométrie déclarée (utilisateur, 30 nov.)

Objet : obtenir la trajectoire de `move` (centre visuel, taille interpolée,
orientation autour du centre) sans capture, en donnant la géométrie à
atteindre. Forme décidée : `move` avec `from` (optionnel) et `to`, propriétés
`x`, `y`, `w`, `h` ; même `transition` que `move` (`duration`, `delay`, `ease`,
`path`, `orientToPath`, `rotateOffset`).

```ts
move: {
  from: { x: 10, y: 10, w: 20, h: 10 },          // optionnel : géométrie résolue sinon
  to: { x: 50, y: 30, w: 40, h: 20 },            // propriété absente : valeur de départ
  transition: { duration: 2000, ease: 'inOut', path: 'M 0 0 A 0.5 0.5 0 0 1 1 0', orientToPath: true },
}
```

Calcul (même modèle que `interpolateMotionPose`, `motion-pose.ts`), en
longueurs logiques dans le repère du parent : centre visuel de départ et
d’arrivée = coin `(x, y)` + pivot + rotation courante appliquée au demi-cadre ;
le chemin relie ces centres ; taille interpolée ; avec `orientToPath`, cap de la
tangente + `rotateOffset` ; `x`/`y` recalculés pour que le centre reste sur le
chemin quel que soit le pivot (`transform-origin`). Résultat écrit dans
`style.x`, `style.y`, `style.width`, `style.height` (et `rotate`).

Points provisoires du prototype, à confirmer : un `move` à `to` sans `target`
est géométrique (il reste dans son parent) ; `to` et `target` ensemble sont
refusés à la compilation ; sans `duration`, le passage est immédiat, comme pour
`move` ; le pivot accepte les pourcentages et mots-clés de `transform-origin`,
le centre par défaut ; une rotation de départ non numérique est refusée.

Le `move` géométrique n’est ni une occurrence motion, ni un placement : il est
exclu de `materialize.ts` (occurrences), de `selectEffectiveMove` et de l’état
`move` dans `applyActionPayload`. Preuve attendue : centre et taille identiques
à `interpolateMotionPose` pour les mêmes poses de départ et d’arrivée, avec et
sans pivot décentré et changement de taille ; Seek = Play ; aucune capture.

**Prototype fait (30 nov.)** : `isGeometricMove` (`src/runtime/move/move-policy.ts`)
exclut ce `move` de `selectEffectiveMove` et des occurrences
(`materialize.ts`) ; `resolveGeometricMove`
(`src/runtime/player/pipeline/geometric-move.ts`), appelé par
`applyActionPayload` après les propriétés de style de l’action ; contrôles de
compilation dans `compileMovePath` (`validateMoveGeometry`). Preuve :
`tests/facade/geometric-move.spec.ts` (5) — centre visuel, taille et cap
identiques à `interpolateMotionPose` à 25, 50 et 75 % (pivot centré ; pivot
décentré avec item tourné, `orientToPath` et `rotateOffset`) ; le test échoue
si le pivot est ignoré ; `from` déclaré ou géométrie résolue ; Seek = Play,
`presentation.get()` nul, instant 0 = `seek(0)` ; refus de compilation. Suite
complète : 123 fichiers, 1 033 tests + 1 échec attendu ; typecheck propre ;
`build:player` réussi. Limites : échelle de l’item supposée 1 ; parent sans
étirement inégal ni cisaillement ; géométrie en longueurs logiques déclarées ou
résolues (pas de taille `auto` ou en pourcentage).

## Invariants

- `move` et sa capture restent inchangés ; une scène sans chemin sur une
  animation de transform produit le même artefact compilé qu’aujourd’hui.
- `play(t)` et `seek(t)` publient la même frame.
- Aucune lecture géométrique pour une trajectoire hors `move`.

## Acceptation

Tests des étapes 2 à 4 verts, suite CodPlay complète, typecheck, build du
player ; revue de l’utilisateur ; puis spec certifiée (étape 5), différence avec
`move` comprise.
