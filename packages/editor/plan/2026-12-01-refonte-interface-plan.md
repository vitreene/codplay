# Refonte de l'interface des panneaux — plan

Statut : **Fixe** (accepté par l'utilisateur, 2 déc.). Les actions 1 à 3 peuvent démarrer en parallèle
du modèle de segments ; la section « Répétition » de la boucle s'écrit sur leurs briques. Les décisions acceptées viennent de la revue de la maquette (canevas privé :
<https://claude.ai/code/artifact/23deb332-011a-4657-bcbb-874fd997233b>, non contractuel : les règles utiles
sont recopiées ci-dessous).

**Objectif.** Un rendu plus professionnel des panneaux latéraux : menu gauche, Décor (Forme, Texte,
Média), capsule, chutier, barre du haut ; couleur et police plus complètes.

Étude des candidats couleur : [notes](./notes/2026-12-01-selecteur-couleur-candidats.md).
Contrats concernés : [intégration V2](../specs/editor-v2-integration-spec.md),
[interpolation du décor](../specs/decor-style-interpolation-spec.md),
[présentation des items](../specs/item-presentation-spec.md).

## Décisions acceptées (utilisateur)

- **U-1.** Des **curseurs** plutôt que des champs numériques ; la valeur reste lue dans une pastille.
- **U-2.** Un **onglet** se distingue d'une **propriété** : onglet = picto au-dessus du libellé ; titre de section
  en petites capitales ; libellé de propriété petit, valeur à droite.
- **U-3.** **Aucune unité « cqw » visible.** Le modèle garde le cqw ; le nombre seul est affiché à la frontière
  de l'interface (règle du projet : longueurs auteur en cqw).
- **U-4.** **Aucune phrase d'aide sous une action.** Aide par `title`, ou par une aide ancrée.
- **U-5.** **Une seule taille de picto : 18 px**, libellé de 11 px en dessous, même format pour les onglets et
  toutes les tuiles (Cadrage, type de capsule, Créer).
- **U-6.** Média : le repositionnement se fait **sur la scène** ; le panneau ne garde que Cadrage (Couvrir, Contenir)
  et le fichier.
- **U-7.** Chutier : **liste compacte avec vignette**.
- **U-8.** Texte : Style et Couleur en tête, puis Contenu, puis Police et Taille.
- **U-9.** Capsule : **deux onglets**, Grille et Lecture.
- **U-10.** Barre du haut : opérations de fichier, Annuler, Rétablir. L'onglet « Outils » devient « Créer » ; **son
  contenu sera revu plus tard** (options jugées obscures) : hors de ce plan.
- **U-11.** Thème clair et sombre : **hors du design, réservé à la fabrication**. Les jetons sont conçus pour porter
  deux thèmes ; la palette claire se définit à la fabrication.
- **U-12.** Couleur : **réutiliser un projet existant** (ou le dupliquer ici), ne pas en construire un.

## Décisions (O-1 à O-8, toutes tranchées)

- **O-1 et O-2 : tranchées** par le [plan du paquet couleur](./2026-12-01-degrades-et-module-couleur-plan.md) : le
  cœur de Colorshot est dupliqué dans un paquet `@codplay/color` ; les dégradés sont des chaînes canoniques conformées
  par ce paquet ; **ACE et CodPlay restent inchangés**.
- **O-3. Format de stockage.** Garder `oklch(L C H [/ A])`, comme aujourd'hui (le navigateur l'interprète au rendu).
- **O-4. Police** (tranchée, 2 déc.) : sous-plan plus tard ; l'action 9 l'attend. `Source Serif Pro` n'existe
  plus chez Google Fonts (`Source Serif 4`).
- **O-5. Éléments de la maquette sans équivalent actuel** (tranchée, 2 déc.) : retirés tant que la fonction
  n'existe pas (état « Enregistré », raccourcis clavier, export, dupliquer, recherche, renommage de scène).
- **O-6. Pastille de valeur** (tranchée, 2 déc.) : lecture seule ; le curseur règle.
- **O-7. Aide** (tranchée, 2 déc.) : simple `title`.
- **O-8. Libellés des onglets** (tranchée, 2 déc.) : Forme, Texte (fusion de `typo` et `content`), Média, Presets, CSS.

## Actions, dans l'ordre

Chaque action : tests d'abord (fixtures propres), puis `tsc`, build, validation dans Safari, revue manuelle de
l'utilisateur ; **spec mise à jour après validation seulement**. Aucune modification de `packages/codplay`.

0. **Étude couleur (aucun code produit).** Menée par le
   [plan du paquet couleur](./2026-12-01-degrades-et-module-couleur-plan.md) (actions 0 et 1). Elle précède les
   actions 7 et 8 ci-dessous.
