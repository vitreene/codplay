# Préparation des voix pour une scène

L'audio de scène doit pouvoir accueillir une voix enregistrée, importée ou
générée à partir d'un texte. Le BDC Avatar d'Elcé fournit déjà un exemple
d'acquisition d'une voix et de reprise de sa transcription. Il héberge le
panneau partagé `@codplay/audio-capture`, qui propose la génération,
la capture par micro ou caméra et le chargement d'un fichier audio.
[BDC Avatar d'Elcé](../../../../elce/specs/avatar-bdc-spec.md#éditeur-de-lavatar),
[panneau Audio Capture](../../../../authoring/audio-capture/specs/audio-capture-panel-spec.md).

ElevenLabs fournit une partie des traitements du panneau. La génération
vocale, la transcription, l'alignement forcé et la transformation vocale
sont des opérations séparées dans le module. Dans le parcours auteur actuel,
pour une voix captée ou importée, l'auteur fournit la transcription.
Le panneau peut aligner ce texte sur la voix. Le module expose aussi
un service de transcription que ce parcours n'appelle pas. Le prototype
Editor avec Whisper est une autre piste à retrouver pour la transcription.

Pour Editor, le raccord à étudier va de la prise préparée à
l'[audio de scène](./audio-de-scene.md). On veut pouvoir disposer du média,
de sa langue et, lorsqu'ils sont disponibles, du transcript et des
horodatages. Les repères de mots rejoignent le modèle `Content.cues` de
l'enregistrement. Le choix du fournisseur et la réutilisation des
opérations existantes d'Audio Capture restent à cadrer.

## Correction du transcript

L'auteur doit pouvoir modifier le transcript d'une prise dans Editor,
pour corriger un mot mal reconnu ou une faute d'orthographe. Le texte
corrigé est conservé avec la prise concernée.

Il reste à décider quand conserver le calage existant, par exemple pour une
simple faute d'orthographe, et quand reprendre l'alignement, notamment si
l'auteur ajoute, retire ou scinde un mot.

Le transcript horodaté peut également servir de source aux
[sous-titres](./sous-titres.md). À terme, il fait aussi partie des contenus
consultables et éditables dans la
[vue des textes du projet Elcé](./integration-elce-editor.md#vue-des-textes-à-léchelle-du-projet).

Le calcul des visèmes peut s'ajouter à la préparation d'une voix destinée à
un avatar. Audio Capture montre déjà un calcul local à partir des temps de
caractères. La représentation et le pilotage des pistes de l'avatar font
l'objet d'un [chantier ultérieur](./pilotage-avatar.md).
