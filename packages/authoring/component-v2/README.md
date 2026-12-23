# Composants Three.js V2

Ce package fournit les composants génériques nécessaires à une scène Three.js
V2 : un hôte HTML, une caméra et une lumière. Il fournit aussi des composants
sur mesure, comme `three-instanced-grid`, qui sont enregistrés séparément.

L'engine prépare Three.js avant de créer les composants. Les classes reçoivent
ensuite le runtime préparé ; elles ne chargent pas la bibliothèque et ne
possèdent pas de boucle de rendu privée.

```ts
import { CodPlay } from 'codplay'
import {
  THREE_INSTANCED_GRID_DEFINITION,
  THREEJS_CORE_ENGINE,
} from '@codplay/component-v2'

const engine = {
  ...THREEJS_CORE_ENGINE,
  components: {
    register: [
      ...(THREEJS_CORE_ENGINE.components?.register ?? []),
      THREE_INSTANCED_GRID_DEFINITION,
    ],
  },
}

const codplay = new CodPlay({ engine })
const build = codplay.build({
  scene: {
    id: 'three-grid',
    stories: {
      main: {
        id: 'main',
        persos: [
          {
            id: 'three-scene',
            type: 'three-scene-host',
            initial: { move: '@root', width: 640, height: 480 },
          },
          {
            id: 'camera',
            type: 'three-camera',
            initial: {
              rel: { host: 'three-scene' },
              position: [0, 0, 6],
            },
          },
          {
            id: 'light',
            type: 'three-light',
            initial: {
              rel: { host: 'three-scene' },
              kind: 'ambient',
              intensity: 1,
            },
          },
          {
            id: 'grid',
            type: 'three-instanced-grid',
            initial: {
              rel: { host: 'three-scene' },
              gridSize: 4,
            },
            actions: { start: { animate: true } },
          },
        ],
        eventimes: [{ name: 'start', startAt: 0 }],
      },
    },
  },
})

if (!build.ok) throw new Error('The scene is invalid.')

await codplay.engine.prepareScene(build.compiledScene)
const instance = codplay.instances.create({
  instanceId: 'three-grid-instance',
  compiledScene: build.compiledScene,
  functions: build.functions,
  root: document.querySelector('main')!,
})

await instance.telco.play()
```

La relation `rel.host` relie la caméra, la lumière et la grille au contexte
publié par le host Three. `rel.target` peut ensuite sélectionner une capacité
publiée dans ce contexte. Le host Three est le seul composant matérialisé et
le seul à recevoir `move` ; la scène Three.js et le renderer restent propres à
chaque instance. Pour ajouter un composant sur mesure, consultez
[`src/threejs/README.md`](src/threejs/README.md).

## Avatar

Le module Avatar charge un modèle Three.js dans un host existant. Les
composants spécialisés se rattachent à la capacité publiée par `avatar` avec
`rel: { host, target: 'avatar' }`. Ils ne reçoivent pas `move` et ne demandent
pas à l'auteur de connaître les morph targets du modèle.

L'auteur déclare à l'engine les formats dont il a besoin
(`formats: [THREE_GLB_FORMAT, THREE_FBX_FORMAT]`). Toute URL `src` de la scène,
à n'importe quelle profondeur (le modèle, ses animations), dont l'extension est
celle d'un format est préchargée avec lui : la scène ne déclare ni type ni
manifeste. Avatar consomme ensuite les octets préparés et utilise le loader
GLTF de Three.js pour construire son instance ; il ne possède pas de fetch ni
de cache de modèle séparé.

Avatar suit le comportement de TalkingHead (met4citizen, MIT), reconstitué
comme des fonctions du temps : jouer à `t` et chercher à `t` donnent le même
modèle. Un contrôleur unique réunit ce que les persos de fonctionnalité lui
disent (`avatar-mood`, `avatar-expression`, `avatar-lip-sync`, `avatar-gesture`,
`avatar-idle`, `avatar-gaze`, `avatar-motion`) et écrit le modèle une fois par
image.

Le guide complet, les déclarations TypeScript et un exemple réunissant toutes
les possibilités Avatar sont disponibles dans
[`src/avatar/README.md`](src/avatar/README.md).

