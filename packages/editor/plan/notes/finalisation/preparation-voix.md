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
un service de transcription que ce parcours n'appelle pas.

Pour Editor, le raccord à étudier va de la prise préparée à
l'[audio de scène](./audio-de-scene.md). On veut pouvoir disposer du média,
de sa langue et, lorsqu'ils sont disponibles, du transcript et des
horodatages. Les mots horodatés rejoignent les cues de l'enregistrement
([une cue par mot](./audio-de-scene.md#une-cue-par-mot)).

Ordre de traitement (utilisateur, 19 déc.) : import et analyse (STT), puis
génération de voix (TTS), puis, immédiatement après, les
[visèmes](./pilotage-avatar.md#visèmes). Les visèmes ne font pas partie de la
première implémentation.

## Import et analyse d'un son

L'analyse est une conséquence de l'import, quel que soit le geste, et le résultat est attaché au
média (le fichier du catalogue, adressé par SHA-256 : mêmes octets, même
analyse), comme dans le prototype Eddy, où la waveform et la transcription
Whisper sont calculées à l'import dans le navigateur, dans des workers, puis
persistées avec le contenu. Le résultat comprend la waveform (format `Waveform`
d'Editor, 2 048 points min/max), la durée, un indicateur de voix, la langue, le
transcript et les mots horodatés. La waveform est toujours calculée ; le reste ne
vaut que pour une voix.

Les corrections de l'auteur s'enregistrent aussi avec l'analyse du média. Chaque langue est un enregistrement distinct,
donc un média et une analyse distincts
([variantes par langue](./localisation-contenus.md)).

## Origine du son et détection de voix

| Origine | Voix ? |
|---|---|
| Enregistré dans le chutier (bouton à créer ; Eddy a un `AudioRecorder`, audio-capture a « Micro ») | Oui, par construction. |
| Généré par TTS | Oui, par construction ; texte et temps connus. |
| Fichier importé | À déterminer. |

Aucun détecteur de voix n'existe dans Elcé, Eddy ni Editor (recherche faite
dans les trois). Règle proposée pour le premier état, non validée : un fichier
importé est une voix quand le STT y reconnaît des mots. Un détecteur dédié ne
viendrait que si les faux positifs, ou le coût d'un STT distant lancé sur de la
musique, le justifient.

## Fournisseurs de transcription

Les deux voies sont recommandées à terme. ElevenLabs d'abord ; les alternatives
locales (Whisper, macOS) viennent ensuite, comme améliorations (utilisateur, 20 déc.).

- **Whisper local.** Transformers.js dans un worker. Eddy emploie
  `onnx-community/whisper-small_timestamped` (q8, WebGPU sinon WASM, 16 kHz),
  langue forcée à `fr`, un mot par chunk `[début, fin]`. La langue devra être
  détectée.
- **ElevenLabs.** `scribe_v2` ; `timestamps_granularity` accepte `word` ou
  `character` ; la réponse donne `language_code`, `language_probability` et des
  éléments typés `word`, `spacing` ou `audio_event`, avec leurs temps. Appel
  payant (la documentation précise une facturation à la durée de l'audio, par
  canal). La clé reste en mémoire, avec une sauvegarde facultative dans le
  navigateur, jamais dans le document.
- **macOS (option à qualifier).** À partir de macOS 26, `SpeechAnalyzer` avec
  `SpeechTranscriber` (sur l'appareil, mots avec `audioTimeRange`) et
  `SpeechDetector`. Essai du 19 déc. (macOS 27.3, fr_FR déjà installé, petit
  programme Swift hors dépôt) : sur une voix de synthèse française de 6,9 s,
  17 mots horodatés en 0,4 s avec une erreur de reconnaissance ; aucun mot sur une
  suite d'accords de synthèse ; pour 3 s de musique puis la voix, les mots
  commencent à 2,97 s. Le `SpeechDetector` est refusé seul (« use with a
  transcriber module ») et n'a rien rendu associé au transcripteur. Sons
  synthétiques seulement. Fournisseur propre aux Mac, appelé par un programme
  natif, donc une option et jamais un prérequis ; l'API Web Speech de Safari n'a
  pas été explorée.

## Génération de voix

Une voix générée entre au chutier comme un média, avec son analyse déjà connue :
la synthèse horodatée d'ElevenLabs (`generateSpeechWithTimestamps` d'audio-capture,
dix voix prédéfinies, clé de l'auteur) renvoie l'audio et les temps par
caractère, d'où les mots. Ni STT ni détection. Alternatives locales à comparer
([étude des traitements vocaux locaux](../../../../../prospective/local-voice-processing/2026-11-05-local-voice-processing-study.md)) :
Kokoro-JS (une seule voix française) et Piper (GPL-3.0, alignements de phonèmes).
HeadTTS ne prend en charge que l'anglais.

## Correction du transcript

L'auteur doit pouvoir modifier le transcript d'une prise dans Editor,
pour corriger un mot mal reconnu ou une faute d'orthographe. Le texte
corrigé est conservé avec la prise concernée.

Une correction qui garde le nombre et l'ordre des mots garde les temps ; ajouter,
retirer ou scinder un mot relance l'alignement
([plan du son minimal](../../2026-12-09-son-minimal-plan.md)).

Le transcript horodaté peut également servir de source aux
[sous-titres](./sous-titres.md). À terme, il fait aussi partie des contenus
consultables et éditables dans la
[vue des textes du projet Elcé](./integration-elce-editor.md#vue-des-textes-à-léchelle-du-projet).
