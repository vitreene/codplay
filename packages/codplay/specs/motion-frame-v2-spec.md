# CodPlay V2 — préparation et capture des bornes motion

> Version de référence : CodPlay V2 — 2026-11-10.

## Périmètre vérifié

Cette spécification décrit les comportements vérifiés de préparation et de
présentation motion HTML : le transport d’une occurrence de `move`, la
résolution d’une frame à un temps absolu et la capture des snapshots d’une
frontière. La forme auteur de move reste dans la
[spécification move](./move-v2-spec.md). Le retarget vers une target déplacée
est décrit par sa [spécification dédiée](./move-target-dependency-v2-spec.md).

## Transport d’une occurrence de `move`

La matérialisation canonique attache les actions `move` actives à la scène sous
forme d’occurrences internes. `resolveScene` et `solveScene` conservent ces
occurrences pour le runner HTML ; ils ne sont pas inscrits dans un second
journal. Le `HtmlMotionSystem` présente les frontières capturées qui lui sont
fournies : ses appels ordinaires à `present()` ne déclenchent pas une nouvelle
capture naturelle du DOM à chaque frame.

Les tests de pipeline vérifient la production de l’occurrence et son transport
à travers résolution et solve. Les tests du système motion vérifient la
présentation à partir des frontières fournies sans capture naturelle par frame.
Ils ne certifient pas l’acceptation complète des sources compilées, live et
Seek, ni la partition des groupes au reset et au resize.

Une présentation runner sans occurrence `move` ne capture pas de snapshot
géométrique et ne construit pas le système ni le graphe motion. Le test runner
exerce un événement qui ne change que des styles et vérifie l’absence de lecture
géométrique et d’appel au constructeur de graphe.

Sur le chemin facade HTML, un reset de story arrivé à la tête du player retire
l’overlay et le segment actif du move/reparent de cette story. Un Seek avant la
frontière rétablit les deux ; un Seek sur la frontière les retire à nouveau.
Cette preuve couvre une story et un segment actif, pas le retrait des groupes
inter-story ni l’ordre avec une préparation concurrente.

La présentation finale d’un Seek conserve aussi les occurrences `move` actives :
le player transmet la scène précédente et `componentPhase: 'seek'` sans reclasser
la matérialisation entière en `geometry-capture`. Les étapes intermédiaires de
reconstruction restent des captures géométriques explicites et ne collectent
pas d’occurrences. Cette séparation assure la préparation du chemin avant un
Play lancé après Seek, tout en laissant aux projections le filtrage de leurs
effets propres. Le test de facade vérifie l’overlay après Seek ; le test éditeur
vérifie le segment et sa progression après Seek puis Play.

## Frame au temps absolu

Le graphe motion produit la même frame pour un même temps absolu, quel que soit
l’ordre des évaluations précédentes. Le test compare un seek direct à 820 ms à
une évaluation après des demandes à 100 ms et 700 ms ; les résultats sont
identiques.

## Interpolation de la pose

Entre deux poses de borne, la partie linéaire de la matrice est décomposée en
`R(θ) · [[sx, k], [0, sy]]` : rotation, échelles et cisaillement (une réflexion
garde `sy` négatif). La rotation tourne au plus court arc, les échelles et le
cisaillement sont interpolés linéairement, puis la matrice est recomposée. Deux
bornes de rotations différentes ne rétrécissent donc pas la pose intermédiaire,
et une échelle auteur n’est pas couplée à la rotation. Aux progressions 0 et 1,
les matrices de borne sont rendues telles quelles. La position (chemin et centre
visuel) garde son calcul.

La source virtuelle d’un retarget inverse cette interpolation : rejouée à la
progression courante, elle redonne la pose courante. Cette exactitude suppose que
la rotation restante vers la destination ne dépasse pas `π·(1 − p)` ; c’est
toujours le cas vers la même destination.

## Orientation sur la tangente

Pour un `move` avec chemin préparé et `orientToPath: true`, la frame motion
résout le point et la tangente du même chemin avec la même progression eased.
L’axe local `+X` suit la tangente avant ; les décalages de rotation auteur des
poses source et cible sont interpolés en degrés sur cette progression. Le
runtime réoriente la matrice affine dans l’espace de présentation et recalcule
l’origine autour du même centre visuel, sans mesure DOM d’item. Cette frame
reste cohérente au KF cible et après la fin du segment. Sans l’option, la pose
conserve son interpolation précédente.

Les tests couvrent la pose au point cible, le transport de l’option à travers
la capture HTML et le cas d’un enfant réparenté entre parents transformés.

