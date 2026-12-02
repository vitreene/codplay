# Paquet couleur et dégradés — plan

Statut : **Fixe** (accepté par l'utilisateur, 2 déc.). Étude complète du 1er déc. 2026. **Épreuve A
faite** (preuve obtenue, voir les résultats) ; piste parallèle, sans lien avec les fichiers du modèle de segments ; aucune autre action lancée. `packages/codplay` n'est pas modifié (U-11).

**Objectif.** Un **paquet distinct**, sur le modèle de `@codplay/capsule-automation`, qui est un **service complet de
couleur et de dégradé** : tout ce que l'Editor (Builder compris) fait aujourd'hui de façon dispersée avec les
couleurs y entre, ainsi que ce qui manque pour les dégradés. L'interface (le sélecteur) reste dans l'Editor ; le
paquet est utilisable par Elcé plus tard.

Contexte : [refonte de l'interface](./2026-12-01-refonte-interface-plan.md) (actions 7 et 8),
[candidats](./notes/2026-12-01-selecteur-couleur-candidats.md),
[interpolation du décor](../specs/decor-style-interpolation-spec.md).

## Décisions acceptées (utilisateur, 1er déc.)

- **U-1.** L'Editor **maîtrise ce qu'il envoie à CodPlay** : des **chaînes de dégradé stables et analysables** (forme
  canonique, couleurs en `oklch()`, structure fixe). Travail côté Decor (écriture canonique) et côté Builder
  (normalisation et appariement avant l'émission).
- **U-2.** Le module couleur est un **paquet distinct**.
- **U-3.** Les fonctions utilitaires liées, **notamment celles du Builder**, vivent dans ce paquet, sous forme de
  **classes métier spécialisées**, une par point du plan (couleur, conversion, dégradé, appariement, état du
  sélecteur). Le service s'appelle **`ColorService`** (nom accepté), comme `capsule-automation` expose
  `CapsuleBounds`, `CapsuleDistribution`, `CapsulePreset`.
- **U-4.** On **duplique le cœur de Colorshot** dans le paquet (MIT : fichier de licence et commit d'origine
  conservés).
- **U-5.** On **retire les dépendances actuelles** (la bibliothèque npm `color`) et on **relie à ce paquet tout ce qui
  touche à la couleur** dans l'Editor.
- **U-6.** La **conformation** des dégradés fait partie du service : avant l'émission, le service **prépare** les deux
  extrémités d'un segment pour qu'elles aient la même structure. Il **complète** le dégradé le plus simple avec des
  arrêts sans effet visible (là où il a déjà cette teinte) et **prépare les teintes** (valeur équivalente modulo 360)
  pour que le fondu soit continu et prenne le plus court chemin.
- **U-7.** Quand le **type** de dégradé change entre deux keyframes (par exemple linéaire vers radial), on **coupe** :
  le fond change d'un coup au keyframe, sans transition.
- **U-8.** ACE reçoit des **couleurs directes** (valeurs `oklch()` écrites dans la chaîne du dégradé), **jamais des
  variables CSS** : les variables relèvent d'un environnement qu'ACE ne maîtrise pas. La décomposition par variables
  est écartée.
- **U-11.** **Pas de valeur « dégradé » native dans ACE** : les chaînes canoniques conformées par le paquet suffisent.
  ACE et `packages/codplay` restent inchangés.
- **U-12.** **Une décimale au plus** dans tout nombre écrit pour le rendu d'un dégradé. Forme canonique en pourcentages
  (luminosité, chroma, alpha) ; arrondi à l'affichage par l'Editor, ACE inchangé (voir le complément des résultats).
- **U-9.** Types de dégradé : **linéaire d'abord** ; radial, conique et répétés ensuite.
- **U-10.** Noms retenus : paquet `@codplay/color` ; classes `ColorService`, `ColorConversion`, `GradientService`,
  `ColorPairing` (qui porte la conformation) et `PickerState`.

## Constats vérifiés dans le code

1. ACE a déjà un moteur de couleur : `parseColor` (hex, rgb, hsl, hwb, lab, lch, oklab, oklch, `color()`, noms) vers un
   seul espace OKLCH (`ColorValue`), `formatColor` (`codplay/src/ace/adapters/`).
2. ACE a déjà `decompose` / `composeComplex` : deux chaînes de **même structure numérique** s'interpolent
   (`codplay/src/ace/values.ts`) ; `isInterpolableStylePair` (Builder) le reconnaît. Un dégradé canonique conformé
   s'anime donc déjà : **prouvé** le 1er déc. par l'épreuve A
   ([résultats](./notes/2026-12-01-degrades-epreuve-a-resultats.md)).
3. Limites présumées de ce chemin générique : teinte interpolée comme un nombre (pas le plus court chemin) ; hex ou
   noms dans la chaîne lus comme des nombres ; nombre d'arrêts, type ou mot-clé différents ; alpha non prémultiplié.
4. **Aucun dégradé** dans ACE, les specs ou les plans.
5. Le code de couleur de l'Editor est dispersé (inventaire ci-dessous) et double ACE en partie. La bibliothèque npm
   `color` n'a **qu'un utilisateur** dans tout le dépôt : `editor/src/decor-editor/color-adapter.ts`
   (`editor/package.json`).
6. Modèle de paquet : `packages/authoring/capsule-automation` (`package.json` à exports `./src/index.ts`, `specs/`,
   `tests/`, plusieurs classes métier à méthodes statiques) ; l'espace de travail inclut déjà `packages/authoring/*` ;
   l'Editor et Elcé le déclarent dans `package.json`, `tsconfig.json` (chemins) et `vite.config.ts` (alias).
7. Colorshot (MIT) fournit un cœur sans framework (conversion, gamut, `parseGradient`, `serializeGradient`,
   `gradientHandles`, `createPicker`) ; projet jeune, un mainteneur. D'où la copie (U-4).
8. **Corpus réel** : Elcé (`elce/src/mods/quiz-hunt/reading/quiz-hunt-color-style.ts`) écrit déjà quatre dégradés
   linéaires à 135°, trois arrêts en `oklch()` avec la luminosité en pourcentage et une position sur l'arrêt du
   milieu. Ils servent de cas de test et de première adoption future.

### Inventaire : ce qui entre dans le paquet

| Aujourd'hui | Devient |
|---|---|
| `decor-editor/color-adapter.ts` : `hexToCssOklch`, `cssColorToCssOklch`, `cssOklchComponentsToHex`, `cssColorToHex` ; dépendance npm `color` | `ColorConversion.toStored`, `ColorConversion.toDisplay` ; dépendance **supprimée** |
| `builder-v2/decor-resolution.ts` : `isColorString`, `normalizeStyleValue` (couleur), `isColorProperty` | `ColorService.isColor`, `ColorService.parseForProperty`, `ColorService.isColorProperty` |
| `builder-v2/decor-resolution.ts` : `alignColorSpaces`, `toOklch`, branche couleur de `isInterpolableStylePair` | `ColorPairing.align`, `ColorPairing.classify` |
| `app/bridges/presentation-reading.ts` : branche couleur de `formatLogicalValue` | `ColorService.format` |
| `decor-editor/render.ts` : champ `<input type="color">` | vue du sélecteur (Editor), état fourni par `PickerState` |
| `elce/.../quiz-hunt-color-style.ts` : dégradés écrits à la main | corpus de tests ; branchement à l'adoption par Elcé |
| absent | `GradientService` (modèle, analyse, forme canonique, arrêts, poignées) ; appariement des arrêts dans `ColorPairing` ; `PickerState` |

Restent en place : le moteur de couleur d'ACE (cœur de CodPlay, non touché) et, dans le Builder, la comparaison
numérique générique des valeurs qui ne sont ni couleur ni dégradé.

## Organisation du paquet

Nom provisoire `@codplay/color`, dossier `packages/authoring/color/`. Classes à **méthodes statiques pures**, sans DOM
ni état global ; chaînes CSS en entrée et sortie aux frontières. Noms en anglais, fichiers en kebab-case, chaque
méthode commentée. Chaque classe a son dossier (une fonctionnalité, un dossier).

| Classe | Rôle | Méthodes (esquisse) |
|---|---|---|
| `ColorService` | la couleur : reconnaître, lire, écrire | `parse`, `isColor`, `isColorProperty`, `parseForProperty`, `format` |
| `ColorConversion` | conversions et modes d'affichage | `toStored` (vers `oklch()`), `toDisplay` / `fromDisplay` (hex, rgb, hsl, oklch, p3), `inGamut`, `toGamut`, `contrast` |
| `GradientService` | le dégradé | `parse`, `canonicalize`, `serialize`, `addStop`, `removeStop`, `moveStop`, `sample`, `handles`, `moveHandle`, `formatForRender` |
| `ColorPairing` | la conformation (appariement) de deux keyframes (Builder) | `classify` (couleur, dégradé ou autre), `align` (espaces de couleur, teinte modulo 360, arrêts, type) |
| `PickerState` | l'état pur du sélecteur | `create`, `setMode`, `setChannel`, `setAlpha`, commandes sur les arrêts |

```
packages/authoring/color/
  package.json  tsconfig.json  vitest.config.ts  README.md (usage + exemple)  specs/color-spec.md (après validation)
  src/
    index.ts                 exports publics des cinq classes et des types
    color/                   ColorService · tokens.ts (reconnaître, propriété de couleur)
    conversion/              ColorConversion · gamut.ts · contrast.ts
    gradient/                GradientService · model.ts · parse.ts · serialize.ts (forme canonique) · stops.ts · handles.ts
    pairing/                 ColorPairing · classify.ts · align.ts
    picker/                  PickerState · commands.ts — pur, sans DOM
    vendor/colorshot/        cœur dupliqué (U-4) : LICENSE, commit d'origine en en-tête, aucune autre modification
  tests/                     miroir de src/, fixtures propres
```

Exemple d'usage visé (esquisse, à figer à l'action 2) :

```ts
ColorService.parse('oklch(0.92 0.04 85)')                          // ColorValue ou null
ColorConversion.toDisplay(color, 'hex')                            // '#E9DFC8'
GradientService.canonicalize('linear-gradient(135deg, #fff, rgb(0 0 0))')
ColorPairing.align(fromStyle, toStyle)                             // [from, to] prêts pour ACE, ou null
PickerState.create({ value: 'oklch(0.9 0.05 85)', modes: ['hex', 'rgb', 'hsl', 'oklch'] })
```

**Dépendance.** Le paquet s'appuie sur **ACE** (`ace`, alias déjà présent dans l'Editor) pour `ColorValue`, l'analyse et
l'écriture des couleurs : **un seul circuit de conversion**. Il n'ajoute que ce qui manque. Hors de l'Editor, un projet
doit déclarer le même alias (Elcé : à vérifier à son adoption).

## Garanties exigées du paquet (issues de l'épreuve A)

1. Écriture canonique : couleurs en `oklch()` **en pourcentages** (luminosité, chroma, alpha), position explicite,
   angle en `deg`, une décimale au plus (U-12).
2. Même type de dégradé aux deux extrémités, sinon paire **non interpolable** (la règle actuelle du Builder ne le voit
   pas : `ColorPairing.classify` la corrige).
3. Même nombre d'arrêts, par ajout d'arrêts sans effet visible.
4. Teinte d'arrivée équivalente modulo 360 ; stockage normalisé dans [0, 360).
5. Arrêt entièrement transparent : il emprunte les canaux de son homologue (sinon la luminosité traverse 0,6 au lieu
   de 0,9 à mi-parcours). Arrêt achromatique : il emprunte la teinte de son homologue.
6. Limites acceptées : alpha partiel avec couleurs différentes (écart de luminosité de 0,10 à mi-parcours pour 1 vers
   0,5). Les nombres d'ACE sont arrondis à l'affichage (U-12).

## Décisions ouvertes

Aucune. Si l'étude de l'action 1 laisse un cas inacceptable, il t'est présenté avant toute autre décision.

## Actions, dans l'ordre

Aucune n'est lancée. Chaque action : tests d'abord (fixtures propres), `tsc`, build, puis validation dans Safari et
revue de l'utilisateur lorsqu'elle touche l'interface. **Spec et README du paquet écrits après validation seulement.**

0. **Récupérer Colorshot.** Cloner hors du dépôt, noter le commit, relever licence, structure et dépendances du cœur.
1. **Étude (code jetable, résultats dans une note).**
   - *A — chemin existant : **fait le 1er déc.*** ([résultats](./notes/2026-12-01-degrades-epreuve-a-resultats.md) :
     16 vérifications réussies, dont le parcours réel Builder → CodPlay ; garanties ci-dessus). Reste le rendu dans
     Safari, à l'action 4. Programme : définir la forme canonique ; interpoler des dégradés de même structure sur une
     instance CodPlay réelle ; chaque cas limite du constat 3, avec et sans l'appariement ; les quatre dégradés d'Elcé.
   - *B — compatibilité :* sur un corpus de couleurs (hex, rgb, hsl, oklch, p3, alpha), `parseColor` d'ACE contre celui
     de Colorshot ; chaînes émises relues par ACE ; aller-retour `parseGradient` / `serializeGradient` ; hors-gamut.
   Livrable : tableau de résultats et liste de ce que le paquet doit garantir.
2. **Squelette du paquet.** `package.json`, `tsconfig.json`, `vitest.config.ts`, les cinq classes vides, copie du cœur
   de Colorshot dans `src/vendor/colorshot/` ; déclaration dans l'Editor (`package.json`, `tsconfig.json`,
   `vite.config.ts`, `vitest.config.ts`). *Accepté si :* l'espace de travail résout le paquet, `tsc` et les tests du
   paquet passent, le build de l'Editor est inchangé.