`avatar-mood` est l'entrée auteur des expressions faciales. Les morphs sont
une mécanique interne de cette capacité ; aucun composant `avatar-morph`
séparé n'est nécessaire pour choisir un état d'expression. Les entrées
disponibles sont :

| Entrée | Intention auteur |
| --- | --- |
| `neutral` | expression au repos |
| `happy` | expression joyeuse |
| `angry` | expression irritée |
| `sad` | expression triste |
| `fear` | expression inquiète |
| `disgust` | expression de dégoût |
| `love` | expression affectueuse |
| `sleep` | expression endormie |
| `thinking` | expression concentrée |
| `nervous` | tension nerveuse |
| `shy` | expression réservée |
| `listen` | écoute attentive |
| `smirk` | sourire en coin |
| `grimace` | grimace tendue |
| `pleading` | regard suppliant |
| `sleeping` | sommeil paisible |
| `frown` | mécontentement |
| `squint` | regard plissé |
| `curious` | curiosité |

```ts
{
  id: 'avatar-mood',
  type: 'avatar-mood',
  initial: {
    rel: { host: 'avatar-three-host', target: 'avatar' },
    mood: 'neutral',
  },
  actions: {
    'avatar:mood:neutral': {},
    'avatar:mood:happy': {},
    'avatar:mood:angry': {},
    'avatar:mood:sad': {},
    'avatar:mood:fear': {},
    'avatar:mood:disgust': {},
    'avatar:mood:love': {},
    'avatar:mood:sleep': {},
    'avatar:mood:thinking': {},
    'avatar:mood:nervous': {},
    'avatar:mood:shy': {},
    'avatar:mood:listen': {},
    'avatar:mood:smirk': {},
    'avatar:mood:grimace': {},
    'avatar:mood:pleading': {},
    'avatar:mood:sleeping': {},
    'avatar:mood:frown': {},
    'avatar:mood:squint': {},
    'avatar:mood:curious': {},
  },
}

// Un eventime change l'expression sans exposer les morphs internes.
{ name: 'avatar:mood:happy', startAt: 4600, data: { durationMs: 700 } }
```

`durationMs` est facultatif : lorsqu'il est fourni, le composant anime la
transition ; sinon le changement est immédiat. Les autres capacités Avatar
(`avatar-lip-sync`, `avatar-gesture`, `avatar-idle` et `avatar-gaze`) restent
séparées parce qu'elles représentent des familles d'actions différentes.
Sans `durationMs`, la transition suit la courbe de TalkingHead.

Le nom de l'action porte les choix stables du perso. Les données d'event sont
réservées aux valeurs qui peuvent changer d'une occurrence à l'autre.

Pour une action dont le contenu est entièrement dynamique, le perso peut
porter directement le nom de l'action. Ainsi, le composant lip-sync peut avoir
`id: 'avatar:viseme'` sans répéter une entrée vide dans `actions` ; la
normalisation lui fournit l'auto-action et transmet les données de chaque
eventime.

Le catalogue embarqué compte 78 actions de deux classes, une par perso :
`avatar-gesture` joue celles qui lèvent une main (21) ; `avatar-expression`
joue celles qui n'animent que le visage et la tête (57, comme `nod_yes` et
`bow`). Le nom de l'action choisit la motion ; le composant adapte en interne
ses morphes, sa pose native, son éventuel miroir et ses oscillations. L'auteur
ne déclare donc ni morph target, ni os, ni JSON de motion. L'action `release`
interrompt le geste ou l'expression en cours.

```ts
actions: {
  'avatar:gesture:wave_right': {},
  'avatar:gesture:release': {},
}

{ name: 'avatar:gesture:wave_right', startAt: 6400 }
{ name: 'avatar:gesture:release', startAt: 9200 }
```

Une occurrence peut fournir `durationMs` pour adapter la durée active et
`mirror` pour jouer le geste de l'autre main. Le hasard est déterministe : il
vient de l'identifiant du perso et de la position de l'occurrence. `avatar-gesture`
porte aussi les mains qui parlent (`avatar:hands:talk`, `avatar:hands:still`,
actives par défaut comme dans TalkingHead) et les bras qui désignent un perso
(`avatar:reach:<persoId>` avec `hand` et `durationMs`, `avatar:reach:release`).