1. **Jetons de style.** Un fichier de variables (couleurs, hauteurs de ligne, rayons, échelle de texte) ; remplace les
   couleurs en dur des quatre feuilles (`app-layout.css`, `decor-editor.css`, `capsule-editor.css`, `media-bin.css`,
   une cinquantaine). Taille de picto en constante de config. Prévu pour deux thèmes (U-11).
   *Accepté si :* plus de couleur en dur dans ces feuilles ; aucune différence visuelle dans Safari.
   **Fait (2 déc.)** : `src/ui/style-tokens.css` (échelles neutre, accent, ambre et rouge, voile et ombre,
   rayon `sm`, texte `xs`), importé par `app-layout.tsx` ; 49 couleurs, 12 rayons et 2 tailles de texte
   remplacés ; `tests/ui/style-tokens.spec.ts` (aucun littéral de couleur dans les quatre feuilles, chaque
   jeton utilisé est défini). Safari : l'empreinte des couleurs calculées de tout le DOM est identique avant
   et après dans quatre états (scène, palette d'un item, onglet Capsule, chutier). Revue manuelle à faire :
   survol et focus ne sont pas couverts par l'empreinte. Hauteurs de ligne : une seule valeur propre aux
   feuilles (`160px`, hors échelle de texte), non tokenisée.
2. **Briques communes**, nouveau dossier `src/ui/` : ligne de propriété, curseur avec pastille, sélecteur segmenté,
   tuile picto-libellé, bande d'onglets, pastille de couleur, liste déroulante. Un seul jeu de classes CSS ;
   constructeurs DOM pour la palette et la capsule, composants fins pour le TSX. Pictos : `icons.ts` à 18 px.
3. **Palette du Décor** (`default-palette.ts`, `palette-panel.ts`, `render.ts`, `decor-editor.css`) : onglets avec
   picto ; longueurs en curseurs ; panneau Texte fusionné dans l'ordre U-8 ; Média avec tuiles de cadrage ;
   phrases d'aide déplacées en `title`. Conserver : états « modifié » (point ambre), valeur mixte en
   multi-sélection, « hériter », valeurs par défaut des curseurs.
4. **Capsule** (`capsule-editor/mount.ts`, `timing-section.ts`, CSS) : onglets Grille et Lecture ; tuiles de type.
5. **Chutier** (`app/media/media-bin.tsx`, CSS) : liste compacte avec vignette ; états absent et import en cours.
6. **Barre du haut et menu gauche** (`app/layout/app-layout.tsx`, `app-layout.css`, `editor-menu-region.tsx`) :
   nouvelle ligne de grille ; Annuler et Rétablir et les opérations de scène y migrent ; onglets Scène, Créer,
   Chutier. Seuls les éléments retenus en O-5.
7. **Sélecteur de couleur** (après 0 et 2), vue DOM sur l'état du [paquet couleur](./2026-12-01-degrades-et-module-couleur-plan.md), dossier `src/decor-editor/color-picker/` : modes HEX, RGB, HSL, OKLCH,
   transparence, pipette, couleurs du document (déduites des décors, sans nouveau stockage). Remplace
   `<input type="color">` et le circuit de `color-adapter.ts` : **un seul circuit de conversion**.
8. **Dégradés** : vue des dégradés dans le sélecteur, après les actions 4 et 5 du plan du paquet couleur.
9. **Sélecteur de police** : seulement après O-4.

Ordre recommandé : le [paquet couleur](./2026-12-01-degrades-et-module-couleur-plan.md) (ses actions 2 à 5, logique
pure sans écran) peut précéder tout ; puis 1 et 2 (jetons, briques) ; puis **7, le sélecteur de couleur, avant 3 à 6**
(les panneaux), pour que leurs pastilles de couleur ouvrent directement le nouveau sélecteur ; 3 à 6 sont ensuite
indépendantes entre elles ; 8 et 9 plus tard.

## Invariants

- Aucune logique dans le rendu ; constantes en config ; fichiers courts ; DRY.
- Longueurs et données sauvegardées en cqw ; **aucune mesure physique enregistrée**.
- Pas de `getBoundingClientRect` pour mesurer un item.
- Les composants restent de vrais éléments accessibles (`button`, `input`, `label`).
- Comportements déjà validés conservés : multi-sélection, « modifié », annulation d'une édition (Échap), commit à la
  fin d'interaction.
- Aucun usage du terme `shell`.

## Acceptation générale

Tests verts, `tsc` et build propres ; validation dans Safari de chaque panneau, panneau par panneau ; revue manuelle
de l'utilisateur ; puis une spec propriétaire de l'interface (à créer, aucune n'en est propriétaire aujourd'hui) et
mise à jour des specs touchées.
