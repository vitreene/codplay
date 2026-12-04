# Plan — composition des transformations en couches

Statut : **Réalisé** — actions 1 à 10 faites, clients natifs et Elcé vérifiés ; la suite Editor relève de son propre plan. Remplace le plan de composition additive par canal. Discussion d'origine :
[note du 3 déc.](./notes/2026-12-03-move-local-layer-composition-note.md).

## Besoin

Un perso se déplace (trajectoire `move`, droite ou courbe, orientée ou non sur la tangente) et porte en même
temps ses propres animations de transformation : un pulse (`scale`, `rotate`) permanent, un saut déclenché par
une action utilisateur, etc. Chaque animation garde son sens propre : la trajectoire n'est pas modifiée par le
pulse ni par le saut ; le pulse et le saut suivent l'item sur sa trajectoire. Le résultat se calcule par
accumulation, en JS ; le DOM ne reçoit qu'un résultat, sans `calc` ni variable CSS.

## Principe de mesure

Tout item du DOM est projeté par CodPlay à partir de données qu'il maîtrise : ses canaux de position et de
transformation sont connus à tout instant sans lecture du DOM. La lecture du DOM ne sert qu'à mesurer ce
qu'aucun calcul ne donne seul : le résultat de la mise en page (emplacement dans le flux, tailles `auto`, effets
superposés des propriétés de mise en page). Une trajectoire s'appuie sur ce qui se calcule hors du DOM ; la
mesure n'y entre que pour l'emplacement de mise en page.

## Termes

- **Couche de transformation** (_couche_) : une transformation affine 2D d'un perso, fonction pure du temps,
  produite par une action `composition: 'add'`. Ses axes sont ceux du parent, ou ceux de la tangente avec
  `orientToPath`. Le terme est distinct de la couche de contributions inline de `motion-style-layer.ts`.
- **Porteur** : la transformation de base produite par `move` (centre visuel sur le chemin, taille interpolée, matrice
  interpolée, cap de la tangente et `rotateOffset`), telle que la calcule `interpolateMotionPose`
  (`src/runtime/motion/motion-pose.ts`).

## Constats dans le code

| # | Constat | Fichier |
|---|---|---|
| E1 | Les actions actives s'appliquent dans l'ordre ; pour chaque propriété de style, la dernière valeur remplace les précédentes. Aucune composition entre actions. | `src/runtime/player/pipeline/resolve.ts` (`resolvePerso`, `applyActionPayload`) |
| E2 | Pendant un segment `move` local, le présentateur écrit `translate/rotate/scale: none` et `transform: matrix(…)` en `!important` : la transformation auteur, pulse compris, est masquée jusqu'à la fin du segment. | `runner-html/motion-style-layer.ts` (`applyLocalTransform`), `motion-presentation-host/local-presenter.ts` |
| E3 | La capture compose deux lectures : l'emplacement de mise en page (`offsetLeft`/`offsetTop`, `clientLeft`/`clientTop`, indépendants des transformations) et la transformation propre du nœud, lue dans le style calculé (`transform`, `rotate`, `scale`). Cette seconde lecture porte des données que l'état résolu connaît déjà, et fait entrer la transformation auteur de l'instant de capture dans les poses FIRST/LAST. | `motion/html-pose.ts` (`captureLayoutOffset`, `captureOwnTransform`, `captureNodeOwnMatrix`), `motion-presentation-host/local-presenter.ts` (`prepareNaturalCapture`) |
| E4 | La projection HTML sérialise les canaux scalaires dans l'ordre canonique ACE, puis ajoute la chaîne `style.transform` auteur, opaque ; le pivot est le `transform-origin` CSS de l'auteur. | `services/style/html-transform-service.ts`, `ace/adapters/transform-adapter.ts` (`getTransformOrder`) |
| E5 | Le `move` géométrique écrit `x`, `y`, `width`, `height` et `rotate` dans l'état du perso, en remplacement : un pulse sur `rotate` entre en concurrence avec lui. Il lit le pivot en pourcentages ou mots-clés. | `src/runtime/player/pipeline/geometric-move.ts` (`resolveGeometricMove`, `readPivot`) |
| E6 | ACE fournit déjà `multiplyMatrix`, `invertMatrix`, `resolvePathFrame` ; `motion-pose.ts` compose, décompose et interpole des poses affines autour du centre visuel. | `ace`, `src/runtime/motion/motion-pose.ts` |

