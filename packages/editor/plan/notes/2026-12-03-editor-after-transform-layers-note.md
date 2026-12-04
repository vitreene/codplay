# Note — Editor après la composition des transformations en couches : ce qu'il reste à faire

Le chantier CodPlay [composition des transformations en couches](../../../codplay/plan/transform-layer-composition-plan.md)
est réalisé sur la branche `codplay` (actions 1 à 10, specs à jour). Sa section « Clients » renvoie la suite
Editor à un plan Editor, mené sur la branche d'Editor. Cette note rassemble l'état constaté, la cible déjà
évaluée, les questions à trancher avant d'écrire ce plan, et les fichiers concernés.

Lecture préalable : [évaluation imbrication des items / couches](./2026-12-03-item-nesting-vs-transform-layers-note.md)
(raisons R1 à R6 de la chaîne cadre → `<style>` → ancre → racine native, et décisions de l'utilisateur).

## 1. Reprise sur une autre machine

- **Base** : la branche `codplay`, chantier compris. `ed2` est un ancêtre de `codplay` (240 commits de
  retard à la rédaction de cette note) : une branche Editor partant de `ed2` s'aligne par avance rapide.
- **Dépendance manquante ici** : `@remix-run/ui` (0.11.0) est déclarée dans `packages/editor/package.json` et
  dans `package-lock.json`, mais absente de `node_modules` sur la machine d'origine. L'application Editor ne se
  charge pas (Vite : « dependencies are imported but could not be resolved », depuis
  `src/app/layout/editor-menu-region.tsx`). Vérifier son installation sur la nouvelle machine.
- **Commandes** :
  - application : `npm run dev:editor` (Vite sur 5174, API SQLite sur 5182, données dans
    `packages/editor/.editor-data`) ;
  - tests : `cd packages/editor && npx vitest run` ;
  - suite CodPlay : `cd packages/codplay && npx vitest run`.

## 2. État constaté sur `codplay`

### Tests Editor

- 500 tests sur 510 passent, dont les 4 ajoutés par les deux corrections de cette section. Les 10 échecs
  sont identiques sur `7bc5d2ba`, commit antérieur au chantier : ils ne viennent pas des couches de
  transformation. Ils relèvent d'un tri séparé, hors de ce travail :
  - propriété racine simple `zone` : `decor-editor-field-state.spec.ts`, `decor-editor-strip-inherited.spec.ts`,
    `builder-v2/decor-properties-stress.spec.ts` (2 tests, dont un avertissement inattendu) ;
  - `initialDecorId` : `commands/base-commands.spec.ts`, `block-creation-v2.spec.ts` ;
  - zone de bloc racine : `commands/root-placement-commands.spec.ts` ;
  - pont décor : `decor-editor-bridge-integration-v2.spec.ts` (rotation de l'aiguille, circuit rotation → axe →
    preview → commit) ;
  - overlay motion : `motion-editor/overlay.spec.ts` (bascule de tangente, position 1161 au lieu de 1102).
- Les tests Editor de trajectoire (`builder-v2/motion-path.spec.ts`) lisent les poses numériques publiées par
  `instance.presentation.get()`, pas le DOM. Ils ne peuvent pas révéler un écart d'écriture sur le cadre.

### Écriture du cadre d'un item (sonde jsdom, même scène avant et après le chantier)

Scène : un item `text` de 10 × 10 cqw tourné de 15°, déplacé en 1 s sur un arc vers un décor de 20 × 10 cqw.

- Pendant le segment, le cadre reçoit les mêmes valeurs avant et après : même matrice, mêmes `width` et
  `height`. La règle `<style>` privée est inchangée. À la fin du segment, l'écriture inline disparaît et la
  règle reprend la main, avant comme après.
- Différences de forme : l'écrivain de la géométrie de la racine
  ([transformations](../../../codplay/specs/transform-properties-v2-spec.md#composition-en-couches)) écrit
  `transform`, `width` et `height` sans `!important`. Il ne remet plus `translate`, `rotate` et `scale` à
  `none`, et n'impose ni `transform-origin: 0 0` ni `transition: none`.
- Le plan CodPlay annonçait que « l'item Editor n'est plus positionné par `move` » après l'action 6. Les
  mesures le contredisent : le cadre est la racine du perso, et l'écrivain y écrit le porteur du `move`
  (matrice inline pendant le segment, mesurée au navigateur ci-dessous). Le paragraphe « Clients » du plan
  CodPlay est corrigé en ce sens.

### Pivot excentré pendant un segment : défaut constaté et corrigé

La règle privée du cadre portait `transform-origin: fx% fy%` quand le décor déclare un `rotationOrigin`
(`src/builder-v2/decor-resolution.ts`, vers la ligne 350, puis `projectItemStyle`). L'écrivain calcule sa
matrice autour du pivot qu'il connaît, celui de l'état déclaré sur la racine. Pour le cadre Editor, rien n'y
était déclaré : l'écrivain prenait le centre, et CSS appliquait la matrice autour de l'origine de la règle.
Avant le chantier, `transform-origin: 0 0 !important` couvrait ce cas.

- **Reproduction au navigateur** : vrai composant d'item, scène sortie du vrai builder, item de 20 × 20 cqw
  tourné de 30°, origine `0% 0%`, segment courbe, conteneur de 800 px.
  - Au repos, le centre du cadre est en (109,3 ; 189,3).
  - Dès le départ du segment, il saute en (58,6 ; 218,6), alors que la pose publiée reste en
    (109,3 ; 189,3). L'écart vaut (−50,7 ; +29,3), soit 58,6 px, égal à (I − R)·(origine − centre).
  - L'écart dure tout le segment et disparaît d'un coup à la fin. Avec l'origine `50% 50%`, aucun écart.
- **Correction** (`src/item-presentation/item-component.ts`) : le pivot sort de la règle privée et se déclare
  sur le cadre par le service de style de la racine. L'écrivain le lit, compose la pose autour de lui et
  l'écrit. Spec : [présentation des items](../../specs/item-presentation-spec.md#présentation-et-preview).
- **Après correction** :
  - le centre du cadre égale la pose publiée à chaque instant mesuré (t = 250, 300, 302, 310, 800, 1290,
    1300, 1310) ;
  - la preview pendant le segment tombe sur le candidat, (109,3 ; 189,3) ;
  - test : `tests/item-presentation/item-component.spec.ts`, « declares the rotation origin on the frame… ».

### Preview au repos après un segment : défaut antérieur au chantier, corrigé

Après un segment non orienté, la pose de l'item reste publiée par `instance.presentation.get()`, mais le cadre
n'est plus écrit par l'animation. Le pont décor (`toSnapshotPatches`, vers la ligne 1996) ajoutait l'inverse de
la pose dès qu'elle était publiée : la preview appliquait alors la transformation deux fois.

- **Antériorité** : la publication et l'écriture du cadre sont identiques sur `7bc5d2ba`, avant le chantier.
- **Condition juste** : « le présentateur motion montre la pose publiée ». Le champ public `representation`
  la donne déjà : `source` quand le nœud affiche sa géométrie déclarée, `local` ou `reparent` quand motion
  présente la pose. Après un segment orienté (`orientToPath`), il reste `local` et le cadre garde son écriture.
  Sens documenté dans la [façade](../../../codplay/specs/facade-v2-spec.md).
- **Correction** (`src/item-presentation/item-preview.ts`) : `itemPreviewInverse` reçoit l'élément présenté et
  ne rend aucun inverse pour `source`. Le pont lui passe l'élément au lieu de la pose. Aucun code CodPlay
  modifié. Spec : [présentation des items](../../specs/item-presentation-spec.md#présentation-et-preview).
- **Mesures au navigateur** (même scène, candidat en (10 ; 10) cqw, tourné de 30°, origine `0% 0%`,
  centre attendu (109,3 ; 189,3)) :

  | Cas | `representation` | Avant | Après |
  |---|---|---|---|
  | non orienté, t = 250 (avant segment) | non publié | (109,3 ; 189,3) | (109,3 ; 189,3) |
  | non orienté, t = 800 (segment) | `local` | (109,3 ; 189,3) | (109,3 ; 189,3) |
  | non orienté, t = 1310 (repos) | `source` | (−290,7 ; 69,3) | (109,3 ; 189,3) |
  | orienté, t = 800 (segment) | `local` | (109,3 ; 189,3) | (109,3 ; 189,3) |
  | orienté, t = 1310 (repos) | `local` | (109,3 ; 189,3) | (109,3 ; 189,3) |

- **Test** : `tests/item-presentation/item-preview.spec.ts`, player réel, les trois cas publiés.
- La cible retire l'inverse (E1) ; cette correction vaut jusque-là.

## 3. Première étape : vérifier au navigateur

À faire avant le plan, avec des valeurs relevées (positions, angles), pas une impression. Si une comparaison
est utile, il faut l'état d'avant le chantier sans toucher au dépôt : extraire `7bc5d2ba` dans un dossier
temporaire (`git archive 7bc5d2ba packages | tar -x`), lier `node_modules`, puis lancer Vite sur un autre port.

- déplacement droit et courbe d'un item, Play et Seek, reprise au milieu d'un segment ;
- trajectoire orientée (`orientToPath`) ;
- décor tourné avec `rotationOrigin` excentré, pendant un segment : confirmer la correction de la section 2
  dans l'application ;
- preview au repos après un segment, non orienté puis orienté : confirmer la correction de la section 2 dans
  l'application ;
- bordure animée sur une horloge distincte de la pose (R4 : bordure 2 s, pose 5 s) ;
- preview hors segment et pendant un segment, y compris le déplacement par le corps du Selection Frame ;
- item en zone, `width`/`height: 100%` ;
- capsules (composant `list`) : placement inchangé ;
- redimensionnement de la fenêtre ;
- journal des diagnostics : aucun code `RUNTIME_*` des couches attendu
  (voir [move](../../../codplay/specs/move-v2-spec.md#composition-avec-les-couches) et
  [frontières motion](../../../codplay/specs/motion-frame-v2-spec.md)).

## 4. Cible (rappel de l'évaluation)

Un item Editor n'a plus de chaîne DOM. Le composant Editor adapte l'état et délègue au composant natif
(`tag`, `img`, `media`), dont la racine devient la racine du perso. Le natif écrit une fois, par son service
de style, et l'écrivain de la géométrie compose porteur, couches et canaux imposés.

- **À retirer** :
  - la règle `<style>` privée (R1) ;
  - l'ancre `editor-item-visual` et son `position: absolute` ;
  - l'inverse de preview : `item-preview.ts` et `--editor-item-preview-inverse` (R2) ;
  - les formules d'insets en CSS (`calc`, `max`, `round`) de `item-style-projection.ts` ;
  - la branche px de `border-insets.ts` (R5) ;
  - la compensation `x`/`y` de bordure (`contentBoxLayoutDisplacement`).
- **Adaptation d'état restante** (R6) : géométrie en boîte bordée, preview, classe de placement,
  `data-item-id`.
- **Décisions de l'utilisateur (R5)** : tous les items Editor, en zone ou non, ont la géométrie de la boîte
  bordée (`border-box`) ; une bordure croît vers l'intérieur ; plus de compensation `x`/`y`. La règle est
  définie par Editor ; CodPlay ne suppose aucun `box-sizing`.
- **Taille (R4)** : se résout par la règle des canaux imposés de `move`. `width` ou `height` déclarés par une
  action décor qui démarre pendant un segment de pose priment, et l'item reste centré sur la trajectoire. Un
  `x` ou `y` dans une telle action n'est pas composé et déclenche `RUNTIME_MOVE_SIMULTANEOUS_TRANSLATION` : le
  builder ne doit pas en mettre, ce qu'il respecte aujourd'hui (assertion de `motion-path.spec.ts`).
- **Contrat CodPlay** : la règle privée est aujourd'hui « une autre règle CSS » qui pose `transform` et
  `transform-origin` sur la racine d'un perso. Elle est donc hors contrat
  ([transformations](../../../codplay/specs/transform-properties-v2-spec.md#composition-en-couches),
  transformations déclarées dans le perso). C'est la raison de la retirer, pas une préférence.

## 5. Questions à trancher dans le plan Editor, avant le code

Numérotées E1 à E7 pour être citées dans le plan.

- **E1. Preview.** L'évaluation dit « donnée de l'état ou couche composée en JS », sans choisir. Contraintes
  CodPlay :
  - `snapshot.set` ne pose que des patchs d'état, et une couche ne naît que d'une action
    `composition: 'add'` ;
  - pendant un segment `move` capturé, le porteur remplace la position de l'état, donc un `x`/`y` de preview
    posé dans l'état ne se voit pas pendant le segment.

  Si la preview pendant un segment demande une capacité CodPlay (une couche portée par le snapshot, par
  exemple), il faut la spécifier côté CodPlay avant tout code Editor. Le défaut de preview au repos est
  corrigé dans la chaîne actuelle (section 2) ; la cible doit garder une preview juste au repos après un
  segment, orienté ou non.
- **E2. Origine de `box-sizing: border-box`.** Selon la règle « pas de défaut codé en dur dans le Builder »,
  la déclaration vient de la configuration ou du document Editor, documentée avant d'être codée. Il faut
  aussi choisir l'emplacement : état initial de chaque item, adaptation du composant Editor, ou classe de
  placement.
- **E3. Arrondi de la bordure aux pixels physiques.** L'évaluation le place dans la projection HTML de CodPlay.
  CodPlay n'en a pas aujourd'hui : aucun `devicePixelRatio` dans la projection de style, et aucune entrée au
  [backlog](../../../codplay/plan/evolutions/evolution-backlog.md). C'est un manque CodPlay à spécifier avant
  qu'Editor retire son `round(down, …cqw, 1/dpr px)`. Sinon, il faut décider de garder provisoirement
  l'arrondi Editor.
- **E4. Remplissage d'une zone.** Sans ancre, un item `width`/`height: 100%` doit remplir l'aire de sa zone
  par sa racine native. À vérifier sur le placement de zone actuel.
- **E5. Selection Frame et mesures du pont.** Deux usages dépendent de la chaîne actuelle :
  - `scene-player-bridge.ts` lit le style calculé du nœud `[data-editor-visual-for]` pour les défauts de
    style ;
  - le pont décor convertit la boîte de contenu en `x`/`y`/`width`/`height`.

  En boîte bordée, la géométrie du document change de sens : contenu → boîte bordée. Il faut décider de
  l'attribut porté par la racine native et de la conversion qui disparaît.
- **E6. Capsules.** Elles gardent leur composant `list` ; confirmer qu'aucune adaptation d'item ne les
  touche.
- **E7. Intérim.** La preview au repos après un segment est corrigée avant la cible (section 2). Il reste à
  la confirmer dans l'application (section 3).

## 6. Fichiers concernés

| Fichier | Rôle actuel | Effet de la cible |
|---|---|---|
| `src/item-presentation/item-component.ts` | rend cadre + `<style>` + ancre + racine native ; écrit la règle, l'ancre, l'inverse ; déclare le pivot sur le cadre | adaptation d'état seule, délègue au natif |
| `src/item-presentation/item-style-projection.ts` | `projectItemStyle` : insets en `calc`, longueurs px | retirée ou réduite à l'adaptation d'état (E2, E3) |
| `src/item-presentation/item-preview.ts` | inverse de la pose publiée, absent pour `representation` `source` | retirée (E1) |
| `src/item-presentation/engine-options.ts` | surcharge `tag`, `img`, `media` par `createItemComponent` | inchangé dans son principe |
| `src/motion-editor/border-insets.ts` | `resolveContentInsetStyles`, branche px | branche px retirée (R5) ; arrondi selon E3 |
| `src/motion-editor/content-box.ts` | `contentBoxLayoutDisplacement` | plus employé par la présentation (compensation retirée) |
| `src/app/bridges/decor-editor-bridge.ts` | exclusion de `editorFrameClassName` (≈ l. 235) ; `toSnapshotPatches` : boîte de contenu → style, inverse (≈ l. 1985-2000) | preview selon E1, conversion selon E5 |
| `src/app/bridges/scene-player-bridge.ts` | mesure des défauts sur `[data-editor-visual-for]` (≈ l. 33) | nœud mesuré = racine native (E5) |
| `src/builder-v2/build-scene.ts` | `editorFrameClassName`, `attr data-item-id` (≈ l. 765) | classe de placement portée par la racine (R6) |
| `src/builder-v2/decor-resolution.ts` | `transform-origin` depuis `rotationOrigin` (≈ l. 350), pivot lu par l'écrivain sur le cadre | inchangé : pivot déclaré sur la racine native |
| `specs/item-presentation-spec.md` | sections Identité, Géométrie, Présentation et preview | à réécrire (géométrie du contenu → boîte bordée, plus de cadre ni d'ancre) |

Tests qui supposent la chaîne actuelle : `tests/item-presentation/item-component.spec.ts`,
`tests/item-presentation/item-preview.spec.ts`,
`tests/scene-player-bridge-v2.spec.ts`, `tests/decor-editor-bridge-v2.spec.ts`,
`tests/decor-editor-bridge-integration-v2.spec.ts`, `tests/builder-v2/player-interpolation.spec.ts`. Seuls
`item-component.spec.ts` (pivot) et `item-preview.spec.ts` lisent l'écriture du cadre ; les autres ne lisent que
les poses publiées (section 2). À ajouter dans la cible : des vérifications DOM de la racine native pendant un
segment.

## 7. Ordre de travail

1. Vérification au navigateur (section 3), valeurs relevées.
2. Réponses à E1 à E7 avec l'utilisateur. Les manques CodPlay (E1, E3) sont spécifiés et réalisés d'abord
   sur `codplay`.
3. Plan Editor écrit dans `packages/editor/plan/`, validé avant le code.
4. Implémentation, puis mise à jour de `specs/item-presentation-spec.md` et des tests.
5. Vérification au navigateur des cas de la section 3 ; suites Editor et CodPlay.

Références CodPlay :
- [ACE, composition des couches](../../../codplay/specs/ace-calculation-v2-spec.md#composition-des-couches-de-transformation) ;
- [actions, couche de transformation](../../../codplay/specs/action-sequence-tween-v2-spec.md#couche-de-transformation) ;
- [transformations](../../../codplay/specs/transform-properties-v2-spec.md#composition-en-couches) ;
- [move](../../../codplay/specs/move-v2-spec.md#composition-avec-les-couches) ;
- [frontières motion](../../../codplay/specs/motion-frame-v2-spec.md) ;
- [entrée de composant](../../../codplay/specs/component-materialization-v2-spec.md#application-de-létat).
