# CodPlay V2 — synchronisation des médias natifs

> Version de référence : CodPlay V2 — 2026-12-23.

## Périmètre vérifié

Cette spécification décrit les comportements de synchronisation native
couverts par les tests ciblés. Le service de préparation des ressources et le
transfert des nœuds média préchargés sont décrits dans la
[spécification preload](./preload-v2-spec.md).

## Relation d’horloges

Le profil initial de `media` accepte `sync: 'auto' | 'master' | 'independent'`.
L’absence de valeur signifie `auto`. Le mode est une configuration initiale :
une action ne peut pas le changer. Le build refuse l’ancien champ `master`
et les valeurs de `sync` étrangères à ces trois modes. Le codec conserve la
déclaration initiale.

- `auto` soumet le média au temps CodPlay ; c’est le comportement par défaut.
- `master` fournit l’horloge qui conduit CodPlay.
- `independent` conserve le temps et les contrôles natifs du média ; aucune
  des deux horloges ne conduit l’autre.

Le module existant `media-sync` reste propriétaire de ces trois modes et des
commandes broadcast. Il ne crée pas de player, d’horloge ou de journal annexe.

Il pilote les persos `media` et `sound` par la même surface de lecture `media`,
en lisant leur mode sur la déclaration initiale compilée. Un perso `sound`
n'accepte que `auto` et `master` ([spécification sound](./sound-v2-spec.md)).

## Horloge master

Le master est une propriété du son, pas une affaire de composant : le module
`media-sync` appartient au player et résout l'horloge logique depuis les masters
actifs, `media` ou `sound`. Parmi les persos `sync: 'master'` qui jouent sur une
track active, il lit le temps sur le dernier activé qui joue encore dans sa
fenêtre ; s'il est en pause ou à sa fin, sur le précédent qui joue. Sans master
qui joue, le ticker du player fournit l'horloge.

Les persos `sound` lisent tous l'horloge du contexte audio : plusieurs `sound`
master jouent ensemble, et un `sound` master qui démarre laisse jouer les
autres. Un `media` master, sur l'horloge de son élément, ne se mêle à aucun
autre master : quand l'un des deux est un `media`, le master qui démarre met
l'autre en pause.

L'ajout d'une diffusion pendant qu'un master joue ne repositionne pas ce
master.

## Seek et lecture des modes `auto` et `master`

- Avant la reconstruction d'un seek, le service met en pause les médias natifs
  actifs. La présentation qui suit repositionne les nœuds média persistants.
- Un média non master avec sa propre timeline native n'est pas repositionné à
  chaque frame ordinaire de lecture.
- Lorsqu'un média natif est terminé, le service le stoppe à sa durée disponible
  sans tenter de le relancer à chaque présentation.
- Un retour de la timeline à son instant initial rejoue une diffusion active.
  Un seek derrière la fin d'un média repositionne également cette diffusion à
  l'instant visé.
- Le rate du player est transmis aux médias `auto` et `master`.

Ces comportements ne spécifient pas de correction de dérive ni de fenêtre
`startAt/endAt` complète.

## Commandes et lecture indépendante

Les commandes explicites sont `START`, `RESUME`, `PAUSE` et `STOP`, portées
par `broadcast.type`. `RESUME` n'est accepté que par un perso `media` : c'est une
concession à la vidéo indépendante du carrousel d'Elcé, pas un modèle pour les
autres composants. `type` est facultatif : un `broadcast` sans `type` porte une
transition et ne touche pas à l'état de lecture ; un `broadcast` sans `type` ni
`transition` est refusé (`AUTHOR_MEDIA_BROADCAST_EMPTY`). Aucun alias
`PLAY` n’est introduit. `START` démarre à `startAt`, ou zéro par défaut.
`STOP` arrête et remet à zéro dans les trois modes ; il efface la fenêtre de
lecture précédente, même si son début était différent de zéro. La fin native
est distincte de cette commande explicite.

Pour `independent`, une nouvelle occurrence de commande s’applique une seule
fois lors de sa présentation normale. `PAUSE` suspend à la position native
courante. Les présentations suivantes ne relancent pas le média et ne
contrarient pas ses contrôles natifs.