## Modèle

Repère du parent, longueurs logiques. Formules et cas chiffrés :
[calcul de la composition](./transform-layer-composition-calculation.md).

```
M(t) = T(D(t)) · T(q(t)) · G(t) · T(−q(t)) · P(t)

P(t) = T(c(t)) · L_C(t) · T(−p_c)        porteur (move) ; sans move, projection des canaux de l'état
q(t) = P(t) · p_o                          pivot (transform-origin) dans le repère du parent
G(t) = Π_k R(α_k) · L_k(t) · R(−α_k)       parties linéaires des couches, axes tournés de α_k
D(t) = Σ_k R(α_k) · d_k(t)                 translations des couches
α_k  = 0 (axes du parent) ou φ(t) (tangente, orientToPath)
```

- **Trajectoire intacte** : `M · p_o = q(t) + D(t)` ; le pivot suit la trajectoire, décalé seulement par les
  translations des couches.
- **Ordre** : translations, rotations et échelles uniformes commutent ; sinon, ordre des actions actives, qui
  est l'ordre de Seek.
- **Durée de vie** : une couche qui revient à l'identité disparaît ; une couche qui tient sa valeur finale reste.
- **Projection** : `matrix(a, b, c, d, e, f)` relative à l'origine de mise en page et au pivot, `width`,
  `height`, écrits une fois par le composant ; `transform-origin` = pivot auteur, sinon valeur initiale CSS
  (`50% 50%`).
- **Seek = Play** : chaque couche est une fonction pure de `t` (ou de `t − t_événement`, l'événement étant
  matérialisé sur la piste).

## Conditions

1. **Capture limitée à la mise en page** : les poses FIRST/LAST du porteur ne retiennent du DOM que
   l'emplacement de mise en page, les tailles non déclarées et la transformation apportée par la classe que
   mesure `move` (condition 5) ; la transformation déclarée de l'item et celle de ses ancêtres CodPlay viennent
   de l'état résolu (E3).
2. **Continuité** : hors segment `move`, `M(t)` est égal à la projection actuelle des canaux auteur (E4) ; le
   pivot `p` est le `transform-origin` auteur converti en longueurs logiques.
