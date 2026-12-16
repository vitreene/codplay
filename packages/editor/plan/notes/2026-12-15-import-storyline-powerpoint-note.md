# Convertisseurs Storyline et PowerPoint, sauvegarde externe de scène

L’objectif d’ensemble est de convertir des scènes depuis et vers Articulate Storyline (`.story`) et PowerPoint (`.pptx`), et de proposer une sauvegarde externe de scène qui encapsule ses médias et ressources, à l’image de ces deux logiciels. Storyline est la première cible, PowerPoint la seconde.

L’objectif premier est l’import. Il s’agit d’identifier les structures sources qui ne sont pas importables et celles qui doivent être transformées et adaptées parce que le concept n’existe pas tel quel dans Editor. Les exports viennent ensuite. La place de la sauvegarde externe par rapport aux imports reste ouverte.

## Portée du convertisseur

- Dans cette première étape, le convertisseur opère à l’échelle de la page : une diapositive ou un calque source devient du contenu Editor.
- Deux modes d’import, que seul l’auteur peut choisir :
  - **une scène par diapositive** : chaque scène devient une page, et Elcé enchaîne les pages ;
  - **une séquence de stories dans une scène** : plusieurs diapositives deviennent des stories successives d’une même scène. Une story portant un item peut alors vivre au-dessus des stories de la séquence. Exemple : un item 3D qui sert de fil rouge entre plusieurs vues. Avec Elcé, page par page, ce cas supposerait un dispositif sur mesure.
  - Question ouverte : le choix est-il libre, ou imposé quand un élément ne peut pas être importé en scènes séparées ? Dans PowerPoint, un objet qui traverse plusieurs diapositives est une copie par diapositive, reliée à la suivante par la transition Morph (même nom `!!Nom`, ou ressemblance). L’import peut détecter ces suites. Soit il les regroupe d’office en stories d’une même scène, soit il laisse l’auteur garder une scène par diapositive : la continuité devient alors une coupe entre copies, signalée à l’import.
  - Piste : plutôt qu’un fondu-enchaîné de scènes dans Elcé, qui demanderait de synchroniser la position des objets entre deux scènes et une interface pour construire cette transition, présenter à Elcé des **pages virtuelles** qui appartiennent à la même scène Editor. Ces pages forment un ensemble lié. Une page virtuelle représente seulement un positionnement `seek(t)` dans la scène, donné par un **marqueur de page** dans Editor (à imaginer, à rapprocher des [marqueurs auteur](../../specs/sequence-editor-v2-cues-markers-spec.md)) et relié à la page virtuelle. L’import de la scène produit ces pages virtuelles. Elcé n’insère pas de « vraies » pages à l’intérieur de l’ensemble. Points à étudier dans le [pont Elcé–Editor](./finalisation/integration-elce-editor.md) : Elcé garde la même instance de scène d’une page virtuelle à l’autre ; la fin d’une page est signalée à Elcé.
    Cette piste ouvre plus largement le traitement de documents multipages dans Editor, séquencés par Elcé. Points structurels à creuser :
    - **Attente en fin de page** : une page peut attendre l’utilisateur, alors que la timeline avance. Deux traitements : désactiver l’attente, ce qu’Elcé permet déjà ; ou mettre la page « en attente » : un élément lance une animation d’attente, conçue dans le scénario.
    - **Instant dépendant de la langue** : le master fixe la durée et change avec la langue ; un marqueur calé peut se déplacer pour une langue seulement ([variantes par langue](./finalisation/localisation-contenus.md)). La page virtuelle désigne le marqueur, pas un `t` figé.
    - **Passage entre pages selon le sens** : la transition entre deux pages n’existe qu’en lecture vers l’avant. Une page est un intervalle ; retour arrière et saut se positionnent sans jouer la transition.
    - **Identité et propriété de l’ensemble** : Editor possède les marqueurs, Elcé référence les pages (liens, progression, sommaire). Les identifiants de page restent stables quand un marqueur est déplacé ou renommé ; la suppression d’une page référencée est à traiter.
    - **Fonctions de page dans Elcé** : progression, titre, apparence, vue des textes s’attachent à une page virtuelle comme à une page réelle ; vérifier ce qui suppose une scène par page.
    - **Poids d’une scène longue** : un seul lecteur, un seul paquet et tous les médias de l’ensemble ; au-delà de quelques vues, chargement progressif des médias.
