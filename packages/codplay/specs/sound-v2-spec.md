# CodPlay V2 — composant `sound`

> Version de référence : CodPlay V2 — 2026-12-23.

## Rôle

Un perso `sound` joue une source sonore décodée, par Web Audio : une voix, une
musique ou un bruitage. Chaque source sonore est un perso distinct ; aucun perso
ne représente le contexte audio. Le composant n'a ni balisage ni contrôles
natifs. Il publie la surface de lecture `media`, et le module `media-sync` le
pilote comme un perso `media` : horloge master, commandes, fenêtre, vitesse,
transitions et Seek sont décrits par la
[spécification media-sync](./media-sync-v2-spec.md).

`media` reste le composant des sons et vidéos portés par un élément natif.

```ts
{ id: 'voice', type: 'sound', initial: { src: '/assets/voice.mp3', sync: 'master' } }
{ id: 'music', type: 'sound', initial: { src: '/assets/music.mp3', volume: 0.6 },
  actions: { 'voice:start': { broadcast: { transition: { volume: { to: 0.3, duration: 800 } } } } } }
```

## Déclaration

- `initial.src` est une chaîne non vide, sinon `AUTHOR_SOUND_SRC_INVALID`.
- `initial.sync` vaut `auto`, par défaut, ou `master`. `independent` est refusé
  (`AUTHOR_SOUND_SYNC_INVALID`) : un son sans contrôles natifs n'a pas de
  lecture propre à préserver.
- `initial.volume`, facultatif, est un nombre de 0 à 1, plein par défaut, sinon
  `AUTHOR_SOUND_VOLUME_INVALID` : c'est le gain de départ du son.
- `src`, `sync` et `volume` sont des configurations initiales : une action qui
  porte l'un d'eux est refusée (`AUTHOR_SOUND_INITIAL_ONLY`). Le volume change
  ensuite par les transitions de `broadcast`.
- Une action porte ses commandes dans `broadcast` : `type` parmi `START`,
  `PAUSE` et `STOP`, `transition`, ou les deux. `RESUME`, réservé à `media`, est
  refusé (`AUTHOR_MEDIA_BROADCAST_TYPE_INVALID`). Les autres règles de
  `broadcast` sont communes à `media` et `sound` (media-sync).

Élaguer un son est la fenêtre `startAt`/`endAt` de son `START`. Scinder un son
revient à déclarer deux persos sur la même source. Mettre des sons bout à bout
se fait par des `START` successifs, et un bruitage sur événement par un `START`
déclenché.

## Source décodée

Le builder donne le type natif `audio-buffer` aux sources d'un perso `sound`,
quelle que soit leur extension, y compris pour une URL qu'un perso `media`
déclare aussi. Le préchargement les décode une fois par URL
([spécification preload](./preload-v2-spec.md)).

Le composant lit le son décodé de sa source à son initialisation. Une source
que le préchargement n'a pas préparée donne une surface silencieuse : en pause,
à la position zéro, de durée inconnue ; la scène avance alors sur son horloge.

## Contexte audio

La page a un seul `AudioContext`, créé une fois, au premier besoin : le
décodage d'une source `sound`, sur lequel le composant joue ensuite. Une scène
sans perso `sound` n'en crée pas, le build non plus, et aucun player ne le
ferme : un second player de la page joue sur le même contexte. Tous les sons lisent donc la même horloge,
celle du contexte : c'est ce qui permet à plusieurs sons master de jouer
ensemble (media-sync). Le module
`runtime/audio` permet de fournir un contexte existant (`useAudioContext`) ; la
façade ne l'expose pas.

Un navigateur crée suspendu un contexte qui naît hors d'un geste de
l'utilisateur. Le premier geste sur la page (`click`, `keydown`, `touchend`,
écoutés en capture sur le document) le reprend, même si le premier son démarre
plus tard que le geste qui a lancé la scène. Les écouteurs sont retirés dès que
le contexte tourne. Un contexte créé en marche, ou fourni par un hôte,
n'installe aucun écouteur.

## Lecture

Le graphe d'un son est : source, gain, sortie du contexte. Une source ne sert
qu'une fois : chaque départ en crée une nouvelle.