3. **Calcul entièrement en JS** : une chaîne `style.transform` opaque ne peut pas entrer dans la composition.
4. **Forme auteur existante inchangée** pour une scène sans couche déclarée.
5. **Transformations déclarées dans le perso** : les propriétés de transformation d'un item passent par les
   propriétés déclarées du perso (canaux de style). Exception admise, non encouragée : la classe dont `move`
   mesure l'effet (appliquée avec lui) peut porter une transformation ; elle fait partie de la pose mesurée,
   donc du porteur. Toute autre règle CSS qui pose `transform`, `rotate`, `scale`, `translate` ou
   `transform-origin` sur un item est hors contrat : l'auteur évite ce conflit. Le pivot suit le même régime que
   les propriétés de transformation. Limite de la cascade CSS, non traitée : la propriété `transform`
   de la classe est remplacée par le `transform` inline dès que le perso a un canal de transformation ; seules
   `translate`, `rotate` et `scale` de la classe se combinent. La découverte de ces propriétés à la compilation relève d'un
   chantier distinct
   ([backlog](./evolutions/evolution-backlog.md#propriétés-css-découvertes-à-la-compilation)).

## Décisions

- **Q1. Déclaration d'une couche** : au niveau de l'action. Une action marquée
  `composition: 'add'` forme une couche avec ses canaux de transformation (`x`, `y`, `rotate`, `scale`), composés
  entre eux dans l'ordre canonique ACE. Une action sans ce champ garde le comportement actuel : elle écrit dans
  les canaux de l'état, qui forment la couche de base de l'item. Une couche ne modifie pas l'état et n'est pas
  remise à zéro par une action `replace` ultérieure. Sa durée de vie est celle de l'action active ; son rang
  d'ordre est celui de l'action dans les actions actives du perso (ordre de Seek). Les autres propriétés d'une
  action `add` (couleur, contenu, classes) gardent leur sens actuel.
- **Q2. Orientation d'une couche** : par défaut, une couche agit sur les axes du parent (sens actuel de `x` et
  `y`). Avec `orientToPath: true` (champ déjà employé par `move.transition` et les trajectoires de `x`/`y`), ses
  axes suivent la tangente de la trajectoire en cours de l'item, que cette trajectoire oriente l'item ou non :
  chaque déclaration porte sa propre orientation. Un `move` sans `orientToPath` ne calcule que la position ; la
  rotation de l'item vient d'une autre action, comme aujourd'hui. Sans trajectoire à l'instant `t`, la couche
  agit sur les axes du parent. L'orientation ne change le résultat que pour les translations et l'échelle non
  uniforme.
- **Q3. Lieu de la composition** : décision interne à l'implémentation. Retenu : le composant reçoit le porteur
  dans la même passe que son état, compose les couches et écrit une seule fois.
- **Q4. `move` géométrique** (E5) : se comporte comme `move`. Il fournit le porteur (centre, taille par défaut,
  orientation) et n'écrit plus dans les canaux de l'état ; les couches et la règle de taille (Q7) s'y appliquent.
- **Q5. Chaîne `style.transform` opaque** sur un perso qui a des couches : responsabilité de l'auteur ; elle
  n'entre pas dans la composition. Un avertissement en cas de conflit est possible, priorité basse. Un outil
  auteur comme Editor ne propose jamais cette chaîne.
- **Q6. Pivot** : `transform-origin` en pourcentages ou en longueurs sans unité, traitées par CodPlay comme
  longueurs logiques.
- **Q7. Taille** : `move` construit l'interpolation par défaut de l'item entre ses bornes, taille comprise
  (`w_move(t)`) ; c'est son but. `move` ne demande pas de valeurs de taille ; une autre action, simultanée au
  segment, peut en introduire (`width`/`height`, valeur ou tween) : ces valeurs sont intentionnelles et
  priment. La taille présentée est alors celle de l'action à l'instant `t`, et l'item reste centré sur `c(t)`
  (`p` = centre de la boîte à cette taille). Sans telle action, la taille reste `w_move(t)`, y compris quand le
  changement vient de la mise en page (classe, zone). En fin de segment, la borne capturée porte déjà la taille
  finale : pas de saut. La taille est celle que déclare l'auteur, dans le `box-sizing` qu'il choisit ; CodPlay
  n'en suppose aucun. Effet sur Editor : [évaluation](../../editor/plan/notes/2026-12-03-item-nesting-vs-transform-layers-note.md).
- **Q8. Classe appliquée avec `move`** : la transformation qu'elle porte est lue par la mesure DOM et son effet
  est intégré au calcul de `move`, comme l'emplacement de mise en page. La séparation d'avec les canaux de
  l'état, connus de CodPlay, est un détail d'implémentation.
- **P1. Rotation et échelle d'une action simultanée** : `rotate` et `scale` déclarés par une action ordinaire
  active pendant le segment, autre que celle du `move`, suivent la règle de la taille (Q7) : leur valeur prime à
  chaque instant ; `move` n'interpole que ce qui lui est propre (cap de la tangente, classe mesurée).
- **P2. Canaux composés** : toutes les propriétés de transformation 2D de l'état (`x`, `y`, `rotate`,
  `scale`, `scaleX`, `scaleY`, `skew`, `skewX`, `skewY`) entrent dans la composition, dans l'ordre canonique ACE.
  Un porteur géométrique ne porte ni échelle ni inclinaison : celles de l'état s'y appliquent ; un porteur
  capturé les porte par ses bornes. Les canaux 3D (`perspective`, `translateZ`, `rotateX`, `rotateY`,
  `scaleZ`) restent hors de la composition, qui est 2D : quand l'écrivain compose une matrice (couches ou
  porteur), ils ne sont pas écrits et le runtime émet un avertissement. Leur composition relève d'une évolution
  ([backlog](./evolutions/evolution-backlog.md#composition-des-transformations-3d)).

## Cas non tranchés

Tranchés sur un cas concret, quand il se présente. D'ici là, le comportement actuel est conservé et le runtime
émet un avertissement qui identifie le cas.

- `x`/`y` déclarés par une action ordinaire active pendant un segment `move`, autre que celle du `move`.
- Canal imposé de valeur non neutre à une borne FIRST qui ne le signale pas, alors que la borne LAST le signale :
  FIRST d'un `move` structurel (résolue avant l'instant de départ), FIRST vivante, ou action simultanée qui
  démarre après le départ du segment. La borne garde la valeur de l'état, et le canal imposé s'y ajoute pendant
  le segment : saut au démarrage de l'action.
- Matrice écrite singulière (échelle nulle) à une borne : l'apport de classe `K` n'est pas défini ; la borne
  garde la transformation mesurée, couches et canaux imposés compris.
- Canal d'état non composable (unité autre que longueur logique, degré ou facteur) sur un perso à canaux imposés
  sans couche : la borne garde la transformation mesurée, canaux imposés compris.
- Transformation d'état hors des canaux composés (chaîne `transform`, canaux 3D) sur un perso à canaux imposés
  sans couche : écrite par la sérialisation actuelle, elle entre dans `K` comme un apport de classe.

## Étapes de l'étude

1. Formaliser le calcul — [fait](./transform-layer-composition-calculation.md).
2. Étudier la capture limitée à la mise en page — [fait](./transform-layer-composition-capture.md).
3. Rédiger le plan d'implémentation — fait (section suivante), à valider avant tout code.

## Plan d'implémentation

### Cadre

- Chaque action : tests qui échouent avant elle ; suite CodPlay complète, `tsc`, `build:player`.
- Références de rendu : `flip-list` et `flip-nested`, comparées aux références de l'action 0 du
  [plan `move`](./move-drift-correction-plan.md) (`localStorage` de la page des démos), page rechargée, même taille
  de fenêtre. Une scène sans `move` actif ni couche garde sa projection actuelle, sans changement.
- Calcul : [composition](./transform-layer-composition-calculation.md) ; capture :
  [étude](./transform-layer-composition-capture.md).

### Actions

1. **ACE — composition pure.** Fonctions sans état : composition `M(t)` (porteur, couches, pivot, taille) et
   matrice écrite `X(t)` (origine de mise en page, pivot). Tests : cas A à G du calcul, valeurs attendues au
   millième.
2. **Compilation.** Champs d'action `composition` (`'add'`, refus de toute autre valeur) et `orientToPath`
   (booléen, seulement avec `composition: 'add'`) ; erreurs portant le chemin auteur. Une scène sans ces champs
   produit le même artefact compilé.
3. **Résolution** (`src/runtime/player/pipeline/resolve.ts`).
   - Une action `add` ne modifie pas l'état : ses canaux de transformation forment une couche, ajoutée au perso
     résolu dans l'ordre des actions actives.
   - Canaux imposés (Q7, P1) : `width`, `height`, `rotate`, `scale` déclarés par une action ordinaire active
     pendant un segment `move` du perso, autre que celle du `move`, sont signalés avec leur valeur.
   - `move` géométrique (Q4) : `resolveGeometricMove` fournit le porteur au lieu d'un patch de style.
   - Tests : couche non remise à zéro par une action `replace` ; ordre des couches ; Seek = Play ; reprise au
     milieu d'une couche ; canaux imposés détectés et non détectés hors segment.
4. **Données de couches dans la scène résolue.** Le perso résolu porte ses couches, ses canaux imposés et, pour
   un `move` géométrique, son porteur. L'entrée de mise à jour du composant (`ComponentUpdateInput`,
   `src/runtime/components/component-types.ts`) les reçoit avec l'état. Tests : mêmes données en Play et en Seek
   au même `t`.
