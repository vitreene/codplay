# Anime.js Editor et Editor CodPlay : comparaison

Étude du 1er décembre 2026, à la demande de l'utilisateur. **Lecture seule, aucun plan ni code.**

## Sources et limites

- Le dépôt indiqué (`/Users/Rve/Projets/anime-editor/`) n'est **pas le code de l'éditeur** : c'est un projet vide qui
  installe `@animatorkit/editor` 1.0.1 (Julian Garnier), `animejs` 5, `tweaks` 1.0.0, et les analyseurs `acorn`.
- Matériaux utilisés : README du paquet, **`docs/agents.md`** (règles officielles pour écrire du code éditable), les
  typings publics, et la **documentation publique** (animejs.com/documentation/editor : interface, timeline, raccourcis,
  versions, easings, couleurs, valeurs éditables).
- **Licences.** L'Editor License interdit de « modifier, copier, adapter, rétro-concevoir ou créer des œuvres dérivées » ;
  la licence de Tweaks ajoute « décompiler, dé-minifier, embellir » et limite l'usage au non commercial. **Le code
  (`editor.js`, 315 ko minifié) n'a pas été lu.** La comparaison porte sur le **comportement documenté** ; aucune idée
  ci-dessous ne suppose de reprendre leur code.
- **Observé ensuite** : l'éditeur a été lancé sur un banc d'essai et regardé dans Safari (section 7). Le code reste non
  lu ; l'observation porte sur cette session, une animation et une timeline de démonstration.

## 1. Deux objets de nature différente

| | Anime.js Editor | Editor CodPlay |
|---|---|---|
| Vérité | le **code source** de l'auteur | le **document de scène** (SQLite), compilé en scène CodPlay |
| Édition | modifie les valeurs littérales d'appels `animate`, `createTimeline`, `utils.set`, `createLayout` | modifie un modèle : items, capsules, zones, décors, médias, KF |
| Sauvegarde | réécrit **uniquement les valeurs modifiées** dans le source (mise en forme et commentaires conservés) ; analyse syntaxique (acorn) | persistance du document ; aucune écriture de code |
| Identité | un **`id` littéral** unique par appel, écrit à la main | identifiants documentaires générés |
| Contraintes sur l'auteur | pas de fonctions, pas de config calculée ou partagée, `tl.init()`, ids stables (`docs/agents.md`) | aucune : le Builder produit le code |
| Cible | une page web quelconque (DOM, SVG, objets JS, Three.js) | des scènes CodPlay |
| Installation | greffon de dev (Vite) ou serveur de sauvegarde, jamais en production | application autonome |
| Historique | undo et redo fins, **versions** alternatives (V1, V2… face à `SAVED`), retour par ligne | undo et redo sur snapshots, 100 pas, pas de versions |
| Modèle payant | éditeurs de stagger, random, onScroll, ressort, pas, irrégulier, **gizmo sur la page** réservés à « Editor Kit » | sélecteur de cadre et trajectoire dans l'éditeur |

## 2. La timeline

**Anime.js Editor (documenté)**

- La timeline montre **l'objet sélectionné** (animation, timeline, transition de layout), un à la fois.
- **Une ligne par propriété** : barre de segments, **keyframes en losanges**, sous une ligne de l'animation ; lignes
  dépliables ; barre de contrôles en haut, **colonne d'étiquettes à gauche**, repliable.
- Un « keyframe » est une **étape de tween d'une propriété** (`to`, `from`, `duration`, `delay`, `ease`, `composition`) ;
  les propriétés tournent en parallèle et indépendamment.
- Zoom (Cmd + molette, bouton), **ajustement à la sélection** (`;`), défilement horizontal (Shift + molette).
- Lecture : lecture, pause, relance, **boucle**, **plage de lecture (clamp)**, **vitesse lente**, saut de keyframe en
  keyframe, aimantation à la grille réglable (`Shift+G`, `Cmd` temporaire, `Shift` pour s'aimanter aux keyframes d'autres
  lignes).
- Sélection : clic, **Shift + clic**, **rectangle**, `Cmd+A` ; déplacement de la sélection entière ; **Alt + glisser =
  dupliquer** ; **copier et coller de keyframes** (décalages relatifs conservés), copier et coller des **paramètres d'un
  tween** ; flèches : pas de grille (×10 avec Shift, ÷10 avec Alt).
- **Redimensionner un segment met à l'échelle** sa durée **et les keyframes qu'il contient**.
- **Les positions relatives gardent leur forme** : déplacer `'+=200'` donne `'+=320'`, `'<'` donne `'<+=120'`, une
  étiquette donne `'Cards in+=120'`. Une étiquette se renomme et les positions qui l'utilisent suivent.