`RESUME` ne fait effet que depuis l’état logique `paused`. Il poursuit depuis la
position native mémorisée : le mode `independent` appelle `play()` sans seek ;
les modes pilotés par la timeline reprennent leur relation depuis la position
gelée et l’occurrence de reprise. Hors pause, `RESUME` ne change pas l’état.

Le composant média relaie la fin native et l’erreur native par les signaux DOM
remontants `codplay:media-ended` et `codplay:media-error`. Un rejet synchrone ou
asynchrone de `play()` émet `codplay:media-play-error`. Ces signaux restent des
événements DOM du composant ; un consommateur les déclare sur le circuit
existant `Perso.emit`.

La pause, le rate, la fin et la reconstruction du temps CodPlay par Seek ou
reset ne pilotent pas sa lecture native. La reconstruction ne rejoue pas les
commandes indépendantes. Une nouvelle commande explicite après reconstruction
reste applicable. La destruction du player arrête la lecture et libère la
représentation native. Une application qui masque une scène doit donc envoyer
sa propre commande de transport si elle souhaite arrêter son média indépendant.

## Transitions

`broadcast` délimite le domaine du son : le volume s'anime par
`broadcast.transition`, jamais par `style`. La transition s'écrit comme une
animation du moteur commun, une entrée par propriété :

```ts
{ broadcast: { transition: { volume: { from?: number, to: number, duration: number, ease?: string } } } }
```

- `volume` est la seule propriété animable ; une autre propriété est refusée
  (`AUTHOR_MEDIA_BROADCAST_TRANSITION_PROPERTY_INVALID`).
- `to` est un nombre, `duration` un nombre strictement positif, `from` un nombre
  facultatif (`AUTHOR_MEDIA_BROADCAST_TRANSITION_VALUES_INVALID`). `ease` est une
  courbe d'ACE, linéaire par défaut ; un nom inconnu est refusé
  (`AUTHOR_MEDIA_BROADCAST_TRANSITION_EASE_INVALID`).
- L'ancienne forme `{ from, to, duration }` est refusée par le build.

`media-sync` prépare et résout la transition avec les primitives d'ACE
(`prepareTween`, `resolveTween`), puis transmet à chaque présentation les
valeurs atteintes par `applyTransition` de la surface. La transition se compte
depuis l'instant de sa propre occurrence et tient sa valeur finale ensuite.
Sans `from`, elle part de la valeur que sa propriété a à cet instant : la
valeur d'une transition précédente, ou la valeur initiale du perso (le volume
initial d'un `sound`, plein sinon). Un Seek la reconstruit par le rejeu des
occurrences ; un Seek revenu avant toute transition rend la valeur initiale.

`type` et `transition` sont indépendants. Un `PAUSE` ou un `STOP` qui porte une
transition est la forme courte de la séquence « transition, puis commande » :
la transition commence à l'occurrence, et la commande s'applique à la fin de la
plus longue de ses propriétés. Un `START` avec transition démarre aussitôt.
Un autre ordre s'écrit par une séquence d'actions explicite.

## Sortie audio bloquée

Un navigateur ne démarre le son qu'après un geste de l'utilisateur. Une surface
dont la sortie n'a pas démarré à temps le signale par `isAwaitingOutput`
([spécification sound](./sound-v2-spec.md)). Pendant cette attente, la scène
avance sur son horloge interne, même avec un master : la surface qui attend ne
fournit pas d'horloge. À chaque image de lecture, `media-sync` recale la surface
sur la position que la scène atteint et la relance, si bien que le son démarre
à cette position dès que la sortie tourne. Une pause ou un arrêt du player
atteint aussi une surface qui attend.

`media-sync` publie alors l'avertissement `RUNTIME_SOUND_OUTPUT_BLOCKED`, une
fois par épisode, sur la sortie de diagnostics du player, la console par
défaut. L'épisode se termine dès qu'aucune surface n'attend plus ; une nouvelle
attente publie de nouveau l'avertissement.