5. **Écrivain unique de l'élément** (`src/services/style/html-transform-service.ts`). Le service de
   transformation du nœud compose porteur, couches et canaux imposés, et écrit `transform: matrix(X)`, `width`,
   `height` (longueurs logiques converties au point de projection), `transform-origin` = pivot auteur ou rien ;
   ni `translate`, ni `rotate`, ni `scale`. Le porteur d'un `move` capturé n'est connu qu'après la mise à jour
   des composants, la capture des bornes ayant besoin de ces mises à jour : le présentateur motion le remet au
   service du nœud, qui diffère l'écriture d'un nœud en segment jusqu'à cette remise, pour une écriture par
   frame. Sans porteur ni couche : sérialisation actuelle. Tests : cas E (matrice identique aux canaux),
   absence de formule CSS, une écriture par frame.
6. **Présentateurs motion** (`motion-presentation-host/local-presenter.ts`, `overlay-presenter.ts`,
   `motion-style-layer.ts`).
   - Représentation locale : plus d'écriture inline (L1 à L3 du plan `move`) ni de cycle retrait / réécriture
     avant capture ; la pose calculée est remise au service du nœud (action 5).
   - Représentation reparent : l'animation est déléguée au clone ciblé dans la couche overlay ; son écrivain
     reste le présentateur overlay, qui compose les couches et canaux imposés du perso (et de ses descendants
     présentés dans le clone) avec la même fonction ACE que le service du nœud. La refonte de l'overlay
     (clone, masquage de la source, L6) et le verrou de seek (L5) restent l'action 3 du plan `move` ; la
     réservation de taille (L4) est inchangée.
   - Tests : aucune écriture inline motion sur un item local ; pulse et saut présents sur un clone reparenté et
     ses descendants ; `flip-list`, `flip-nested` identiques aux références.
