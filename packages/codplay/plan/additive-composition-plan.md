# Plan — composition additive des valeurs (`composition: 'add'`)

Statut : **A relire** (3 déc.). Nouvelle fonctionnalité de CodPlay, pour toute scène et toute propriété
animable ; ne dépend d'aucun client.

## Objectif

Quand l'auteur introduit **intentionnellement** plusieurs calculs sur une même propriété d'un perso au même
instant, ces calculs sont **cumulés** si l'intention exprimée est `add` ; sinon le dernier remplace les autres
(comportement actuel). API inspirée d'anime.js (`composition`, valeur `add` de la composition WAAPI/CSS
qu'anime expose pour ses animations natives). Le calcul se fait dans ACE et la résolution ; l'état à `t`
contient la valeur cumulée ; le composant l'écrit une seule fois.

## Circuit existant

`applyActionPayload` (`src/runtime/player/pipeline/resolve.ts`) applique les actions dans l'ordre et résout
chaque tween de style (`resolveStyleValue`, `resolveLengthStyleValue`, `resolveTransformStyleValue`) : un
tween remplace la valeur de la propriété. ACE (`prepareTween`, `resolveTween`) calcule sans état ; la
[spec ACE](../specs/ace-calculation-v2-spec.md) ne définit pas de composition entre actions concurrentes.

## Forme auteur

```ts
style: {
  rotate: { from: 0, to: 30, duration: 800, composition: 'add' },   // s'ajoute à la rotation sous-jacente
  x: { to: '12cqw', duration: 500, ease: 'inOut', composition: 'add' },
}
```

`composition` est un champ de la déclaration d'un tween de style, à côté de `duration` et `ease` :
`replace` (défaut, comportement actuel) ou `add`. Un tween `add` sans `from` part de l'identité de sa
propriété (0 pour une longueur ou un angle, 1 pour une échelle), puisqu'il s'ajoute à la valeur
sous-jacente.

## Calcul

Pour une propriété de valeur sous-jacente `b(t)` (dernière valeur `replace`) et des tweens `add` `1..n` actifs
ou terminés (valeur finale tenue), de valeurs `vᵢ(t)` :

- longueurs, angles, nombres : `valeur(t) = b(t) + Σᵢ vᵢ(t)` ;
- échelles : `valeur(t) = b(t) · Πᵢ vᵢ(t)` (composition additive des transformations : leur enchaînement) ;
- un tween `replace` sur la propriété remet la pile à zéro.

Fonction pure du temps : Seek = Play, aucun état mutable hors de la reconstruction.

## Décisions à prendre (utilisateur)

- **C2.** Portée du champ : par tween (proposé) ; un défaut par action est possible ensuite.
- **C3.** Couleurs : refus de `add` sur une couleur à la compilation dans un premier temps (proposé), puis
  somme par canal dans une étape dédiée.

## Actions

1. **ACE** : primitive pure de cumul (valeur sous-jacente, valeurs `add` à l'instant) pour nombres, longueurs
   de même unité, angles et échelles ; tests isolés comparés aux formules.
2. **Compilation** : champ `composition` dans la déclaration de tween (`scene/types.ts`, compilateur de style) ;
   refus des valeurs inconnues et des cas exclus (C3).
3. **Résolution** : dans `applyActionPayload`, un tween `add` ajoute sa valeur à la propriété au lieu de la
   remplacer ; un tween `replace` réinitialise la pile de la propriété. La pile est une donnée privée de
   l'état reconstruit, jamais projetée.
4. **Tests** (CodPlay) : deux tweens `add` qui se chevauchent sur `rotate`, `x` (cqw) et une échelle ;
   `replace` inchangé ; Seek = Play ; reprise au milieu d'un chevauchement.
5. **Démo de validation** : un cas `add` dans une démo V2 existante (`packages/demos`), par le vrai runtime.
6. **Specs** après validation : [ACE](../specs/ace-calculation-v2-spec.md),
   [actions temporelles](../specs/action-sequence-tween-v2-spec.md),
   [transformations](../specs/transform-properties-v2-spec.md).

## Étape suivante (hors de ce plan)

`move` contribue par ce circuit : son écart FLIP (déplacement, rotation, échelle, taille), converti en unités
logiques, devient une contribution `add` des canaux de l'état (de l'écart inverse vers l'identité) ; le
présentateur local n'écrit plus dans le DOM, ni en `!important` (voir le [plan `move`](./move-drift-correction-plan.md)).

## Acceptation

Tests des actions 1 à 4 (échouent avant), suite CodPlay, `tsc`, `build:player` ; démo de l'action 5 au
navigateur (Play, Seek) ; revue de l'utilisateur.
