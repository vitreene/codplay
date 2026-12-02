# Transitions d'item, adoucissement de trajectoire et cadrage d'image — plan

Statut : **En cours** (« ok, implémente », 1er déc.). Les trois chantiers (T, E, C) sont
faits et testés (jsdom, instance CodPlay réelle) ; reste la validation dans Safari, la revue
manuelle, puis la mise à jour des specs.

**Intention (utilisateur, 1er déc.).** (T) Une icône près des extrémités de la trajectoire,
visible même sans trajectoire, ouvre le choix de la transition d'entrée ou de sortie de l'item.
(E) Un curseur court sur le segment de trajectoire et règle l'adoucissement : d'entrée avant
le point d'inflexion, de sortie après. (C) Pour les images, un mode
« cadrage » permet de repositionner l'image dans son contenant ; le zoom viendra après analyse.

Contrats : [intégration V2](../specs/editor-v2-integration-spec.md),
[easing de mouvement](../specs/motion-easing-spec.md),
[interpolation du décor](../specs/decor-style-interpolation-spec.md),
[présentation des items](../specs/item-presentation-spec.md),
[distribution des capsules](../../authoring/capsule-automation/specs/capsule-distribution-spec.md).

## Décisions

Acceptées (utilisateur) :

- **C-1.** Le cadrage est **propre à chaque KF** : il s'anime d'un KF à l'autre.
- **C-2.** La bascule « cadrage » est une **icône sur l'image sélectionnée**, dans la scène
  (non un bouton de l'onglet du Décor) ; **l'icône elle-même guide le repositionnement**.
- **C-3.** **Pas de zoom pour l'instant** : aucun zoom improvisé, aucun conteneur d'image
  ajouté pour le porter. Il sera analysé plus tard ; il ne devra alors toucher que l'image,
  jamais son conteneur (`object-view-box` n'est pas disponible partout). Ce plan ne règle que
  la **position** de l'image dans son cadre (`object-position`).

Acceptées (utilisateur), adoucissement :

- **E-1.** Sens **inverse** de ma proposition : le curseur près de l'extrémité donne
  l'adoucissement le plus fort ; au centre, il n'y en a plus (courbe linéaire de ce côté).
- **E-2.** **Un seul curseur**, qui court sur **tout le segment**. Avant le point d'inflexion
  (le centre), il est `in` ; après, il est `out`. Il **ne peut pas rester superposé au point
  d'inflexion**. C'est **un simple sélecteur de position, de 1 à 4** de chaque côté, choisi
  par seuil sur la distance mesurée exactement sur la courbe : n = 4 près de l'extrémité,
  n = 1 vers le centre. **Pas de Bézier, rien de plus compliqué** : le nombre devient la
  chaîne `in(n)` ou `out(n)`, injectée telle quelle. La tension se lit **sur la courbe**, par
  la position du curseur : **aucun libellé** n'est affiché.
- **E-2c.** Le segment garde sa courbe par défaut (E-5) tant que le curseur n'est pas touché ; une
  fois touché, la valeur demandée est envoyée.
- **E-2b (évolution, hors de ce plan).** Un `inOut` à **deux paramètres** dans CodPlay est une
  bonne idée : il permettrait un curseur par côté. Noté dans
  [l'arriéré d'évolutions CodPlay](../../codplay/plan/evolutions/evolution-backlog.md).
- **E-4.** Les easings d'Editor **sont ceux d'ACE** : une seule définition, la chaîne ACE
  (`in`, `out`, `inOut`, `in(n)`, `out(n)`, `inOut(n)`, `inQuad`…, `cubicBezier(x1,y1,x2,y2)`,
  `linear`…), sans alias propre à Editor (`ease-in`, `ease-out`, `ease-in-out`) ni objet Bézier.
  Ce sont les noms d'Anime.js, qu'ACE reprend : les 46 noms d'Anime sont présents, ACE y ajoute
  `cubicBezier`, `steps` et `irregular`, des fonctions séparées dans Anime. Aucune conversion de
  données : les scènes stockées ne
  contiennent que `in(n)`, `out(n)` ou `inOut(2)`. Une chaîne inconnue reste refusée par le
  Builder (`EDITOR_V2_EASING_UNSUPPORTED`). Fait (tests) ; `motion-easing-spec.md` et le modèle
  de document à reprendre après validation.
- **E-5.** Le défaut d'un segment est celui d'ACE pour un tween sans `ease` : **`out(2)`**
  (`ace/tween.ts`, `DEFAULT_EASE`), identique à celui d'Anime.js (utilisateur, 2 déc. : « on
  aligne »). Il remplace `inOut`. Il correspond à la position n = 2 du côté arrivée du curseur, qui
  s'y affiche en creux tant qu'il n'est pas touché. **Fait (tests)** :
  `DEFAULT_EASING` vaut `out(2)` ; la position par défaut du curseur en est dérivée
  (`defaultStopIndex`, plus de constante séparée) ; les fixtures dont le sujet n'est pas l'easing
  épinglent `linear` ; deux tests figent le défaut et la position du curseur. Safari à faire avec la
  validation du chantier E. `motion-easing-spec.md` à reprendre après validation.
- **E-3.** Les curseurs sont **uniquement sur la trajectoire** (pas dans le Décor ni ailleurs).
  Une trajectoire peut être droite : ils valent pour tout segment, droit ou courbe, et
  portent sur tout le segment (position, taille, rotation).

Acceptées (utilisateur), transitions :

- **T-2.** Le choix liste les transitions nommées et « Par défaut » ; **la durée
  viendra plus tard**.
- **T-3 (piste, hors de ce plan).** Les bandes de transition de la timeline peuvent aussi
  servir à régler le temps : glisser le bord d'une bande changerait `durationMs`, par les mêmes
  commandes `setKeyframeTransitionIn/Out`.

Retenues par défaut (recommandations, sans objection) :

- **T-1.** Deux icônes : l'entrée près du départ, la sortie près de l'arrivée ; sans
  trajectoire, aux coins de l'item.
- **Ordre :** T, puis E, puis C.

À confirmer à la relecture, lecture de C-2 : l'icône est un bouton posé sur l'image
sélectionnée ; un clic entre dans le mode cadrage ; dans ce mode elle devient la poignée de
déplacement (son glisser règle la position de l'image) et son aspect montre le mode. Le cadre
de sélection est masqué pendant le mode.

## Constats vérifiés

- Les transitions d'item existent : `transitionIn` du KF d'intro et `transitionOut` du KF
  d'outro (`boundKeyframesOf`), nommées (`cut`, `fade`, `swipe-*`, `zoom`) avec durée ; lues
  par `scene-bounds.ts`. Les commandes `setKeyframeTransitionIn/Out` existent ; **aucune
  interface ne les appelle** (seuls les défauts de capsule se règlent).
- L'adoucissement est `transitionIn` interpolée du KF cible. Le Builder écrit désormais un
  Bézier `cubicBezier(...)`, la graphie qu'ACE lit (corrigé le 1er déc.) ; ce chantier
  n'en utilise pas.
- ACE sait lire un tracé par abscisse curviligne (`prepareSvgPath`, `arc-length`).
- La timeline dessine déjà la durée de chaque transition en bande (ambre pour une transition
  nommée, bleu pour une interpolée) à partir de `durationMs`, mais ces bandes ne se
  manipulent pas (`track-row.ts`). Un adoucissement (E) écrit une transition interpolée de
  la durée du segment : sa bande bleue couvrira le segment, à vérifier dans Safari.
- Le motif « outil dédié au cadre » existe (`block-move-control.ts`, bascule `editGesture`).
- Sur un segment courbe, le x et le y du snapshot sont la droite interpolée : la position
  réelle vient de `move` ; la poignée de courbe est au-dessus du cadre (`overlay-layers.ts`).

## T — Transitions d'entrée et de sortie — **fait (tests), Safari à faire**

1. Deux boutons-icône dans l'overlay de trajectoire (`motion-editor/overlay.ts`), à l'ancre
   du premier et du dernier KF de pose, au-dessus du cadre ; sans trajectoire, aux coins du
   cadre de l'item. Placement (utilisateur, 2 déc.) : sur la ligne de l'ancre, l'entrée à sa gauche et la sortie à sa
   droite, chacune centrée sur l'ancre, à égale distance ; de part et d'autre du point d'un item qui ne bouge pas.
   Chacun ouvre un `<select>` : « Par défaut (capsule) » et les
   `TransitionKey`.
2. Écriture par `EditorActionsFacade` : `setKeyframeTransitionIn/Out` sur la borne ; durée de
   la définition par défaut (`cut` : 0) ; « par défaut » retire la transition.
3. **Risque à lever :** item sans KF de pose réel (bornes virtuelles) : la borne doit être
   matérialisée (KF lié, B-4) avant d'y écrire une transition.

Réalisé : `item-transitions/` (`transition-controls.ts`, `transition-controls-state.ts`),
branché dans `overlay.ts` et `decor-editor-bridge.ts` ; `EditorActionsFacade.setItemTransition` ;
`config/item-transitions.ts`. Un item sans KF d'intro ou d'outro n'a pas le contrôle
correspondant (aucune matérialisation de borne). Correctif (retour d'essai) : le `scale` d'une
transition (zoom) était perdu sur un item à trajectoire courbe, dont la transformation est
répartie entre cadre et ancre (`projectItemStyle` le replie désormais dans le `transform` de
l'ancre, `item-component.ts` ne le passe plus à part). Preuves : `tests/item-transitions/`,
`tests/app/editor-actions-transition.spec.ts`, `tests/item-presentation/named-transition-render.spec.ts`.

**Piste en réflexion (utilisateur, 2 déc., rien de décidé).** La scène est trop chargée d'icônes : les contrôles de
transition d'entrée et de sortie auraient peut-être leur place dans la timeline (les bornes intro et outro de la
bande de l'item) plutôt que sur l'item, et les actions de mouvement (tangente, adoucissement, retrait de la
trajectoire) pourraient se regrouper dans un menu unique plutôt que se disperser. À reprendre quand
l'utilisateur aura tranché. Le retrait de la trajectoire est décidé ailleurs : [plan des
transformations](./2026-12-02-transformations-plan.md) (X-4), dans le Décor, sans icône ni menu.

Acceptation : icônes présentes avec et sans trajectoire, et au-dessus du cadre ; la
transition choisie change les actions d'entrée du Builder ; un Undo ; rechargement ; Safari.

## E — Adoucissement par curseurs — **fait (tests), Safari à faire**

1. **Prérequis :** aucun pour ce chantier. L'écriture `cubicBezier(...)` corrigée n'y sert pas
   (`motion-easing-spec.md` à reprendre après validation). `Easing` est la chaîne ACE (E-4),
   donc `in(n)` et `out(n)` passent sans autre définition.
2. Modèle : **le curseur fournit un nombre n (1 à 4) ; ce nombre devient la chaîne**, injectée
   telle quelle à CodPlay, sans autre calcul : `in(n)` si le curseur est avant le point
   d'inflexion, `out(n)` s'il est après. La chaîne est écrite dans `transitionIn` interpolée
   du KF cible (durée et direction conservées). Le segment n'a qu'une courbe. La position du
   curseur se relit de la chaîne (`in(n)` : première moitié ; `out(n)` : seconde). `in(1)` et
   `out(1)` sont linéaires.
3. Un curseur sur le segment actif, aimanté à huit positions, quatre par moitié (n = 4, 3, 2,
   1 de l'extrémité vers le centre, du côté du départ ; n = 1, 2, 3, 4 du centre vers
   l'arrivée), avec une **zone libre autour du point d'inflexion** où il ne s'arrête jamais
   (la poignée de courbe y reste libre). La distance se mesure par abscisse curviligne ; la
   position la plus proche est retenue ; écriture au relâchement (un Undo), sans
   reconstruction pendant le geste. Rendu **purement graphique** : repères discrets sur la
   courbe, la portion entre l'extrémité et le curseur accentuée ; aucun texte. Le curseur est
   au-dessus du cadre (`overlay-layers.ts`) et ne masque pas le fantôme de l'extrémité.
   **Sans réglage**, la courbe par défaut (E-5, `out(2)`) reste **telle quelle et n'est jamais
   écrite** ; dès que le curseur est touché, la valeur demandée (`in(n)` ou `out(n)`) est envoyée.
   Le curseur s'affiche en creux sur la position de la courbe par défaut et ne devient plein
   qu'une fois déplacé.
4. Limite : l'ajout de KF coupe toujours le segment avec l'adoucissement par défaut (une règle
   puissance ne se coupe pas en deux règles nommées).

Réalisé : `config/easing-cursor.ts` (huit positions, défaut), `motion-editor/easing-cursor/`
(`easing-cursor.ts` pur : chaîne ↔ position, seuil, projection du pointeur ; `easing-cursor-view.ts` :
curseur, repères, portion accentuée, glisser aimanté, écriture au relâchement), branché dans
`overlay.ts` (`onEasingChange`) et `decor-editor-bridge.ts` → `EditorActionsFacade.setSegmentEasing` ;
`Easing` accepte `in(n)` / `out(n)`. Preuves : `tests/easing-cursor/` (dont chaînes sur CodPlay
réel et pont), `tests/motion-control-layer.spec.ts`.

Acceptation : les chaînes `in(n)` et `out(n)` compilent sur CodPlay réel, sans calcul
intermédiaire ; au Seek, n = 1 est linéaire et n = 4 est plus lent au départ (entrée) ou à
l'arrivée (sortie) ; curseur au-dessus du cadre, jamais sur le point d'inflexion ; seuils
testés ; un Undo ; Safari.

## C — Cadrage par KF — **fait (tests), Safari à faire**

1. **Preuve — faite (jsdom, instance réelle), reste l'héritage dans Safari :** `object-position`
   est animable (MDN) et le canal de style du Builder l'interpole : `30% 70%` → `50% 20%` donne
   `40% 45%` à mi-parcours. Seule une paire de **pourcentages** s'interpole : les mots-clés
   (`left top`) ne sont pas interpolables, donc on enregistre toujours des pourcentages.
2. Modèle : **aucun nouveau groupe.** La position est la propriété de style ouverte
   `Decor.style['object-position']`, `"x% y%"` (défaut 50 % 50 %), propre à chaque KF et animée
   par le chemin de style existant, valeur par défaut mesurée comme les autres. Pas de
   migration SQLite. `Content.mediaFit` reste par item. L'échelle n'est pas modélisée (C-3).
3. Rendu (Builder) : l'image reçoit `object-position: inherit` dans son style de partie, et
   prend ainsi la valeur animée du nœud racine ; le conteneur ne change pas.
4. Interface : une icône sur l'image sélectionnée, dans l'overlay de la scène, au-dessus du
   cadre (`overlay-layers.ts`, sur le modèle du bouton d'orientation de la trajectoire) ;
   en mode cadrage, un contrôle dédié sur le modèle de `block-move-control` remplace le
   cadre : glisser l'icône règle la position. Le geste écrit l'`object-position` du KF courant, ou crée
   un KF de décor à la tête de lecture, sans toucher la pose. Conversion du déplacement
   en % : à partir des dimensions naturelles de l'image rendue (propriété intrinsèque, pas
   de mesure de boîte).
5. Vidéo et zoom : hors de ce plan, à analyser ensuite.

Réalisé : Builder (`IMAGE_FRAMING_STYLE`, `object-position: inherit` sur l'image) ;
`image-framing/` (`framing-position.ts` pur : lecture/écriture « x% y% », position après glisser
selon couvrir/contenir ; `framing-drag.ts` : distance de la scène ramenée à l'espace local de l'item
par l'inverse de la transformation du cadre (rotation, échelle), position lue une fois au début ;
`framing-control.ts` : icône, glisser) ; état `imageFraming` du contrôleur (fin à tout changement de
sélection) et `EditorActionsFacade.toggleImageFraming` ; branchement dans `decor-editor-bridge.ts`
par le circuit du Décor de la palette (`applyPathPatch` pendant le geste, `notifyInteractionEnd`
au relâchement, `abortPhase` à l'annulation). L'icône est dans le **coin haut droit** du cadre
(le centre est l'ancre de la trajectoire et des icônes de transition), ramenée dans la scène
quand l'image la dépasse ; le cadre de sélection et le
contrôle de déplacement de bloc sont masqués pendant le mode. Preuves : `tests/image-framing/`,
`tests/item-presentation/media-framing.spec.ts` (interpolation sur CodPlay réel, rien d'autre ne change).

Acceptation : position aux KF et interpolée, y compris l'héritage de l'image dans Safari ; taille, bordure, rotation et échelle de
l'item **identiques** avec et sans cadrage ; un Undo ; rechargement ; Safari.

## Ensuite

Tests d'abord pour chaque chantier, avec leurs propres fixtures ; specs mises à jour après
validation dans Safari et revue manuelle.
