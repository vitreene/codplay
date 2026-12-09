# Pilotage des avatars par pistes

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

- La [préparation des voix](./preparation-voix.md) peut déjà produire une
  piste de visèmes. Le BDC Avatar d'Elcé conserve la prise, sa transcription
  et ses frames de visèmes.
- La [story d'avatar Rive parlant](../../../../authoring/story/specs/rive-talking-avatar-story-spec.md)
  prend en entrée un profil Rive, une voix et des valeurs ViewModel
  horodatées. Elle porte sa propre voix master. Son articulation avec la
  piste master d'Editor reste à définir.
- Le [raccord Avatar à Three.js](../../../../codplay/specs/third-party-avatar-spec.md)
  dispose déjà de composants dédiés au lip-sync et aux expressions
  d'humeur, pilotés sur le temps CodPlay.