3. **Couleurs** (`ColorService`, `ColorConversion`). Déplacer l'inventaire ci-dessus, avec ses tests
   (`decor-editor-color-adapter.spec.ts`, `builder-v2/mixed-color-spaces.spec.ts` : la partie unitaire passe dans le
   paquet, l'intégration reste dans l'Editor). **Supprimer** la dépendance npm `color` de `editor/package.json`.
   *Accepté si :* tous les tests existants de l'Editor passent sans modification de leurs attentes ; plus aucune
   conversion de couleur hors du paquet et d'ACE.
4. **Dégradés** (`GradientService`, `ColorPairing`). Modèle, analyse, forme canonique, appariement, arrêts, poignées ;
   **linéaire d'abord** (U-9) ; corpus de tests (alpha, arrêts sans position, angles en `deg` et `turn`, luminosité
   en pourcentage comme chez Elcé, mots-clés) ; radial, conique et répétés ensuite. Branchement dans le Builder à l'endroit où `alignColorSpaces` agit aujourd'hui ; arrondi à une
   décimale à la frontière du rendu (`projectItemStyle`) ; rendu dans Safari à regarder, chroma en pourcentage comprise.
   *Accepté si :* sur une instance CodPlay réelle, l'état à mi-parcours d'un segment apparié correspond aux valeurs
   attendues, et un segment non apparié change d'un coup.