## Persistance de la représentation native

Le composant HTML garde un nœud par source média déclarée. Changer de source
détache le nœud précédemment actif de la racine du composant et sélectionne
celui de la nouvelle source. Un retour à une source déjà présentée réutilise
son nœud sans réassigner `src`. La destruction finale du runner retire le
perso matérialisé et ses nœuds.

La garantie de détachement porte sur les nœuds précédemment actifs. Elle ne
couvre pas l'isolation hors du document des sources futures adoptées depuis
le preload avant leur première activation.

Chaque node vidéo créée par le composant fixe `preload='auto'` avant sa première
affectation de `src`. Cela inclut la node propre à un composant qui partage une
URL avec un autre composant ayant déjà adopté l'unique node remise par le
handle de preload. Les deux composants gardent ainsi leurs propres nœuds
persistants et préparent chacun leurs sources statiques avant un changement.

## Preuves

- [`media-sync.spec.ts`](../tests/scene/compiled/media-sync.spec.ts) vérifie le
  build et le codec des modes, le défaut, les valeurs invalides et le refus de
  l’ancien booléen et des changements de mode par action.
- [`media-sync.spec.ts`](../tests/facade/media-sync.spec.ts) exerce le player
  public, le journal et le runner HTML : lecture native, pause/rate/Seek/reset
  CodPlay, nouvelles commandes après reconstruction, `STOP` à zéro, identité
  du nœud et de sa source, puis destruction.

- [`media-sync-module.spec.ts`](../tests/runtime/capabilities/media-sync-module.spec.ts)
  couvre l'horloge master, son remplacement, le fallback ticker, le seek, les
  broadcasts, la fin native, le rate et la transition.
  Il couvre aussi les commandes indépendantes, leur non-répétition, le
  `STOP` des trois modes après un départ non nul, l’isolation et le teardown.
- [`player-runner.spec.ts`](../tests/runtime/runner-html/player-runner.spec.ts)
  couvre la persistance des nodes par source, le détachement, le seek, la
  destruction, le type audio, la transmission du rate et deux composants qui
  partagent une URL vidéo et gardent chacun une node `preload='auto'`.
- [`media-auto-sync-playback.spec.ts`](../tests/runtime/runner-html/media-auto-sync-playback.spec.ts)
  couvre une vidéo `sync: 'auto'` lancée par un broadcast d'auteur : un seul
  `play()` natif, aucun `pause()` ni écriture de `currentTime` pendant sa
  présentation, et un nœud qui garde son parent. Il vérifie aussi le relais des
  événements natifs `ended`, `error` et des rejets de `play()`.
- [`media-sync-module.spec.ts`](../tests/runtime/capabilities/media-sync-module.spec.ts)
  vérifie que `RESUME` relance un média indépendant à sa position native sans
  seek. Il couvre aussi la transition écrite comme une animation du moteur
  commun, sa courbe, son départ sans `from`, le volume changé sans commande, le
  fondu suivi du `STOP`, le volume plein après un Seek revenu avant toute
  transition, puis la sortie bloquée : scène sur son horloge, jonction du son,
  avertissement unique et nouvel avertissement après une pause.
- [`media-sync-sound-masters.spec.ts`](../tests/runtime/capabilities/media-sync-sound-masters.spec.ts)
  couvre deux `sound` master qui jouent ensemble, l'horloge lue sur le plus récent
  puis sur le précédent quand il finit, la pause gardée entre un `media` master et
  un `sound` master, et le départ d'une transition sans `from` au volume initial,
  rendu par un Seek revenu avant toute transition.
- [`sound-build.spec.ts`](../tests/scene/compiled/sound-build.spec.ts) vérifie
  les formes de `broadcast` admises et refusées, communes à `media` et `sound`,
  et le refus de `RESUME` sur un perso `sound`.
- [`sound-master.spec.ts`](../tests/facade/sound-master.spec.ts) exerce par le
  player public une voix `sound` master, deux voix master qui se recouvrent, une
  musique baissée par une transition seule et une sortie bloquée.
