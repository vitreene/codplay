# Empilement du DOM d'un item — analyse

Note d'étude (2 déc.). Objet : comprendre pourquoi un item Editor produit quatre niveaux d'éléments et une
feuille de style, et ce qu'exige le retour à **un item = un élément**.

## Constat (DOM relevé dans Safari, scène « Vérif réparation (temp) »)

```html
<div id="editor-item-frame-<uuid>" class="ac-cell-r1-c1-rs1-cs1 editor-stack-5"
     style="width: 59.67px !important; height: 44.75px !important; transform: matrix(…) !important; rotate: none !important; …">
  <style>#editor-item-frame-<uuid> { position: relative; width: 8cqw; height: 6cqw; transform: translate(83.4cqw, 37.3cqw) rotate(148.3deg); }</style>
  <div id="…-transform" style="position: absolute; inset 0; width: 100%; height: 100%; transform: rotate(0deg) scale(1, 1);">
    <div id="…-visual" style="position: absolute; left: 50%; top: 50%; width: max-content; transform: translate(-50%, -50%);">
      <div style="background-color: …; border-width: 0cqw; border-radius: 2cqw; …">  <!-- composant natif -->
```

Les quatre cadres relevés ont tous cette structure, y compris les trois qui n'ont aucune contribution `move`
(style inline vide) : pour eux, les couches ne servent à rien.

## Rôle de chaque couche et raison de son introduction

Sources : audit du 30 oct. (commit `119a758c`, `plan/notes/2026-10-30-editor-responsibility-audit.md`,
retiré depuis ; lisible par `git show`),
[spec de présentation](../../specs/item-presentation-spec.md), `src/item-presentation/item-component.ts`,
`packages/codplay/src/runtime/runner-html/motion-style-layer.ts`.