7. **Capture** (`motion/html-pose.ts`, `runner-html/layout-snapshot.ts`). La transformation propre d'un perso
   vient de la matrice écrite, recalculée sur la scène de la borne ; l'apport de classe `K` est mesuré ; la pose
   de borne est `emplacement mesuré · K · base de l'état` (sans couches ni canaux imposés). Parts internes des
   composants : mesure inchangée. Tests : pulse actif à l'instant de capture absent de la borne ; classe
   `scale` appliquée avec `move` présente dans la borne d'arrivée.
8. **Avertissements.** Cas non tranchés de la section précédente ; chaîne `style.transform` sur un perso qui a
   des couches (Q5).
9. **Démo de validation** : une démo dédiée, `transform-layers`, distincte des démos de présentation, montre un
   item reparenté (overlay) et un item local en trajectoire courbe avec pulse (`add`), et un saut déclenché par un
   clic (`add`, puis `add` + `orientToPath`), par le vrai runtime ; Play, Seek, resize, reprise au milieu d'un
   saut. Revue de l'utilisateur au navigateur.
10. **Specs** après validation : [ACE](../specs/ace-calculation-v2-spec.md),
    [actions temporelles](../specs/action-sequence-tween-v2-spec.md),
    [transformations](../specs/transform-properties-v2-spec.md), [move](../specs/move-v2-spec.md),
    [frontières motion](../specs/motion-frame-v2-spec.md),
    [matérialisation des composants](../specs/component-materialization-v2-spec.md),
    [façade](../specs/facade-v2-spec.md) (entrée de composant).

### Clients

- Composants natifs (`tag`, `img`, `media`, …) et Elcé : la projection passe par le service de style ; aucun
  changement de leur code attendu, à vérifier dans Elcé (aperçu, plein écran).
- Editor : son composant d'item écrit sa géométrie dans une règle `<style>` privée. Son cadre est la racine du
  perso : après l'action 6, le présentateur local remet le porteur du `move` à l'écrivain de la géométrie de la
  racine, qui l'écrit sur ce cadre, autour du pivot déclaré sur lui. La règle privée reste hors du contrat des
  transformations déclarées dans le perso. La simplification de l'item Editor
  ([évaluation](../../editor/plan/notes/2026-12-03-item-nesting-vs-transform-layers-note.md)) relève d'un plan
  Editor, mené ensuite sur la branche d'Editor ; ses tests et son application sont hors de l'acceptation de ce
  plan.
