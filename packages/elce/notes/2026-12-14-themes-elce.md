# Thèmes des documents Elcé

Cette note cadre le système de thèmes et détaille la première étape, consacrée aux thèmes administrateur. Les thèmes habillent les documents produits par Elcé. La gestion des droits « auteur » et « administrateur » et les ACL relèvent d’un chantier distinct.

## Catalogue, portée et choix dans le document

L’administrateur crée un thème dans le catalogue et lui donne un identifiant stable. Sa portée peut cibler un **document**, un **auteur** ou un **rôle**. La portée détermine les documents auxquels le thème est proposé.

L’auteur choisit un thème dans les réglages **Général** du document. Le document conserve l’identifiant sélectionné. Deux documents d’un même auteur peuvent donc utiliser des thèmes différents. Un document sans sélection utilise l’apparence Elcé par défaut.

Pour les essais, une configuration simple ouvre l’accès aux réglages administrateur et fournit le catalogue de test. Les portées document, auteur et rôle sont ignorées pendant ces essais. Le choix reste enregistré par document.

## Fichiers du thème administrateur

La création d’un thème part de modèles CSS éditables. Ils contiennent des sélecteurs vides et des commentaires qui indiquent les classes de rôle proposées, par exemple `.elce-card__title`. Le thème comprend deux fichiers.

- **`appearance.css`** pour l’habillage, notamment les couleurs, la typographie, les fonds et les bordures.
- **`layout.css`** pour les surcharges de placement facultatives. L’administrateur peut modifier ces règles à ses risques et périls, compte tenu de leur couplage avec le moteur d’affichage.

Le traitement PostCSS retire les sélecteurs vides et les blocs devenus vides, puis omet les feuilles sans règle utile. La déclaration d’ordre des couches est conservée. Les modèles et les feuilles sources gardent leurs sélecteurs vides et leurs commentaires pour servir de guides. [API PostCSS](https://postcss.org/api/)

## Organisation des styles du lecteur

L’ordre de priorité des déclarations normales est explicite.

```css
@layer elce {
  @layer base, defaults, admin, author;
}
```

| Couche | Contenu |
| --- | --- |
| `elce.base` | Placement, grille, défilement, ancrages et géométrie des scènes. Les règles produites pour une scène restent attachées à cette scène. |
| `elce.defaults` | Apparence livrée avec Elcé, y compris les valeurs par défaut du système Style. |
| `elce.admin` | Feuilles du thème administrateur choisi, appliquées dans la portée du lecteur. |
| `elce.author` | Choix d’apparence du document, des pages et des blocs de contenu, puis réglages auteur étendus. |

Les styles statiques des items, **placement compris**, sont exprimés par des classes et des feuilles CSS. Les styles appliqués directement aux items par CodPlay sont réservés aux propriétés animées. Le détail de ces animations est interne au moteur. La définition des animations CodPlay pour Elcé fait l’objet d’une étude distincte.

Dans Learning, certaines règles mélangent déjà géométrie et habillage. Le raccord consiste à les répartir selon leur rôle. Il faut aussi exploiter la provenance fournie par le résolveur d’apparence. Une valeur issue des défauts de l’application relève de `defaults`. Un choix de l’auteur, y compris lorsqu’il est hérité d’une cible parente, conserve sa priorité dans `author`. Réinitialiser un choix local retire l’exception et retrouve la valeur héritée ou celle du thème applicable. Les déclarations CSS hors couche et les usages existants de `!important` demandent une vérification lors de la migration, car ils ont leurs propres règles de priorité. [CSS du layout Learning](../src/mods/learning/reading/learning-layout-style.ts) · [Résolveur d’apparence](../src/domain/appearance/appearance-resolver.ts) · [Cascade CSS](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40layer)

## Prévisualisation et diffusion

Une édition CSS valide remplace à chaud la feuille de la couche `admin` dans le lecteur déjà monté. La même instance conserve la page active, la position de lecture et les animations en cours. Le changement de thème depuis **Général** utilise cette même mise à jour de la feuille. Une erreur de syntaxe signalée par PostCSS laisse la dernière version valide appliquée. Aujourd’hui, la synchronisation documentaire de Learning recrée le lecteur. Une modification de thème doit passer par la mise à jour de la feuille seule. [Session de prévisualisation Learning](../src/mods/learning/preview/learning-preview-session.ts)

Learning est le premier périmètre proposé pour valider le raccord. Sa prévisualisation et son export Sighty réutilisent déjà le même constructeur de scénario. L’export doit intégrer la version du thème présente au lancement dans la feuille du lecteur. SCORM reprend le paquet Sighty et sa feuille. Quiz Hunt possède son propre assemblage des styles. [Constructeur Learning](../src/mods/learning/reading/learning-player.ts) · [Export Sighty](../specs/sighty-export-spec.md) · [Export SCORM](../specs/scorm-export-spec.md) · [Constructeur Quiz Hunt](../src/mods/quiz-hunt/reading/quiz-hunt-scenario-builder.ts)

Un essai avec le compilateur actuel a confirmé qu’il refuse un `@import` après une déclaration d’ordre `@layer` placée directement dans la feuille. Importer d’abord une feuille d’ordre qui déclare les quatre sous-couches sous `elce`, puis importer les autres feuilles dans leurs couches, conserve la déclaration. L’essai a également confirmé que le compilateur laisse passer les sélecteurs vides, d’où la passe PostCSS dédiée. La mise à jour à chaud reste à vérifier dans le lecteur. [Compilateur de feuilles de scène](../../codplay/tools/scene-export/stylesheet-compiler.mjs) · [Règle CSS `@import`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40import)

## Réglages auteur étendus

Dans une étape ultérieure, chaque accès Style existant pourra proposer des réglages interactifs plus détaillés. L’auteur garde une interface de réglage et peut saisir du CSS dans une zone dédiée à portée limitée. Les fichiers de thème administrateur restent édités par l’administrateur.

## Vérifications de la première étape

1. Choisir deux thèmes différents dans **Général** pour deux documents du même auteur de test. Rouvrir les documents et retrouver leurs sélections. Vérifier également le rendu d’un document sans thème.
2. Partir d’un modèle vide. Vérifier qu’aucune feuille admin vide n’est produite et que l’ordre des couches est présent.
3. En cours de lecture, modifier la feuille admin et vérifier que le rendu change avec la même instance du lecteur. Tester une erreur de syntaxe, sa correction puis le retrait du thème.
4. Appliquer le thème à une Carte, modifier sa couleur depuis Style et réinitialiser ce choix. Vérifier que la Carte retrouve l’apparence du thème.
5. Ouvrir les exports Sighty et SCORM et vérifier qu’ils reproduisent le thème sélectionné au lancement de l’export.