- Transcrire un document entier, avec son enchaînement de pages, sa navigation et ses quiz, revient plutôt à Elcé. Elcé « sous-traite » à Editor la conversion de certaines parties. Une scène Editor correspond à une page Elcé, et Elcé conserve l’ordre de lecture du projet. [Pont Elcé–Editor](./finalisation/integration-elce-editor.md).
- Les quiz d’un document sont gérés depuis Elcé, pas depuis Editor.
- Editor ne gère pas encore les interactions. Les comportements interactifs d’une page source n’ont donc pas d’équivalent éditable dans Editor pour l’instant. [Interactions](./finalisation/interactions.md).
- Editor n’est pas complet. Des fonctionnalités sont à venir, en particulier le traitement du son. Une structure aujourd’hui sans équivalent peut en trouver un plus tard ; le diagnostic d’import le signale sans le figer.

## Modèle commun et adaptateurs

`EditorScene` sert de modèle commun. Il représente déjà les objets, leurs références, leur placement et leur chronologie. Chaque format a son adaptateur, dans les deux sens :

```
.story  ⇄  adaptateur Storyline   ⇄  EditorScene
.pptx   ⇄  adaptateur PowerPoint  ⇄  EditorScene
```

| Méthode | Quand la retenir |
| --- | --- |
| Adaptateurs TypeScript sur `EditorScene` | Les convertisseurs sont intégrés à Editor. Point de départ le plus simple. |
| JSON versionné + JSON Schema | Un fichier intermédiaire lisible et validable par des outils indépendants d’Editor est nécessaire. |
| XML + XSD | Un outil partenaire attend du XML, ou des transformations sont confiées à XSLT. Le XSD valide la structure et certaines références (`xs:key`, `xs:keyref`). Les règles métier, comme l’absence de cycle dans les parents, restent contrôlées à l’import. |

On part des adaptateurs directs. Un fichier d’échange, JSON Schema ou XSD, n’est introduit que si un besoin réel apparaît.

La pièce à écrire en premier est la table de correspondance, par format et par sens. Chaque règle donne le champ source, la cible, la transformation et son statut : conservé, approximé ou non pris en charge. Par exemple, un bloc texte conserve son contenu et sa position, tandis qu’une capsule exportée garde les temps calculés de ses enfants mais perd sa règle de distribution. Chaque règle se vérifie en ouvrant le résultat dans l’application cible.

## Lecture des formats sources

