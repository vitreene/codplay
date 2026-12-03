# Plan — optimisation interne du rendu de `move`

Statut : **En cours** — D2, D5, D6 faits et validés (2 déc.), décrits dans la [spec motion](../specs/motion-frame-v2-spec.md#présentation-dune-frame) ; action 2 remplacée par le plan de composition des transformations en couches. Branche `codplay`.

**Direction (utilisateur, 2 déc.)** : `move` capte les mesures de placement et de dimensions, mais doit
**fusionner** ses mesures avec les autres entrées d'un même item sur la même frame (**mode additif**), au lieu
d'écrire seul la taille et le transform de l'élément. C'est la forme attendue de l'action 2.

**Décision (utilisateur, 2 déc.)** : `flip-list` fonctionne avec des tags réduits au minimum, sans imbrication ;
l'empilement des items Editor relève donc d'Editor, et l'optimisation se cherche dans Editor. Ici : D2 et D5
faits ; D6 (lecture DOM à chaque frame de l'overlay) fait ; l'action 2 (un seul écrivain) est
suspendue.

## Cadre

- **Interface d'appel inchangée** (forme auteur de `move`, compilation, API publique) ; **100 % compatible**
  avec l'existant.
- Références de validation : démos **`flip-list`** (`flip-stress`) et **`flip-nested`** (« flip imbriqué ») (`packages/demos/src/v2/demos/`).
- Objectif : optimiser le rendu en confiant le calcul à ACE, en supprimant les lectures DOM inutiles et les
  doublons. Le DOM ne reçoit que des résultats, écrits par un seul écrivain, sans `calc` ni variables CSS.
- **Premier objectif : le rendu** (présentation de la frame et ses couches) et les doublons relevés.
- **Hors périmètre, pour la revue complète du composant motion à venir** : la capture (C1, C2 ci-dessous) et
  le graphe motion prédictif (`buildMotionGraphPreparation`, `resolvePresentationFrame`). Seul un appel
  redondant à la reconstruction du graphe est traité ici (D2).

## Circuit actuel

```
capture : présente des scènes historiques dans le DOM → captureHtmlPose (lectures) → LayoutSnapshot (px)
graphe  : boundaries → buildMotionGraphPreparation → resolvePresentationFrame(t)
rendu   : HtmlMotionPresentationHost.commit → LocalMotionPresenter / OverlayMotionPresenter → HtmlMotionStyleLayer
          en parallèle : component.update(état auteur à t) → services style → le même élément
```

## Constats

### Capture : lectures DOM (hors périmètre, relevé pour la revue du composant)

| # | Constat | Fichier |
|---|---|---|
| C1 | Pour chaque groupe de bornes, le runner **écrit dans le DOM** les scènes avant, après-départ, intermédiaires, source manquante et après, mesure chacune, puis restaure la scène courante. | `motion-capture/capture-boundaries.ts` (`presentSceneForGeometryCapture`) |
| C2 | `captureHtmlPose` lit, pour chaque nœud et son parent : `transform`, `rotate`, `scale`, `width`, `height`, paddings et bordures calculés, `offset*`/`client*`, et `getBoundingClientRect` de la racine. Transform, rotation, échelle et tailles déclarées sont déjà dans l'état résolu par ACE ; seuls l'emplacement de mise en page et les tailles non déclarées (`auto`, conteneur) exigent une mesure. | `motion/html-pose.ts`, `runner-html/layout-snapshot.ts` |

### Rendu : couches

| # | Couche | Fichier |
|---|---|---|
| L1 | Contributions inline `!important`, avec instantané « auteur / transitoire » et restauration propriété par propriété ; une écriture du composant après la pose n'est pas reprise. | `runner-html/motion-style-layer.ts` |
| L2 | Taille locale `width`/`height` en px pendant le segment. | `applyLocalSize`, `LocalMotionPresenter.prepare` |
| L3 | `transition: none`, `transform-origin: 0 0`, `translate/rotate/scale: none`, `transform: matrix(…)` : la matrice capturée **remplace** le transform auteur ; un tween auteur concurrent est masqué jusqu'à la fin du segment. | `applyLocalTransform`, `LocalMotionPresenter.apply` |
| L4 | Réservation `min-width`/`min-height` (`resize: preserve`). | `applyPreservedSize` |
| L5 | Feuille globale `[data-codplay-motion-seek] * { transition/animation: none !important }`, attribut basculé à chaque seek. | `installSeekStyles`, `prepareSeek/completeSeek` |
| L6 | Reparent : clone dans une couche overlay, source masquée en inline. | `motion-presentation-host/overlay-presenter.ts` |
| L7 | Avant une capture, toutes les contributions motion sont retirées, puis réécrites après (cycle écriture / retrait / réécriture). | `prepareNaturalCapture` |

### Doublons

| # | Constat | Fichier |
|---|---|---|
| D1 | Deux écrivains sur la racine du perso : le composant (état auteur) et la couche motion (pose). | L1 à L4 |
| D2 | Chaque seek recommite les bornes et **reconstruit le graphe** (`commit` → `rebuild`), même inchangées. | `player-runner/motion-controller.ts` (`prepareSeek`), `motion-system.ts` |
| D3 | Chaque snapshot sérialise toutes ses poses (`JSON.stringify`) pour calculer sa révision. | `layout-snapshot.ts` |
| D4 | Le cycle L7 et le verrou L5 sont rejoués à chaque capture et à chaque seek. | voir L5, L7 |
| D5 | À **chaque frame**, `applyInlineContribution` retire la valeur transitoire (restauration de l'auteur) puis la réécrit, pour les six propriétés de `applyLocalTransform`, alors que seule la matrice change. | `motion-style-layer.ts` (`applyInlineContribution`, `applyLocalTransform`) |
| D6 | À **chaque frame**, `alignOverlayLayer` mesure la racine et la couche overlay (`captureHtmlPose` → `getBoundingClientRect`, `getComputedStyle`) : lecture DOM dans la boucle de rendu, après les écritures de la frame. | `overlay-presenter.ts` (`alignOverlayLayer`) |

## Cible

- **Rendu** : `move` calcule, pour chaque perso et chaque `t`, l'écart entre la pose présentée et la pose
  naturelle (déplacement, rotation, échelle, taille), nul en fin de segment, converti en unités logiques par
  l'échelle du runner. Le composant le reçoit dans la même passe que son état auteur et écrit une seule fois ;
  les canaux auteur restent vivants. L1 à L4 disparaissent pour la représentation locale.
- **Doublons** : graphe reconstruit seulement quand bornes ou barrières changent ; révision sans
  sérialisation complète ; plus de cycle retrait / réécriture (L7).

## Actions

0. **Référence et mesure** (aucun changement de comportement). Sur `flip-list` et `flip-nested` : frames
   présentées (poses, tailles) à des instants fixes en Play et Seek, resize et reparent compris. Compteurs par
   frame de Play et par Seek : écritures de style motion, lectures DOM au `present`, reconstructions du graphe,
   durée.
   - Protocole : toujours sur une **page rechargée**, à **taille de fenêtre égale** (enregistrée avec la
     référence) ; éléments en `display: none` classés à part (leur pose mesurée n'a pas de sens) ; une référence prise après un autre historique de la page
     a différé d'un chargement frais (fantôme overlay à t = 2000 ms dans `flip-list`), cause non établie.
   - **Fait (2 déc., Safari TP).** Référence : pose affine (`captureHtmlPose`) de chaque élément de la démo,
     tous les 250 ms sur 0–10 s (`flip-list`, 18 éléments, 76 en mouvement) et tous les 80 ms sur 0–3 s
     (`flip-nested`, 19 éléments, 8 en mouvement), au 1/100 px. Code d'origine (git), deux chargements identiques (écart 0). Conservée
     dans le `localStorage` de la page des démos (`move-ref-flip-list`, `move-ref-flip-nested`).
   - Compteurs (avant D5, D6) :

     | Démo | Par seek | Par frame de Play |
     |---|---|---|
     | `flip-list` | 50 écritures `!important`, 33 retraits, 4,5 `getBoundingClientRect`, 29,5 `getComputedStyle` | 34 écritures `!important`, 34 retraits, 2 `getBoundingClientRect`, 4,4 `getComputedStyle` |
     | `flip-nested` | 10 écritures, 11 retraits, 1,1 `getBoundingClientRect`, 2,5 `getComputedStyle` | 8 écritures, 8 retraits, 1,2 `getBoundingClientRect`, 2,5 `getComputedStyle` |
1. **Doublons sans effet de rendu** : D2 (garde d'identité sur bornes et barrières) ; D3 (révision dérivée
   des données sources de la capture). Référence identique, compteurs en baisse.
   - D2 **fait** : `HtmlMotionSystem.commit` garde le graphe quand bornes et barrières sont les mêmes
     (`motion-system.ts`) ; test `motion-system.spec.ts` (échoue sans la garde) ; suite verte. Gain à mesurer à
     l'action 0.
   - D3 : en attente de la mesure de l'action 0 (coût au moment de la capture seulement).
   - D5 **fait** : `applyInlineContribution` (`motion-style-layer.ts`) n'écrit plus une valeur inchangée et ne
     retire plus la valeur transitoire avant de la remplacer ; l'écriture auteur intervenue entre deux frames
     reste adoptée. Test `motion-presentation-host.spec.ts` (échoue avec l'ancien cycle).
   - Mesure après D2 + D5 (Safari TP, page rechargée) : rendu identique à la référence sur les deux démos
     (écart 0). Par frame de Play : `flip-list` 11,8 écritures `!important` et 7,9 retraits (contre 34 et 34) ;
     `flip-nested` 1,9 et 0,3 (contre 8,2 et 8,2). Par seek : peu de changement (dominé par L7). Les chiffres
     « avant » ont été pris sur une page non rechargée.
   - D6 **fait** (utilisateur, 2 déc. : « revenir sur ce mauvais code d'overlay »). Origine : le commit
     `58f16df0` (14 oct., « media full view ») avait passé la couche overlay en `position: fixed` pour un besoin
     Elcé (cible plein écran hors des `overflow: hidden`), avec un réalignement mesuré à chaque frame
     (`alignOverlayLayer`). Principe retenu : un item qui passe de son emplacement à l'occupation maximale
     s'adapte par ses unités relatives (`100 %`), sans lecture DOM. La couche redevient `absolute` au repère de
     la racine (`getOverlayLayer`, `overlay-presenter.ts`) ; une racine `static` non transformée est lue une
     fois, à la création de la couche (`placeOverlayLayerOnRoot`). Un ancêtre extérieur à CodPlay qui s'anime
     n'est pas pris en charge. Test : `motion-presentation-host.spec.ts` (aucune lecture DOM à la frame
     suivante ; échoue sur l'ancien code) ; aides de test des couches remises à `absolute`/`100%`.
     Mesure (Safari TP, même taille de fenêtre, page rechargée) : rendu identique à la référence sur
     `flip-list` et `flip-nested`, couche overlay exceptée ; par seek sur `flip-list`, `getComputedStyle`
     29,5 → 1,1 et `getBoundingClientRect` 4,5 → 0,1 ; par frame de Play, 4,2 → 0,5 et 1,9 → 0,1.
     Elcé : agrandissement plein écran d'une image dans l'aperçu vérifié par l'utilisateur.
   - D3 : non traité (coût à la capture seulement, hors rendu).
2. **Mode additif** — **remplacé** par le [plan de composition des transformations en couches](./transform-layer-composition-plan.md) :
   `move` devient le porteur d'une pile de couches composées en JS, calculée dans ACE et la résolution. La couche de
   contributions DOM essayée le 3 déc. (2a) a été **retirée** (utilisateur) : elle faisait un second circuit.
3. **Overlay (L6) et verrou de seek (L5)** : même principe, étape séparée, même référence.
4. **Specs** après validation : [frontières motion](../specs/motion-frame-v2-spec.md),
   [matérialisation des composants](../specs/component-materialization-v2-spec.md),
   [transformations](../specs/transform-properties-v2-spec.md).

## Invariants

- Forme auteur, compilation et API publiques inchangées.
- Rendu identique à la référence de l'action 0, hors correction de la concurrence auteur (action 2).
- `play(t)` et `seek(t)` publient la même frame ; pas de lecture DOM au `present`.
- Unités logiques dans l'état et la contribution ; px seulement au point de projection HTML.

## Acceptation

- Chaque action : référence identique (tolérance fixée à l'action 0), compteurs de l'action 0 en baisse.
- Suite CodPlay complète, `tsc`, `build:player`.
- `flip-list` et `flip-nested` dans le navigateur (Play, Seek, resize, reparent), sans correctif local à la
  démo ; revue de l'utilisateur.