| Action | Perso | Effet |
| --- | --- | --- |
| `wave_right` | `avatar-gesture` | salut de la main droite |
| `wave_left` | `avatar-gesture` | salut de la main gauche |
| `thumbup_right` | `avatar-gesture` | pouce levé à droite |
| `thumbdown_right` | `avatar-gesture` | pouce baissé à droite |
| `point` | `avatar-gesture` | geste de désignation |
| `ok_wink` | `avatar-gesture` | signe OK et clin d'œil |
| `shrug_confused` | `avatar-gesture` | haussement d'épaules confus |
| `namaste_bow` | `avatar-gesture` | mains jointes et révérence |
| `nod_yes` | `avatar-expression` | hochement affirmatif |
| `shake_no` | `avatar-expression` | mouvement négatif de la tête |
| `look_up` | `avatar-expression` | regard vers le haut |
| `look_down` | `avatar-expression` | regard vers le bas |
| `bow` | `avatar-expression` | révérence |
| `jump` | `avatar-expression` | saut joyeux |
| `celebrate` | `avatar-gesture` | célébration |
| `turn_around` | `avatar-expression` | rotation complète |
| `surprised` | `avatar-expression` | surprise |
| `wink` | `avatar-expression` | clin d'œil |
| `laugh` | `avatar-expression` | rire |
| `yawn` | `avatar-expression` | bâillement |
| `applause` | `avatar-gesture` | applaudissements |
| `dance` | `avatar-gesture` | danse |
| `facepalm` | `avatar-gesture` | main sur le visage |
| `excited` | `avatar-gesture` | excitation |
| `dismiss` | `avatar-gesture` | geste de renvoi |
| `tongueout` | `avatar-expression` | langue tirée |
| `kiss` | `avatar-expression` | baiser |
| `eyeroll` | `avatar-expression` | yeux levés au ciel |
| `sigh` | `avatar-expression` | soupir |
| `raise_eyebrows` | `avatar-expression` | sourcils levés |
| `open_mouth` | `avatar-expression` | bouche ouverte |
| `cheek_puff` | `avatar-expression` | joues gonflées |
| `close_eyes` | `avatar-expression` | yeux fermés |
| `look_left` | `avatar-expression` | regard à gauche |
| `look_right` | `avatar-expression` | regard à droite |
| `head_circles` | `avatar-expression` | cercles de tête |
| `shiver` | `avatar-expression` | frisson |
| `chew` | `avatar-expression` | mastication |
| `deep_breath` | `avatar-expression` | respiration profonde |
| `vibrate` | `avatar-expression` | vibration rapide |
| `neutral_face` | `avatar-expression` | visage neutre |
| `smug` | `avatar-expression` | air satisfait |
| `slight_smile` | `avatar-expression` | léger sourire |
| `warm_smile` | `avatar-expression` | sourire chaleureux |
| `grin` | `avatar-expression` | grand sourire |
| `open_grin` | `avatar-expression` | grand sourire ouvert |
| `squint_smile` | `avatar-expression` | sourire plissé |
| `beam` | `avatar-expression` | sourire rayonnant |
| `laugh_closed` | `avatar-expression` | rire yeux fermés |
| `tongue_out` | `avatar-expression` | langue tirée, variante |
| `crying_laugh` | `avatar-expression` | rire aux larmes |
| `wink_smile` | `avatar-expression` | sourire avec clin d'œil |
| `sobbing` | `avatar-expression` | sanglots |
| `puppy_eyes` | `avatar-expression` | regard suppliant |
| `disappointed` | `avatar-expression` | déception |
| `pensive` | `avatar-expression` | tristesse pensive |
| `flushed` | `avatar-expression` | embarras |
| `sad_frown` | `avatar-expression` | moue triste |
| `kiss_eyes_closed` | `avatar-expression` | baiser yeux fermés |
| `blow_kiss` | `avatar-expression` | baiser envoyé |
| `adoring` | `avatar-expression` | regard attendri |
| `heart_eyes` | `avatar-expression` | admiration |
| `rage` | `avatar-expression` | colère intense |
| `unamused` | `avatar-expression` | air blasé |
| `scream` | `avatar-expression` | cri |
| `grimace_teeth` | `avatar-expression` | grimace montrant les dents |
| `thinking_face` | `avatar-expression` | réflexion concentrée |
| `side_glance` | `avatar-expression` | regard en biais |
| `zzz` | `avatar-expression` | endormissement |
| `hand_raise` | `avatar-gesture` | main droite levée |
| `hand_raise_left` | `avatar-gesture` | main gauche levée |
| `thumbs_up` | `avatar-gesture` | pouce levé |
| `thumbs_down` | `avatar-gesture` | pouce baissé |
| `ok_sign` | `avatar-gesture` | signe OK |
| `shrug_both` | `avatar-gesture` | haussement des deux épaules |
| `pray` | `avatar-gesture` | prière |
| `nod` | `avatar-expression` | hochement simple |
| `head_shake` | `avatar-expression` | secouement négatif |

