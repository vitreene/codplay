# Sous-titres de scène

L'affichage des sous-titres fait partie du chantier média. Une piste
associée à la vidéo est la piste envisagée pour faciliter cet affichage.
Dans CodPlay, le composant média utilise déjà une balise `<video>` pour
lire les sources audio comme les sources vidéo. Pour une voix seule, la
surface sur laquelle afficher le texte dans la scène reste à définir.
[Modèle média d'Editor](../../../specs/editor-document-model-spec.md).

Le [transcript de la voix, corrigible dans Editor](./preparation-voix.md#correction-du-transcript),
peut fournir le texte et les horodatages. Le travail de sous-titrage consiste
ensuite à former des segments lisibles avec un début, une fin et le texte à
afficher. Les cues de mots du contenu source peuvent servir à caler ces
segments. Le choix du
format de piste et les opérations de correction restent à définir avec
les [variantes par langue](./localisation-contenus.md).

La story d'avatar Rive sait déjà afficher du texte sur des intervalles
horodatés fournis dans `captions`. C'est un exemple de rendu synchronisé
dans une scène. La manière de raccorder une piste de sous-titres au média
vidéo d'Editor reste à préciser.
[Sous-titres de la story d'avatar](../../../../authoring/story/specs/rive-talking-avatar-story-spec.md).
