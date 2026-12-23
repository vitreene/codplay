# Son minimal — plan

Statut : **En cours**. Préalable aux sources master du graphe (étape 2 de la
[synthèse](./notes/finalisation/synthese.md)). Calques et variantes de langue
reportés.

## Décisions acceptées (utilisateur, 9, 19, 20 et 23 déc.)

### Master et timeline

- Le son n'est pas un item : il est porté par les pistes audio de `scene-layout`,
  même quand une story fille l'exploite. Il est représenté dans la timeline, pas
  sur la scène. Le traitement s'applique à tout master, son ou vidéo (audio de la
  vidéo).
- **Deux niveaux.** Les pistes portent des plages ; le mixer (tranche M) les
  assemble, élague, scinde et fond, assez pour les cas courants. Les stories
  réservent leur segment par des repères calés sur les cues des plages ;
  l'interface montre cette réservation. Déplacer des plages réordonne la lecture,
  les stories suivent.
- **Premier état** (tranche 1, réalisé) : une seule piste master d'une seule
  plage, sans élagage ni fondu. Le mixer le remplace.
- **Repère de liaison** : une story se lie à un marqueur ; un marqueur peut être
  calé sur un cue ou sur un événement du master (début, fin) ; son instant se
  résout depuis cette source et le placement de la plage, bornes d'élagage
  comprises quand l'élagage existera.
- **Effacer un master** (seule voie pour en poser un autre dans le premier état) :
  ses cues disparaissent de la scène ; les repères déjà fixés restent à leur
  instant — dans les KFs, ou comme marqueurs manuels (un marqueur calé sur un cue
  perd ce calage et garde son instant).
- **Retake** : par défaut, effacer le master puis importer le nouveau son.
  Troisième temps : comparer la nouvelle prise à l'ancienne pour retrouver les
  repères identiques, avec les bibliothèques de correspondance déjà identifiées
  ([repères de voix](./notes/finalisation/recalage-reperes-voix.md)).
- **Durée de scène** : une priorité, pas une assignation — le master d'abord (fin
  de la dernière plage des pistes master), sinon la durée posée par l'auteur.

### Mixer (23 déc.)

- **Pistes** : 3 au plus, ajoutées et retirées par l'auteur. Chaque piste a un
  volume (0 à 1), multiplié dans le volume de chacune de ses plages.
- **Master = rôle d'une piste**, jamais d'une plage ni d'un son. Plusieurs pistes
  peuvent l'avoir ; la zone master de la timeline regroupe ces pistes. Leur montage
  ne produit qu'un son et qu'une horloge : celle du contexte audio (`currentTime`).
- **Voix** : une plage dont le média a des cues. Aucun rôle déclaré.
- **Plage** : un média, sa place dans la scène, la portion jouée de sa source, un
  fondu d'entrée et un fondu de sortie. Opérations : déposer, déplacer (bout à
  bout compris), élaguer par ses bords, scinder à la tête de lecture, retirer.
- **Placement** : en temps de scène seulement ; l'accroche d'une plage à un repère
  viendra plus tard.
- **Fondu enchaîné** : pas d'outil dédié. Le recouvrement de plages est permis sur
  toutes les pistes ; un enchaîné est deux plages qui se recouvrent, chacune avec
  son fondu.
- **Rôle master** : il se donne et se retire en glissant le libellé d'une piste dans
  la zone master ou hors d'elle.
- **Recouvrement sur une piste** : la zone est agrandie ; chaque son y est montré
  par sa forme d'onde, dans une nuance de couleur différente.
- **Volume d'une piste** : une ligne horizontale dessinée sur la rangée de la piste,
  que l'on tire vers le haut ou le bas.
- **Cues** : elles restent dans l'analyse du média, en temps source. Une plage
  montre celles de sa portion, décalées à sa place ; élaguer, scinder et déplacer
  les font suivre, sans copie dans le document.
- **Préalable CodPlay** : l'évolution de media-sync décrite à la tranche M passe
  avant tout le reste du mixer.

### Import et analyse

- **Analyse = conséquence de l'import** : la façade garantit le traitement quel
  que soit le geste. Gestes : glisser un fichier son du bureau sur la piste master
  (une séquence de la façade importe le son et pose le master, un seul Undo) ;
  importer au chutier. L'enregistrement au chutier vient juste après le circuit
  d'import, dont il est une variante passant par la façade ; le TTS aussi.
  L'analyse est lancée automatiquement (utilisateur, 20 déc.).
