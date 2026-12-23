# CodPlay V2 — intégration des composants Avatar

> Version de référence : CodPlay V2 — 2026-12-23.

## Périmètre vérifié

Cette spécification décrit le raccord vérifié entre les composants Avatar de
`@codplay/component-v2` et les capacités Three.js/CodPlay, ainsi que le
contrôleur qui transpose TalkingHead (met4citizen, commit `7dfb8c08`). Elle
suit TalkingHead (ordre, comportement, constantes) ; les écarts retenus sont
listés plus bas.

Les contrats de relation, de bibliothèque et d'hôte Three.js restent ceux des
spécifications [rel](./third-party-rel-spec.md),
[bibliothèques tierces](./third-party-library-spec.md) et
[Three.js](./third-party-threejs-spec.md).

## Propriété et raccord

- `three-scene-host` possède le canvas, le renderer, la scène et le commit de
  rendu. Le composant `avatar` attache son modèle à l'hôte, l'y enregistre sous
  l'identité du perso et ne possède pas ces ressources.
- `avatar` est un composant logique attaché au host par `rel`. Sa définition
  publie une capacité Avatar opaque (`contribute`, `withdraw`) sous l'identité
  de cible du perso. Cette capacité existe avant la fin de l'analyse du modèle :
  une contribution reçue plus tôt est conservée.
- `avatar-mood`, `avatar-expression`, `avatar-lip-sync`, `avatar-gesture`,
  `avatar-idle`, `avatar-gaze` et `avatar-motion` sont des composants logiques
  attachés à cette cible. Chacun transmet une contribution : la liste datée des
  occurrences qu'il a reçues, fonction pure de ses `activeActions`, de son
  `state` et de son `initial`. Ils ne recherchent ni le modèle ni ses nœuds.
- Chaque instance Avatar analyse ses propres octets et crée son propre état
  natif. Les octets du modèle et des animations viennent du preload Three.js ;
  le composant ne télécharge rien et ne tient pas de cache parallèle.
- La présentation est pilotée par le temps CodPlay et le commit de l'hôte. Le
  composant enregistre un seul flux de contenu (`avatar-controller`, de 0 à
  l'infini) ; il n'introduit ni player, ni horloge, ni boucle de rendu, ni
  mixer Three.js.

## Contrôleur : Play = Seek

- À chaque temps `t`, le contrôleur calcule tout l'état de l'avatar depuis les
  contributions, dans l'ordre de TalkingHead `animate` : morphs, pose, clip,
  deltas des morphs virtuels, valeurs système, limites. Il ne lit rien qu'un
  échantillon précédent aurait laissé : atteindre `t` en jouant, en cherchant
  en avant ou en arrière donne le même modèle.
- Le scénario est reconstruit quand les contributions changent, ce qui arrive
  pendant la lecture à chaque nouvelle action. Toute valeur tirée au hasard
  vient d'une graine fixée par l'identité de ce qu'elle anime (perso, clé
  d'occurrence, nom et instant de création d'une animation), jamais par l'ordre
  de construction. Une occurrence arrivée plus tard ne change donc pas l'état
  aux instants passés.
- Les intégrateurs image par image de TalkingHead sont remplacés par leurs
  formes closes à la cadence de référence (30 images/s), interpolées
  linéairement entre deux images.
- Un départ vide d'image clé prend la valeur du morph à l'instant où cette
  image devient active (TalkingHead l. 2505).

## Contributions exercées

- **Humeur et expressions** : une humeur change la baseline et les animations
  de repos ; une expression du catalogue est jouée dans la file d'animations,
  et un `release` la coupe.
- **Lip-sync** : un visème par action `avatar:viseme`, avec sa durée et son
  poids.
- **Gestes** : un geste est un modèle de main TalkingHead ou une entrée du
  catalogue portant des images de main. Un geste du catalogue relâche les bras
  à sa fin ; un `release` les relâche plus tôt. Son oscillation procédurale
  s'éteint alors en 300 ms au lieu de s'arrêter net.
