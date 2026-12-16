# Thèmes des documents Elcé

Cette note cadre le système de thèmes et détaille la première étape, consacrée aux thèmes administrateur. Les thèmes habillent les documents produits par Elcé. La gestion des droits « auteur » et « administrateur » et les ACL relèvent d’un chantier distinct.

## Catalogue, portée et choix dans le document

L’administrateur crée un thème dans le catalogue et lui donne un identifiant stable. Sa portée peut cibler un **document**, un **auteur** ou un **rôle**. La portée détermine les documents auxquels le thème est proposé.

L’auteur choisit un thème dans les réglages **Général** du document. Le document conserve l’identifiant sélectionné. Deux documents d’un même auteur peuvent donc utiliser des thèmes différents. Un document sans sélection utilise l’apparence Elcé par défaut.

Pour les essais, une configuration simple ouvre l’accès aux réglages administrateur et fournit le catalogue de test. Les portées document, auteur et rôle sont ignorées pendant ces essais. Le choix reste enregistré par document.

## Fichiers du thème administrateur

La création d’un thème part de modèles CSS éditables. Le thème comprend deux fichiers.

- **`appearance.css`** pour l’habillage, notamment les couleurs, la typographie, les fonds et les bordures.
- **`layout.css`** pour les surcharges de placement facultatives. L’administrateur peut modifier ces règles à ses risques et périls, compte tenu de leur couplage avec le moteur d’affichage.

Chaque couche reprend le même répertoire documenté de sélecteurs de BDC. Les emplacements sans déclaration sont livrés vides avec un commentaire qui explique le rôle, la variante ou l’état ciblé. Un titre de Carte s’appuie ainsi sur `.elce-card__title`, une option de Question sur `.elce-question-answer-option`. Les commentaires indiquent quelles propriétés relèvent de la couche, y compris pour un rôle dont les valeurs de structure et d’habillage se trouvent dans des couches différentes. Les classes de rôle sont maintenues au niveau du BDC et réutilisées dans ses modèles de couche. Le repérage automatique des classes dans le CSS peut aider à vérifier la couverture. Le choix des classes documentées se vérifie dans les builders, y compris pour les variantes et états ajoutés en lecture. [Presets Carte](../src/resources/bdcs/card/card-presets.ts) · [Builder Question](../src/resources/bdcs/question/reading/question-bdc-scene-builder.ts) · [Builder Carousel](../src/resources/bdcs/carousel/reading/carousel-scene-builder.ts)