- **Analyse attachée au média** : waveform, langue, transcript et cues. Les
  corrections de l'auteur s'y enregistrent aussi.
- **Cue = un mot** : le `Cue` d'Editor prend la définition d'Eddy (`TextTime`) :
  une cue par mot, avec son identité stable, son texte, son début et sa fin en
  millisecondes ; un instant isolé s'écrit début = fin. La position de
  rattachement (début, milieu, fin) est portée par le calage du marqueur. À modifier : `Cue` (`src/app/commands/types.ts`), `computeSnapGrid`
  (`sequence-editor/machine.ts`), `render/cue-row.ts`, la persistance (des
  `cues_json` du `Content` vers l'analyse du média), puis la spec du modèle de
  document et celle des cues et marqueurs, après validation. Comparaison dans
  [audio-de-scene](./notes/finalisation/audio-de-scene.md#une-cue-par-mot).
- **Langue** : détectée par le fournisseur, enregistrée avec l'analyse du média,
  corrigeable dans le panneau Son ; un changement relance la transcription.
- **Parcours** : transcription proposée, corrigée par l'auteur (corrections
  annulables comme toute édition), alignement forcé.
  Une correction qui garde le nombre et l'ordre des mots garde les temps ; ajouter,
  retirer ou scinder un mot relance l'alignement.
- **Panneau Son** : la sélection de la piste master ouvre, dans la colonne droite
  (région de l'inspecteur), le fichier et sa langue, le transcript éditable, l'état
  du traitement et « Aligner » (visible seulement si la règle de réalignement
  l'exige). Les cues restent dans la timeline.

### Package de traitement

- **Consolidation** (utilisateur, 20 déc.) : `audio-capture` était expérimental.
  Un nouveau package partagé, `packages/authoring/takes/`
  (`@codplay/takes`), reçoit les parties métier : des classes qui
  traitent chacune un aspect (waveform, transcription, alignement, synthèse, plus
  tard lip-sync, comparaison des retakes, puis caméra), documentées (README
  d'usage, spec). Un dossier par aspect : `voice/`, `lip-sync/`, plus tard
  `camera/`.
  Pas d'interface : l'interface reste liée à son application d'origine. Editor ne
  dialogue qu'avec son API.
- `audio-capture` ne garde que son panneau et une couche de compatibilité vers le
  nouveau package, revue plus tard. On n'intervient pas sur Elcé, qui n'importe que
  `registerAudioCaptureElement`.
- **Stratégie par fournisseur** (utilisateur, 20 déc.) : chaque fournisseur a sa
  stratégie ; un fournisseur payant minimise les accès. ElevenLabs : un seul appel
  de transcription horodatée par mot, langue comprise ; l'alignement n'est appelé
  que lorsqu'une correction l'exige.
- **Fournisseur** : ElevenLabs d'abord ; les alternatives locales (Whisper,
  macOS) viennent ensuite, comme améliorations.
- **Réglages du fournisseur** : section fournie par le module (fournisseur, clé
  en mémoire, sauvegarde facultative dans le navigateur, jamais dans le document).
  Proposée à la première utilisation ; accessible ensuite dans les paramètres
  d'application, une modale ouverte depuis le menu Fichier (à créer).
- **Ordre** : STT, puis TTS, puis visèmes (standard Oculus 15), hors de la première
  implémentation.
- **Plus tard** : le transcript comme source des sous-titres (recommandé), et la
  conservation du texte original d'un TTS pour sa langue.

## Existant

- Editor stocke `Content.waveform` et l'affiche ; aucun calcul dans le dépôt.
- Prototype Eddy (`/Users/Rve/Projets/eddy/app`, hors dépôt) : `waveform/`
  (décodage mono à 22 050 Hz, min/max par point, 2 048 points, worker ; format
  `WaveformDataV1` identique à `Waveform` d'Editor) et `whisper/transcribe-to-cues.ts`
  (Transformers.js, `whisper-small_timestamped`, horodatage par mot). La waveform
  est à porter dans le package de traitement ; Whisper servira l'alternative locale.

- Document : `EditorScene.masterItemId` (provisoire) désigne un item média ; lus par
  `builder-v2/item-persos.ts` (`sync: 'master'`), `sequence-editor` (`commands.ts`
  `setMasterWaveform`, `controller.ts`, `render/waveform-row.ts`,
  `render/track-label-list.ts`), `story-model` (`story-validation.ts` en `temp` pour la
  vidéo master, `story-commands.ts`, `edited-story.ts`) et la persistance SQLite
  (`master_item_id`). `meta.durationSource` n'est lu par aucune logique.
- Repères : un KF aimanté sur un cue ne garde que son instant ; le lien durable passe
  par un marqueur (`Keyframe.referenceId`, `story-model/time-references.ts`)
  ([spec cues et marqueurs](../specs/sequence-editor-v2-cues-markers-spec.md)).
- Chutier : `MediaCatalogue.importFiles` → `POST /api/scenes/:id/media` →
  `SqliteMediaCatalog` (`media_resources`, SHA-256). Le dépôt sur la scène
  (`scene-drop.ts`) importe puis crée l'item par la façade. Plan chutier : Safari et
  revue en attente ; M-3 (son) est l'objet de ce plan.
- `audio-capture` exporte `transcribeAudio` (texte seul, `timestamps_granularity:
  'none'`), `alignAudioToText` (mots et caractères horodatés),
  `generateSpeechWithTimestamps`, le stockage de clé et `AudioWord`.
- Précédent de build : la story d'avatar Rive émet sa voix comme perso `media`
  `sync: 'master'` sans item auteur
  (`authoring/story/rive-talking-avatar/rive-talking-avatar-story.ts`).

## Exécution

Statut : **Fixe**. Chaque tranche : tests du package (fixtures
propres), tests Editor, typecheck, build, Safari (serveur lancé par l'utilisateur),
revue manuelle ; specs mises à jour ensuite. Scènes de test adaptées par l'API.

### Tranche 0 — Package `takes`

1. Créer le package ; y migrer d'`audio-capture` les types (`audio/types.ts`) et les
   opérations ElevenLabs (`elevenlabs/` : requête, réponse, clé, voix, STT,
   alignement, synthèse, transformation), regroupées en classe fournisseur. Le suivi
   de tête et la timeline de visèmes Azure restent dans `audio-capture` jusqu'à
   leurs tranches (caméra, visèmes).
2. `audio-capture` importe le nouveau package ; son `index.ts` réexporte les mêmes
   noms (couche de compatibilité).
3. README d'usage et spec du package.

Acceptation : tests du package, typecheck d'`audio-capture` et d'Elcé, build
d'Elcé, panneau Avatar d'Elcé inchangé dans Safari (génération, alignement).

### Tranche 1 — Piste master et waveform

Implémentée, testée (suite Editor, `takes`) et validée dans Safari (critères
d'acceptation ci-dessous, Annuler compris) ; reste la revue manuelle de l'auteur, puis
les specs.

1. `takes` : `WaveformAnalyzer.analyze(file)` (décodage injectable ; mono 22 050 Hz,
   2 048 points min/max, sans worker). Tests sur une piste synthétique.
2. Média : `media_resources.analysis_json`, `GET/PUT /api/media-analysis/:mediaId`,
   lecture et cache de session par `MediaCatalogue.getAnalysis`. Remplace
   `Content.waveform` (colonne supprimée).
3. Document : `EditorScene.masterTrack: { ranges: [{ id, mediaId, source, startMs,
   durationMs }] }` (au plus une plage), portée par la vue du layout seul. `durationSource`
   devient `'arbitrary' | 'audio-primary'` et `meta.authorDurationMs` garde la durée de
   l'auteur : `meta.durationMs` reste la durée effective (lue par la timeline et le
   builder). `masterItemId` subsiste, `temp`, pour la vidéo master (item 7).
4. Façade : `placeMaster(media, durationMs)` (refusé si occupé ; un seul Undo) et
   `clearMaster()`. Toute importation de son (`MediaCatalogue`) déclenche l'analyse
   puis son `PUT`. Geste : dépôt d'un son du chutier (`SOUND_DRAG_TYPE`) ou d'un
   fichier du bureau sur la rangée master (`createMasterDrop`).
5. Timeline : rangée master toujours visible dans la vue du layout (vide : « Master —
   déposer un son »), forme d'onde de la plage lue dans l'analyse de son média
   (`SequenceEditorController.setWaveform`), lien ✕ pour effacer (`MASTER.CLEAR`).
6. Build : un perso `sound` `sync: 'master'` par plage, sans item, ajouté au seul
   document du layout (`master-persos.ts`, `build-scene.ts`).
7. Vidéo master : reportée à une tranche ultérieure (sous-titres : le `<video>` doit
   alors être visible). Le test provisoire de `story-validation.ts` reste sur
   `masterItemId` d'ici là.

Acceptation : déposer un son sur la piste master → waveform affichée, durée de
scène = durée du son, Play lit le son, Seek le recale ; rechargement conservé ;
effacer → plus de son, durée de l'auteur ; même fichier réimporté → même analyse
sans recalcul.

Revue de l'auteur (23 déc.) — décisions et état :

- Espace = bouton Play/Pause, Échap = bouton Stop, hors champ de saisie (`mount.ts`).
  Échap ne stoppe qu'en dernier recours : geste, création, sélection, menu et glisser
  de la timeline le consomment d'abord (`escapeStops` du bridge, `preventDefault` des
  consommateurs). Implémenté, testé, validé dans Safari ; reste la revue manuelle.
- Zoom : curseur logarithmique, bornes 10–400 px/s (maximum divisé par 2 : les events se placent à 0,1 s près) ; un clic sur « zoom » cadre
  la scène, ou la vie de l'item sélectionné (premier au dernier KF), avec marge.
  « Cadrer sur la plage » inchangé. Implémenté, testé, validé dans Safari ; reste la
  revue manuelle.
- Délai au Play après un Seek : réglé par le composant `sound` de CodPlay (Web
  Audio), adopté par le build (item 6). Mesuré dans Safari (23 déc., vrais clics) :
  Seek à 6 s puis Play, source lancée 63 ms après le clic à la position visée,
  horloge de la scène calée sur l'audio, sans recul ; page neuve, contexte suspendu
  repris par le clic du Play ; effacer puis Annuler, son retiré puis rejoué.

### Tranche M — Mixer

Statut : **Fixe** (aucun code avant le préalable CodPlay).

**Préalable CodPlay** (branche `codplay`, plan et réalisation là-bas, avant tout
code de cette tranche). Ce que l'Editor attend, à confirmer par le plan CodPlay :

- tant qu'au moins un perso `sound` `sync: 'master'` joue, la scène suit l'horloge
  du contexte audio ; deux sons master qui se recouvrent ne se mettent plus en
  pause l'un l'autre ; sans son master qui joue, le ticker du player ;
- un `media` master (élément natif) ne se mêle pas à des `sound` master ;
- un perso `sound` a un volume initial ; une transition sans `from` part de la
  valeur existante : le volume initial, ou la valeur d'une transition précédente
  (un son à 0,5 qui reçoit `{ volume: { to: 0.2, duration: 800 } }` descend de
  0,5 à 0,2). Le build de l'Editor donne toujours `from` ;
- d'autres questions peuvent apparaître dans le plan CodPlay.

**Actions**

1. Modèle (`src/app/commands/types.ts`) : `MasterTrack`/`MasterRange` remplacés par
   `EditorScene.audioTracks?: AudioTrack[]`, portée par la vue du layout seul
   (`story-model/story-view.ts`) :
   ```ts
   AudioTrack { id, master: boolean, volume: number, ranges: AudioRange[] }
   AudioRange { id, mediaId, source, startMs, sourceStartMs, durationMs, fadeInMs, fadeOutMs }
   ```
   Invariants : 3 pistes au plus ; `sourceStartMs + durationMs` dans la durée du
   média ; `durationMs > 0` ; `fadeInMs + fadeOutMs <= durationMs`. Durée de scène :
   fin de la dernière plage des pistes master (`durationSource`,
   `authorDurationMs` comme en tranche 1). `masterItemId` reste `temp` (vidéo
   master).
2. Commandes pures (`src/master-track/` devient `src/audio-tracks/`) :
   `addAudioTrack`, `removeAudioTrack`, `setTrackMaster`, `setTrackVolume`,
   `placeRange` (piste, média, instant), `moveRange` (instant, piste), `trimRange`
   (bord, instant), `splitRange` (instant), `removeRange`, `setRangeFades`.
3. Façade (`app/commands/facade.ts`, `editor-actions-facade.ts`) : un geste = une
   commande = un Undo ; le dépôt d'un fichier reste une séquence import + pose.
4. Persistance SQLite : `master_track_json` devient `audio_tracks_json`, sans
   migration.
5. Build (`builder-v2/master-persos.ts` devient `audio-persos.ts`) : un perso
   `sound` par plage, `sync: 'master'` si sa piste a le rôle, `auto` sinon ; `START`
   à `startMs` + pré-roll, fenêtre `startAt = sourceStartMs`,
   `endAt = sourceStartMs + durationMs` ; volume initial = volume de la piste ;
   fondu d'entrée par la transition du `START` (de 0 au volume de la piste) ;
   fondu de sortie par un
   événement à `fin − fadeOutMs` (transition vers 0). Formes exactes selon les
   réponses CodPlay.
6. Timeline (`sequence-editor/`) : une rangée par piste, la zone master en tête,
   rôle donné ou retiré en y glissant le libellé d'une piste ; rangée agrandie
   quand ses plages se recouvrent, une nuance de couleur par plage ; libellé : nom, ✕, lien « + piste son » jusqu'à 3 ; forme
   d'onde de chaque plage limitée à sa portion (`waveform-row.ts`) ; gestes sur le
   circuit de glisser existant (`pointer-session.ts`, `DRAG.*`) : corps = déplacer,
   bords = élaguer, coins hauts = fondus ; « Scinder » à la tête de lecture ;
   Suppr retire la plage sélectionnée ; dépôt du chutier ou du bureau sur une
   rangée à l'instant du pointeur (`master-drop.ts` généralisé). Chaque geste est
   un geste d'édition (interrompt Play). Volume de la piste : ligne horizontale sur sa rangée, tirée vers le haut ou le
   bas (geste d'édition, un Undo).
7. Cues : projection `cue.startMs − sourceStartMs + startMs`, limitée à la portion
   de la plage, dans `computeSnapGrid` et `cue-row.ts` (tranche 2).
8. Tests : commandes (invariants, scission, élagage, durée de scène), build
   (compilation CodPlay, fenêtres, sync par rôle, volumes et fondus), persistance
   aller-retour, rangées et gestes de la timeline, dépôt ; tests du master de
   tranche 1 adaptés.
9. Scène « Son tranche 1 — test » adaptée par l'API.

**Acceptation** (Safari, vrais clics) : deux voix sur deux pistes master et une
musique à 0,5 avec fondus ; Play et Seek au milieu d'un fondu ; recouvrement de
deux plages master sans coupure ; scinder puis déplacer une partie, élaguer : son
entendu aux bons instants, cues qui suivent (dès la tranche 2) ; durée de scène =
fin de la dernière plage master ; chaque geste annulable ; rechargement conservé.

### Tranche 2 — Analyse vocale (ElevenLabs)

1. `Cue` au modèle Eddy (`id`, `text`, `startMs`, `endMs`) ; `computeSnapGrid` : un
   point de début et un de fin par cue ; `cue-row.ts` : un trait par mot (fenêtre) et
   son libellé. Les cues sont lues dans l'analyse du média de la plage, projetées
   selon la tranche M (action 7).
2. Classe de transcription de `takes` : stratégie ElevenLabs en un appel (mots horodatés,
   langue) ; mots → cues ; langue enregistrée. Lancement automatique après l'import.
3. Réglages du fournisseur : section du package (clé en mémoire, sauvegarde
   facultative, stockage d'`audio-capture`) ; modale Paramètres du menu Fichier.
4. Panneau Son (colonne droite, sélection de la piste master) : fichier, langue,
   état du traitement, transcript éditable (corrections dans l'historique de
   l'application), « Aligner » selon la règle de correction.

Acceptation : voix réelle → cues par mot dans la timeline, aimantation sur début et
fin ; correction d'orthographe → temps gardés ; mot ajouté → « Aligner » → nouveaux
temps ; langue changée → transcription relancée ; clé absente du document, de
SQLite et des journaux.

### Tranche 3 — Stories liées aux cues

Marqueur calé sur un cue (cue et position), résolu dans `time-references.ts` ;
bornes de story depuis ces marqueurs ; réservation affichée sur la piste master ;
graphe : choix du mot comme le BDC Avatar. Acceptation : déplacer la plage déplace
les stories liées ; effacer le master laisse les marqueurs à leur instant.

### Ensuite

Enregistrement au chutier (variante de l'import), puis TTS, puis visèmes. Plus
tard : alternatives locales, comparaison des retakes, sous-titres.