- Par ligne : **œil de coupure** (`muted: true`), **point de modification non sauvegardée**, clic pour revenir à la valeur
  du source.
- Édition au curseur de lecture : bouton losange « ajouter ou retirer un keyframe ici », `Shift+K` sur toutes les lignes
  sélectionnées.

**Editor CodPlay (specs et code)**

- Une ligne **par item** (arbre avec capsules, réordonnable) ; un KF est un **état de l'item à un instant** (pose ou décor,
  deux canaux), avec **transitions** nommées ou interpolées portées par le KF.
- Les **bornes** d'entrée et de sortie viennent du calcul de distribution des capsules ; elles sont **liées** (placées par
  la capsule) ou **verrouillées** (placées par l'auteur).
- Repères : **cues** (instants de la source média), **marqueurs** (pistes d'auteur, les KF peuvent s'y attacher), forme
  d'onde. Un **seul circuit d'aimantation** (seuil de 8 px, profils bureau et tactile).
- Zoom de 10 à 800 px par seconde, graduations adaptatives, **plage de lecture** (`PLAYRANGE`), suivi du curseur, masquage
  de piste, réordonnancement par glisser.
- **Une seule sélection** de KF ; clavier réduit à **Échap** et **Suppr** ; pas de copier-coller, de rectangle, de
  duplication au glisser, de boucle, de vitesse.
- `followResolvedBounds` met déjà à l'échelle les KF qui suivent une borne déplacée : **même idée que leur redimensionnement
  de segment**, sous une autre forme.

**Lecture** : leur timeline est **par propriété**, faite pour un développeur qui règle des tweens ; la nôtre est **par
item**, faite pour un auteur de scène qui pense en états. La différence est de fond, pas de finition.

## 3. L'interface

- **Outil injecté dans la page** : fenêtre d'édition **flottante** ou **dockée** (le site tourne dans un cadre à côté),
  bande de menu verticale à gauche (7 boutons : masquer, étendre, docker, état de sauvegarde, réglages, état, objets).
  L'éditeur peut se **masquer sans laisser de trace** (`Cmd+;`).
- **Fenêtre d'édition en trois dossiers** liés à la sélection : `Parameters` (paramètres de l'animation), `Target` (cibles
  et propriétés animées, valeur au curseur), `Tween` (paramètres du tween ou du keyframe). Lignes **estompées = valeur
  héritée** ; un crayon la surcharge.
- **Liste d'objets** par famille (animations, timelines, layouts, setters), point jaune si non sauvegardé.
- Réglages : **taille de l'interface** (`Cmd +` et `Cmd -`), statistiques (images par seconde, tweens actifs).
- Valeurs : **GUI en mode immédiat** (`Tweaks`, « Immediate mode API GUI library » : redessinée à chaque image), éditeur
  d'ease à **courbe cliquable avec poignées** et menu de types qui **garde les dernières valeurs**, couleur par pastille
  et champ texte (hex, rgb, hsl cités ; **ni OKLCH ni alpha documentés**).
- **Editor CodPlay** : application à régions fixes (menu, scène, panneau Décor, timeline, télécommande), interface **déclarative**
  (`PaletteConfig`) rendue en DOM, état par XState.

## 4. Ce qu'on peut en tirer (idées, pas du code)

| Idée | État chez nous |
|---|---|
| **Clavier de timeline** : `Shift+K` ajouter un KF, `Cmd+Shift+←/→` KF suivant ou précédent, flèches par pas, `;` ajuster | absent (Échap, Suppr) |
| **Sélection multiple** de KF, rectangle, `Cmd+A`, déplacement groupé | absent |
| **Copier-coller de KF** avec décalages relatifs, **Alt + glisser = dupliquer** | absent |
| **Copier-coller de transition ou d'ease** sur plusieurs KF | absent (lié au plan trajectoire et adoucissement) |
| **Boucle**, **vitesse lente** | absents ; la plage de lecture existe |
| **Ajuster la timeline à la sélection** | partiel : zoom sur la plage de lecture ; pas d'ajustement à la sélection |
| **Silencier une propriété** sans la supprimer | absent (la visibilité de piste existe) |
| **Versions** d'édition comparables avant sauvegarde | absent (undo seulement) |
| **Taille d'interface réglable**, masquage total | absent |
| **Éditeur d'ease à poignées** | choix délibéré plus simple : curseur à huit positions `in(n)` et `out(n)` |
| **Point « modifié » par ligne avec retour à la valeur** | déjà proche : point ambre de la palette ; pas de retour par clic |

