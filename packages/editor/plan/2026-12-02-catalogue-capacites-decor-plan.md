# Catalogue des capacités du Décor — plan

Statut : **A relire**. Première rédaction (2 déc.) du « projet de catalogue général de capacités du
Builder Decor » du [mémo](./decisions-a-prendre.md), qui exige la validation explicite de son modèle,
de ses frontières et de son chemin d'acceptation avant toute refonte du Builder. Aucun code avant
cette validation. Les décisions déjà acquises s'y appliquent : le Décor expose toute propriété
nécessaire, transformations comprises ; une propriété a un seul stockage et une seule chaîne ; le
Décor est l'API unique des ponts, de la timeline et des commandes.

Contrats applicables : [modèle de document](../specs/editor-document-model-spec.md),
[interpolation des styles de décor](../specs/decor-style-interpolation-spec.md),
[présentation des items](../specs/item-presentation-spec.md), [intégration V2](../specs/editor-v2-integration-spec.md).

## Constat : les mêmes champs sont énumérés à la main en plusieurs endroits

| Où | Ce qui est énuméré | Défaut |
|---|---|---|
| `decor-editor/units.ts:9` (`OFFSET_STYLE_PROPERTIES`) | noms de style de la pose : `x`, `y`, `width`, `height`, `rotate`, `scaleX`, `scaleY`, `transform-origin` | lue par `decor-patches.ts:62`, `item-style-projection.ts:259`, `build-scene.ts:1166` |
| `builder-v2/decor-resolution.ts:76` et `sequence-editor/render/track-row.ts:53` | champs d'un décor hors style : `id`, `offset`, `path`, `orientToPath` | deux copies qui divergent : la timeline ne connaît pas `orientToPath` |
| `build-scene.ts:655` | propriétés à valeur de repos : `opacity` | liste locale |
| `decor-patches.ts:82-107` (`resolveTemporaryOffset`), `frame-projection.ts:24-45` (`readLogicalFrame`), `decor-resolution.ts` (`resolveOffsetAsStyle`), `units.ts`, `modified-properties.ts` | lecture et écriture de la pose champ par champ | cinq façons d'énumérer les mêmes champs |
| `decor-editor/merge.ts` (`mergePatch`) et `decor-resolution.ts` (`mergeOffsetData`) | fusion d'un décor | deux fusions, règles de cascade dupliquées |
| `commands/types.ts` (`OffsetData`) et `decor-editor/types.ts` (`OffsetPatch`, `DecorPatch`) | forme du décor | deux familles de types parallèles |
| `decor-editor/default-palette.ts` | palette par chemin (`style.border-width`…) | déjà déclarative, mais pour l'interface seule ; **aucune transformation n'y figure** (position, rotation, échelle ne s'éditent que par le cadre) |

Ce tableau est le point de départ de l'inventaire, à compléter (étape 1).

## Modèle

Une **table déclarative** `DecorCapability`, une entrée par capacité, dans `src/decor-model/` (couche
document, pure, sans DOM ni player) :

- `id` (nom auteur) et `storage` : `style:<css>`, `offset:<champ>` ou `decor:<champ>` ;
- `chain` : décor ou pose ; `scope` : propriété ou **segment** (les entrées de segment sont le registre
  du [modèle de segments](./2026-12-02-modele-de-segments-plan.md) : chemin, durée et easing, boucle,
  tours) ;
- `value` : longueur cqw, nombre, angle, couleur, énumération, texte ;
- `interpolation` : celle d'ACE (nombre, couleur) ou discrète ;
- `cascade` : héritée ou propre au segment ;
- `build` : projection vers CodPlay (nom de style, canal composé, `scale` en `scaleX` et `scaleY`) ;
- `frame` : le geste du cadre qui l'écrit, s'il y en a ;
- `palette` : onglet, genre de contrôle, libellé, bornes.

Une classe **`DecorModel`** lit, écrit, fusionne et résout un décor par cette table. Elle remplace les
lectures champ par champ et les deux fusions du constat. Une seule famille de types.

## Frontières

- **Possède** : la table, la lecture, l'écriture, la fusion et la cascade d'un décor, la projection des
  noms vers le Builder, ce que l'interface expose.
- **Ne possède pas** : le stockage SQLite (le JSON de décor reste opaque), CodPlay (inchangé), les gestes
  (le cadre, coordonné par le Décor, et la palette appellent `DecorModel` par les commandes), l'état du
  player.
- **Consommateurs** : le Builder, les ponts, la palette, la timeline lisent la table ; aucun ne garde de
  liste de propriétés.

## Ordre d'exécution

Les mêmes fichiers que le modèle de segments et que la revue : le code vient avec le modèle de segments,
dernier chantier, après la revue manuelle des lots en cours et les tranches 4b et 4c.

1. **Inventaire complet**, sans code : le constat devient exhaustif (recherche des motifs, relecture).
2. **Table et `DecorModel` avec les entrées existantes, comportement constant** : les copies sont
   remplacées une à une, non doublées. Garde : toute la suite existante passe sans modification.
3. **Entrées de segment** : réalisées avec l'étape 1 du modèle de segments (même dossier, même registre).
4. **Transformations dans la palette**, par l'entrée `palette` de chacune, sur les briques de la refonte
   de l'interface (actions 1 à 3). Libellés et placement : refonte.
5. **Nouvelles capacités** (`loop`, `turns`) : une entrée et un test chacune.

## Acceptation

- Aucune liste de propriétés de décor hors de la table (recherche des motifs inventoriés).
- Étape 2 : suite existante inchangée et verte.
- Ajouter une capacité : une entrée et un test, démontré avec `turns`.
- Chaque capacité exposée est réalisée au build et éditable dans l'interface : un parcours Safari par
  classe (style, pose, segment), puis revue manuelle avant mise à jour des specs.
