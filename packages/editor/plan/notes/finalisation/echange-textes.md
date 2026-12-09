# Import de textes et échange des traductions

Le fichier transmis pour traduction est un tableau éditable. Un tableau
Word `.docx` et un classeur Excel `.xlsx` sont les deux formats envisagés.
XLIFF 2.1 sert de référence documentaire pour les unités de traduction et
les notes de contexte. Décision (utilisateur, 9 déc.) : Word `.docx` pour
l'import et l'export dans un premier temps, car il conserve le texte enrichi.
Markdown (un fichier par langue, une section par contenu) et XLIFF 2.1 (outils
de traduction) sont des options ultérieures sur la même opération.

Le tableau contient une ligne par contenu de référence, avec sa référence
stable, son contexte, son texte source et une colonne par langue cible.
L'en-tête de chaque colonne de langue identifie celle-ci, par exemple `en`
ou `de`. Le nombre de colonnes s'adapte aux langues demandées. Lorsqu'un
contenu est utilisé par plusieurs items, leurs références et leurs intervalles
sur la timeline figurent dans le contexte de la même ligne. Les bornes
proviennent de la résolution existante d'Editor. Pour une occurrence dont
le début dépend d'un événement, le contexte indique son déclencheur et le
temps relatif disponible.

Un import de lot rend les entrées disponibles dans une bibliothèque de textes.
L'auteur choisit ensuite de créer un item ou d'affecter un texte à un item
existant. Le périmètre de cette bibliothèque, scène ou projet, relève du
[pont Elcé–Editor](./integration-elce-editor.md) (étape 6). JSON reste un format possible pour les lots produits par un script
ou pour des métadonnées conservées par Editor.

Au réimport, Editor retrouve le contenu par la référence de sa ligne et
la langue par l'en-tête de sa colonne. Il ajoute ou met à jour la variante
concernée. Les intervalles exportés
documentent le contexte de traduction. La scène courante fait foi pour le
placement et les KFs. Un aperçu signale les références introuvables, les cibles
manquantes et les sources modifiées depuis l'export. Le texte source exporté
ou son empreinte permet de repérer une modification par ligne.

Les textes affichés dans les scènes et les transcripts des voix sont tous
deux traduisibles. Les lignes de texte de scène référencent le contenu et
les items qui l'affichent. Les lignes de transcript référencent la prise
de voix. Une transcription segmentée et minutée peut aussi accompagner
l'export comme contexte en WebVTT, avec ses temps relatifs à
l'enregistrement. Le calage sur une nouvelle voix reste une opération
de la version cible.

L'interface et une CLI pour traiter plusieurs scènes utiliseraient les mêmes
opérations Editor, le même contrôle des références et le même aperçu avant
application. La CLI pourrait produire un rapport par scène.
La consultation et l'édition de ces textes dans une vue d'ensemble du projet
relèvent du [projet commun Elcé–Editor](./integration-elce-editor.md#vue-des-textes-à-léchelle-du-projet).

[Modèle de document Editor](../../../specs/editor-document-model-spec.md),
[résolution des bornes](../../../specs/editor-v2-integration-spec.md#résolution-des-bornes),
[format Word](https://support.microsoft.com/en-us/office/collab-files/learn-about-file-formats),
[XLIFF 2.1](https://docs.oasis-open.org/xliff/xliff-core/v2.1/os/xliff-core-v2.1-os.html),
[WebVTT](https://www.w3.org/TR/webvtt1/).
