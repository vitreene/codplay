# Sous-titres de scène

Décisions (utilisateur, 9 déc.) : les sous-titres sont portés par un item qui se
place automatiquement : porté par `scene-layout` à la racine, un par master,
au-dessus des stories. Editor en contrôle le placement et l'aspect, pas la
visibilité à la diffusion : l'affichage est délégué à l'utilisateur final. Dans
Elcé, un réglage utilisateur envoie un événement qui active ou désactive la
fonction.

Découpage : le module de prétraitement de la voix regroupe les mots horodatés en
segments, quel que soit le fournisseur, en portant l'algorithme `regroup` de
[stable-ts](https://github.com/jianfch/stable-ts) (MIT) : chaîne réglable de
coupes et fusions — ponctuation, silence, longueur, durée ; défaut
`isp_cm_sp=.* /。/?/？_sg=.5_sp=,* /，++++50_sl=70_cm`. L'auteur corrige les
segments (couper, fusionner, modifier) dans le panneau du master ; chaque segment
référence les mots qu'il couvre : une correction sans changement de mots les
garde, un réalignement les recalcule sauf ceux modifiés à la main.

Surlignage du mot prononcé : tout est préparé en amont. Pour chaque mot, la
chaîne entière du segment avec l'enrichissement sur ce mot ; l'item sous-titres
reçoit une action par changement de mot avec cette chaîne. Aucun découpage au
rendu. Par défaut, un simple remplacement de `content`, sans `replace` ; un
effet animé éventuel passerait par `replace`.

Langue sans voix : les segments traduits (une ligne par segment dans le tableau
Word) reprennent les intervalles des segments source, sans surlignage par mot.
Une voix enregistrée ensuite dans cette langue produit ses propres segments, qui
les remplacent.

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
