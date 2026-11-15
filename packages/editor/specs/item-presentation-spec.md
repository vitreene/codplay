# Présentation des items Editor

## Identité et propriétaires

Le builder V2 produit un perso par item. Un chemin conserve le type natif
`tag`, `img` ou `media`, le parent et l’identité de cet item. Les capsules
conservent leur composant `list` et leur circuit de placement.

L’owner créé par `scene-player-bridge.ts` utilise `EDITOR_ENGINE_OPTIONS`.
Ses adaptations de composants délèguent le contenu, les images et les médias
aux classes natives et conservent leurs validateurs et modules. La surface
`media` publiée est celle du composant média natif. Les autres owners CodPlay
conservent leur catalogue.

Un composant item possède un cadre motion, une ancre privée et la racine du
composant natif. Ces parts appartiennent au même perso et au même état.
Les classes de placement restent sur le cadre ; les classes auteur restent
sur la représentation native. Les identifiants de cadre sont propres à chaque
instance, y compris pendant un rebuild avec deux scènes simultanément montées.
Le champ technique `editorFrameClassName` est exclu de la capture Decor auteur.

## Géométrie

Les longueurs auteur, les contrôles de palette et les données sauvegardées
restent en cqw. Le document et le snapshot logique conservent les coordonnées
et dimensions du contenu ; les mesures physiques restent dans la projection DOM. Le canal pose produit les translations ; le canal décor produit
les propriétés décoratives. Le builder ne compense pas une bordure par des
actions `x/y` supplémentaires.

Pour un segment courbe, l’action ACE porte ensemble `move.transition.path` et
les tweens `style.x/y` issus des offsets auteur lorsque ses endpoints diffèrent.
Ces tweens établissent l’état de pose aux bornes capturées ; `move` reste le
propriétaire de la trajectoire présentée entre ces bornes. La bordure conserve
son action de décor distincte. Cette association ne sérialise aucune correction
de bordure en `x/y` et ne crée pas de seconde trajectoire.

