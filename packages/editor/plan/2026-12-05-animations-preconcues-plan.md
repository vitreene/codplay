# Plan — animations préconçues

Statut : **Fixe** — décisions de l'utilisateur, 5 déc. Remplace, pour l'interface, la répétition par
propriété du [plan de la boucle de tween](./2026-12-02-boucle-de-tween-plan.md), dont le modèle
(`Decor.loop`, Builder, registre) est gardé sans interface.

## Décisions (utilisateur, 5 déc.)

- **A-1. Animations préconçues**, comme les transitions nommées : l'auteur choisit une animation sur
  un KF, puis sa répétition. Un fichier de définitions, enrichissable, les décrit.
- **A-2. Intervalle** : du KF qui la porte jusqu'au **prochain KF de pose**.
- **A-3. Durée** : un cycle a la durée que l'auteur saisit ; sans durée, le cycle s'étire sur
  l'intervalle (intervalle ÷ répétitions), comme les items d'une capsule.
- **A-4. Premier catalogue** : clignotement, pulse, secousse, rebond. Tout type de propriété est
  possible.

## Décisions d'implémentation

- **Définitions** : `src/app/config/item-animations.ts`, sur le modèle de `item-transitions.ts` ;
  chaque entrée donne un libellé, l'écart de chaque propriété sur un cycle (`to`, depuis la valeur de
  l'item), l'aller-retour et l'easing.
- **Document** : `Decor.animation = { name, repetitions, cycleMs? }` sur le décor du KF qui la porte ;
  jamais en cascade.
- **Rendu CodPlay** : les transformations (`x`, `y`, `rotate`, `scale`) forment une couche
  (`composition: 'add'`) qui s'ajoute à la pose sans changer l'état, et reste donc compatible avec
  la trajectoire ; les autres propriétés (opacité…) sont un tween ordinaire depuis la valeur courante.
  Un cycle aller-retour compte deux passes : le tween a `loop = 2 × répétitions − 1`, l'item revient à
  sa valeur. Avec une durée saisie, les répétitions qui dépassent l'intervalle sont retirées
  (diagnostic).
- **Limite** : CodPlay n'accepte pas d'étapes dans un tween de style : la secousse va d'un côté et
  revient (aller-retour), elle ne passe pas de −a à +a.
- **Coupe et réunion** : entrée `animation` du registre ; un KF de pose inséré dans l'intervalle le
  raccourcit (A-2) ; le KF retiré emporte son animation.
- **Interface** : panneau « Animation » (à la place de « Répétition ») sur un KF réel : choix de
  l'animation (« Aucune » la retire), répétitions, durée du cycle (vide : étirée).

## Actions

1. Définitions, `Decor.animation`, hors cascade et hors décoration.
2. Builder : action de couche ou de style au temps du KF, durée par passe, répétitions, diagnostics.
3. Registre : entrée `animation`.
4. Palette : panneau « Animation » ; retrait du champ par propriété (`segment-loop`) et de son
   alimentation.
5. Démo Anime.js (API) : le pulse porte l'animation `pulse` le long de sa courbe, sans `Decor.loop`.

## Exécution (5-6 déc.)

Actions 1 à 5 faites ; suite verte, typecheck, build.
- `app/config/item-animations.ts` (catalogue : clignotement, pulsation = échelle + opacité, secousse,
  rebond) ; `Decor.animation` hors cascade (`resolveEffectiveKeyframePatch`, base temporaire) et hors
  décoration.
- `builder-v2/animation-actions.ts` : couche (`composition: 'add'`) ou tween, cycle étiré ou saisi,
  diagnostics `EDITOR_V2_ANIMATION_UNKNOWN`, `_TRUNCATED`, `_NO_ROOM` ; entrée `animation` du registre.
- Palette : panneau « Animation » (`item-animation`, `render.ts`) sur la grille des lignes de la pose :
  un `select` (Aucune, puis le catalogue), puis, une fois l'animation choisie, ses répétitions
  (curseur et saisie) et la durée du cycle en secondes (vide : « auto »). Le champ par propriété
  (`segment-loop`) est retiré.
- Démo : le pulse n'a **qu'un KF**, `pulse-in`, qui porte `pulse` × 3 jusqu'à la fin de la scène ; ses
  12 KF d'opacité, sa sortie et leurs décors sont retirés (l'opacité fait partie de l'animation).
- Une animation choisie entre deux KF crée un seul KF, porteur de l'animation, à l'instant du curseur.
- Preuves : `tests/builder-v2/animation-actions.spec.ts` (actions, rendu CodPlay au Seek et en Play,
  échelle et opacité, état et trajectoire intacts), `tests/decor-editor-item-animation.spec.ts`
  (panneau). Safari (démo) : trois cycles de 1,6 s depuis le KF (échelle 1 → 1,2 → 1, opacité 1 → 0,6 →
  1), item visible jusqu'à 4,8 s ; changement d'animation par le `select` en un commit, Annuler exact ;
  entre deux KF (`card-1`), un KF créé, clignotement jusqu'au KF de pose suivant, Annuler exact.
- Reste : revue manuelle, puis spec.

## Acceptation

- Builder : couche pour les transformations, tween pour l'opacité ; cycle étiré ou saisi ; aucun
  dépassement du KF de pose suivant.
- CodPlay réel : au Seek et en Play, la couche suit les cycles et l'état de l'item ne change pas ;
  l'item revient à sa valeur au KF suivant.
- Palette : choisir, régler, retirer une animation, un Annuler par geste.
- Safari sur la démo, puis revue manuelle, puis spec.
