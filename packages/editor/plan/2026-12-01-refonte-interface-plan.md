# Refonte de l'interface des panneaux — plan

Statut : **Fixe** (accepté par l'utilisateur, 2 déc.). Les actions 1 à 3 peuvent démarrer en parallèle
du modèle de segments ; la section « Répétition » de la boucle s'écrit sur leurs briques. Les décisions acceptées viennent de la revue de la maquette (canevas privé :
<https://claude.ai/code/artifact/23deb332-011a-4657-bcbb-874fd997233b>, copie locale de travail : dossier
`panneaux/project` de la session) : **la maquette se réalise à l'identique**.

**Objectif.** Un rendu plus professionnel des panneaux latéraux : menu gauche, Décor (Forme, Texte,
Média), capsule, chutier, barre du haut ; couleur et police plus complètes.

Étude des candidats couleur : [notes](./notes/2026-12-01-selecteur-couleur-candidats.md).
Contrats concernés : [intégration V2](../specs/editor-v2-integration-spec.md),
[interpolation du décor](../specs/decor-style-interpolation-spec.md),
[présentation des items](../specs/item-presentation-spec.md).

## Décisions acceptées (utilisateur)

- **U-0. Adaptation exacte, sans écart** (utilisateur, 2 déc.). Deux cas. (a) Une fonction **déjà présente** se
  réalise à l'identique du canevas : structure, dimensions, couleurs, libellés. (b) Un élément du canevas qui
  présente une fonction **non implémentée** reste **latent, à faire** (rien n'est inventé à sa place). Les
  décisions U-x et O-x ci-dessous s'ajoutent. Tout autre écart est un défaut. Deux canevas qui divergent sur un
  détail : le canevas de la fenêtre (`Main`) l'emporte, sans question.
- **U-13. Choix en onglets à soulignement ; tuiles en grille bord à bord** (utilisateur, 2 déc.). Les gros boutons
  visés sont les **choix** à deux ou trois options en boîtes pleine largeur (Décor | Capsule, Répartition, Durée,
  Libre | Grille) : ils deviennent des **onglets à soulignement** (texte seul, 2 rem, accent sous le choix :
  `ui-choice`). Les **tuiles** gardent le format des canevas, **le picto au-dessus du libellé**, mais en **grille
  régulière bord à bord** : cellules jointives séparées d'un filet, sans espace, la choisie en accent
  (`ui-tile-grid`, `ui-tile`). Tout le reste reste comme au canevas : actions (Nouvelle scène, Replacer
  automatiquement, Afficher les zones), onglets de panneau à picto, bascules d'icônes, zone de dépôt du chutier.
  Libellé : « Gouttière », non « Écart ».
- **U-0 bis. Unités relatives** (utilisateur, 2 déc.). Aucune valeur absolue pour un élément mobile : les longueurs
  du canevas (px) se convertissent en `rem` (÷ 16), les positions s'ancrent par formule sur des variables
  partagées ; le pixel ne reste que pour les filets de 1 à 2 px et les mesures transitoires. **Pas de `rem`
  fractionnaire sur un élément de layout** (colonnes, barres, panneaux, popups : valeur entière, ex. 248 px →
  16rem) ; un contrôle (onglet, tuile, ligne, bouton) n'a pas de hauteur fixe, il se dimensionne par son contenu et
  son espacement (≈ le canevas à 3 px près). Les fractions restent permises pour l'espacement, le texte, les
  icônes, les rayons et les petites formes.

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
   **Fait en partie (2 déc.)** : `src/ui/icons.ts` (déplacé de `decor-editor/`, picto 18 px, quatre pictos de type de
   capsule ajoutés), `tab-strip.ts` (bande d'onglets, rôles `tablist` et `tab`), `tile.ts` (tuile et état actif),
   `ui.css`, `tests/ui/bricks.spec.ts`. La palette et la capsule les emploient. **Reste** : ligne de propriété,
   curseur avec pastille, pastille de couleur, liste déroulante (encore dans le rendu de la palette).
3. **Palette du Décor** (`default-palette.ts`, `palette-panel.ts`, `render.ts`, `decor-editor.css`) : onglets avec
   picto ; longueurs en curseurs ; panneau Texte fusionné dans l'ordre U-8 ; Média avec tuiles de cadrage ;
   phrases d'aide déplacées en `title`. Conserver : états « modifié » (point ambre), valeur mixte en
   multi-sélection, « hériter », valeurs par défaut des curseurs.
   **Fait en partie (2 déc.)** : onglets en tuiles picto 18 px sur libellé 11 px (`icon` de chaque panneau,
   six pictos ajoutés à `icons.ts`) ; libellés O-8 (Forme, Texte, Média, CSS, Presets) ; panneau Texte fusionné
   dans l'ordre U-8, avec titres de section en petites capitales (`section` d'un champ) ; épaisseur, rayon et
   padding en curseurs, valeur lue dans une pastille en lecture seule (O-6), « — » pour une valeur non
   partagée ; bornes des curseurs dans l'échelle de saisie de `css-value-format.ts` (cqw ÷ 0,25), aucune
   unité cqw visible. Preuves : `tests/decor-editor-render.spec.ts` (quatre tests), trois tests d'intégration
   adaptés ; Safari : onglets et panneaux Forme et Texte rendus. **Reste** : tuiles de cadrage du panneau
   Média (Couvrir, Contenir) ; vérifier qu'aucune phrase d'aide ne reste hors `title` ; extraire les briques
   (ligne de propriété, curseur et pastille, tuile, bande d'onglets) dans `src/ui/` pour la capsule
   (action 4) ; revue manuelle.
   *Mise à jour (2 déc., suite)* : tuiles de cadrage faites (`icon-select` avec `label` et `fallbackValue`) ; aucune
   phrase d'aide ne reste hors `title` dans la palette ; l'aide de l'import du chutier est passée en `title`.
   *Refait à l'identique de `Decor-forme`, `Decor-texte` et `Main`* (2 déc., unités en rem) : panneau à fleur de page ;
   en-tête (type et libellé de l'élément : `ItemIdentity`, passé par le pont, libellé partagé `itemDisplayLabel`) ;
   barre de position (« Keyframe 2 · 4,70 s », « Instant · 1,25 s » pour un décor temporaire, « Décor initial »,
   compte des propriétés modifiées) ; onglets Forme, Texte, Presets, CSS ; sections groupées (une section sans champ
   offert disparaît avec son titre) ; point ambre après le libellé d'une valeur modifiée ; bouton pastille de couleur
   (sélecteur natif, hex, opacité) ; curseur sur deux lignes (libellé et pastille de valeur, piste remplie jusqu'à la
   valeur) ; interrupteurs ; bascules segmentées (gras et italique, alignement) ; fonte montrée dans sa propre fonte
   avec chevron ; contenu en zone de texte ; tuiles de cadrage sur trois colonnes. Preuves :
   `tests/decor-editor-render.spec.ts`, `decor-editor-identity.spec.ts`, `tests/app/item-identity.spec.ts` ; Safari :
   onglets Forme et Texte d'un texte. **Latent, à faire (U-0 b)** : « Réinitialiser » (remise à l'héritage de toutes les
   propriétés modifiées), chevron de repli d'une section, sélecteur de fonte (action 9), sélecteur de couleur
   (action 7, le natif reste), vignette de l'image dans l'en-tête. **Fait ensuite (2 déc.)** : section Fichier du média (nom et
   dimensions, `InfoField`, `mediaOf` du pont) et onglet Pose (plan des transformations).
   Le bouton « hériter » (+) par propriété, absent des canevas, est conservé : c'est une fonction existante.
4. **Capsule** (`capsule-editor/mount.ts`, `timing-section.ts`, CSS) : onglets Grille et Lecture ; tuiles de type.
   **Fait (2 déc.)** : onglets Grille (type en six tuiles sur trois colonnes, grille et gouttières en curseurs avec
   pastille de valeur (l'aperçu de la grille est masqué, `CAPSULE_GRID_PREVIEW_VISIBLE`, car la grille se voit sur la capsule de
   la scène ; à retirer si aucun cas ne l'exige), « Replacer automatiquement » en bouton à contour) et Lecture (répartition et durée en choix
   segmentés avec leur aide en `title`, transitions Entrée et Sortie en menus) ; en-tête de l'inspecteur (glyphe,
   type, « 3 éléments · Rangée 1 × 3 ») et commutateur Décor | Capsule en boîte segmentée, propres à la région et
   communs à tous les éléments (`InspectorHeader`, `inspectorHeader`) ; l'en-tête de la palette est retiré, sa
   barre de position reste ; pictos des canevas (formes, texte, étoile, code, types de capsule, cadrages,
   alignements) ; briques partagées `src/ui/fields.ts` (section, curseur, choix segmenté, menu) et classes
   `ui-range`, `ui-pill`, `ui-select`, `ui-segmented`, `ui-outline-button` que la palette Décor utilise aussi.
   Preuves : `tests/capsule-editor/*` (dont trois tests nouveaux), `tests/app/decor-inspector-state.spec.ts`,
   `tests/decor-editor-render.spec.ts` ; Safari : capsule d'une rangée, onglets Grille et Lecture. **Latent
   (U-0 b)** : le pas −/+ des pistes (remplacé par le curseur, plage 1 à 32, plus large que les 8 de la maquette
   pour ne rien retirer à l'auteur). Revue manuelle à faire.
5. **Chutier** (`app/media/media-bin.tsx`, CSS) : liste compacte avec vignette ; états absent et import en cours.
   **Fait (2 déc.)** : lignes compactes (vignette 1,75 rem), pastille d'état, import en cours en liste
   (`#editor-media-pending`), aide d'import en `title` ; `tests/app/media/media-bin.spec.ts`. Safari vérifié.
   **Refait à l'identique de `Main` et `Menu-gauche`** (2 déc.) : bouton d'import en pointillés « Importer des
   médias », genres avec titre et compte, lignes de 2,25 rem (vignette, nom, dimensions ou `SVG`, pastille
   `Fichier absent`), import en cours dans son encadré ; unités en rem. **Latent** : progression en pourcentage
   (le catalogue n'en donne pas), durée d'une vidéo, ligne du média de l'élément sélectionné, filtre par genre
   (les genres sont déjà groupés). Revue manuelle à faire.
6. **Barre du haut et menu gauche** (`app/layout/app-layout.tsx`, `app-layout.css`, `editor-menu-region.tsx`) :
   nouvelle ligne de grille ; Annuler et Rétablir et les opérations de scène y migrent ; onglets Scène, Créer,
   Chutier. Seuls les éléments retenus en O-5.
   **Fait (2 déc.)**, d'après `Menu-haut` et `Menu-gauche` (valeurs relevées dans les canevas, vérifiées en style
   calculé dans Safari) : barre de 48 px (marque, menus **Fichier** et **Édition** déroulants, titre de la scène avec
   l'état de sauvegarde existant précédé du point de couleur, Annuler et Rétablir 32 px) ; menu gauche de 16rem
   (248 px de `Main`, arrondi à l'entier) et panneau droit de 20rem ; onglets Scène, Créer, Chutier en libellé seul (40 px) ; onglet
   Scène : bouton « Nouvelle scène » puis liste des scènes (52 px, la courante en surbrillance) ; onglet Créer : titre
   « Éléments » et tuiles 54 px sur deux colonnes ; jetons de couleur remplacés par ceux des canevas
   (`style-tokens.css`). Règles d'affichage en fonctions pures (`menu-state.ts`) ; briques Remix `IconButton`,
   `Tile`, `TabStrip` (`src/ui/bricks.tsx`) sur les mêmes classes `ui-*` que les briques DOM. Preuves :
   `tests/app/top-bar.spec.ts`, `menu-tabs.spec.ts`, `scene-switching.spec.ts`, `tests/ui/bricks.spec.ts`.
   **Latent, à faire (U-0 b)** : menu Affichage (aucun canevas n'en donne le contenu) ; entrées
   Ouvrir une scène, Supprimer l'élément (la suppression d'un élément vit dans la timeline : un second chemin
   serait un circuit parallèle) ; vignette et durée/date d'une scène, bouton « ⋯ » d'une scène (le résumé d'une
   scène n'a que `id`, `title`, `revision`) ; tuile Média ; « Placé dans », « Mode d'édition », bascules (contenu
   de Créer revu plus tard, U-10) ; Dupliquer, Renommer, Exporter, recherche, « Enregistré » et raccourcis autres
   que ⌘Z et ⇧⌘Z (O-5). **À auditer à l'identique** (U-0 a) : plus rien d'identifié côté panneaux ; la timeline n'a pas de canevas et garde sa
   palette. Revue manuelle à faire.
7. **Sélecteur de couleur** (après 0 et 2), vue DOM sur l'état du [paquet couleur](./2026-12-01-degrades-et-module-couleur-plan.md), dossier `src/decor-editor/color-picker/` : modes HEX, RGB, HSL, OKLCH,
   transparence, pipette, couleurs du document (déduites des décors, sans nouveau stockage). Remplace
   `<input type="color">` et le circuit de `color-adapter.ts` : **un seul circuit de conversion**.
8. **Dégradés** : vue des dégradés dans le sélecteur, après les actions 4 et 5 du plan du paquet couleur.
9. **Sélecteur de police** : le [plan des polices](./2026-12-02-polices-plan.md) (O-4 tranchée). **Fait (2 déc.)** :
   liste et fichiers d'Elcé (16 familles, une règle `@font-face` par face, installées au démarrage), champ `font`
   de la palette (bouton dans la fonte choisie), sélecteur en couche sur la palette d'après `Police` (recherche,
   ligne « Aa » et nom dans leur fonte, coche, aperçu du texte de l'élément) ; tests
   `tests/decor-editor-fonts.spec.ts` et `decor-editor-render.spec.ts` ; Safari : seize familles chargées, lignes
   dans leur fonte, aperçu. **Latent** : catégories et genre de chaque police (Elcé n'en porte pas) ; la
   ressource partagée (P-5). Revue manuelle à faire.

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