## Snapshots d'une frontière

La capture HTML conserve des snapshots distincts pour l’état juste avant la
frontière, l’état appliqué à cette frontière, les keyframes déclarées et
l’endpoint. Dans le cas vérifié, la destination est absente au FIRST et apparaît
à l’endpoint : elle fournit le contexte du LAST sans être ajoutée aux snapshots
avant ou après-start.

Le test de frontière du runner sur la story 6 confirme ce raccord avec la scène
réelle : le mouvement de Qa garde Q comme parent au départ, utilise K et son
cadre dans le contexte de destination, et ne crée pas de retarget parasite.

## Capture affine des items HTML

La pose d’un item est composée depuis ses offsets de layout, les styles
calculés, son pivot et les matrices parentes. Le scroll du parent est déduit
du slot local. Aucun rectangle DOM d’item ne fournit ses dimensions ni son
origine. Les dimensions CSS restent celles appliquées par le présentateur.
Seule la racine de capture lit une fois son ancrage monde dans la transaction ;
les ancêtres au-dessus d’une racine explicite ne sont pas parcourus.

Les tests `html-pose`, `layout-snapshot`, `motion-presentation-host` et
`list-dnd-preview` vérifient ce circuit et interdisent la lecture de rectangles
d’items.

Pour un perso qui a des couches ou des canaux imposés, la borne ne retient du
DOM que l'emplacement de mise en page et l'apport de la classe appliquée avec
`move`. Sa transformation propre vient de la matrice que son écrivain a
composée, recalculée sur la scène de la borne ; l'apport de classe est
`K = mesurée · écrite⁻¹`, et la pose de borne est
`emplacement mesuré · K · base`, où la base est la composition des canaux de
l'état sans couches ni canaux imposés. Un pulse actif à l'instant de capture
n'entre donc pas dans la borne ; une échelle de la classe appliquée avec `move`
y entre. Une racine de capture à couches est ancrée sur son rectangle rendu,
puis sa contribution est retirée. Sans couche ni canal de transformation
imposé, ainsi que pour les parts internes des composants, la mesure est
inchangée.

Cas laissés ouverts, avec comportement conservé et avertissement :

- `RUNTIME_CAPTURE_SINGULAR_TRANSFORM` : matrice écrite singulière (échelle
  nulle) ; la borne garde la transformation mesurée, couches et canaux imposés
  compris ;
- `RUNTIME_CAPTURE_UNCOMPOSABLE_CHANNEL` : canal d'état d'une unité non
  composable sur un perso à canaux imposés ; la borne garde la transformation
  mesurée, canaux imposés compris ;
- `RUNTIME_CAPTURE_UNCOMPOSED_TRANSFORM` : transformation d'état hors des
  canaux composés (chaîne `transform`, canaux 3D) sur un perso à canaux imposés
  sans couche ; écrite par la sérialisation des canaux, elle entre dans `K`
  comme un apport de classe.

## Présentation d'une frame

La présentation d'une frame n'écrit que des résultats calculés et ne lit pas le
DOM.

- La couche overlay d'une racine motion est un élément `position: absolute`
  placé dans cette racine, au repère où les poses des fantômes sont exprimées.
  Une racine qui n'est pas le bloc conteneur de ses enfants (statique, sans
  transformation) est lue une seule fois, à la création de la couche, pour la
  placer sur elle. Un ancêtre extérieur à CodPlay qui s'anime pendant un
  segment n'est pas pris en charge.