Points où le projet **va plus loin** : capsules et distribution automatique du temps, zones et placement, bornes
d'entrée et de sortie, médias et cadrage, sélecteur de cadre et trajectoire gratuits (chez eux le gizmo est payant), un
plan de couleur avec OKLCH, alpha et dégradés.

## 5. Convergences avec ACE

- Leur écriture d'ease **`'out(3)'`, `'inOut(2.5)'`, `cubicBezier(…)`, `linear(…)`** est celle que ACE lit : le curseur
  d'adoucissement `in(n)` et `out(n)` s'y inscrit sans traduction.
- Leurs règles pour écrire du code éditable (`docs/agents.md`) recoupent les nôtres : valeurs littérales, propriétés
  explicites de départ et d'arrivée, aucune fonction.
- L'éditeur **impose ses règles au code** pour pouvoir le réécrire ; le nôtre **produit** le code depuis un document. C'est
  la raison pour laquelle nous n'avons ni identifiants à écrire, ni formes interdites.

## 6. Suites possibles (aucune lancée)

1. **Captures ou session d'usage** de l'Anime.js Editor pour comparer le visuel et les gestes, que cette étude n'a pas pu
   observer.
2. Un **plan « ergonomie de la timeline »** réunissant : clavier, sélection multiple, copier-coller, duplication au
   glisser, boucle et vitesse, ajustement. À arbitrer avec l'auteur : ces ajouts valent-ils pour un éditeur de scènes ?
3. Le chantier d'interface déjà planifié (jetons, briques communes, panneaux) peut s'appuyer sur la **fenêtre en trois
   dossiers à valeurs héritées estompées** comme point de comparaison, en gardant notre cascade de décor.

## 7. Observation directe de l'interface

Banc d'essai : `/Users/Rve/Projets/anime-editor/` (page statique, serveur de sauvegarde de l'éditeur, une animation en
boucle et une timeline de quatre enfants avec une étiquette). Regardé dans Safari Technology Preview. Rien n'a été
sauvegardé : le source du banc d'essai est inchangé.

**Ce qui est à l'écran**

- **Bande de menu verticale** à gauche, sept pictos seuls, sans libellé ; un compteur et un point jaune signalent les
  modifications non sauvegardées.
- **Timeline en bande basse** posée sur la page : barre de contrôles centrée (début, lecture, relance, temps en ms avec
  réglage de vitesse, boucle, deux crochets de plage, aimant de grille), zoom et ajustement à droite ; colonne
  d'étiquettes à gauche avec un **œil par ligne** ; graduations adaptatives ; trait rouge pour la tête de lecture, trait
  pointillé pour la fin.
- **Couleur par nature d'objet** : **vert citron** pour une animation, **orange** pour une timeline et ses étiquettes,
  **ocre** pour ses enfants ; la sélection s'éclaircit et affiche des **poignées de redimensionnement** aux deux bouts.
  Une boucle est dessinée en **deux itérations** consécutives avec le symbole infini.