- PowerPoint suit ECMA-376 (ISO/IEC 29500), dont une annexe donne les XSD de PresentationML et DrawingML. On part du schéma ; les fichiers natifs valident la lecture. [ECMA-376](https://www.ecma-international.org/publications-and-standards/standards/ecma-376/), [structure PresentationML](https://learn.microsoft.com/en-us/office/open-xml/presentation/structure-of-a-presentationml-document).
- Storyline n’a ni schéma ni documentation publiés. Le `.story` est une archive ZIP de XML (`story.xml`, `theme.xml`, `sceneLst`, fichiers de relations) et de médias. Son schéma est à déduire de fichiers natifs et peut varier selon la version de Storyline. La lecture et l’écriture d’un `.story` éditable se qualifient séparément, sur de petits projets de référence. [Absence de documentation .story](https://community.articulate.com/discussions/articulate-storyline/xml-documentation).
- L’export XLIFF de Storyline donne les textes, pas la mise en page, les déclencheurs ni la timeline. Il rejoint l’[échange de textes](./finalisation/echange-textes.md) d’Editor, sans remplacer la lecture du `.story`.
- Storyline importe un `.pptx` en diapositives éditables. C’est une passerelle possible pour l’export Editor → Storyline des textes, images et placements simples, à côté de l’export `.story` natif.

## Sauvegarde externe de scène

Une sauvegarde portable et rééditable par scène, en un fichier unique :

```
ma-scene.editor.zip
├── manifest.json     version du format et correspondance mediaId → fichier
├── scene.json        document auteur EditorScene complet
└── assets/           images, sons, vidéos, polices locales et autres ressources référencées
```

- Sauvegarder prend un instantané de la scène et embarque les fichiers originaux qu’elle référence. Une ressource introuvable est signalée précisément à l’export.
- Ouvrir vérifie le document et les fichiers, puis ouvre par défaut une copie indépendante dans le catalogue Editor.
- Preuve attendue : rouvrir l’archive dans un Editor vierge, hors ligne, et retrouver la scène éditable, ses médias et sa timeline.
- Le format est JSON versionné avec JSON Schema. `EditorScene` est déjà un document JSON qui conserve les données auteur et leurs relations ; la sauvegarde et les deux convertisseurs partent ainsi du même document et des mêmes ressources, sans traduction intermédiaire. Le XSD reste réservé à un échange qui exige du XML.
- Cette sauvegarde est distincte du [paquet de scène](./finalisation/paquet-scene-editor.md) destiné à la diffusion, qui conserve la scène compilée et n’est pas rééditable.

## Articulation des étapes

Le point commun à stabiliser est `EditorScene` avec ses ressources résolues. La sauvegarde en fait un fichier portable ; les convertisseurs produisent leur propre format à partir des mêmes données.

Décision ouverte : commencer par la sauvegarde externe ou par les imports. La sauvegarde est un bon point de départ : elle donne une preuve de fidélité dans Editor et stabilise le document et ses ressources que les convertisseurs reprennent. Les imports répondent directement à l’objectif premier. Dans les deux cas, l’étude des formats `.story` et `.pptx` commence dès le cadrage, pour savoir quelles correspondances sont réalistes.

La conception étudie les deux imports ensemble. La réalisation les traite l’un après l’autre, en commençant par PowerPoint. Le travail démarre quand un document PowerPoint pertinent est trouvé.

Étapes de l’import, pour chaque format :

1. **Diagnostic d’import en lecture seule**, sur un vrai `.story` et un vrai `.pptx`. Pour chaque objet : sa diapositive, ce qui a été lu, sa correspondance dans Editor et l’écart éventuel. Par exemple : « diapo 3, calque Indice — image et texte récupérables, ouverture au clic et pause de la narration à reconstruire ». On distingue un objet que le lecteur source n’a pas encore su extraire d’un objet lu mais sans équivalent dans Editor.
2. **Import visuel simple** d’une diapositive en scène, par les circuits de document et de médias existants.
3. **Extension au temps**, puis au son quand le chantier son d’Editor le permet. Pour PowerPoint, les animations font partie du premier import.

La **sauvegarde externe** et sa réouverture sont livrées ensemble, avant ou après ces étapes selon la décision ci-dessus.

Les **exports** `.story` et `.pptx` viennent ensuite, chacun avec sa table de correspondance et son test d’ouverture dans l’application cible. La couverture s’élargit des textes et images jusqu’aux animations et interactions.

Une scène témoin commune sert à toutes les étapes : un texte, une image et un déplacement entre deux keyframes suffisent pour éprouver le placement, le timing et les références aux médias.

## État vérifié d’Editor

- Branche `editor`, commit `d92546ab`. Le schéma de la base locale `packages/editor/.editor-data/editor.sqlite` correspond aux cinq migrations du commit. Le contrôle d’intégrité et celui des clés étrangères passent. Les quatre scènes locales ont des données multi-story. Le catalogue contient un PNG sans association de scène enregistrée dans `scene_media`.
- Editor persiste les stories, leurs blocs et l’appartenance des items. Une story imbriquée a sa propre timeline, dont le départ est défini par l’intro du bloc. Le départ déclenché pendant la lecture et les actions éditables sont des travaux à venir. [Modèle et plan multi-story](../2026-12-09-scenes-multi-story-plan.md), [liaisons événementielles](./finalisation/liaisons-evenementielles.md).
- Le chutier conserve les fichiers par l’API média et les rattache aux scènes. Images et vidéos peuvent être placées. MP3, WAV, OGG et AAC peuvent entrer au catalogue. Le placement et le pilotage d’une piste sonore restent à réaliser. Le premier état prévu au plan comporte une piste maître unique qui fixe la durée. [API média](../../src/server/media/media-api-controller.ts), [formats et placement](../../src/app/media/media-config.ts), [plan son](../2026-12-09-son-minimal-plan.md).
- Les spécifications sont en retard sur le code et sur SQLite. La [spécification de persistance](../../specs/editor-sqlite-persistence-spec.md#limites-actuelles) annonce encore l’API et le stockage média comme futurs et omet les relations multi-story. La [description du modèle](../../specs/editor-document-model-spec.md) omet `EditorScene.stories`, les références des blocs story, `Content.mediaId` et `Content.mediaFit`, et indique `Decor.position` là où le [modèle actuel](../../src/app/commands/types.ts) utilise `Decor.offset`. La référence de la sauvegarde et des convertisseurs est donc l’`EditorScene` réellement reconstruit par l’API, pas la spécification auteur. Les plans [médias](../2026-12-01-chutier-medias-plan.md#reste-à-faire) et [multi-story](../2026-12-09-scenes-multi-story-plan.md#exécution) prévoient la mise à jour des spécifications après validation.
- 54 tests ciblés passent sur la persistance SQLite, l’API média, le dépôt et le chutier, ainsi que la validation et la compilation multi-story. Ils vérifient les points d’entrée Editor. L’extraction et le rendu d’un projet source restent à éprouver sur des fichiers natifs.

## Première grille de correspondance à l’import

La grille décrit les possibilités du côté Editor. La lecture de chaque structure dans un fichier natif reste à confirmer.

| Structures sources | Classement | Correspondance envisagée dans Editor | Point à vérifier ou perte à signaler |
| --- | --- | --- | --- |
| Diapositives, textes simples, images incorporées et vidéos dans un format accepté | Reprise directe | Une scène par diapositive, ou une story par diapositive dans une même scène, selon le mode choisi par l’auteur. Objets éditables dans leur ordre d’empilement. Fichiers pris en charge dans le chutier. Dans le mode une scène par diapositive, l’ordre et le regroupement des diapositives relèvent du document, donc d’Elcé. | Géométrie convertie en `cqw`, résolution des médias, fidélité des polices. Le texte à styles multiples dépend de la capacité de texte riche. Un recadrage se traduit en replaçant l’image dans son cadre. |
| Groupes, masques, dispositions et thèmes PowerPoint | À adapter | Groupe : son utilité et sa distinction avec la capsule sont à considérer ; à défaut, résoudre la géométrie des enfants. Résoudre les propriétés héritées des masques, dispositions et thèmes en éléments et styles Editor. | Dans la scène, le masque et la disposition se réinterprètent par des stories superposées, notamment la story de layout. La mise en commun entre scènes relève du pont Elcé–Editor. Un SmartArt ou un graphique peut donner un aperçu visuel, avec une perte explicite de l’édition de sa structure. |
| Calques Storyline et animations à durée et départ fixes | À adapter | Un calque à fenêtre déterminée devient un bloc story avec temps local. Les mouvements et effets simples deviennent des keyframes et des transitions lorsque le mouvement et les bornes se correspondent. | Vérifier les propriétés du calque, par exemple la pause de la base ou son masquage. Contrôler la synchronisation à la lecture et au déplacement de la tête. |
| Calques activés au clic, déclencheurs conditionnels, états d’objet, variables, navigation conditionnelle et quiz Storyline ; animations PowerPoint déclenchées au clic | Sans équivalent éditable | Récupérer séparément les objets visuels et inventorier le déclencheur, ses conditions et sa cible. Un calque conditionnel peut fournir du contenu éditable dans une story détachée. La navigation entre pages et les quiz relèvent d’Elcé. | Editor ne gère pas encore les interactions : le déclenchement, la reprise de la timeline, les conditions et la mémorisation des états restent sans correspondance. Attribuer un instant fixe à une animation « au clic » changerait le scénario ; la dépendance figure dans le diagnostic. Le score et les quiz ne relèvent pas d’Editor. |
| Narration, musique, effets, sous-titres et repères temporels | Fichier récupérable, conduite sonore à reprendre | Récupérer les fichiers incorporés compatibles et relever par occurrence le placement, les coupes, le volume, la boucle, le calque et la langue ou la piste de sous-titres quand ils sont présents. Un repère à temps fixe est candidat à un marqueur auteur. | Le premier chantier son prévoit une seule piste maîtresse : une narration et une musique simultanées restent deux ressources, leur simultanéité signalée comme non restituée. Un repère qui lance une action conserve aussi la référence à cette action. Les cues voix d’Editor sont des repères de transcription au mot, distincts des sous-titres sources. |

[Calques Storyline](https://www.articulatesupport.com/article/Storyline-360-Working-with-Layers), [déclencheurs Storyline](https://www.articulatesupport.com/article/Storyline-360-Working-with-Triggers), [diapositives et animations PowerPoint](https://learn.microsoft.com/en-us/office/open-xml/presentation/working-with-presentation-slides), [cues et marqueurs Editor](../../specs/sequence-editor-v2-cues-markers-spec.md).

## Obstacles de réalisation à l’import

La grille dit ce qui pourrait correspondre. Le tableau relève les écarts établis entre les formats sources et Editor, avec leur source. Les références Editor portent sur la branche `editor`.

| Sujet | Fait établi dans la source | État d’Editor | Conséquence à l’import |
| --- | --- | --- | --- |
| Accès au format Storyline | Aucune documentation ni schéma publiés pour le `.story` ([forum Articulate](https://community.articulate.com/discussions/articulate-storyline/xml-documentation)). | — | Lecteur fondé sur des fichiers natifs, à requalifier à chaque version de Storyline. |
| Fichiers de référence Storyline | Storyline 360 ne fonctionne que sous Windows 10 ou 11 ; sur Mac, uniquement en machine virtuelle Windows ([configuration requise](https://access.articulate.com/support/article/System-Requirements-for-Articulate-Storyline-360)). | — | Produire les échantillons et le rendu de référence demande un poste Windows et une licence Articulate 360. |
| Lecture d’une page isolée | Une diapositive hérite de sa disposition, de son masque et du thème par des relations entre parties du paquet ([structure PresentationML](https://learn.microsoft.com/en-us/office/open-xml/presentation/structure-of-a-presentationml-document)). | — | Le convertisseur de page lit le paquet entier pour résoudre une diapositive. |
| Formes | `prstGeom` nomme une forme prédéfinie parmi l’énumération `ST_ShapeType` (environ 200 formes) ; `custGeom` décrit un tracé libre ([prstGeom](https://webapp.docx4java.org/OnlineDemo/ecma376/DrawingML/prstGeom.html), [ST_ShapeType](https://webapp.docx4java.org/OnlineDemo/ecma376/DrawingML/ST_ShapeType.html), [python-pptx, formes automatiques](https://python-pptx.readthedocs.io/en/latest/dev/analysis/shp-autoshape.html)). | `ItemType` = `bloc`, `text`, `image`, `media`, `video`, `capsule`, `story` : pas de type forme ([types.ts:49](../../src/app/commands/types.ts#L49)). | Traitable : bloc polygone SVG à ajouter à Editor (voir orientations PowerPoint). |
| Texte mis en forme | Un paragraphe `a:p` contient des portions `a:r`, chacune avec ses propriétés `a:rPr` (police, taille, couleur, gras) ([corps de texte DrawingML](https://webapp.docx4java.org/OnlineDemo/ecma376/DrawingML/Body%20Formatting.html)). | `Content.text` est une chaîne simple ([types.ts:169](../../src/app/commands/types.ts#L169)). | Traitable : capacité de texte riche à ajouter à Editor (voir orientations PowerPoint). |
| Ajustement du texte | `normAutofit` enregistre la réduction appliquée : `fontScale` (taille des portions) et `lnSpcReduction` (interligne) ([NormalAutoFit](https://technet.microsoft.com/en-au/library/cc884790(v=office.14)), [python-pptx, ajustement](https://python-pptx.readthedocs.io/en/latest/dev/analysis/txt-autofit-text.html)). | Un texte peut s’adapter à son bloc conteneur (`textAutoSize`, [types.ts:170](../../src/app/commands/types.ts#L170)). | Traitable : `normAutofit` devient l’adaptation au bloc. À défaut, la taille de police est fixée sur sa valeur courante. |
| Classes d’animation PowerPoint | `presetClass` vaut `entr`, `exit`, `emph`, `path`, `verb` ou `mediacall` ; `presetID` désigne l’effet prédéfini ([ST_TLTimeNodePresetClassType](https://webapp.docx4java.org/OnlineDemo/ecma376/PresentationML/ST_TLTimeNodePresetClassType.html), [animations PresentationML](https://learn.microsoft.com/en-us/office/open-xml/presentation/working-with-animation)). | Keyframes et transitions nommées ou interpolées ([types.ts:27](../../src/app/commands/types.ts#L27)). | Traitable : dictionnaire de transpositions (voir orientations PowerPoint). |
| Déclenchement des animations PowerPoint | `nodeType` vaut notamment `clickEffect`, `withEffect` ou `afterEffect` ; une séquence interactive (`interactiveSeq`) dépend d’un objet cliqué ([ST_TLTimeNodeType](https://webapp.docx4java.org/OnlineDemo/ecma376/PresentationML/ST_TLTimeNodeType.html)). | Pas d’interaction. | Les chaînes `withEffect`/`afterEffect` se résolvent en temps fixes. Un `clickEffect` ou une `interactiveSeq` relève du diagnostic. |
| États d’objet Storyline | États intégrés : Normal, Survol, Appui, Visité, Sélectionné, Désactivé ; l’état Sélectionné est mémorisé au retour sur la diapositive ([états intégrés](https://www.articulatesupport.com/article/Articulate-Storyline-360-Definition-of-Built-In-States)). | Pas d’interaction. | Seul l’état Normal est importé ; les autres états figurent au diagnostic. |
| Médias PowerPoint | Formats recommandés : `.mp4` (H.264, AAC) et `.m4a` (AAC). `.m4v`, `.mov`, `.mp3`, `.wav` sont acceptés ; `.wmv` et `.wma` sous Windows ([formats PowerPoint](https://support.microsoft.com/powerpoint/video-and-audio-file-formats-supported-in-powerpoint)). | Chutier : `.mp4`, `.webm`, `.ogv`, `.mp3`, `.wav`, `.ogg`, `.aac` ; ni `.m4a`, ni `.m4v`, ni `.mov`, ni `.wmv`, ni `.wma` ([media-config.ts:8](../../src/app/media/media-config.ts#L8)). | Traitable : formats à ajouter au chutier ou à transcoder (voir orientations PowerPoint). Les formats médias d’un `.story` sont à relever sur fichier natif. |
| Cadrage des médias | Le recadrage d’une image est enregistré par `a:srcRect` dans `p:blipFill` : quatre retraits `l`, `t`, `r`, `b` en millièmes de pourcent ([srcRect](https://webapp.docx4java.org/OnlineDemo/ecma376/DrawingML/srcRect.html), [python-pptx, image](https://python-pptx.readthedocs.io/en/latest/dev/analysis/shp-picture.html)). | `mediaFit` = `cover` ou `contain` ([types.ts:159](../../src/app/commands/types.ts#L159)). | Traitable : replacer l’image dans son cadre revient à un recadrage. |

## Orientations pour l’import PowerPoint

Les écarts relevés pour PowerPoint sont traitables. Le texte riche et les formes relèvent de capacités que CodPlay peut rendre ; il manque leur représentation dans Editor. Les formats médias relèvent du chutier et du convertisseur. Le masque et la disposition se réinterprètent par les stories de la scène.

1. **Texte riche.** Chantier à part, couplé à l’i18n : un contenu texte décrit par un objet complet plutôt que par une seule chaîne (`Content.text`). L’import PowerPoint s’appuie sur ce chantier pour transposer les portions `a:r`/`a:rPr` d’un paragraphe. [Variantes de contenu par langue](./finalisation/localisation-contenus.md), [échange de textes](./finalisation/echange-textes.md).
2. **Formats son et vidéo.** Un format que les navigateurs lisent est ajouté au chutier (`.m4a`, `.m4v`, `.mov` sont candidats, à vérifier navigateur par navigateur). Un format que les navigateurs ne lisent pas, comme `.wmv` ou `.wma`, est transcodé par le convertisseur, probablement avec ffmpeg.
3. **Formes géométriques.** Chantier à part : un bloc polygone SVG dans Editor. Cette note n’en donne que la direction. Un composant CodPlay affiche du SVG : que le tracé soit porté par le décor ou par une propriété propre de l’item, le rendu ne pose pas de difficulté tant qu’il reste un tracé unique. Le bloc vise une forme, pas une illustration. Décomposer une forme à plusieurs tracés en plusieurs blocs est une évolution possible, hors du périmètre actuel. Le convertisseur a accès aux définitions des formes prédéfinies (`ST_ShapeType`, fichier `presetShapeDefinitions.xml` joint à la norme) et les ajuste en tracé SVG avec les valeurs de réglage de chaque forme (`avLst`). L’import d’une forme libre (`custGeom`) devrait reprendre son tracé ; Editor n’a pas encore les outils pour l’éditer. Le clipart, comme toute illustration à plusieurs tracés, est un cas distinct : converti lui aussi en SVG ou en PNG, il entre au chutier comme un asset non éditable. [Définitions des formes prédéfinies](https://learn.microsoft.com/en-us/archive/blogs/openspecification/how-to-use-the-presetshapedefinitions-xml-file-and-fun-with-drawingml).
4. **Masque et disposition.** Les stories pouvant se superposer, la story de layout (`scene-layout`) et d’autres stories peuvent réinterpréter le masque (`slideMaster`) et la disposition (`slideLayout`) d’une diapositive. Les références aux polices et aux couleurs sont limitées à la scène, ce qui borne le sujet à l’import d’une page. [Plan multi-story](../2026-12-09-scenes-multi-story-plan.md).
   Dans une édition multi-scène, comme avec Elcé, les propriétés communes à plusieurs diapositives importées sont fusionnées, non cumulées : une définition partagée, pas une copie par scène. Cette fusion relève du pont Elcé–Editor, dont le paquet de scène traite déjà la présentation partagée (classes CSS, thèmes, rôles de couleurs). [Pont Elcé–Editor](./finalisation/integration-elce-editor.md), [paquet de scène](./finalisation/paquet-scene-editor.md).
5. **Animations.** Le premier import PowerPoint inclut les animations. Un dictionnaire transpose les effets prédéfinis (`presetClass`, `presetID`) en animations Editor : la plupart existent déjà dans Editor, sous d’autres noms ([animations préconçues](../2026-12-05-animations-preconcues-plan.md), `Decor.animation`). Il se limite aux effets les plus communs. Toute animation que l’import ne peut pas interpréter est remplacée par l’animation par défaut, un fondu.
   L’emphase PowerPoint est présentée ci-dessous ; Editor aborde différemment des effets proches, et la notion est retenue, sous le nom de _sustain_, pour interfacer ce genre d’animation.

### L’emphase dans PowerPoint

PowerPoint range chaque effet d’animation dans une classe (`presetClass`) : entrée (`entr`), sortie (`exit`), emphase (`emph`), trajectoire (`path`), plus deux classes d’action (`verb`, `mediacall`). Une entrée fait apparaître l’objet, une sortie le fait disparaître, une trajectoire le déplace. **Une emphase agit sur un objet déjà visible, sans le faire entrer ni sortir** : elle le met en valeur pendant sa durée.

À la fin de l’effet, l’objet garde l’état atteint ou revient à son état initial, selon l’attribut `fill` du nœud de temps (notamment `hold` pour garder, `remove` pour revenir). Certains effets reviennent d’eux-mêmes à l’état initial (Impulsion, Bascule). Comme tout effet, une emphase peut être répétée (`repeatCount`) et se déclenche au clic, avec l’effet précédent ou après lui.

Dans le fichier, une emphase combine des comportements élémentaires appliqués à l’objet : `p:animScale` (échelle), `p:animRot` (rotation), `p:animClr` (couleur), `p:anim` et `p:set` (propriété de style, par exemple l’opacité).

| Ce qui change | Effets d’emphase |
| --- | --- |
| Échelle | Agrandir/Rétrécir, Impulsion (aller-retour) |
| Rotation | Rotation, Bascule (oscillation) |
| Opacité | Transparence |
| Couleur de l’objet | Couleur d’objet, Couleur de remplissage, Couleur de ligne, Pulsation de couleur, Couleur complémentaire, Couleur de pinceau |
| Rendu de l’image | Assombrir, Éclaircir, Désaturer |
| Portions de texte | Gras, Clignotement en gras, Apparition en gras, Souligné, Couleur de police, Vague |

Les effets sur les portions de texte dépendent du texte riche.

La liste des effets varie selon la version de PowerPoint ; Microsoft n’en publie pas de liste complète pour la version de bureau. [Effets PowerPoint (liste tierce)](https://www.presentationload.com/blog/?p=30179), [effets de PowerPoint pour le web](https://support.microsoft.com/en-us/powerpoint/animation-effects-available-in-powerpoint-for-the-web), [classes d’effet](https://webapp.docx4java.org/OnlineDemo/ecma376/PresentationML/ST_TLTimeNodePresetClassType.html), [animations PresentationML](https://learn.microsoft.com/en-us/office/open-xml/presentation/working-with-animation), [animScale](https://technet.microsoft.com/en-us/library/cc866442(v=office.14)), [fill du nœud de temps](https://learn.microsoft.com/en-us/openspecs/office_standards/ms-oi29500/95561e91-e1c0-47d5-9ec4-006d89646dea).

### Fonctions de présentation et d’animation PowerPoint

Fonctions de PowerPoint sans équivalent direct dans l’interface d’Editor, et la réponse retenue.

| Fonction PowerPoint | Réponse |
| --- | --- |
| Texte animé par paragraphe, par mot ou par lettre ([animer le texte](https://support.microsoft.com/en-us/PowerPoint/animate-or-make-words-appear-one-line-at-a-time-in-powerpoint)) | Les effets de texte existent dans CodPlay, avec découpage ([remplacement texte](../../../codplay/specs/replace-text-v2-spec.md)). |
| Son associé à un effet, options de lecture d’un média : découpe, fondu, boucle, démarrage ([audio PowerPoint](https://support.microsoft.com/powerpoint/training/add-or-delete-audio-in-your-powerpoint-presentation)) | Le son est prévu. [Plan son](../2026-12-09-son-minimal-plan.md). |
| Morph : un objet se transforme d’une diapositive à la suivante, apparié par nom (`!!Nom`) ou par ressemblance ([Morph](https://support.microsoft.com/en-us/PowerPoint/morph-transition-tips-and-tricks)) | Imitable. |
| Objet ou son qui se prolonge sur plusieurs diapositives (lecture sur plusieurs diapositives) | La structure en stories n’impose pas une séquence linéaire : une story portant un item peut « vivre » au-dessus de plusieurs stories qui portent la narration à la suite. |
| Modèles 3D, animés ou non ([modèles 3D](https://support.microsoft.com/office/ec5feb79-b0af-47f6-a885-151fcc88ac0a), [graphismes 3D animés](https://support.microsoft.com/en-us/powerpoint/insert-animated-3d-graphics)) | CodPlay peut gérer un objet 3D ([composant three.js](../../../authoring/component-v2/src/threejs/README.md)). Les formats acceptés par PowerPoint sont à relever sur fichier : les sources divergent sur `.glb`. |
| Déclencheurs au clic, zoom, liens, boutons d’action ([déclencheurs](https://support.microsoft.com/en-us/powerpoint/trigger-an-animation-effect)) | Interactions et navigation : Elcé et futur chantier interactions. |
| Transitions entre diapositives, minutage automatique | Succession des pages : Elcé. |

## Points de reprise

- Trouver un document PowerPoint pertinent pour démarrer. Il réunit au mieux les cas relevés dans cette note : texte à portions mises en forme et texte ajusté (`normAutofit`), formes prédéfinies avec réglages, forme libre, clipart, groupe, image recadrée (`srcRect`), vidéo `.mp4` et son `.m4a`, propriétés héritées du masque et de la disposition, animations enchaînées (`withEffect`, `afterEffect`) et déclenchées au clic.
- Réunir un fichier natif de chaque format. Le dépôt ne contient pas de `.story` ou `.pptx` repéré et le fichier Storyline public identifié n’a pas pu être téléchargé depuis cette session. Un échantillon Storyline avec calques, états, déclencheurs et quiz est référencé dans le [tutoriel Articulate](https://community.articulate.com/kb/storyline-360-onboarding/getting-started-with-storyline-360/1217306). Ajouter un cas de narration pour éprouver l’extraction sonore.
- Le diagnostic suit séparément la capacité à lire une donnée dans le fichier et celle à la restituer dans Editor.
- La branche locale `course-motion-import` fournit un précédent pour le diagnostic par objet et l’origine des écarts. Elle cible des XML de cours et produit des `SceneDoc` de lecture. Le modèle d’arrivée de cet import est le document éditable `EditorScene`.
- La sauvegarde externe réutilise les références document–médias d’Editor. Son contrat reste à définir.
- Rattacher les pages virtuelles au [pont Elcé–Editor](./finalisation/integration-elce-editor.md) : y ajouter une section « Pages virtuelles d’une scène », après « Au niveau de la scène ». Elle reprend la définition (ensemble lié, page virtuelle = `seek(t)` donné par un marqueur de page, pas de « vraies » pages Elcé insérées dans l’ensemble, continuité portée par Editor), l’ouverture aux documents multipages séquencés par Elcé avec l’import PowerPoint comme premier usage, et les points à creuser listés dans [Portée du convertisseur](#portée-du-convertisseur). Les liens y partent de `finalisation/` : `../../../specs/sequence-editor-v2-cues-markers-spec.md`, `../2026-12-15-import-storyline-powerpoint-note.md#portée-du-convertisseur`, `./localisation-contenus.md`. Une fois la section en place, la piste de « Portée du convertisseur » se réduit au principe et à un renvoi vers le pont ; les points à creuser n’y restent pas.