`projectItemStyle` possède la conversion contenu/cadre. Il réutilise les
insets et la conversion affine communs de `motion-editor`, avec bordure et
padding. À la frontière CSS, il conserve séparément la bordure et le padding :
la bordure suit l’[arrondi CSS aux pixels physiques](https://www.w3.org/TR/css-values-4/#snap-a-length-as-a-border-width),
le padding conserve ses fractions. Les projections CSS responsive et numérique
partagent le même ratio de pixels de la fenêtre. Le CSS utilise `round` ; aucune
mesure d’item ni cache historique ne fournit les insets. Les services
HTML natifs formatent les styles de chaque part.

La taille de contenu courante est appliquée à la représentation native,
centrée dans le cadre motion. `move` conserve les dimensions et la pose de ses
frontières capturées. Une bordure animée sur 2 s et une pose sur 5 s gardent
ainsi leurs horloges et leurs responsabilités respectives.

Pour afficher le CS, le bridge combine la pose numérique publiée par CodPlay
avec les dimensions de contenu du même snapshot logique et les insets courants.
Il ne déduit pas ces dimensions de la taille interpolée du cadre motion.
Les endpoints auteur et leur indépendance aux visites sont décrits dans la
[spécification d’orientation](./path-tangent-orientation-spec.md).

Les gestes de rotation du Selection Frame modifient le canal pose. L’angle de
rotation est exprimé en degrés ; l’origine de rotation est une paire de
fractions `(fx, fy)`, avec `(0.5, 0.5)` comme origine par défaut. Le delta de
pivot fournit la cible absolue : l’éditeur la compare à l’origine du début du
geste pour détecter un changement. Les fractions `(0, 0)` constituent une cible
valide et sont commitées. Preview et commit réutilisent la projection et le
circuit pose existants. Le test d’intégration
[`decor-editor-bridge-integration-v2.spec.ts`](../tests/decor-editor-bridge-integration-v2.spec.ts)
vérifie la rotation, la cible pivot `(0, 0)` et son commit.

## Présentation et preview

Le composant applique la géométrie auteur dans une règle CSS privée, formatée
par le service style natif. Les contributions inline du cadre appartiennent au
circuit motion : le présentateur remet le porteur du `move` à l’écrivain unique
de la géométrie de la racine
([transformations CodPlay](../../codplay/specs/transform-properties-v2-spec.md#composition-en-couches)),
qui l’écrit sur le cadre. La libération de ces contributions lors d’une capture
révèle la règle auteur courante. Ce partage préserve aussi une pose motion
identique lors d’une nouvelle présentation logique.

Le pivot (`transform-origin`, issu du `rotationOrigin` du décor) fait exception :
il est déclaré sur le cadre lui-même, par le service style de la racine, et non
dans la règle privée. L’écrivain compose la pose `move` autour de ce pivot et
l’écrit avec elle. La matrice
écrite s’applique donc autour de l’origine pour laquelle elle a été calculée :
pendant un segment, le cadre suit la pose publiée, quelle que soit la position
du pivot.

Quand l’état natif porte `width` ou `height: 100%`, l’ancre privée remplit
l’axe correspondant du cadre motion au lieu de rétrécir le visuel à sa taille
intrinsèque. La dimension vient ainsi du cadre courant, y compris d’une aire de
zone ; aucun offset auteur n’est ajouté. Les axes sans cette valeur restent
centrés à leur taille intrinsèque.

La preview passe par `snapshot.set` sur l’unique perso. Le bridge transmet le
candidat affiché et, lorsque le présentateur motion montre la pose publiée
(`representation` `local` ou `reparent`), son inverse affine calculé par ACE
dans `--editor-item-preview-inverse`. Le composant exprime ce candidat dans son
ancre privée ; la contribution inline motion reste intacte. Avec `source`, le
cadre affiche sa géométrie déclarée : aucun inverse n’est transmis et le
candidat atteint le cadre par la règle privée. C’est le cas après un segment
non orienté, dont la pose reste publiée alors que le cadre n’en porte plus la
contribution ; un segment orienté laisse sa pose écrite et garde l’inverse.
Cette donnée est éphémère et absente de `snapshot.get()` et du document.
`snapshot.clear` rétablit le centrage normal et la pose publiée.
Le déplacement initié sur le body du Selection Frame met à jour cette même
preview à chaque événement de pointeur : l’item rendu suit la frame jusqu’au
commit ou à l’annulation. La présentation ne passe pas par une seconde surface.

## Défaut du bloc texte

`assignType('text')` applique une seule fois le preset texte à `item.initialDecorId`.
Il centre le contenu horizontalement avec `text-align: center` et verticalement
avec `display: flex`, `align-items: center` et `justify-content: center`. Les
décors de keyframes restent clairsemés : ils héritent de ces valeurs initiales
et ne les recopient que si l’auteur les modifie. Une rotation de pose tourne le
bloc et son texte ensemble, sans changer leur centrage relatif.

Le preset texte définit aussi `font-size: 3cqw`. Au chargement, la façade
matérialise cette taille dans le décor initial des anciens items texte qui ne
portent pas de taille dans `style` ni `custom`, avant leur compilation. Les
keyframes utilisent ensuite le tween ACE générique ; une taille déjà déclarée
dans ces champs reste prioritaire. Cette initialisation conserve les longueurs
auteur en cqw et ne copie pas le défaut dans chaque KF.

Le preset utilise le circuit décor existant ; il ne crée pas de canal temporel
par propriété. Sa définition est dans
[`default-decor-presets.ts`](../src/app/commands/default-decor-presets.ts), son
application dans [`base-commands.ts`](../src/app/commands/base-commands.ts).
[`base-commands.spec.ts`](../tests/commands/base-commands.spec.ts) vérifie son
application à la création. Safari a confirmé le centrage calculé après
rechargement et pendant le replay naturel.
[`default-decor-presets.spec.ts`](../tests/commands/default-decor-presets.spec.ts)
vérifie la matérialisation au chargement et la conservation des tailles auteur.
La validation Safari du document legacy vérifie `3cqw` à la source, `8cqw` à la
cible et la valeur intermédiaire du snapshot et de l’élément natif.

La coordination adopte la fin de lecture sans inspecter les chemins ni
traverser `durée − 2 ms`. Un dépassement lié à l’outro virtuelle conserve le
Seek existant vers la durée auteur. Les Stop répétés conservent leur garde.

## Preuves et portée

- [`item-component.spec.ts`](../tests/item-presentation/item-component.spec.ts) :
  état unique, horloges indépendantes, isolation entre owners et instances,
  identité des images après changement de source/reparent/Seek/reset,
  surface média native, rate, commandes et destruction ; pivot déclaré sur le
  cadre, hors de la règle privée, au repos et pendant un segment `move`.
- [`item-preview.spec.ts`](../tests/item-presentation/item-preview.spec.ts) :
  inverse de preview présent pendant un segment et après un segment orienté,
  absent après un segment non orienté, avec le player réel.
- [`geometry.spec.ts`](../tests/motion-editor/geometry.spec.ts) et
  [`border-insets.spec.ts`](../tests/motion-editor/border-insets.spec.ts) :
  dimensions de contenu indépendantes du cadre, affine, pivot et unités mixtes.
- [`motion-path.spec.ts`](../tests/builder-v2/motion-path.spec.ts),
  [`player-interpolation.spec.ts`](../tests/builder-v2/player-interpolation.spec.ts)
  et [`decor-properties-stress.spec.ts`](../tests/builder-v2/decor-properties-stress.spec.ts) :
  builder et player réels, état complet et absence de translations décoratives.
- [`motion-path.spec.ts`](../tests/builder-v2/motion-path.spec.ts) vérifie un
  segment courbe traversant un KF décor de bordure : la frame runtime au milieu
  suit le chemin plutôt que la corde.
- [`decor-editor-bridge-integration-v2.spec.ts`](../tests/decor-editor-bridge-integration-v2.spec.ts)
  garde la même action `move` et les mêmes endpoints `x/y` après commit, Undo et
  Redo ; la bordure reste dans sa propre action de décor.
- [`scene-player-bridge-v2.spec.ts`](../tests/scene-player-bridge-v2.spec.ts) :
  fin de lecture par le transport monté, absence de Seek compensateur,
  Seek terminal répété et Stop.
- [`decor-editor-bridge-v2.spec.ts`](../tests/decor-editor-bridge-v2.spec.ts) :
  exclusion du placement technique lors de la capture auteur.
- Safari MCP, 30 octobre 2026 :
  quatre scénarios avec/sans chemin et padding asymétrique ; pose 5 s,
  bordure 2 s, largeur de contenu 200 px à mi-parcours puis 160 px après resize
  de 800 à 640 px. Seek après détour, Play/Seek au même temps, preview et clear,
  absence d’écriture sur le transform motion pendant la preview, fin et Seek
  terminal identique, reset et destruction sont vérifiés. La lecture utilise
  le port public `engine.advance`.
- Safari MCP, ponts Editor : rotation, pivot, resize, bordure,
  déplacement, insertion, couleur, Undo/Redo, rechargement JSON et Stop répété.
  Aux viewports 1328 × 775, 1100 × 780 et 1024 × 775, les écarts item/CS
  et ghosts observés restent inférieurs à 0,59 px.
- Safari visible, 31 octobre : lecture rAF naturelle de 0 à 5 s, pause stable,
  seek terminal répété, Stop répété puis replay complet ; l'item et le Selection
  Frame gardent une pose cohérente.