| Couche | Ce qu'elle porte | Pourquoi elle existe |
|---|---|---|
| Cadre `#editor-item-frame-…` | Le nœud du perso vu par CodPlay ; classes de placement (`ac-cell-…`, `editor-stack-N`) | Le présentateur `move` du core y écrit sa pose locale en inline `!important` : `width`/`height` en px, `transform: matrix(…)`, `rotate: none`, `scale: none`. |
| `<style>` privée | La géométrie auteur du cadre (x, y, largeur, hauteur en cqw, avec bordure et padding en `calc`) | Garder la géométrie auteur hors du créneau inline que `move` occupe. L'audit (point 5) a reproduit un défaut du core : une écriture auteur après la pose locale n'est pas réconciliée par le présentateur. Le core ne pouvait pas être modifié : la règle est le contournement. |
| Ancre `-transform` | Rotation, échelle et `transform` auteur ; la matrice de preview des gestes ; la capture affine lue par le cadre de sélection | `move` efface `rotate`/`scale`/`transform` sur le cadre ; la rotation de l'item doit donc vivre plus bas. La preview y exprime le candidat par l'inverse de la pose runtime. C'est aussi ici que `recordItemTransformProjection` force un recalcul de style à chaque `update` (cause principale de la lenteur au seek). |
| Ancre `-visual` | La taille du contenu, centrée (`max-content`, `translate(-50%, -50%)`) ou pleine (100 %) | `move` interpole la taille du cadre entre ses bornes capturées, sur sa propre fenêtre ; une bordure animée sur une autre fenêtre (2 s contre 5 s dans l'audit) déformerait le contenu. L'ancre garde la taille du contenu indépendante de celle du cadre. |
| Racine native | Le composant CodPlay (`tag`, `img`, `media`) et le décor (couleurs, bordure, police en cqw) | Seule couche voulue. |

**Cause commune.** Toutes les couches intermédiaires protègent une donnée Editor contre une seule chose : le
présentateur `move` du core possède la géométrie complète du nœud racine du perso (taille et transform en
inline `!important`, en px). Faute de pouvoir toucher le core, chaque conflit a reçu sa couche. Le repère
« coordonnées du contenu » (insets de bordure et padding compensés en `calc`) a ajouté la séparation
cadre / contenu.

## Ce que l'empilement coûte

- Performance : `<style>` réécrite et capture lue à chaque `update` ; environ 30 recalculs forcés par seek.
- Complexité des ponts : pose présentée recomposée depuis le DOM (`presentedItemPose`,
  `readItemTransformProjection`), previews par inverse affine, mesure des défauts sur `[data-editor-visual-for]`,
  séparation tangente (`rotationBaseline`).
- Principe trahi : le cadre de sélection relit le rendu (capture affine) au lieu des canaux logiques.
- Unités : les px inline viennent de la pose locale de `move` (core), écrite sur le cadre.

## Cible

Un item = un élément, la racine du composant natif :

- décor et géométrie auteur en cqw par le service style natif, sur cet élément ;
- transformations par les propriétés individuelles `translate`, `rotate`, `scale` et `transform-origin` ;
- classes de placement (capsule, ordre) sur cet élément ;
- cadre de sélection calculé depuis le snapshot logique, sans lecture du DOM de l'item.

## Le verrou : `move`

`move` est le seul porteur des chemins courbes, de l'orientation sur la tangente et du reparent
([spec move](../../../codplay/specs/move-v2-spec.md)). Tant qu'un item est animé par `move`, sa racine reçoit
la pose locale du présentateur. Trois voies :

1. **Chemin par tween, sans `move`.** ACE sait déjà préparer et résoudre un chemin et sa tangente
   (`preparePath`, `resolvePathFrame`, [spec ACE](../../../codplay/specs/ace-calculation-v2-spec.md)), mais
   aucun tween de style sur chemin n'est certifié. Capacité core à ajouter.
2. **Présentateur local qui compose avec le style auteur.** Le défaut du point 5 a été reproduit sans
   l'Editor : c'est un défaut partagé, au sens d'`AGENTS.md`. Correction core.
3. **Sans core.** Un seul élément pour les items sans `move` ; un unique cadre pour ceux qui en ont un.
   Ne respecte pas une interdiction stricte des éléments imbriqués.

Les voies 1 et 2 exigent l'autorisation et la démonstration prévues par `AGENTS.md`.

## Calcul résolu dans le CSS

Relevé dans le transform d'un item à bordure `0.6cqw`, tourné de 37° :

```css
translate(calc(16.0931cqw + (0.61116 * max(0.5px, round(down, 0.6cqw, 0.5px))) + … ), calc(8.80311cqw - …)) rotate(37deg)
```

Origine : `projectItemStyle` (`src/item-presentation/item-style-projection.ts`). Le document garde les
coordonnées du **contenu** ; le cadre est la boîte bordure comprise. Pour placer le cadre, chaque côté de
bordure (et de padding) ajoute un terme `coefficient × épaisseur`, où le coefficient dépend de la rotation.
L'épaisseur est écrite en expression CSS `max(0.5px, round(down, …))` pour suivre l'arrondi de la bordure
aux pixels physiques, que le navigateur seul connaît au rendu.

Principe de l'utilisateur : **le calcul se fait dans ACE, le CSS ne reçoit que des résultats calculés.**
Ce `calc` y contrevient. Les variables CSS sont exclues aussi (utilisateur : second circuit).
Suite : [plan CodPlay](../../../codplay/plan/move-drift-correction-plan.md) puis
[plan Editor](../2026-12-02-item-un-seul-element-plan.md). Pistes :

- géométrie auteur = boîte bordure comprise : les termes d'insets disparaissent (question ouverte ci-dessous) ;
- sinon, ACE calcule la position en cqw avec l'épaisseur auteur, et renonce à l'arrondi physique dans la
  géométrie (écart inférieur au pixel), ou reçoit la largeur de la racine pour l'appliquer et recalcule au resize.

## Portée d'une refonte

Remplacés : `src/item-presentation/` (composant, projection, preview, référence de rotation), la lecture de
pose de `decor-editor-bridge.ts`, la mesure des défauts de `scene-player-bridge.ts`, la sortie géométrique de
`builder-v2`. Specs à réécrire : présentation des items, orientation tangente, interpolation des styles.
Validation : Play, Seek, resize, gestes, capsules, reparent, persistance, Safari.

## Questions ouvertes

- L'interdiction vaut-elle sans exception (voies 1 ou 2, core), ou un cadre unique est-il toléré pour les
  items animés par `move` (voie 3) ?
- Le repère « coordonnées du contenu » (bordure et padding hors de la boîte) reste-t-il, ou la géométrie
  auteur devient-elle celle de la boîte bordure comprise ? La seconde supprime les `calc` d'insets.