- **Regard** : vers la caméra, l'avatar applique `lookAt(null, null)` de
  TalkingHead. Il retire la rotation que la pose donne déjà à la tête, calculée
  depuis les valeurs de pose des hanches à la tête sans les rotations de repos
  du modèle, et suit la rotation de la caméra limitée à ±0,4 rad. Cette
  rotation est relue à chaque échantillon : un `lookAt` animé du perso
  `three-camera` est suivi. Vers un perso, l'avatar applique la branche
  `speakTo` : direction des yeux vers la position du perso. Le contact visuel
  lit la tête telle qu'elle est écrite sur l'os, rotations des morphs virtuels
  comprises, comme TalkingHead lit l'os (l. 2642) : les yeux compensent
  l'inclinaison réelle de la tête et restent sur la caméra.
- **Motion** : une posture TalkingHead ou un clip préchargé. Un `release`
  laisse le clip jouer en ralentissant jusqu'à l'arrêt pendant qu'il s'efface
  sur la pose, sur la durée du `release` (2 000 ms par défaut). La fin
  naturelle d'un clip sans boucle, ou l'arrivée d'un autre clip ou d'une
  posture, rend la pose montrée à ce moment sans ralentissement.
- **Idle** : clignement, respiration, dérive de la tête, mouvements des yeux,
  posture et variation, chacun activable, sur des tirages déterministes.

## Vocabulaire d'événements exercé

Les noms d'action portent la sélection stable : `avatar:mood:<humeur>`,
`avatar:expression:<nom>`, `avatar:gesture:<nom>`, `avatar:hands:talk` (tout
autre nom coupe les mains parlantes), `avatar:reach:<persoId>`,
`avatar:motion:<clip|posture>` et `avatar:gaze:<on|off|away|persoId>`. Les
familles expression, geste, portée et motion admettent `release`. Le perso `avatar-lip-sync` reçoit `avatar:viseme`. Les données
d'occurrence portent les valeurs qui varient : `durationMs`, `viseme`,
`weight`, `speed`, `loop`, `hand`.

Les types d'initial et de payload sont déclarés dans
[`avatar-types.ts`](../../authoring/component-v2/src/avatar/components/avatar-types.ts).
L'enregistrement des composants et le fournisseur de cible sont décrits par
[`avatar-definitions.ts`](../../authoring/component-v2/src/avatar/components/avatar-definitions.ts).

## Écarts retenus avec TalkingHead

- Le `release` d'un clip ralentit puis efface le clip ; TalkingHead l'arrête
  sur-le-champ (`stopAnimation`).
- L'oscillation d'un geste du catalogue s'éteint en 300 ms à un `release`.
- La cinématique du regard, de la portée et des yeux est calculée sur le
  squelette de repos et les valeurs de pose, sans relire les nœuds rendus.

## Preuves

Les suites de `packages/authoring/component-v2/tests/avatar/` couvrent :

- les contributions des composants
  ([`components.spec.ts`](../../authoring/component-v2/tests/avatar/components.spec.ts)) ;
- le composant central sur un GLB réel exporté
  ([`avatar-component.spec.ts`](../../authoring/component-v2/tests/avatar/avatar-component.spec.ts)) ;
- les morphs, la pose, le regard caméra, le contact visuel, le release d'un
  clip et l'extinction d'une oscillation
  ([`controller.spec.ts`](../../authoring/component-v2/tests/avatar/controller.spec.ts)) ;
- Play = Seek à plusieurs cadences, après un saut, et avec des contributions
  qui arrivent au fil du temps
  ([`play-seek.spec.ts`](../../authoring/component-v2/tests/avatar/play-seek.spec.ts)) ;
- les courbes TalkingHead, le catalogue, les instances d'animation et le rig
  (`curves`, `catalog`, `anim-instance`, `rig`, `active-actions-history`).

La démo V2 `avatar` exerce l'ensemble sur un modèle réel.

## Limites

- Les GLB `.gltf` multi-fichiers et les textures FBX latérales sont exclus.
- La capture en temps réel (voix, caméra) est hors périmètre.
- L'outil d'export `tools/scene-export` n'a pas été exercé avec les formats
  déclarés à l'engine.
