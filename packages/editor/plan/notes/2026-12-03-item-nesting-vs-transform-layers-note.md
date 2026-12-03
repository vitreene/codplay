# Note — imbrication des items Editor et composition des transformations en couches

Évaluation : le [plan CodPlay de composition des transformations en couches](../../../codplay/plan/transform-layer-composition-plan.md)
permet-il à Editor de calculer ses trajectoires sans chaîne de tags imbriqués ?

Objectif (utilisateur) : retirer ces niveaux imbriqués, en particulier la balise `<style>` privée.

## Chaîne actuelle d'un item

`src/item-presentation/item-component.ts`, `item-style-projection.ts`, `item-preview.ts` :

```
cadre (#editor-item-frame-N)       cible de move ; contributions inline motion (!important) ;
  <style> règle privée              géométrie auteur (x, y, width, height + insets en calc, rotate, scale, transform)
  ancre (editor-item-visual)        position: absolute, centrage 50 % / translate(-50 %) ;
                                    preview : inverse de la pose motion + transform auteur, composés en chaîne CSS
    racine native (tag/img/media)   décor auteur, taille de contenu
```

## Raisons de chaque niveau, et effet du plan

| # | Raison de l'imbrication | Effet du plan |
|---|---|---|
| R1 | Deux écrivains sur le cadre : le présentateur motion écrit en inline `!important` ; la géométrie auteur est déplacée dans une règle `<style>` privée pour ne pas entrer en conflit. | **Levée.** Un seul écrivain (décision Q3) : le composant reçoit le porteur et écrit `M(t)` une fois. La règle privée n'a plus de raison d'être pour la transformation. |
| R2 | Preview : le candidat est exprimé dans l'ancre par l'inverse de la pose motion publiée (`--editor-item-preview-inverse`), composé en chaîne CSS avec le transform auteur. | **Levée.** La preview devient une donnée de l'état ou une couche composée en JS ; aucune inverse, aucune chaîne CSS, plus d'ancre pour elle. |
| R3 | Capture : les poses de `move` incluent la transformation auteur du cadre (rotation de décor). | **Levée.** Condition 1 : la capture ne lit que la mise en page ; la transformation vient de l'état. |
| R4 | Taille : `move` interpole et impose la taille du cadre (bornes capturées) ; la taille de contenu et la bordure ont leur propre horloge (bordure 2 s, pose 5 s). Le contenu est donc centré dans le cadre, à sa propre taille. | **Levée par Q7**, sous réserve du critère de changement volontaire : la taille auteur prime sur `w_move(t)`, l'item reste centré sur la trajectoire. |
| R5 | Insets bordure/padding projetés en formules CSS dans la règle du cadre : `calc()`, `max()`, `round(down, …cqw, 1/dpr px)` (`border-insets.ts`, `item-style-projection.ts`). | **Hors plan, à traiter comme tout calcul : en JS, en unités logiques.** Editor ne déclare que des longueurs logiques ; l'interface n'a aucune raison de déclarer des px (la branche px de `border-insets.ts` n'a pas lieu d'être). CodPlay ignore les unités qu'il calcule, hors mesure DOM et projection HTML : sommes et compensations se font en unités logiques, la conversion en px et l'arrondi de la bordure aux pixels physiques appartiennent à la projection HTML. `box-sizing: border-box` : la taille déclarée devient la boîte bordée, celle que mesure `move` et dont le centre ancre le chemin ; il retire la somme des insets sur `width`/`height`. La compensation `x`/`y` reste tant que le document garde la géométrie du contenu (une bordure qui s'épaissit ne déplace pas le contenu) ; elle disparaît seulement si le document passe à la géométrie de la boîte bordée (la bordure croît vers l'intérieur). Principe (utilisateur) : la projection de zone implique que l'item occupe sa surface, bordure comprise, sans déborder, sauf enrichissement intentionnel de l'auteur ; la boîte bordée est donc la géométrie d'un item en zone. Décision (utilisateur) : même règle pour tous les items Editor, en zone ou non — géométrie de la boîte bordée (`border-box`), une bordure croît vers l'intérieur ; plus de compensation `x`/`y`. La règle est définie par Editor ; CodPlay ne suppose aucun `box-sizing` par défaut. La [spec de présentation](../../specs/item-presentation-spec.md) (géométrie du contenu, conversion contenu/cadre) est à corriger lors de l'implémentation. |
| R6 | `createItemComponent` (`item-component.ts`, `engine-options.ts`) enveloppe les composants natifs `TagComponent`, `ImageComponent`, `MediaComponent` : il rend `cadre > <style> + ancre > racine native` et délègue contenu et cycle de vie au natif. La racine native est déjà une boîte transformable (`<tag>`, `div.codplay-image-root`, `div.codplay-media-root`) ; l'enveloppe DOM sert à séparer la géométrie (cadre) du style natif (racine), pour R1 à R5. | **Levée avec R1 à R5.** Il reste une adaptation de l'état, pas du DOM : le composant Editor transforme l'état (géométrie `border-box`, preview en couche, classe de placement, `data-item-id`) et délègue au natif, qui écrit une fois sur sa propre racine, composition des couches comprise (Q3). |

## Conclusion

Le plan lève les trois raisons liées à la transformation (R1, R2, R3) : le cadre peut porter seul la pose
composée, sans règle privée ni ancre de preview. R4 se lève avec Q7 telle que posée par l'utilisateur : `move`
fait son travail (interpolation par défaut, taille comprise) ; un changement volontaire de `width`/`height` par
l'auteur prime et modifie ce résultat. La taille présentée est alors celle du décor, sur son horloge, et l'item
reste centré sur le centre visuel de la trajectoire : c'est ce que produit aujourd'hui le centrage du contenu
dans le cadre, obtenu par le calcul sur un seul élément.