Les gestes natifs de TalkingHead `handup`, `index`, `point`, `ok`, `thumbup`,
`thumbdown`, `side`, `shrug` et `namaste` restent également acceptés par
`avatar-gesture`. Les noms du catalogue sont exportés par
`AVATAR_GESTURE_MOTION_NAMES` (les deux classes) et les métadonnées par
`AVATAR_MOTION_CATALOG`. Un perso refuse une action de l'autre classe : déclarez
sur chacun les actions que la scène envoie.

Le catalogue est adapté des données MIT de
[`lhupyn/motion-engine`](https://github.com/lhupyn/motion-engine). Seules les
données de motions sont reprises ; son runtime TalkingHead n'est pas importé.

`avatar-gaze` déclare `avatar:gaze:on` (la caméra), `avatar:gaze:off`,
`avatar:gaze:away` (droit devant) et `avatar:gaze:<persoId>` (un autre perso du
host). Le choix reste dans le nom de l'action ; `durationMs` peut rester dans
`data` lorsqu'il varie d'une occurrence à l'autre.

`avatar-idle` regroupe la présentation au repos : la pose initiale (`straight`
par défaut), les clignements, la respiration, le balancement de la tête et du
corps, les yeux qui bougent, les changements spontanés de posture et la
variation d'expression. Chacun se coupe séparément ; tous sont déterministes.

```ts
{
  id: 'avatar-idle',
  type: 'avatar-idle',
  initial: {
    rel: { host: 'avatar-three-host', target: 'avatar' },
    pose: 'straight',
    blink: true,
    breathe: true,
    headDrift: true,
    eyes: true,
    posture: true,
    variation: true,
  },
}
```

`blink`, `breathe`, `headDrift`, `eyes`, `posture` et `variation` à `false`
désactivent séparément l'un de ces comportements. Les gestes restent portés par
`avatar-gesture` et reviennent vers cette pose de repos.

## Rive

Le module fournit un host `rive` qui charge et joue un document Rive, ainsi
qu’un composant logique `rive-state-machine` pour piloter une state machine
attachée au host. Le package fournit les capacités et la stratégie de preload :

```ts
import { CodPlay } from 'codplay'
import { RIVE_ENGINE, RIVE_PRELOAD_STRATEGIES } from '@codplay/component-v2'

const codplay = new CodPlay({
  engine: RIVE_ENGINE,
  preload: { strategies: RIVE_PRELOAD_STRATEGIES },
})
```

Le document se déclare avec `type: 'rive'`, un `src` `.riv` et, si besoin, un
nom d’artboard. La state machine se déclare séparément avec
`type: 'rive-state-machine'` et une relation `rel.host` vers le host. Un lip-sync,
une expression ou toute autre fonctionnalité d’application peut utiliser les
valeurs nommées de ce composant pour piloter les inputs de la state machine.
Voir [`src/rive/README.md`](src/rive/README.md).

La story réutilisable d’avatar parlant est publiée séparément dans
`@codplay/story/rive-talking-avatar`.

## Scroll container

`scroll-container` fait désormais partie du cœur de CodPlay : il n'est plus
fourni par ce paquet. Son guide se trouve dans
`packages/codplay/src/runtime/components/scroll-container/README.md`.
