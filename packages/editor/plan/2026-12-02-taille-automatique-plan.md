# Taille automatique du texte — plan

Statut : **Fixe** (décisions A à D de l'utilisateur, 2 déc.). Raccord, non une nouvelle fonction : la coche existe dans la palette, l'intention est
stockée (`Content.textAutoSize.enabled`), le calcul existe et est testé
(`packages/authoring/text-auto-size`, `computeTextAutoSize`) ; rien ne les relie.

Contrats : [spécification du paquet](../../../docs/formalisation/2026-07-07-text-auto-size-spec.md) (§ 2 modes,
§ 5 résultat écrit au build, § 6 `custom` prime, § 7 deux consommateurs, § 8 entrée et sortie),
[modèle de document](../specs/editor-document-model-spec.md) (`textAutoSize` : intention, produite en aval),
[intégration V2](../specs/editor-v2-integration-spec.md).

## Circuit et propriétaire

Le **Builder** (`builder-v2/decor-resolution.ts` résout le style d'un état ; `build-scene.ts` l'assemble). Le
rendu de l'Editor passe par la scène compilée : un seul raccord là fait aussi le direct de l'édition (§ 7, premier
consommateur). La palette ne calcule rien.

## Invariants (spec)

- Jamais persisté : le document ne garde que `enabled` ; la taille est recalculée à chaque compilation (texte,
  fonte, taille du bloc).
- Le résultat écrase `font-size` (cqw), `line-height` (1,2) et `font-stretch` du style résolu, **sauf** les clés
  posées dans `custom` (qui prime, § 6). Réservé aux items de type texte.
- Mode `scroll` : le Builder applique la taille minimale lisible ; l'animation de défilement est celle du player
  (hors de ce plan).

## Actions

1. `builder-v2/auto-text-style.ts` : une fonction pure, appelée pour chaque état résolu d'un item texte (décor
   initial et chaque keyframe de décoration), qui lit le texte du contenu, la fonte du style résolu (famille,
   graisse, italique) et la taille du bloc, appelle `computeTextAutoSize` et renvoie les trois propriétés.
2. Contexte de compilation : la largeur de référence en px (seuil de lisibilité, § 4) et la mesure, passées à
   `buildSceneDocV2` comme `styleDefaultsByItem` ; en test, `computeTextAutoSizeWithMeasurer` avec une mesure
   fournie par le test.
3. Fontes : précondition de l'appelant (§ 8). Charger la face utilisée (`document.fonts.load`) avant le calcul et
   recompiler quand elle est prête, sinon la mesure retombe en silence sur la fonte de repli.
4. Palette : tant que la coche est active, le curseur Taille ne règle plus rien (la taille est calculée) : décision D.
5. Spec : mise à jour du paquet et de la spec d'intégration après validation (Safari, revue manuelle).

## Décisions acceptées (utilisateur)

- **A. Taille du bloc : tous les placements.** Pose (`width` et `height` en cqw), zone (rectangle de
  `surfaces.landscape` dans la grille de sa capsule, ou de la grille racine) et cellule de capsule (cellule posée,
  sinon `automaticCell`). Une cellule mesure `(taille du parent − gouttières) ÷ nombre de pistes`, étendue par ses
  portées ; la taille du parent vient de sa propre pose ou placement, la racine mesurant 100 cqw sur
  100 × 9 ÷ 16 cqw. On **réutilise** `placementReferenceAt`, `automaticCell`, `capsuleGridForScene` et
  `clampCellToCapsuleGrid`, sans refaire le placement. Taille introuvable (largeur ou hauteur absente en pose
  libre) : diagnostic, la taille de police reste celle de l'auteur.
- **B. Largeur de référence.** Seuil de lisibilité bas mesuré sur la **fenêtre de rendu** : la largeur en px du
  cadre de la scène à la compilation (une mesure de la racine, cas autorisé).
- **C. Bloc animé.** Calcul à chaque état de décoration avec la taille du bloc en vigueur à cet instant ; la
  taille de police passe d'un état à l'autre comme toute valeur de style.
- **D. Curseur Taille.** Grisé quand la coche est active ; il montre la taille calculée.
- **Limite connue.** Le padding et la bordure de l'item ne sont pas déduits du bloc (la spécification n'en dit rien) ;
  la marge de sécurité de 2 % absorbe les petits écarts.

## Réalisé (2 déc.)

- `builder-v2/auto-text/` : `block-size.ts` (taille du bloc : pose, zone, cellule ; réutilise `placementReferenceAtTime`,
  `automaticCell`, `capsuleGridForScene`), `auto-text-style.ts` (appel de `computeTextAutoSize`),
  `with-auto-text-styles.ts` (écrit la taille dans les états de décor de la scène compilée, `custom` prime),
  `auto-text-fonts.ts` (faces à charger avant la mesure).
- `buildSceneDocV2(scene, defaults, projection, autoText)` : sans contexte, rien n'est calculé. Le pont du lecteur
  passe la largeur du cadre (B) et charge les faces avant de compiler.
- Palette : le curseur Taille est grisé et lit la valeur calculée (`automaticWhen`, `AttachItemInput.autoStyle`).
- Preuves : `tests/builder-v2/auto-text.spec.ts` (quinze tests, mesure de test), `tests/decor-editor-render.spec.ts` ;
  Safari : cocher la coche sur un texte change sa taille sur la scène (24,99 px pour un cadre de 746 px, interligne
  1,2) et grise le curseur (3,35), décocher rend la taille de l'auteur.
- **Reste à valider** : la revue manuelle ; la cellule de capsule et le bloc animé n'ont que les tests unitaires, pas
  de parcours Safari ; le mode `scroll` (hors Editor).

## Acceptation

- Builder : texte court mono-ligne, texte long multi-ligne, texte plus long que le bloc à la taille minimale
  (scroll → taille minimale), `custom` qui prime, bloc redimensionné, fonte changée ; aucune valeur persistée.
- Safari : cocher la case change la taille du texte sur la scène ; changer le texte, la fonte ou le cadre la suit ;
  rechargement identique.
