# Démo « Rive lip-sync » : le fichier coach ne se pilote pas par visèmes

## Conclusion

La démo `?demo=rive` ne démontre pas un lip-sync piloté par visèmes : avec
`coach.riv` tel qu'il est servi, l'entrée `lips sync id` n'a aucun effet
visible. La bouche est animée par une animation de démonstration interne au
fichier, `demo lipsync`, qui tourne seule tant que la scène avance, visèmes ou
non (elle articule encore après le dernier visème, `17.38 X`).

Décision : on abandonne cette démo pour cet usage. L'avatar « tête » d'Elcé,
présent aussi en démo, convient mieux au lip-sync piloté par visèmes.

## Ce qui est correct côté projet

Les eventimes `avatar:viseme` de `src/v2/demos/rive/scene.ts` portent
`{ inputs: { 'lips sync id': N } }` ; `RiveStateMachineComponent` écrit la
valeur dans l'entrée native à chaque image puis avance la machine. Vérifié
image par image (moteur réel en test hors repo, et dans Safari).

## Constat sur `/avatars/coach.riv` (Safari, 23 décembre 2026)

- Un artboard, `Coach model` ; une state machine, `State Machine 1`, entrées
  numériques `lips sync id` et `timestamp`.
- Animations du fichier : `demo lipsync`, `Timeline 2`, `idle`,
  `lips sync id 0` à `lips sync id 9`, `emotion 1`, `emotion 2`, `X`, `Y`.
- Au premier `advance`, la machine entre dans `emotion 1`, `demo lipsync`,
  `idle`, `Timeline 2`. Ensuite seules les émotions alternent, toutes les 4 s,
  indépendamment des entrées. Aucune valeur de `lips sync id` (−1 à 30) ni de
  `timestamp` ne provoque de changement d'état ; les animations
  `lips sync id N` ne sont jamais atteintes.
- Rendu au même instant (3 s) avec `lips sync id` à 0, 5 et 8 : 0 pixel de
  différence. Entre 3 s et 3,2 s à entrée constante : 569 pixels changent.

Non établi : si les animations `lips sync id N` sont absentes de la machine ou
masquées par le calque `demo lipsync` (l'API ne rapporte pas l'intérieur d'un
blend state). Dans les deux cas l'entrée n'a pas d'effet visible.