5. **État du sélecteur** (`PickerState`). Pur : mode, canaux, alpha, dégradé, commandes. *Accepté si :* aller-retour
   sans perte avec les couleurs déjà stockées.
6. **Interface** : vue DOM du sélecteur dans l'Editor, `src/decor-editor/color-picker/` (actions 7 et 8 de la
   refonte). Le paquet ne contient aucun DOM.
7. **Documentation.** Spec propriétaire `specs/color-spec.md` du paquet, README d'usage avec un exemple, specs de
   l'Editor touchées (interpolation du décor).
8. **Elcé** (plus tard, hors de ce plan) : déclarer le paquet et l'alias `ace`, remplacer ses dégradés écrits à la main.

Ordre recommandé : 0, 1, puis 2 à 5 (logique pure, sans écran, **avant** le redesign) ; 6 (interface du sélecteur)
après 5 et après les jetons et briques de la refonte (ses actions 1 et 2), mais **avant** la refonte des panneaux ;
7 après validation.

## Invariants

- `packages/codplay` n'est pas modifié ; le code de Colorshot est copié avec sa licence et son commit d'origine ;
  aucune donnée du projet envoyée à un service extérieur.
- Un seul circuit de conversion de couleur à la fin ; comportements de couleur existants **inchangés** (tests
  d'acquis conservés).
- Longueurs et données sauvegardées en cqw ; le stockage des couleurs reste `oklch(L C H [/ A])`.
- Paquet sans DOM, sans état global, sans dépendance de framework.
- Aucun usage du terme `shell`.

## Critères d'acceptation de l'ensemble

Étude chiffrée validée ; paquet résolu par l'Editor ; dépendance `color` supprimée ; tous les tests de l'Editor verts
sans changer leurs attentes ; un dégradé canonique s'anime entre deux keyframes dans Safari ; un seul circuit de
conversion ; spec et README du paquet écrits après validation.
