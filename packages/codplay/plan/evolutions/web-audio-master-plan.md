# Composant `sound` (Web Audio)

> Statut : Fixe. Actions 1 à 10 faites ; specs : [sound](../../specs/sound-v2-spec.md),
> [media-sync](../../specs/media-sync-v2-spec.md),
> [preload](../../specs/preload-v2-spec.md). Actions 11 à 15 faites (préalable
> du mixer de l'Editor). Reste la phase Editor (mixer).

## Objectif

Rendre les sons par Web Audio : départ immédiat à toute position, horloge
monotone. Mesuré dans Safari sur un master `<audio>`/`<video>` : après un Seek,
le son met ~200 ms à avancer (~25 ms sans Seek), la scène attend ; quand le son
rattrape une horloge partie devant, le recul de `scene.timeMs` déclenche une
reconstruction qui met le master en pause puis le relance.

Le composant sert la voix (master), la musique et les bruitages. Il prépare le
mixer simplifié de l'Editor : mettre bout à bout, élaguer, scinder, volume d'un
canal, fondu enchaîné, sur 2 ou 3 pistes simultanées au plus.

## Ordre de travail

1. Sur `codplay` : actions 1 à 10. Fait.
2. Sur `editor` : synchronisation, master de l'Editor passé à `sound`. Fait.
3. Sur `codplay` : actions 11 à 15, préalable du mixer. Fait.
   ([tranche M du plan du son de l'Editor](../../../editor/plan/2026-12-09-son-minimal-plan.md)).
4. Sur `editor` : le mixer. La story partagée de l'avatar (`authoring`) passe à
   `sound` sur `develop`, le test d'Elcé qui en dépend sur `elce`.
Pas d'aller-retour entre les branches.

## Décisions

- Fixe — un perso `sound` par source sonore ; voix, musique et bruitages sont
  des instances distinctes. Pas de perso pour le contexte audio.
- Fixe — la sémantique est celle de `media` : `src`, `sync` (`auto` ou
  `master`), broadcasts `START`/`PAUSE`/`STOP`. La fenêtre `startAt`/`endAt` de
  `START` élague ; scinder = deux persos sur la même source ; bout à bout =
  `START` successifs ; un bruitage sur événement = un `START` déclenché.
- Fixe — le master est une propriété du son, pas une affaire de composant :
  media-sync reste propriétaire de l'horloge master et choisit le master parmi
  les persos qui publient la surface de lecture `media`, `media` ou `sound`.
- Fixe — un son non master (musique) garde la précision relative de `auto` :
  repositionné au Seek, pas à chaque image.
- Fixe — un seul `AudioContext` pour la page, créé au premier besoin (décodage
  d'une source `sound` ou premier composant `sound`), jamais fermé par un
  player. Une scène sans son n'en crée pas ; le builder n'en crée jamais.
- Fixe — le builder donne le type de ressource natif `audio-buffer` aux sources
  des persos `sound` ; le préchargement les décode sur le contexte partagé. Une
  source est décodée une fois par URL et partagée.
- Fixe D1 — la hauteur du son change avec la vitesse.
- Fixe D2 — pas de contrôles natifs.
- Fixe — `media` est inchangé (sons et vidéos sur élément, vidéo master
  comprise).
- Fixe D3 — `broadcast` délimite le domaine du son : le volume s'anime par
  `broadcast.transition`, jamais par `style` (exclu). La transition est revue
  dans media-sync, pour `sound` comme pour `media`.
- Fixe D4 — `type` et `transition` sont indépendants : un `broadcast` sans
  `type` change le volume sans toucher à l'état de lecture.
- Fixe D5 — un `STOP` ou un `PAUSE` avec transition est la forme courte
  implicite de la séquence d'actions existante « transition, puis commande » :
  le fondu d'abord, puis l'arrêt ou la pause. `transition.ease` est facultatif,
  courbes d'ACE, linéaire par défaut. Un autre ordre s'écrit avec la séquence
  explicite (tableau de pas).
- Fixe D6 — la transition prend la forme du moteur commun, une écriture
  unifiée : `transition: { volume: { from?, to, duration, ease? } }`, comme une
  animation de style mais sous `broadcast`. Media-sync l'applique par
  `applyTransition` de la surface (`media` et `sound`), calculée avec les
  primitives d'ACE (`prepareTween`/`resolveTween`) ; l'interpolation linéaire
  propre à `media` disparaît. Elle se compte depuis l'instant de sa propre
  occurrence, tient sa valeur finale ensuite, et se reconstruit au Seek par le
  rejeu des occurrences. L'ancienne forme `{ from, to, duration }` est
  refusée par le build.
- Fixe D7 — un navigateur ne démarre le son qu'après un geste de l'utilisateur ;
  le contexte reste suspendu jusque-là. Au Play, la source est programmée tout
  de suite et la scène attend le démarrage du son sur l'horloge audio figée :
  une légère latence plutôt qu'un début de son coupé, aucun défaut de lecture
  ajouté. Le premier geste sur la page reprend le contexte (`click`, `keydown`,
  `touchend`), même si le premier son démarre plus tard que le geste du Play.
  Un contexte qui ne tourne pas après 1 s est bloqué : la source est abandonnée,
  la scène, même avec un master, avance sur son horloge interne, media-sync
  recale la surface à chaque image sur la position atteinte, et le son démarre
  à cette position dès que le contexte tourne. Un avertissement CodPlay
  `RUNTIME_SOUND_OUTPUT_BLOCKED` part alors, une fois par épisode.
- Fixe D8 — les `sound` lisent tous l'horloge du contexte audio : plusieurs
  `sound` master jouent ensemble, et un `sound` master qui démarre ne met pas en
  pause les autres `sound` master. L'horloge de la scène se lit sur le master
  actif le plus récemment activé qui joue encore ; s'il a fini ou s'il est en
  pause, sur le précédent qui joue ; sans master qui joue, sur le ticker.
- Fixe D9 — un `media` master ne se mêle pas aux `sound` master : quand l'un des
  deux est un `media`, le master qui démarre met l'autre en pause (règle actuelle,
  gardée).
- Fixe D10 — `sound.initial.volume`, nombre de 0 à 1, plein par défaut, initial
  seulement : gain de départ du son. Une transition sans `from` part de la valeur
  existante : le volume initial, ou la valeur d'une transition précédente (un son
  à 0,5 qui reçoit `{ volume: { to: 0.2, duration: 800 } }` descend de 0,5 à 0,2).
  Un Seek revenu avant toute transition rend le volume initial.

## Hors plan

- Sous-titres : perso texte rendu par CodPlay sur l'horloge de la scène
  (WebVTT ou transcription horodatée), sans `<video>` ; l'accessibilité passe
  par le DOM.
- Effets sonores : futurs modules du graphe, insérés entre le gain d'un son et
  la sortie.
- Volume d'un canal : multiplié par le builder de l'Editor dans le volume de
  chaque son de la piste.
- Compensation de `outputLatency`, seuil pour les sons longs.
- Message explicite à l'utilisateur quand le son est bloqué : relier la sortie
  de diagnostics du player au canal de l'instance (les avertissements du player
  vont aujourd'hui à la console) puis l'afficher côté hôte.

## Actions

1. Contexte partagé — `src/runtime/audio/audio-context.ts` : accès paresseux à
   l'`AudioContext` unique.
2. Builder — `scene-builder.ts`, `scene-build.ts` : type `audio-buffer` pour les
   sources des persos `sound` ; liste native (l. 688), export et
   `requirements.resources`.
3. Préchargement — même circuit que les formats Three.js (résultat gardé par
   URL dans un module, lu par le composant, libéré à l'éviction du cache) :
   - `src/runtime/audio/audio-buffers.ts` : `loadAudioBuffer` (`fetch` puis
     `decodeAudioData` sur le contexte partagé), `getAudioBuffer`,
     `releaseAudioBuffer` ;
   - `create-runtime-preload.ts` : type natif `audio-buffer` →
     `loadAudioBuffer`, métadonnées `{ type: 'audio-buffer', durationMs }` ;
     échec : avertissement en `broadcast`,
     `RUNTIME_PRELOAD_RESOURCES_UNAVAILABLE` en `author` ;
   - `codplay-facade.ts` : l'éviction du cache appelle aussi
     `releaseAudioBuffer`.
4. Composant — `src/runtime/components/sound/` :
   - `sound-component.ts`, `sound-types.ts`, `sound-validation.ts`, inscrits
     au catalogue des composants ;
   - `web-audio-playback.ts` (classe) publie la surface `media` :
     - `play` crée une source au départ de la position mémorisée ;
     - `pause` mémorise la position et arrête la source ;
     - `seekTo` relance la source si elle joue ;
     - position = départ + (`context.currentTime` − instant du départ) × vitesse,
       bornée à la fenêtre et à la durée ;
     - `isPaused` = pas de source active ; à la fin naturelle, pause à la durée ;
     - chaîne d'un son : source → gain → sortie.
   Le contexte est passé au constructeur pour les tests.
5. media-sync — `media-sync-state.ts` : enregistrer aussi les persos `sound`
   (sync lu sur l'initial compilé) ; le reste du module est inchangé.
6. Transition — `media-sync-playback.ts`, `media-sync-broadcasts.ts`,
   `media-sync-types.ts` : transitions selon D3 à D6, appliquées par
   `applyTransition` de la surface (`media` et `sound`) ; validation du build.
7. Tests (fixtures propres) :
   - lecture (contexte de test injecté) : position, pause, Seek en lecture,
     vitesse, fin, fenêtre, gain ;
   - builder : sources `sound` typées `audio-buffer`, `media` inchangé ;
   - préchargement : décodage, partage par URL, échecs selon le mode, aucun
     contexte créé sans son ;
   - media-sync : master `sound`, `sound` auto à côté, remplacement de master ;
   - suites media-sync, media et façade existantes inchangées.
8. Démos (écritures annoncées) :
   - `avatar` et `rive` : leur master passe à `sound` ;
   - démo `sound` : voix master, musique `auto` baissée par une action pendant la
     voix, un son élagué et un son scindé.
9. Sortie bloquée (D7) :
   - `audio-output.ts` : le premier geste de la page reprend le contexte ;
   - `web-audio-playback.ts` : `play` demande la reprise une fois par requête et
     programme la source tout de suite ; sans contexte qui tourne après 1 s, il
     l'abandonne et attend, en pause (`isAwaitingOutput`) ;
   - `component-surface-types.ts` : `isAwaitingOutput` facultatif ;
   - media-sync : recalage de la surface qui attend, pause et arrêt qui la
     atteignent, `media-sync-output-watch.ts` (avertissement) ;
     `diagnosticOutput` ajouté au contexte des modules (`module-service-types`,
     `runtime-engine`, `lifecycle-controller`) ;
   - tests : lecture (attente, abandon, jonction), reprise au geste, media-sync
     (jonction, avertissement), façade (attente au départ, scène qui avance,
     avertissement, son qui rejoint).
10. Specs après validation : spec `sound` (nouvelle, aucun propriétaire
    existant), media-sync (choix du master, sortie bloquée), preload
    (`audio-buffer`). Fait.
11. Tests des points implémentés mais hors contrat certifié, puis leur entrée
    dans les specs `sound` et preload :
    - `audio-buffer` : modes d'échec, exigences de ressources, libération à
      l'éviction du cache de la façade ;
    - aucun `AudioContext` pour une scène sans perso `sound` ;
    - surface silencieuse d'une source non préparée ;
    - arrêt de la source et détachement du gain à la destruction du player.
    Fait.

12. Horloge et masters (D8, D9) — `media-sync-types.ts`, `media-sync-state.ts` :
    l'état d'un son porte le type de son perso (`media` ou `sound`) ;
    `media-sync-playback.ts` :
    - `pausePreviousMasters` épargne un `sound` master quand le nouveau master est
      un `sound` ;
    - `resolveTimelineFromMaster` parcourt les masters actifs du plus récent au
      plus ancien et retient le premier qui joue dans sa fenêtre.
13. Volume initial (D10) — `sound-types.ts`, `sound-validation.ts` (volume hors 0–1
    refusé : `AUTHOR_SOUND_VOLUME_INVALID` ; volume dans une action :
    `AUTHOR_SOUND_INITIAL_ONLY`), `sound-component.ts` et `web-audio-playback.ts`
    (gain de départ) ; media-sync : l'état porte la valeur de départ de chaque
    propriété, lue sur l'initial compilé, pour les transitions sans `from` et la
    remise à zéro du Seek.
14. Tests (fixtures propres) : deux `sound` master qui se recouvrent (aucune pause,
    horloge lue sur le plus récent puis sur le précédent quand il finit) ; un
    `media` master et un `sound` master (pause gardée) ; transition sans `from`
    depuis le volume initial et Seek revenu avant toute transition ; build et refus
    du volume ; gain de départ de la lecture ; façade : deux voix master qui se
    recouvrent.
15. Démo `sound` (écriture annoncée) : la seconde partie de la musique part à un
    volume initial de 0,25 (sous la voix) et remonte sans `from` ; une seconde voix
    master recouvre la fin de la première.
    Specs `sound` et media-sync après validation. Fait (12 à 15).

## Acceptation

- Codplay : typecheck, tests, build.
- Safari :
  - démo `avatar` : démarrage après Seek de l'ordre de la latence de sortie,
    horloge sans recul, Play/Pause/Seek/fin/STOP, lip-sync synchrone ;
  - démo `rive` : non-régression ;
  - démo `sound` : la musique baisse puis remonte pendant la voix, en Play et
    au Seek ; élagage et scission entendus aux bons instants ;
  - une scène sans son ne crée pas d'`AudioContext` ;
  - sortie bloquée : sur page neuve, Play sans geste, la scène attend 1 s puis
    avance et l'avertissement paraît en console ; un geste ensuite, le son
    rejoint à la position atteinte, horloge sans recul ; Play avec geste :
    début du son entier, latence de démarrage mesurée.
- Actions 12 à 15 : typecheck, tests, build ; Safari, démo `sound` : les deux voix
  master se recouvrent sans coupure, l'horloge de la scène avance sans recul ni
  saut ; la seconde partie de la musique part basse puis remonte depuis ce
  volume ; Play, Pause, Seek dans le recouvrement.
- Phase Editor (sur `editor`) : critères de la tranche 1 du son, puis ceux du
  mixer, définis dans le plan du son de l'Editor.