- Une propriété apparaît en **ligne sous son animation** avec ses keyframes en losanges reliés par un fil.
- **Fenêtre d'édition flottante** à droite, **sans onglets** : dossiers repliables (`Target`, `Parameters`, `Children
  default` pour une timeline). Libellé muet à gauche, valeur à droite en **police à chasse fixe**, une **prise de
  glissement** dans le champ pour faire varier la valeur à la souris, des chevrons haut et bas, un **aperçu de courbe**
  pour l'ease, un **losange** par propriété pour poser un keyframe. Les valeurs **héritées sont estompées** avec un
  **crayon** pour les surcharger. Les valeurs modifiées passent au **jaune avec un point**.
- **Fenêtres d'accompagnement** de même style : liste d'objets (Setters, Animations, Timelines) et fenêtre « Save »
  (SAVE, REVERT, sélecteur de version V1, plus, corbeille).

**Rendu et entrées (conséquence du mode immédiat de Tweaks)**

- L'interface ne se redessine que **si l'onglet est visible** : onglet masqué, aucune image, aucune entrée prise en
  compte.
- Un clic n'est pris en compte que si **le bouton reste enfoncé sur au moins une image** : une pression instantanée
  (comme celle d'un outil d'automatisation) est perdue. À garder en tête pour tout test automatisé.
- Un clic automatisé a déplacé une poignée et changé une durée de 800 à 880 ms (modification non sauvegardée, signalée en
  jaune, annulée par « Revert changes » ; source resté identique). L'outil est fait pour être manipulé à la main.

**Lecture pour la comparaison**

- La couleur par nature d'objet est un **repère de lecture immédiat** que notre timeline n'a pas (items, capsules, repères
  se distinguent par leur forme, pas par une teinte).
- L'absence d'onglets au profit de **dossiers repliables liés à la sélection** est cohérente avec une fenêtre étroite et
  flottante ; notre panneau Décor, fixe et plus haut, garde des onglets.
- Le motif **valeur estompée avec crayon pour surcharger** correspond à notre cascade de décor (`hériter`,
  non défini) ; il est plus lisible que notre libellé de champ « non défini ».
- La **prise de glissement dans le champ numérique** et l'**aperçu de courbe cliquable** sont deux gestes que nos curseurs
  à pastille et notre curseur d'adoucissement reprennent sous une autre forme.

## 8. Examen détaillé de la timeline

Manipulée dans Safari sur le banc d'essai (timeline « Hero intro » : un titre, une étiquette, deux enfants à propriétés
animées), gestes envoyés avec le bouton maintenu plusieurs images. Chaque modification a été annulée ensuite (bouton
REVERT) ; le source du banc d'essai est resté identique (empreinte inchangée).

### 8.1 Structure et densité

- Fenêtre flottante ancrée en bas (1284 × 300 px sur une page de 1304 px), contenu défilant, **colonne d'étiquettes
  collante** de 274 px et **règle collante** de 21 px.
- **Lignes de 21 px, pas de 23 px** (2 px d'écart) : très dense. Nos lignes font 28 px (item), 24 (capsule), 20
  (marqueurs), 44 en profil tactile.
- Zones cliquables : poignées de redimensionnement de **3 × 15 px**, keyframes de **21 × 21 px**, poignée de lecture de
  3 px sur toute la hauteur. Le losange visible est plus petit que sa zone.
- Types de ligne : objet (timeline), enfant (segment, dépliable), **étiquette** (repère 22 × 22 px, avec sa ligne
  d'étiquette), **propriété** (keyframes reliés). La couleur dépend de la nature de l'objet.
- **Le segment parent et ses propriétés sont deux lignes distinctes** : la barre du parent n'affiche pas les keyframes,
  elles ne vivent que sur les lignes de propriété.
- Une boucle est déroulée en **itérations visibles**, la dernière marquée par le symbole infini.

### 8.2 Gestes mesurés

| Geste | Résultat |
|---|---|
| Glisser un segment de 80 px | décalage de **200 ms exactement** (aimantation à la grille) ; la position passe de `'Cards in'` à **`'Cards in+=200'`**, forme relative conservée ; l'enfant placé en `'<+=200'` **suit** et allonge la timeline |
| Tirer le bord droit de −60 px | durée 700 → **550** ms (pas de 50 ms à ce zoom) |
| Cliquer un keyframe | dossier `Tween` : `property`, `from` (estompé, hérité du précédent), `to`, `duration` (de l'étape entrante), `delay`, `ease` (aperçu), `composition`, `muted` ; le fil entre deux keyframes se **courbe selon l'ease** de l'étape sélectionnée |
| Rectangle sur la grille vide | les **6 keyframes** passent en sélection, les lignes et le segment parent s'éclairent ; la fenêtre d'édition se réduit à son titre |
| Glisser un des 6 keyframes de −70 px | **les six se déplacent ensemble** de −66 px, écarts conservés |
| Annuler, rétablir, annuler (`Cmd+Z`, `Cmd+Shift+Z`) | positions restituées exactement à chaque pas : historique **au grain du geste** |
| Copier un keyframe, coller (`Cmd+C`, `Cmd+V`) | un keyframe ajouté **à la tête de lecture** ; annulé d'un pas |
| `Cmd` + molette | **zoom centré sur le pointeur** (graduations de 20 ms après quatre crans), barre de défilement horizontale |
| `;` | **ajuste** la timeline à la largeur (curseur de zoom 9,3 → 4,4) |
| Clic droit sur un segment | menu avec **pictos et raccourcis affichés** : Add property `⇧N`, Copy parameters `⌥⌘C`, Minimize selected row `⇧E`, Clamp to segment `⇧C`, Go to start `⇧⌘←`, Go to end `⇧⌘→`, Delete animation `⌫` |
| Temps affiché | clic : **trois vitesses** (lente, normale, rapide) en petit menu au-dessus |
| Œil d'une ligne | la ligne **s'estompe** (keyframes grisés) et compte comme **modification non sauvegardée** (`muted: true`) |
| `Shift+K` | sans effet dans mon essai : à reprendre avec une ligne de propriété sélectionnée |

### 8.3 Suivi des modifications

Un **point par ligne**, un **point par objet** dans la liste, un **compteur** sur la bande de menu, une fenêtre « Save »
(SAVE, REVERT, version). Le retour à la valeur sauvegardée est **un clic**, par ligne ou global, et restitue aussi
durées, positions et coupures.

### 8.4 Comparaison avec notre timeline

| Sujet | Anime.js Editor | Editor CodPlay |
|---|---|---|
| Granularité de la ligne | une ligne **par propriété** d'un tween | une ligne **par item** |
| Ce que représente un keyframe | une étape entre deux valeurs d'une propriété | l'état complet d'un item à un instant, deux canaux |
| Sélection | multiple : clic, Shift, rectangle, tout | un seul KF ou marqueur |
| Déplacement | groupé, aimanté à la grille, Alt pour dupliquer | un KF, aimanté aux repères (8 px) et quantifié (100 ms) |
| Redimensionnement | met le contenu à l'échelle | les KF qui suivent une borne sont remis à l'échelle (`followResolvedBounds`) |
| Positions relatives | forme conservée au glisser (`'+=200'`, `'<'`, étiquette) | bornes **liées** ou **verrouillées**, placement par la capsule |
| Étiquettes | repère renommable, les positions qui l'utilisent suivent | marqueurs d'auteur, les KF s'y attachent |
| Zoom | molette avec `Cmd`, curseur, ajustement `;` | molette avec `Ctrl` ou `Cmd`, pincement, zoom sur la plage |
| Plage de lecture, boucle, vitesse | trois | plage de lecture seule |
| Menu contextuel | oui, avec raccourcis affichés | aucun dans la timeline |
| Clavier | une trentaine de raccourcis | Échap, Suppr |
| Historique | grain du geste, versions alternatives | grain de l'interaction, 100 pas, pas de versions |
| Modifications non sauvegardées | point par ligne, par objet, compteur, retour d'un clic | sans objet : tout est écrit dans le document |
| Couleur des objets | par nature | par forme seulement |

### 8.5 Ce que l'examen change à la lecture

1. **Le modèle de temps diffère sur le fond** : un tween a un départ et une durée, une position relative conservée ; nos
   KF sont des instants dans un document, et c'est la capsule qui place les bornes. Les gestes ne se transposent donc
   pas tels quels : un « glisser conserve la forme relative » devient chez nous « un KF lié reste lié, un KF déplacé se
   verrouille ».
2. **Leur force est l'économie de gestes** : sélection multiple, rectangle, copier-coller à la tête de lecture, menu
   contextuel qui rappelle les raccourcis, ajustement `;`, cinq vitesses de travail. Aucun de ces éléments ne dépend du
   modèle de temps.
3. **Leur densité** (lignes de 21 px, zones cliquables plus grandes que le dessin) donne plus de lignes visibles dans
   la même hauteur ; elle sert un développeur à l'écran large, pas un usage tactile.
4. **Le suivi des modifications est un choix de produit** lié à leur écriture dans le code (versions, retour au source).
   Chez nous le document est la vérité et l'historique suffit ; une comparaison de **variantes** (versions) reste en
   revanche utile à un auteur de scène.

## 9. Points d'intérêt notés (décision de l'utilisateur)

Aucun plan n'en est tiré. L'Anime.js Editor est un projet **terminé** ; Editor CodPlay est **en cours** et garde son propre
modèle : on ne s'aligne pas sur le leur.

**À garder en réserve : les avancées d'ergonomie**

- clavier de timeline (KF suivant et précédent, flèches par pas, ajouter un KF à la tête de lecture, ajuster) et
  raccourcis affichés dans les `title` ;
- menu contextuel avec pictos et raccourcis ;
- boucle et vitesse lente (la plage de lecture existe) ;
- profil compact (lignes plus serrées) ;
- sélection multiple de KF, déplacement groupé, rectangle, copier-coller, duplication au glisser ;
- valeurs héritées estompées avec un crayon pour surcharger (à rapprocher de la refonte de la palette).

**Écartés**

- **Positions relatives** (`'+=200'`, `'<'`, étiquette) : intéressantes sur le papier, mais **invisibles pour l'auteur**, le
  gain n'est pas frappant.
- **Calages relatifs entre enfants** : utiles chez eux, mais ils reposent sur un **système de groupe différent d'une
  capsule** ; le reprendre créerait une **confusion** avec nos capsules, bornes liées et verrouillées.
- Le reste du comparatif (ligne par propriété, écriture dans le code, versions, gizmo payant) tient à leur modèle.
