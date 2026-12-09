# Son minimal — plan

Statut : **En cours**. Préalable aux sources master du graphe (étape 2 de la
[synthèse](./notes/finalisation/synthese.md)). Mix, sources multiples, calques et
variantes de langue reportés.

## Décisions acceptées (utilisateur, 9 déc.)

- Le son n'est pas un item : il est porté par la piste master de la scène.
  Plusieurs masters (son ou vidéo) peuvent se suivre ; leur exécution simultanée
  est interdite. Le premier état ne prévoit pas le multi : un dépôt sur un master
  déjà occupé est neutralisé, aucune règle de remplacement n'est écrite.
- **Effacer un master** (seule voie pour en poser un autre dans ce premier état) :
  ses cues sont supprimées avec lui ; les repères déjà fixés restent à leur
  instant — dans les KFs, ou comme marqueurs manuels (un marqueur calé sur un cue
  perd ce calage et garde son instant).
- **Durée de scène** calée sur le master dès le premier état
  (`durationSource: 'audio-primary'`).
- **Panneau Son** : la sélection de la piste master ouvre, dans la colonne droite
  (région de l'inspecteur), le fichier et sa langue, le transcript éditable, l'état
  du prétraitement et « Aligner » (visible seulement si la règle de réalignement
  l'exige). Les cues restent dans la timeline.
- **Langue** : détectée par le fournisseur par défaut, enregistrée dans
  `Content.lang`, corrigeable dans le panneau Son ; un changement relance la
  transcription.
- **Réglages du fournisseur** : section fournie par le module (fournisseur, clé
  en mémoire, sauvegarde facultative dans le navigateur, jamais dans le document).
  Proposée à la première utilisation ; accessible ensuite dans les paramètres
  d'application, une modale ouverte depuis le menu Fichier (à créer).
- **Geste** : glisser un fichier son du bureau sur la piste master ; une séquence
  de la façade importe le son et ajoute le master (un seul Undo).
- **Prétraitement de la voix** : classe ressource dans `packages/authoring/`,
  indépendante de l'application. Elle choisit son fournisseur (clé ElevenLabs,
  Whisper ou équivalent) ; Editor ne dialogue qu'avec son API. Elle produit la
  waveform, le transcript horodaté et les cues (début et fin de chaque mot).
  Reprend les opérations ElevenLabs et les types `AudioWord`/`AudioAlignment`
  d'`audio-capture` sans les dupliquer ; `audio-capture` reste inchangé (Avatar
  hors cadrage).
- Le prétraitement s'applique à tout master, son ou vidéo (audio de la vidéo) ;
  le panneau Son est le panneau du master. Un master est toujours porté par
  `scene-layout`, même quand une story fille l'exploite.
- **Parcours** : transcription proposée, corrigée par l'auteur, alignement forcé.
  Une correction qui garde le nombre et l'ordre des mots garde les temps ; ajouter,
  retirer ou scinder un mot relance l'alignement.
- **Repère de liaison** : une story se lie à un marqueur ; un marqueur peut être
  calé sur un cue ou sur un événement du master (début, fin) ; son instant se
  résout depuis cette source et le placement du son. Quand l'élagage existera, les
  bornes employées seront celles de la plage retenue.

## Existant

- Editor stocke `Content.waveform` et l'affiche ; aucun calcul dans le dépôt.
- Prototype Eddy (`/Users/Rve/Projets/eddy/app`, hors dépôt) : `waveform/`
  (décodage mono à 22 050 Hz, min/max par point, 2 048 points, worker ; format
  `WaveformDataV1` identique à `Waveform` d'Editor) et `whisper/transcribe-to-cues.ts`
  (Transformers.js, `whisper-small_timestamped`, horodatage par mot). Sources à
  porter dans le module de prétraitement.