- La racine d'un perso n'est pas écrite inline par le présentateur local : sa
  pose `move` est remise à l'écrivain de sa géométrie, qui la compose avec ses
  couches et ses canaux imposés
  ([transformations](./transform-properties-v2-spec.md#composition-en-couches)).
  En fin de présentation, la racine revient à son état.
- En représentation `reparent`, le présentateur overlay écrit le clone : il y
  compose les couches et canaux imposés du perso avec la même fonction ACE que
  l'écrivain de la racine, et reflète à chaque frame la géométrie à couches des
  descendants présentés dans le clone.
- Une contribution inline du présentateur (clone, fantôme) n'est écrite que si
  sa valeur change ; elle remplace la précédente sans la retirer d'abord. Une
  écriture de l'auteur intervenue entre deux frames reste la valeur restaurée à
  la fin.
- Le graphe motion est reconstruit seulement quand ses frontières ou ses
  barrières de reset changent.

[`motion-presentation-host.spec.ts`](../tests/runtime/runner-html/motion-presentation-host.spec.ts)
vérifie l'absence de lecture DOM à la frame suivante sur une racine statique
décalée, et l'absence d'écriture d'une pose inchangée ;
[`motion-system.spec.ts`](../tests/runtime/runner-html/motion-system.spec.ts)
vérifie la conservation du graphe. Les démos `flip-list` et `flip-nested`
gardent un rendu identique, et l'agrandissement plein écran d'une image dans
l'aperçu Elcé fonctionne.

## Preuves

- [motion-occurrences.ts](../src/runtime/player/runtime-player/motion-occurrences.ts)
  et [presentation.ts](../src/runtime/player/runtime-player/presentation.ts)
  portent l’occurrence issue de la matérialisation canonique ; le
  [contrôleur motion HTML](../src/runtime/runner-html/player-runner/motion-controller.ts)
  la consomme.
- [motion-pose.spec.ts](../tests/runtime/motion/motion-pose.spec.ts), cas
  « differently rotated endpoints », vérifie l’échelle unitaire entre bornes
  tournées (avec et sans orientation sur la tangente), le découplage d’une échelle
  auteur et le rejeu de la pose courante depuis la source virtuelle du retarget.
  Dans l’éditeur (Safari), un item orienté sur son chemin garde une échelle de 1
  entre deux KF après le déplacement d’un KF dans la timeline, à chaque instant
  contrôlé ; son cadre de sélection garde la même boîte que l’item.
- [motion-graph.spec.ts](../tests/runtime/motion/motion-graph.spec.ts) compare
  deux résolutions du même temps après des historiques d’évaluation distincts.
- [pipeline.spec.ts](../tests/runtime/player/pipeline.spec.ts) vérifie le
  transport de l’occurrence de move à travers la matérialisation canonique,
  `resolveScene` et `solveScene`.
- [motion-system.spec.ts](../tests/runtime/runner-html/motion-system.spec.ts)
  vérifie que la présentation utilise les frontières fournies sans capture
  naturelle à chaque frame.
- [player-runner.spec.ts](../tests/runtime/runner-html/player-runner.spec.ts)
  vérifie qu’une présentation de style sans occurrence `move` n’effectue pas
  de capture géométrique et ne construit pas le graphe motion.
- [facade.spec.ts](../tests/facade/facade.spec.ts) vérifie au reset d’une story
  le retrait de l’overlay et du segment actif, puis leur restauration et leur
  retrait en repassant la frontière avec Seek ; un autre cas vérifie que Seek
  prépare l’overlay motion par le chemin public `instance.telco.seek`.
- [motion-path.spec.ts](../../editor/tests/builder-v2/motion-path.spec.ts)
  vérifie le segment présenté au Seek, sa stabilité après un détour et sa
  progression lorsque Play démarre depuis la frontière initiale.
- [motion-capture.spec.ts](../tests/runtime/runner-html/motion-capture.spec.ts)
  vérifie les snapshots FIRST, après-start, keyframes et LAST.
- [story-six-motion.spec.ts](../tests/facade/story-six-motion.spec.ts) vérifie
  la branche de destination tardive par le runner réel.
- [html-pose.spec.ts](../tests/runtime/motion/html-pose.spec.ts),
  [layout-snapshot.spec.ts](../tests/runtime/runner-html/layout-snapshot.spec.ts),
  [motion-presentation-host.spec.ts](../tests/runtime/runner-html/motion-presentation-host.spec.ts)
  et [list-dnd-preview.spec.ts](../tests/runtime/runner-html/list-dnd-preview.spec.ts)
  couvrent bordures, padding, pivot, échelle, parent/enfant, scroll et ancrage
  décalé sans mesure de rectangle des items.
- [layout-snapshot.spec.ts](../tests/runtime/runner-html/layout-snapshot.spec.ts)
  vérifie le pulse exclu de la borne, l'échelle de la classe conservée à la
  borne d'arrivée et l'ancrage d'une racine de capture à couches ;
  [node-transform-writer.spec.ts](../tests/runtime/runner-html/node-transform-writer.spec.ts)
  vérifie les matrices écrite et de base remises à la capture et les cas
  laissés ouverts.
- [motion-presentation-writer.spec.ts](../tests/runtime/runner-html/motion-presentation-writer.spec.ts)
  vérifie la racine locale écrite par son écrivain sans style inline motion,
  son retour à l'état, et les couches composées sur le clone reparenté et sur
  ses descendants.

## Limites

La matrice complète des transitions locales et reparent, du reset, du resize,
de la persistance, du lifecycle et de la destruction est exclue du périmètre
certifié de ce document. Les garanties portent sur les frontières et cas
décrits ci-dessus.