- **Position** : départ + (`currentTime` − instant du départ) × vitesse, bornée
  à la fenêtre et à la durée du son. Lue sur l'horloge audio, elle ne recule
  jamais d'elle-même.
- **`play`** démarre à la position mémorisée ; **`pause`** mémorise la position
  atteinte et arrête la source.
- **`seekTo`** relance la source à la position visée si elle joue et s'en
  écarte de plus de 40 ms ; un son en pause mémorise seulement la position.
- **`stopAt`** arrête la source et mémorise une position.
- **Fenêtre** : la source s'arrête à la fin de la fenêtre, ou à la fin du son.
  À sa fin naturelle, le son reste en pause à cette fin ; un arrêt commandé ne
  compte pas comme une fin naturelle.
- **Vitesse** : changer la vitesse garde la position ; la hauteur du son suit la
  vitesse.
- **Volume** : le gain part du volume initial ; la valeur `volume` d'une
  transition le fixe ensuite, bornée entre 0 et 1.
- `isPaused` est vrai tant qu'aucune source ne joue : arrêté, en pause ou à sa
  fin.

## Sortie qui ne démarre pas

Au `play`, si le contexte ne tourne pas, le son lui demande de reprendre, une
fois par demande de lecture, et programme sa source aussitôt. L'horloge audio
reste figée jusqu'au démarrage : une légère latence plutôt qu'un début de son
coupé. Si le contexte tourne dans la seconde, la source continue.

Si le contexte ne tourne toujours pas après 1 s, la sortie est tenue pour
bloquée : le son abandonne sa source, garde la position que donnait l'horloge
audio et attend, en pause (`isAwaitingOutput`). Pendant cette attente, un
nouveau `play` ne programme rien tant que le contexte reste suspendu ; une fois
le contexte en marche, le son démarre à la position où media-sync l'a placé. Un
`pause` ou un `stopAt` abandonne la demande en cours ; le `play` suivant
sollicite de nouveau le contexte. Le comportement de la scène pendant cette
attente relève de media-sync.

## Limites

- La latence de sortie (`outputLatency`) n'est pas compensée.
- Un son est décodé entièrement en mémoire, quelle que soit sa durée.
- Aucun effet sonore ne s'insère entre le gain et la sortie.
- Aucun sous-titre n'est porté par le composant.
- L'avertissement de sortie bloquée part sur la sortie de diagnostics du
  player ; il n'est pas relayé à l'hôte.

À la destruction du player, le composant arrête sa source et détache son gain ;
le retrait de l'URL du cache de la façade libère le son décodé
([spécification preload](./preload-v2-spec.md)).


## Preuves

- [`sound-build.spec.ts`](../tests/scene/compiled/sound-build.spec.ts) couvre le
  type `audio-buffer` des sources, leur inscription dans les ressources requises,
  l'URL partagée avec un `media`, les refus de la déclaration, le volume initial
  admis et refusé, les formes de `broadcast` et le refus de `RESUME`.
- [`web-audio-playback.spec.ts`](../tests/runtime/audio/web-audio-playback.spec.ts)
  couvre la position sur l'horloge audio, la pause, le Seek et sa tolérance, la
  vitesse, la fenêtre, la fin naturelle, le gain et son départ au volume
  initial, la durée, et l'attente puis l'abandon de la sortie.
- [`audio-output.spec.ts`](../tests/runtime/audio/audio-output.spec.ts) couvre
  la création unique du contexte et sa reprise au premier geste.
- [`audio-buffer-preload.spec.ts`](../tests/runtime/audio/audio-buffer-preload.spec.ts)
  couvre le décodage une fois par URL, la libération et le passage par le
  service de préchargement.
- [`sound-master.spec.ts`](../tests/facade/sound-master.spec.ts) exerce le player
  public : lecture sans élément média, voix master qui conduit l'horloge, deux
  voix master qui se recouvrent, volume initial, musique baissée par une
  transition seule, source non préparée silencieuse, destruction, libération à
  l'éviction du cache, et sortie bloquée.
- [`audio-context-creation.spec.ts`](../tests/facade/audio-context-creation.spec.ts)
  vérifie qu'une scène sans son ne crée pas de contexte audio, ni le build d'une
  scène avec son, qu'un son décodé en crée un pour la page, et qu'aucun player ne
  le ferme : un second player joue sur le même.
