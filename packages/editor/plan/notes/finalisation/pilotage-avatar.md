# Pilotage des avatars par pistes

## Direction (utilisateur, 20 déc., intention, pas encore un plan)

La saisie du son sera couplée à l'usage d'un avatar : évolué dans Editor, simple
dans Elcé. Le [plan du son minimal](../../2026-12-09-son-minimal-plan.md) en pose
les premières bases. Suivront la caméra pour saisir gestes et expressions, voire
la captation du son ; le lip-sync est traité à part. L'avatar sera en 3D, en
animation Rive, ou ses données seront adressées à un service qui génère une vidéo
à la volée. À terme, c'est un projet complet et autonome qui se greffe aux
applications actuelles : ses traitements vivent dans des packages partagés, et ses
données (mots, cues, visèmes, gestes, expressions) ne dépendent pas du rendu.

Le pilotage des avatars vient après l'[audio de scène](./audio-de-scene.md).
À côté des pistes sonores, l'auteur doit pouvoir disposer de pistes dédiées
aux visèmes et aux expressions. Les visèmes pilotent les formes de bouche
pour synchroniser l'avatar avec la prise de voix. Les expressions portent
les changements d'expression de l'avatar sur l'axe temporel.

Le module doit être indépendant de l'application qui l'intègre et
réutilisable dans plusieurs projets, sous `packages/authoring/`. Il doit
pouvoir piloter des avatars Rive ou Three.js. Le format commun des pistes,
le raccord à la prise de voix, les correspondances propres à chaque avatar
et l'interface d'édition des expressions restent à définir.

## Visèmes

Standard (utilisateur, 19 déc.) : les 15 visèmes Oculus (`aa`, `E`, `I`, `O`, `U`,
`PP`, `SS`, `TH`, `CH`, `FF`, `kk`, `nn`, `RR`, `DD`, `sil`). Le composant
`avatar-lip-sync` de CodPlay et l'avatar 3D les reçoivent déjà par l'action
`avatar:viseme` : le nom du visème et sa durée voyagent dans les données de
l'occurrence, et l'avatar applique une enveloppe à chacun
([intégration Avatar](../../../../codplay/specs/third-party-avatar-spec.md)).
Le traitement vient juste après le STT et le TTS, hors de la première
implémentation.

Reconstruction : à partir du texte et des mots horodatés, avec les modules de langue
de TalkingHead (`lipsync-<langue>.mjs` : `preProcessText` et `wordsToVisemes` donnent
des visèmes en durées relatives, ramenées à l'échelle des temps de chaque mot).
Des mots horodatés suffisent, sans temps par caractère, donc tous les fournisseurs
de la [préparation des voix](./preparation-voix.md) conviennent. Le dépôt contient
déjà la copie française (`packages/authoring/components/avatar-engine/lipsync/`) ;
aucun code ne l'appelle encore. Le stockage d'une piste de visèmes n'est pas décidé.

Écartés ou secondaires :

- le jeu Azure 22 et le rig Rive d'Elcé sont un prototype, sans contrainte pour
  Editor ;
- wawa-lipsync et HeadAudio estiment les visèmes en temps réel depuis l'audio qui
  joue (Web Audio) : un aperçu en direct, pas une piste stockée rejouable au Seek.
  Le README de wawa-lipsync (`processAudio()` à chaque frame) ne décrit pas d'usage
  hors ligne ;
- Rhubarb est un outil en ligne de commande natif (formes A à H et X), gardé comme
  comparateur historique.

## Capture caméra et gestes

La démo AniMattor étudiée pour le BDC Avatar d'Elcé fournit un premier
exemple de coordination entre voix et mouvement. Le suivi caméra pilote les
paramètres de position et d'inclinaison de la tête du personnage Rive.
Le panneau Audio Capture d'Elcé enregistre la voix et des valeurs de tête
horodatées. À l'import de la prise, Elcé réunit ces valeurs et les visèmes
sur le même axe temporel.
[Étude Talking Head d'Elcé](../../../../elce/notes/2026-11-04-talking-head-study.md),
[conversion de la prise Avatar](../../../../elce/src/resources/bdcs/avatar/domain/avatar-service.ts).

Dans Editor, la capture caméra pourrait alimenter une piste de mouvements
ou de gestes synchronisée avec la prise de voix, aux côtés des visèmes et
des expressions. Par exemple, une inclinaison de tête captée pendant une
phrase pourrait être rejouée au même instant que le passage parlé. Le suivi
de tête fournit le premier cas. Les autres gestes à capter et leur
correspondance avec les contrôles Rive ou Three.js restent à définir.

## Points d'appui dans le dépôt

- Le BDC Avatar d'Elcé (prototype, jeu Azure 22) conserve la prise, sa
  transcription et ses frames de visèmes ; il reste une référence pour les
  opérations ElevenLabs d'audio-capture, pas pour les visèmes d'Editor.
- La [story d'avatar Rive parlant](../../../../authoring/story/specs/rive-talking-avatar-story-spec.md)
  (prototype) prend en entrée un profil Rive, une voix et des valeurs ViewModel
  horodatées. Elle porte sa propre voix master.
- Le [raccord Avatar à Three.js](../../../../codplay/specs/third-party-avatar-spec.md)
  dispose déjà de composants dédiés au lip-sync et aux expressions
  d'humeur, pilotés sur le temps CodPlay.