La compilation PostCSS travaille sur une copie. Elle retire les règles sans déclaration ni sous-règle utile, y compris celles qui ne contiennent qu’un commentaire, puis retire les groupes devenus vides. Elle conserve la déclaration d’ordre des couches et les règles renseignées, y compris celles qui ciblent un état ajouté pendant la lecture. Les modèles et les feuilles sources gardent leurs sélecteurs vides et leurs commentaires. [API PostCSS](https://postcss.org/api/)

## CSS administrateur par zone

En mode administrateur, chaque accès **Palette** permet de saisir du CSS pour la cible éditée. Cela couvre le document, les pages et les BDC qui disposent de cet accès. Les règles s’ajoutent au fichier CSS du thème concerné et appartiennent à sa couche `admin`. Leur sélecteur reprend la classe de portée ou l’identifiant que porte la zone dans le rendu. Par exemple, si la Carte porte l’identifiant `carte-42`, `#carte-42 .elce-card__title` vise son titre avec une spécificité supérieure à celle du sélecteur commun `.elce-card__title`. Les rôles et les ACL détermineront l’accès au mode administrateur dans leur chantier dédié. [Accès Style actuels](../specs/appearance-spec.md#panneau-auteur) · [Classes de portée](../specs/appearance-spec.md#projection-sur-les-scènes)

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
| `elce.admin` | Feuilles du thème administrateur choisi et CSS saisi depuis Palette, chacun dans sa portée. |
| `elce.author` | Choix d’apparence du document, des pages et des blocs de contenu, puis réglages auteur étendus. |

Les styles statiques des items, **placement compris**, sont exprimés par des classes et des feuilles CSS. Les styles appliqués directement aux items par CodPlay sont réservés aux propriétés animées. Le détail de ces animations est interne au moteur. La définition des animations CodPlay pour Elcé fait l’objet d’une étude distincte.

## Migration des styles actuels

`elce.defaults` utilise les mêmes modèles renseignés avec les valeurs actuelles d’Elcé. Les sélecteurs, variantes, conditions responsive et propriétés sont repris à la source. Une Carte de Carousel mélange déjà, dans une même règle, largeur et débordement avec le trait et l’arrondi de bordure. Le sélecteur peut rester le même dans `base` pour la structure et dans `defaults` pour l’habillage. La feuille de typographie mêle elle aussi mesure du texte et création des conteneurs nécessaires à cette mesure. Ajouter `@layer` autour des feuilles actuelles en bloc changerait certaines priorités. Les styles normaux hors couche priment sur les couches nommées et `!important` inverse leur ordre. Le menu Learning emploie déjà des règles importantes de positionnement et d’opacité sur écran large. Ces cas demandent un contrôle de migration explicite. [Style Carte](../src/resources/bdcs/card/reading/card-player-style.ts) · [Typographie de lecture](../src/config/appearance/css/typography/reading.css) · [Layout Learning](../src/mods/learning/reading/learning-layout-style.ts) · [Cascade CSS](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40layer)

La preview charge actuellement les fontes CSS, les règles de lecture et les densités par des liens de feuille, tandis que l’export les assemble avec le CSS de la scène layout. Le raccord doit leur donner le même ordre de couches et la même portée dans les deux usages. Ce travail concerne les documents rendus et leur lecteur. [Sources de style du scénario](../specs/player-preview-spec.md#sources-de-style-du-scenario) · [Assemblage Learning](../src/mods/learning/reading/learning-player.ts)

## Palette et paramètres du thème

Lorsque le document dispose d’une feuille d’apparence dédiée, les sélecteurs de couleur et de typographie proposent une option provisoirement nommée **Document par défaut**. Elle utilise la palette et les fontes que la feuille définit pour l’ensemble du projet. Les options du catalogue demeurent disponibles comme choix explicites. Le [plan CSS](../plan/2026-10-22-elce-style-tab-plan.md#réorganisation-du-css-des-documents-et-des-thèmes) garde à préciser l’articulation de cette option avec l’héritage et la réinitialisation d’une page ou d’un BDC.

Quand l’administrateur modifie une couleur ou un duo typographique du thème depuis **Palette**, Elcé écrit ou met à jour les déclarations correspondantes dans le fichier source `appearance.css`, sous le sélecteur de la zone. Le rôle `Accent` peut y figurer comme variable CSS. Les polices de titre et de corps peuvent y figurer dans leurs règles `font-family`. L’administrateur retrouve ces déclarations dans son éditeur externe.

Les variables CSS `--elce-appearance-*` sont déjà le point de consommation des couleurs du lecteur. Un thème peut déclarer une palette sémantique une fois à la racine du document, puis les feuilles de BDC référencent ses rôles. Le lecteur émet aujourd’hui toutes ces variables sur chaque page et chaque BDC. Une déclaration locale de variable l’emporte sur une valeur héritée, indépendamment de la priorité de la couche de l’ancêtre. Le fond du cadre est également émis en couleur littérale. L’adaptation doit donc faire hériter les valeurs communes, limiter les déclarations locales aux choix et calculs qui les nécessitent, puis raccorder le fond du cadre au rôle de palette applicable. [Projection de l’apparence](../src/player/appearance-scene-style-sheet.ts) · [Héritage des propriétés personnalisées](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Cascading_variables/Using_custom_properties)

La provenance fournie par le résolveur permet d’émettre les défauts dans `defaults` et de garder les choix explicites de l’auteur dans `author`, y compris un choix hérité lorsque le thème déclare une valeur directement sur le BDC. Les rôles sans choix auteur restent disponibles pour le thème. Les fonds locaux restent peints uniquement sur leurs surfaces prévues. [Résolveur d’apparence](../src/domain/appearance/appearance-resolver.ts)

Le contraste automatique envisagé pour le thème se formule par une seule déclaration CSS de couleur. `contrast-color()` est un candidat qui choisit entre noir et blanc à partir de la couleur du fond. Il est postérieur à Baseline 2023. Si un calcul complémentaire s’avère nécessaire, ses valeurs sont produites uniquement à l’export dans cette première étape. Le générateur actuel du lecteur calcule des rôles et ajuste la luminosité d’une couleur de texte choisie. Ce comportement existant sert de référence pour identifier les différences de rendu. [Fonction CSS `contrast-color()`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/color_value/contrast-color) · [Générateur actuel](../src/domain/appearance/appearance-color-generator.ts)

D’autres variables pourront nommer des choix statiques, comme un rayon de bordure ou une épaisseur de trait. Leur usage reste dans les feuilles du document. La géométrie, l’opacité, les transformations et les états de présentation que CodPlay pilote gardent leur circuit. Les emplacements éditables documentent les propriétés à surcharger pour chaque rôle, en particulier sur les racines animées. Une variable de calcul interne, telle que `--elce-graph-label-scale`, reste liée au comportement de lecture qui la produit. La cascade seule ne protège pas un paramètre dynamique des effets d’une règle de thème, par exemple une surcharge `transform: none !important` sur un élément animé ou un changement de dimensions sur son conteneur. [Builder du Graphe](../src/resources/bdcs/statistical-graph/reading/statistical-graph-scene-builder.ts) · [Ordre de la cascade](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Cascade/Introduction)

## Édition des fichiers — options

Les deux modes d’édition partagent les mêmes fichiers. Pour le premier essai local, `ELCE_DATA_DIRECTORY/themes/` contient le catalogue et les dossiers de thème. Ce rangement suit le dossier de données configuré par le lancement Elcé. L’API locale identifie le fichier et la règle depuis l’identifiant du thème et la cible déjà connue de **Palette**. [Répertoire de données Elcé](../specs/project-api-spec.md#base-commune-aux-mods-learning-et-quiz-hunt)

- **Dans Elcé.** Palette présente la règle de la zone avec son sélecteur. L’administrateur modifie ses déclarations dans un champ CSS. À l’enregistrement, le serveur relit et met à jour cette règle dans le fichier commun. Si la règle est nouvelle, il l’insère avec le sélecteur de la cible. Une sauvegarde issue d’un champ ouvert doit tenir compte d’une modification externe intervenue depuis sa lecture.
- **Dans un éditeur externe.** Palette peut indiquer le chemin et la ligne de la règle dans `appearance.css` ou `layout.css`. Un raccord local peut ouvrir directement cette ligne avec un éditeur configuré, par exemple VS Code. L’administrateur enregistre le fichier directement dans cet éditeur. Le serveur local relit le fichier sur changement. [Ouverture à la ligne dans VS Code](https://code.visualstudio.com/docs/configure/command-line) · [Surveillance des fichiers dans Node.js](https://nodejs.org/api/fs.html#fswatchfilename-options-listener)

La première version du champ intégré utilise un `<textarea>` et les diagnostics PostCSS. Depuis Chrome 152, `OpaqueRange` permet de colorer des plages de texte dans ce champ via `createValueRange()` et `::highlight()`. L’application doit fournir les positions des fragments à colorer. Cette coloration est un enrichissement facultatif activé si les API sont présentes. Le champ texte et les diagnostics restent disponibles partout où le formulaire fonctionne. [Chrome 152](https://developer.chrome.com/release-notes/152) · [Diagnostics PostCSS](https://postcss.org/api/#csssyntaxerror)

Si la coloration suffit, une option à mesurer consiste à charger à la demande le moteur de tokenisation de Prism et sa grammaire CSS, puis à colorer les plages du `<textarea>` avec l’API native. CodeJar devient pertinent pour des raccourcis d’édition supplémentaires, comme l’indentation et la fermeture d’accolades. Son poids annoncé couvre le composant seul. CodeFlask et Prism Live apportent leur propre affichage coloré, et CodeMirror optimise le rendu des fichiers longs. Une comparaison pour Palette doit mesurer la quantité totale de JavaScript et de CSS transférée à l’ouverture du champ à partir du build Elcé. [Tokenisation Prism](https://prismjs.com/docs/prism#.tokenize) · [CodeJar](https://github.com/antonmedv/codejar) · [CodeFlask](https://kazzkiq.github.io/CodeFlask/) · [Prism Live](https://live.prismjs.com/) · [Rendu CodeMirror](https://codemirror.net/docs/guide/#viewport)

L’édition directe dans un éditeur externe passe en premier. Les administrateurs pourront ensuite faire des retouches depuis le champ intégré. Les deux modes partagent la validation PostCSS et la même feuille compilée pour la diffusion. Une erreur de syntaxe est affichée avec son fichier et sa ligne. La dernière version valide reste appliquée pendant la correction. [Erreurs de syntaxe PostCSS](https://postcss.org/api/#csssyntaxerror)

Un essai hors lecteur a vérifié la détection de trois remplacements successifs du même fichier par `watchFile`, dont un CSS invalide, puis l’acceptation de la version corrigée. La surveillance native `fs.watch` a renvoyé `EMFILE` dans cette session. Cet essai concerne la détection sur le serveur local. La notification navigateur suit le circuit événementiel existant du projet et de la preview.

## Édition avec un serveur en production

Le build livre l’application. Les thèmes administrateur sont des données de l’instance active, dans le répertoire persistant `ELCE_DATA_DIRECTORY/themes/`. Un administrateur qui accède aux fichiers de cette instance peut éditer les feuilles directement. Quand le serveur est distant, l’éditeur externe doit ouvrir les fichiers distants, par exemple via SSH. Pour une administration distante depuis le seul navigateur, le champ CSS intégré fournit le parcours d’écriture nécessaire. Le serveur valide et enregistre la modification dans les mêmes feuilles, puis signale le changement aux aperçus concernés via le circuit événementiel. Les paquets Sighty et SCORM déjà produits conservent les feuilles embarquées lors de leur export. [Répertoire de données Elcé](../specs/project-api-spec.md#base-commune-aux-mods-learning-et-quiz-hunt) · [Édition distante avec VS Code](https://code.visualstudio.com/docs/remote/ssh)

Le navigateur permet de travailler sur une feuille entière depuis le thème ou sur la règle d’une zone depuis Palette. Par exemple, un administrateur ouvre une règle dans Palette pendant qu’une autre personne modifie le même fichier dans un éditeur externe. Si la feuille a changé avant son enregistrement, l’API signale le conflit et le navigateur conserve le brouillon pour le comparer à la version enregistrée sur le serveur. [Principe de révision à l’écriture dans l’API Elcé](../specs/project-api-spec.md#requêtes-et-réponses)

Le dépôt décrit aujourd’hui le lancement local, l’aperçu réseau en lecture et les scripts de build. L’édition distante déployée et le raccord des fichiers de thème au serveur actif restent à valider. [Scripts Elcé](../package.json) · [API du serveur local](../specs/project-api-spec.md#accès-direct-depuis-léditeur)

## Prévisualisation et diffusion

Une édition CSS valide remplace à chaud la feuille de la couche `admin` dans le lecteur déjà monté. La même instance conserve la page active, la position de lecture et les animations en cours. Le serveur avertit l’éditeur via le flux SSE du projet. L’éditeur relaie ce changement à sa popup via le canal `postMessage` déjà utilisé pour la synchronisation. Une notification CSS met à jour la feuille seule et respecte le suivi activé dans la preview. Le changement de thème depuis **Général** utilise cette même mise à jour de la feuille. Une erreur de syntaxe signalée par PostCSS laisse la dernière version valide appliquée. [Session de projet](../specs/project-session-spec.md) · [Session de prévisualisation Learning](../src/mods/learning/preview/learning-preview-session.ts)

Learning est le premier périmètre proposé pour valider le raccord. Sa prévisualisation et son export Sighty réutilisent déjà le même constructeur de scénario. L’export doit intégrer la version du thème présente au lancement dans la feuille du lecteur. SCORM reprend le paquet Sighty et sa feuille. Quiz Hunt possède son propre assemblage des styles. [Constructeur Learning](../src/mods/learning/reading/learning-player.ts) · [Export Sighty](../specs/sighty-export-spec.md) · [Export SCORM](../specs/scorm-export-spec.md) · [Constructeur Quiz Hunt](../src/mods/quiz-hunt/reading/quiz-hunt-scenario-builder.ts)

Les feuilles sources restent séparées et éditables. Le CSS commun du thème peut être consolidé dans la feuille layout déjà distribuée. Les CSS propres aux pages restent dans leurs paquets autonomes. Le compilateur existant développe les imports locaux dans l’ordre, conserve les couches et relève les ressources relatives à la feuille déclarante. SCORM réutilise la feuille layout du paquet Sighty. [Spécification d’export Sighty](../specs/sighty-export-spec.md) · [Spécification d’export SCORM](../specs/scorm-export-spec.md) · [Compilateur de feuilles de scène](../../codplay/tools/scene-export/stylesheet-compiler.mjs)

Le 15 décembre, un essai du compilateur a assemblé l’ordre des quatre couches, la feuille de typographie Elcé et des règles d’essai de Carte et de Question, avec une variable de palette et une image SVG relative. Le résultat tient dans une feuille sans `@import` résiduel. L’image figure parmi les ressources. Une passe PostCSS sur la copie a retiré des sélecteurs vides, dont un dans une règle `@media`, tout en gardant les sources et l’ordre des couches. Le compilateur actuel conserve les règles vides par défaut et refuse un `@import` après une déclaration d’ordre `@layer` placée directement dans la feuille. Importer d’abord la feuille d’ordre permet de réutiliser le compilateur tel quel. La cascade réelle, la mise à jour à chaud et le rendu des paquets avec ce thème restent à vérifier dans le lecteur. [Règle CSS `@import`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40import)

## Réglages auteur étendus

Dans une étape ultérieure, chaque accès Style existant pourra proposer des réglages interactifs plus détaillés. Un éventuel accès auteur à la saisie CSS relève d’une décision distincte.

## Vérifications de la première étape

1. Choisir deux thèmes différents dans **Général** pour deux documents du même auteur de test. Rouvrir les documents et retrouver leurs sélections. Vérifier également le rendu d’un document sans thème.
2. Partir de modèles présentant les mêmes rôles de BDC. Vérifier qu’aucune règle vide n’est distribuée et que l’ordre des couches est présent. Comparer un document sans thème au rendu actuel de référence, en Flux et en Diapo.
3. En cours de lecture, modifier la feuille admin et vérifier que le rendu change avec la même instance du lecteur. Tester une erreur de syntaxe, sa correction puis le retrait du thème.
4. Appliquer une palette de thème à une Carte et à une Question. Vérifier le choix auteur local, le choix hérité du document et la réinitialisation. Vérifier les couples de contraste ainsi que la lecture d’un Carousel animé avec ce thème.
5. Ouvrir les exports Sighty et SCORM. Vérifier la feuille commune et ses ressources locales, la présence du thème sélectionné au lancement et le rendu d’une page qui possède sa propre CSS.
