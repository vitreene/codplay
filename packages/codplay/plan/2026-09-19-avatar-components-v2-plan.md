# Plan de reprise Avatar par composants V2

> Statut : **Prêt à exécuter** (T1 → T4). L'analyse du 2026-12-22 (T0) a relevé
> des écarts avec TalkingHead et avec les contrats CodPlay, dont certains
> introduits par des corrections de bugs passées. Chaque module est repris à
> partir de TalkingHead et des contrats CodPlay : gardé, corrigé, ou réécrit
> quand c'est plus simple. La
> [spécification Avatar](../specs/third-party-avatar-spec.md) ne change qu'en
> T4, après validation.

## Périmètre

- Code : `packages/authoring/component-v2/src/avatar`, `src/threejs` (preload,
  hôte) et la démo `packages/demos/src/v2/demos/avatar`. T3 modifie le cœur
  CodPlay (`packages/codplay`) : autorisé le 2026-12-22.
- Références : TalkingHead (met4citizen/TalkingHead, commit `7dfb8c08`) pour
  l'animation, et `lhupyn/motion-engine` pour le catalogue `motions.json`.
- Le composant fonctionnera en **diffusion**, où tout est figé d'avance, et en
  **mode auteur**. La saisie temps réel (sons, gestes) sera faite dans Elcé
  et/ou l'Editor et sort de ce plan.
- Restent exclus : les réactions au volume audio, les os dynamiques, `touchAt`
  (pointeur en direct), le contrôle direct des morphs (`setValue`,
  `setFixedValue`), les statistiques et callbacks de diagnostic, suivis dans
  les [évolutions à affecter](./evolutions/evolution-backlog.md#périmètre-talkinghead-supplémentaire).
- Contrats inchangés : [rel](../specs/third-party-rel-spec.md),
  [Three.js](../specs/third-party-threejs-spec.md),
  [bibliothèques](../specs/third-party-library-spec.md).

## Principe de reprise

- Le code actuel n'est pas une référence. Les références sont TalkingHead et
  les contrats CodPlay.
- Pour chaque module, on prend la voie la plus simple : correction, ou
  réécriture quand elle est plus simple. Dans les deux cas, les contournements
  disparaissent.
- Les tests actuels ne font pas foi. Ils sont réécrits par fonctionnalité.

## Décisions fixées (2026-12-22)

- **D1 — Contrôleur unique, dans l'ordre de TalkingHead.** Les persos de
  fonctionnalité convertissent leurs occurrences en primitives TalkingHead
  (fonctions pures de leurs occurrences). Le composant `avatar` les réunit,
  évalue l'algorithme de TalkingHead au temps t, puis écrit une seule fois dans
  la phase `content`. L'hôte Three.js rend en `commit`. TalkingHead fonctionne
  et a été testé : on suit son comportement, et on ne corrige que ce qui ne
  fonctionne pas dans CodPlay, après en avoir discuté.
- **D2 — Marche en place.** Elle est obtenue par l'équilibrage hanches-pieds
  de TalkingHead. Le déplacement de l'avatar s'écrit par le perso.
- **D3 — Transition par défaut.** Sans `durationMs`, une transition suit la
  courbe de TalkingHead : le lissage des morphs pour une baseline, le
  mouvement de 750 ms pour le regard, etc. Constantes dans la configuration ;
  rendu identique en Play et en Seek.
- **D4 — Courbes calibrées.** Les intégrateurs image par image de TalkingHead
  sont remplacés par des formules de t, calées exactement sur TalkingHead à sa
  cadence de référence (`modelFPS` 30, l. 149).
- **D5 — Formats déclarés à l'engine.** L'auteur déclare `engine.formats`. Les
  connecteurs sont dans `component-v2` ; le manifeste et les chemins de
  ressources sont dérivés par le cœur.
- **D6 — Une seule voie d'exécution.** La future saisie temps réel produira
  des occurrences. Le composant ne garde aucun calcul au delta de frame.
- **D7 — Idle porté par l'humeur.** Comme dans TalkingHead, chaque humeur
  apporte ses animations de repos. `avatar-idle` garde des interrupteurs. Les
  tirages au hasard deviennent déterministes.
- **D8 — `rescale` selon ses poids.** Le temps ajouté à une durée plus longue
  que la durée native est réparti selon `rescale` ; une durée plus courte met
  tout à l'échelle uniformément.
- **D9 — Compléments d'expression, persos par classification.**

  | Perso | Classe | Contenu |
  |---|---|---|
  | `avatar-mood` | Humeur | baseline et animations de repos de l'humeur |
  | `avatar-expression` (nouveau) | Visage et tête | entrées du catalogue sans canal `gesture` |
  | `avatar-gesture` | Mains | gabarits de mains TH, entrées du catalogue avec canal `gesture`, mains qui parlent, IK |
  | `avatar-motion` | Corps | clips, postures TH |
  | `avatar-gaze` | Regard | caméra, cible (id de perso), regard ailleurs |
  | `avatar-lip-sync` | Parole | visèmes |
  | `avatar-idle` | Repos | interrupteurs |

  - La cible de l'IK et du regard est l'id d'un perso Three.
  - L'interface est pensée pour l'auteur : il donne des noms, et une durée s'il
    le souhaite. Courbes, constantes et probabilités restent cachées.

## Écarts imposés par Play(t) = Seek(t)

Ces écarts viennent de ce que le fonctionnement de TalkingHead ne peut pas
être reconstruit tel quel dans CodPlay. L'agent n'en ajoute pas d'autre sans
s'arrêter.

1. Une transition interrompue repart à vitesse nulle. TalkingHead garde la
   vitesse acquise.
2. Le contact visuel (couche `system`) s'applique sans lissage.
3. Les cibles du regard et de l'IK sont recalculées à chaque t, parce que la
   caméra et les persos bougent et que le Seek doit retrouver le même
   résultat. TalkingHead les calcule une seule fois, à l'appel.
4. L'état « parle » vient des visèmes : enveloppes fusionnées si elles sont
   séparées de moins de `SPEAKING_GAP_MS` = 1000. TalkingHead le tire de
   l'audio.
5. La variation d'expression ne remonte que 2000 ms d'historique.
6. Les morphs mixtes (`mtExtras`) sont des alias répartis sur les morphs réels,
   pas des cibles mixées dans la géométrie.

## Résultats T0 (étude du 2026-12-22, close)

Sources lues : TalkingHead `7dfb8c08` (`modules/talkinghead.mjs`,
`retargeter.mjs`) et `lhupyn/motion-engine` (`src/body.js`, `src/adapter.js`).
L'historique git ne permet pas d'isoler les corrections : le module tient en
deux commits (`edebef80`, `72ff47e4`), et `LIVE_ACC` vient déjà du V1
(`138f734a`).

Ce que fait TalkingHead, avec les lignes de `talkinghead.mjs` :

- **Boucle** `animate` (l. 2403-2793), dans cet ordre :
  1. file d'animations (l. 2491-2568) ;
  2. tâches (l. 2571-2636) ;
  3. contact visuel et mouvements de tête (l. 2639-2677) ;
  4. variation d'expression (l. 2683-2689) ;
  5. `updatePoseBase` (l. 1613) ;
  6. mixer ;
  7. `updatePoseDelta` (l. 1634) ;
  8. équilibrage hanches-pieds (l. 2727-2734) ;
  9. mise à jour personnalisée (`opt.update`, utilisée par MotionEngine) ;
  10. `updateMorphTargets` (l. 1652-1849).
- **Morphs.**
  - Priorité : `fixed` > `realtime` > `system` > animation > `base` >
    `baseline`.
  - Lissage par vitesse et accélération vers les cibles `system`, `base` et
    `baseline` uniquement. Constantes l. 699-723 : accélération 0,01/s², 0,1
    pour `eyeBlink*` et `eyeLook*` ; vitesse max 5/s, 1 pour `bodyRotate*`.
  - Les animations sont appliquées sans lissage, avec la sigmoïde
    `sigmoidFactory(5)` (l. 2382).
- **Os.**
  - `poseBase` est réécrit à chaque image, en place, par
    `slerp(base, cible, sigmoïde(α))`.
  - Le mixer passe ensuite.
  - Les deltas des morphs virtuels sont multipliés (l. 1776-1847).
  - L'overlay MotionEngine remplace ces deltas (`adapter.js` l. 255-262).
- **Regard** `lookAtCamera` (l. 3934-4049) : animation `lookat` de 750 ms puis
  maintien, sur `bodyRotate*` et `eyesRotate*`. Le contact visuel règle les
  morphs des yeux d'après l'orientation de la tête.
- **Idle** : animations de l'humeur (`animMoods`, l. 418-624), en boucle.
- **Visème** (l. 3158-3172) : images clés `[t − 2d/3, t + d/2, t + 3d/2]` →
  `[courant, pic, 0]`, pic 0,9 pour PP et FF, 0,6 sinon.
- **Clip** (l. 4357-4489) : `fadeIn(0.5)` ; à la fin, retour à la pose en
  2000 ms et reprise du geste en 1000 ms.
- **Geste** `playGesture` (l. 4596-4687) : durée 3 s, transition 1000 ms.
- **IK** `ikSolve` (CCD, l. 4731-4820).
- **Mains qui parlent** `speakWithHands` (l. 4188-4250), appelé au début de la
  parole (l. 3334).
- **`rescale`** (l. 4661-4681) : défini comme répartition du temps ajouté. Le
  code lit `em.template?.rescale`, absent, et retombe toujours sur une
  répartition proportionnelle (bug de la source ; D8 suit l'intention).
- **Overlay MotionEngine** (`body.js` l. 229-262) : `sin(t·freq)` multiplié par
  une enveloppe de 300 ms à l'entrée et à la sortie, sur son propre temps. Les
  options de geste MotionEngine sont `fadeIn` 800, `fadeOut` 1100 et
  `cutFade` 100 (l. 33-40).

Verdict par module : voir la structure cible en T2.

## Exécution (agent Sonnet 5.5)

### Règles

1. Lire `AGENTS.md` à la racine du dépôt, en entier, avant toute action.
2. Fichiers modifiables :
   - T1 et T2 : `packages/authoring/component-v2/**` et
     `packages/demos/src/v2/demos/avatar/**` ;
   - T3 : en plus, `packages/codplay/src/**`, `packages/codplay/tests/**` et
     `packages/demos/src/v2/layout/**`.

   Tout autre fichier : s'arrêter et demander.
3. Ne jamais faire de commit.
4. Code :
   - classes pour la logique métier ;
   - fonctions courtes ;
   - constantes dans `src/avatar/config/` ;
   - pas de code défensif ;
   - un commentaire JSDoc par export.

   `three` s'obtient par `runtime.getLibrary('three')` (dans un composant) ou
   par `getThreeRuntime()` (dans un connecteur) ; sinon, `import type`
   seulement. Toute donnée ou tout algorithme recopié de TalkingHead ou de
   MotionEngine porte, en tête de fichier, la mention MIT et les lignes
   sources.
5. **S'arrêter, rapporter et attendre** quand :
   - (a) un comportement TH ne peut pas devenir une fonction de t sans un
     écart absent de la liste ci-dessus ;
   - (b) une surface CodPlay manque : ne jamais la contourner (ni DOM, ni
     global, ni lecture du rendu) ;
   - (c) un test hors Avatar casse ;
   - (d) une étape exige un fichier hors périmètre ;
   - (e) une valeur attendue d'un test n'est pas obtenue ;
   - (f) `activeActions` ne contient pas toutes les occurrences du perso
     telles que `startAt ≤ t` (à vérifier en T2.5).
6. Les références se clonent dans un dossier temporaire hors du dépôt :
   `git clone https://github.com/met4citizen/TalkingHead` puis
   `git checkout 7dfb8c08` ;
   `git clone https://github.com/lhupyn/motion-engine`.

### Commandes

- Depuis `packages/authoring/component-v2` : `npx tsc --noEmit`,
  `npx vitest run`.
- Depuis la racine : `npm run test`, `npm run test:gates`, `npm run build`.
- Démo : l'utilisateur lance `npm run dev:demos`, puis on ouvre
  `?demo=avatar`. La validation dans le navigateur se fait avec l'utilisateur ;
  l'agent ne lance ni serveur ni navigateur.

### T1 — Connecteurs de formats Three.js

1. Créer `src/threejs/core/threejs-formats.ts` :
   - `ThreeResourceFormat = { type; extensions; strategy; priority; release }`,
     aligné sur le `RuntimeResourceFormat` de T3 ;
   - `THREE_GLB_FORMAT` : `type: 'three-glb'`, `extensions: ['.glb']`,
     `priority: 'high'` ; `.gltf` n'est pas déclaré, parce que le parse
     `parse(buffer, '')` ne résout pas ses ressources externes ;
   - `THREE_FBX_FORMAT` : `type: 'three-fbx'`, `extensions: ['.fbx']`,
     `priority: 'normal'`.
2. **Stratégie GLB : parse par instance (repli prévu, constaté en T1).** Le
   parse unique suivi de `SkeletonUtils.clone` est écarté : le clone crée un
   squelette par `SkinnedMesh`, et le retargeter ajoute `origin` et les
   décalages d'os une fois par squelette (`retargeter.ts`, `transformBone`).
   - Le connecteur charge les octets (`FileLoader`) et les garde par URL.
   - `parseThreeModel(src): Promise<GLTF>` importe `GLTFLoader` à la demande et
     parse une scène indépendante par appel (`parseAsync`).
   - `release(url)` libère les octets.
3. **Stratégie FBX.**
   - Elle charge les octets, les parse une fois avec FBXLoader (import à la
     demande), puis garde les clips bruts par URL ; les octets sont libérés.
   - `getThreeClips(src): readonly AnimationClip[]` les expose.
   - La normalisation par source (renommage `mixamorig`, échelle 0,01 par
     défaut, option `scale` et sélection `clip` de l'auteur) reste côté Avatar,
     dans `animation-loader.ts` : les options auteur existantes sont conservées.
4. Une erreur de téléchargement ou de parse rejette la promesse de la
   stratégie : le preload la signale.
5. `THREE_PRELOAD_STRATEGIES` reste un `Record` dérivé des deux formats (la
   démo `scene-export` l'étale). `getThreeBinaryResource` et
   `preloadThreeBinaryResource` disparaissent : le téléchargement partagé est
   `fetchThreeBinary`, sans cache d'octets.
6. Adapter l'Avatar actuel pour qu'il reste compilable : `buildModelInstance`
   reçoit la scène parsée, `animation-loader.ts` ne contient plus de loader.
   `model-loader.ts` et `animation-loader.ts` sont supprimés en T2, avec
   `runtime/*`.
7. Tests `tests/threejs-formats.spec.ts`, sans simulation de Three.js
   (`fetch` seulement est remplacé) :
   - un GLB synthétique, exporté par `GLTFExporter` à partir d'un squelette
     partagé par deux `SkinnedMesh` à morphs : deux appels de `parseThreeModel`
     donnent des scènes, des os et des `morphTargetInfluences` indépendants, et
     chacune garde un seul squelette partagé ;
   - un seul téléchargement pour deux préchargements de la même URL ;
   - `release` libère l'URL ;
   - l'abandon par signal ;
   - l'erreur de parse FBX est propagée par la stratégie.
8. Fin de T1 : `tsc` et `vitest` passent sur `component-v2`.

### T2 — Reprise du module Avatar

**Structure cible** de `src/avatar` (G = gardé, C = corrigé, R = réécrit,
N = nouveau) :

```
config/avatar-config.ts        N  toutes les constantes TH/ME citées ci-dessous
config/three-runtime.ts        N  type ThreeRuntime = typeof import('three'), injecté
time/prng.ts                   N  graine FNV-1a + mulberry32 (un seul exemplaire)
time/easing.ts                 N  sigmoidFactory(k) (TH l. 2382), smoothstep (ME l. 11)
time/th-curves.ts              N  relaxProgress, poseProgress (D4, formules ci-dessous)
time/occurrences.ts            N  tri et lecture des ComponentActionOccurrence
anim/anim-template.ts          N  types des gabarits TH (dt, vs, alt, delay, variantes, rescale)
anim/anim-instance.ts          N  instantiate() = animFactory TH (l. 2227-2339), aléa injecté
anim/anim-loop.ts              N  bornes de boucles déterministes, mémorisées
anim/rescale.ts                N  D8
data/th-moods.ts               N  animMoods TH (l. 418-624) recopiés
data/th-poses.ts               N  poseTemplates TH (l. 207-280) recopiés, straight compris
data/th-gestures.ts            C  GESTURE_TEMPLATES de gesture-definitions.ts (identiques à TH)
data/th-morphs.ts              N  mtCustoms, exceptions, limites, mtRandomized, mtExtras (l. 695-752)
gesture/motions.json           G
gesture/motion-catalog.ts      C  entrées → gabarits TH + overlay ; classe expression/gesture
model/retargeter.ts            G  + RetargetConfig typé et validé
rig/avatar-rig.ts              N  classe : os, emplacements de morphs, alias, squelette IK
rig/virtual-morph-deltas.ts    R  remplace morph/bone-morph-binding.ts (TH l. 1776-1847)
rig/hip-feet-balance.ts        N  TH l. 2727-2734
controller/contribution.ts     N  contrat (voir T2.5)
controller/avatar-controller.ts N classe : réunit, évalue, écrit
controller/morph-resolver.ts   N  priorités et relâchement (T2.6)
controller/pose-timeline.ts    N  transitions de pose (T2.6)
controller/clip-sampler.ts     R  remplace motion/avatar-animation-player.ts
controller/gaze-model.ts       R  remplace gaze/gaze-service.ts (TH l. 3934-4049, 2639-2677)
controller/ik-solver.ts        N  ikSolve TH (l. 4731-4820)
controller/talking-hands.ts    N  speakWithHands TH (l. 4188-4250)
controller/expression-variation.ts N TH l. 2683-2689
components/*                   R  persos (T2.7) ; avatar-definitions/types/validation C
```

Supprimer : `runtime/*`, `morph/*`, `gesture/gesture-engine.ts`,
`gesture/gesture-definitions.ts` (après déplacement des gestes), `idle/*`,
`mood/expression-engine.ts` (baselines déplacées dans `data/th-moods.ts`),
`gaze/*`, `motion/*`. Mettre à jour `src/avatar/index.ts` et `README.md`
(section Avatar).

#### T2.1 — Fondations pures

- `prng.ts` :
  - `seedFrom(...parts: (string | number)[]): number` : FNV-1a 32 bits,
    offset `2166136261`, premier `16777619`, sur `parts.join('|')` ;
  - `createRng(seed): () => number` : mulberry32.
- `gaussianRandom(rng, start, end, skew = 1, samples = 5)` : formule TH
  l. 2371-2375, avec `rng` à la place de `Math.random`.
- `relaxProgress(tMs, acc, maxv)`, où acc et maxv sont exprimés par ms (TH
  l. 1347-1348) :
  - Δ = 1000/30 ; K = ⌈maxv/(acc·Δ) − 1e−9⌉ ;
  - x(n) = Σₖ₌₁ⁿ acc·Δ·min(k, K)·Δ ;
  - n = tMs/Δ, interpolé linéairement entre ⌊n⌋ et ⌊n⌋ + 1 ;
  - progression = 1 − e^(−x).

  La valeur saute sur la cible quand |cible − valeur| < 0,005 (TH l. 1731).
- `poseProgress(tMs, d)` : 1 − Πₖ₌₁^⌊t/Δ⌋ (1 − s₅(kΔ/d)), interpolé
  linéairement entre les points de grille ; 1 si t ≥ d (TH l. 1617-1625).
- Tests `tests/avatar/curves.spec.ts` (tolérance 1e−4) :
  - s₅ : 0 → 0 ; 0,25 → 0,070104 ; 0,5 → 0,5 ; 0,75 → 0,929896 ; 1 → 1 ;
  - `relaxProgress` (std 1e−5, 5e−3) : 300 → 0,3935 ; 500 → 0,7364 ;
    1000 → 0,9784 ;
  - `relaxProgress` (body 1e−5, 1e−3) : 300 → 0,2341 ; 1000 → 0,6197 ;
  - `relaxProgress` (eyes 1e−4, 5e−3) : 300 → 0,8488 ; 1000 → 0,9986 ;
  - `poseProgress`, d = 2000 : 200 → 0,0343 ; 500 → 0,3171 ; 1000 → 0,9938 ;
    2000 → 1 ;
  - `poseProgress`, d = 1000 : 250 → 0,1919 ; 500 → 0,9345 ;
  - écart nul avec une simulation de référence des formules TH à 30 i/s,
    écrite dans le test, sur la grille Δ ;
  - `seedFrom('avatar') === 573852100`.

#### T2.2 — Gabarits et instanciation

- `instantiate(template, ctx, opts)` reprend `animFactory` ligne à ligne :
  - résolution de la hiérarchie : état (`idle` ou `speaking`), humeur, pose,
    vue (`VIEW_NAME = 'full'`), corps, `alt` tiré avec `rng` ;
  - `delay` ;
  - `dt` avec plages gaussiennes ;
  - valeurs = baseline à l'instant de l'instanciation + `scaleValue · v` ;
  - éclatement de `eyesRotateX` et `eyesRotateY` ;
  - complétion des colonnes.

  `ctx = { startMs, state, mood, posture, body, baselineAt(morph), rng }`.
  Les canaux spéciaux (`pose`, `gesture`, `moveto`, `eyeContact`, `headMove`,
  `handLeft`, `handRight`, `speak`, `subtitles`, `function`) sont conservés
  comme valeurs. `speak`, `subtitles` et `function` sont ignorés à
  l'évaluation.
- `anim-loop.ts` : une boucle k commence à la fin de la boucle k − 1 et
  s'instancie avec `seedFrom(persoId, occurrenceKey, k)`. Si l'état est
  `speaking`, la boucle de `head` et `eyes` utilise `scaleValue` 1/4 (TH
  l. 2558). Bornes mémorisées par chaîne.
- `rescale.ts`, d'après TH l. 4661-4681 avec `template.rescale` lu
  correctement :
  - durée plus longue : chaque segment i reçoit `rescale[i] · excès`, ou
    `dtᵢ/total` sans `rescale` ;
  - durée plus courte : mise à l'échelle uniforme.
- Tests `tests/avatar/anim-instance.spec.ts` :
  - dt `[300, 2000]`, rescale `[0, 1]`, durée 4000 → ts relatifs
    `[0, 300, 4000]` ;
  - sans `rescale` → `[0, 521.74, 4000]` ;
  - durée 1150 → `[0, 150, 1150]` ;
  - même graine → même instance ; graines différentes → `alt` différents sur
    au moins une graine parmi 20 ;
  - `eyesRotateY` 0,5 → `eyeLookOutLeft` 0,5, `eyeLookInLeft` 0 ;
  - la valeur ajoute la baseline (`mouthSmile`, baseline 0,2, valeur 0,3 →
    0,5).

#### T2.3 — Données

- `data/th-moods.ts` :
  - les 8 humeurs TH (baseline + anims) recopiées ;
  - les humeurs du catalogue absentes de TH prennent la baseline du catalogue
    et les anims de `neutral` ;
  - la liste des humeurs reste celle exposée aujourd'hui
    (`AVATAR_MOOD_MOTION_NAMES`).
- `data/th-poses.ts` : les 10 gabarits (side, hip, turn, bend, back, straight,
  wide, oneknee, kneel, sitting), avec leurs drapeaux `standing`, `bend`,
  `kneeling`, `lying` et `sitting`. Supprimer `RELAXED_NEUTRAL_POSE` et l'alias `neutral` ; la pose
  initiale par défaut devient `straight`.
- `motion-catalog.ts` : une entrée devient un gabarit TH (dt, vs, rescale),
  plus un overlay optionnel `{ bones, delay, duration }`.
  - Classe : `gesture` si `vs.gesture` existe, `expression` sinon.
  - Les images clés de tête et de corps utilisent la smoothstep (ME l. 11).
  - L'overlay est évalué sur son propre temps (`body.js` l. 241-258).
  - Gestes du catalogue : `fadeIn` 800, `fadeOut` 1100, `cutFade` 100.
- Tests `tests/avatar/catalog.spec.ts` :
  - `nod_yes` et `bow` sont de classe `expression` ; `wave_right` et `dance`
    de classe `gesture` ;
  - overlay `freq` 10, `amp [0.1, 0, 0]`, longueur 2000, délai 0 : x à
    1000 ms = −0,0544 ; 0 à 0 ms et à 2000 ms ;
  - l'overlay de `dance` n'est plus nul après la fin de sa source.

#### T2.4 — Rig

- `AvatarRig`, construit sur le clone et le runtime `three` :
  - os par nom ; emplacements de morphs par mesh ;
  - alias `mtExtras` répartis sur les morphs réels ;
  - squelette IK (clone des os du bras) ;
  - pose de repos.
- `writeBones(pose)` et `writeMorphs(values)` écrivent des valeurs absolues.
  Aucune lecture du rendu.
- `virtual-morph-deltas.ts` : reprend la répartition de TH l. 1776-1847,
  sous forme d'Euler par propriété de pose, multipliés ensuite. Neck n'est pas
  touché par `headRotate`.
- `hip-feet-balance.ts` : reprend TH l. 2727-2734.
- Test `tests/avatar/rig.spec.ts`, sur un rig synthétique (helper
  `tests/avatar/fixtures/synthetic-rig.ts` : hiérarchie d'os Mixamo et mesh à
  morphs) :
  - `bodyRotateY` 0,4 → delta y : Spine1 0,2, Spine 0,2, Hips 0,1, LeftUpLeg
    0,2, LeftLeg 0,1 ;
  - après équilibrage, avec une armature identité, la moyenne des orteils en
    z est 0 (à 1e−6 près).

#### T2.5 — Contrat des contributions

Dans `controller/contribution.ts` :

```ts
export type AvatarOccurrenceKey = string // `${startAt}:${eventSeq ?? ''}:${declarationPath?.join('.') ?? ''}`
export type AvatarContribution = Readonly<{
  persoId: string
  mood?: readonly { at: number; name: string; durationMs?: number }[]
  expressions?: readonly { at: number; key: AvatarOccurrenceKey; name: string; durationMs?: number; released?: number }[]
  gestures?: readonly { at: number; key: AvatarOccurrenceKey; name: string; durationMs?: number; mirror: boolean; released?: number }[]
  talkingHands?: readonly { at: number; enabled: boolean }[]
  reaches?: readonly { at: number; targetId: string | null; hand: 'left' | 'right'; durationMs: number }[]
  motions?: readonly { at: number; kind: 'clip' | 'posture' | 'release'; name?: string; speed?: number; loop?: boolean; durationMs?: number }[]
  gaze?: readonly { at: number; mode: 'camera' | 'target' | 'ahead' | 'off'; targetId?: string; durationMs?: number }[]
  visemes?: readonly { at: number; viseme: string; durationMs: number; weight: number }[]
  idle?: Readonly<{ blink: boolean; breathe: boolean; headDrift: boolean; eyes: boolean; posture: boolean; variation: boolean; pose: string }>
}>
export type AvatarTarget = Readonly<{
  contribute: (contribution: AvatarContribution) => void
  withdraw: (persoId: string) => void
}>
```

- Une contribution ne décrit que les occurrences, triées. C'est une fonction
  pure de `activeActions`, `state` et `initial`, sans valeur mémorisée.
- Vérification préalable (règle 5f) : un test d'intégration avec le runner
  V2 réel montre qu'à t, `activeActions` contient toutes les occurrences du
  perso dont `startAt ≤ t`, et aucune autre après un Seek arrière.

#### T2.6 — Contrôleur

`AvatarController.sample(t)` évalue, dans l'ordre de TH `animate` :

1. **Primitives.** Elles sont dérivées des contributions et mises en cache
   tant que les contributions ne changent pas :
   - humeurs : baselines par morph (TH `setMood` l. 2084-2110 : baseline de
     l'humeur, sinon exception, sinon 0) ; anims de repos redémarrées à chaque
     changement d'humeur, filtrées par les interrupteurs idle (`blink` →
     `blink`, `breathe` → `breathing`, `headDrift` → `head`, `eyes` →
     `eyes`, `posture` → `pose`, `variation` → `mouth`, `misc` et la
     variation d'expression) ;
   - expressions → instances (TH l. 4645-4685, `rescale` D8), avec
     `lookAtCamera(500)` au début sauf si le regard est `off` ou `ahead` ;
   - visèmes → instances TH l. 3164-3169, pic × `weight` ;
   - segments de parole (écart 4) ;
   - à chaque début de parole : `lookAtCamera(500)` si le regard n'est ni
     `off` ni `ahead`, et mains qui parlent si elles sont activées, d'après
     les conditions de TH l. 4191 ;
   - les tâches des instances (`pose`, `gesture`, `moveto`, `headMove`,
     `eyeContact`, `handLeft`, `handRight`) deviennent des événements datés.
     L'aléa de `headMove` vient de `seedFrom(instanceId, j)`.
2. **Morphs hors système** (`morph-resolver.ts`), pour chaque morph m :
   - si une instance active fournit m à t, l'instance de plus haute priorité
     l'emporte (début le plus tardif, puis ordre de déclaration). La valeur
     est l'interpolation par images clés avec s₅. Un départ `null` prend la
     valeur de m juste avant le début de son image `ts[j]` (TH l. 2505 :
     rempli quand l'image devient active), calculée récursivement et
     mémorisée ;
   - sinon, relâchement depuis le dernier point de changement c ≤ t (fin
     d'instance sur m, changement de baseline, tirage de variation) :
     v = v₀ + (b − v₀)·relaxProgress(t − c, acc_m, maxv_m), avec saut sur b.
     Un changement d'humeur avec `durationMs` utilise s₅ sur `durationMs` ;
   - si la baseline est `null` (`bodyRotate*`, `eyeLook*`, `eyesLook*`), la
     valeur garde la dernière valeur.
3. **Pose de base** (`pose-timeline.ts`). Chaque propriété porte ses
   changements `{ at, durationMs, cible }` :
   - posture : `setPoseFromTemplate`, l. 1992-2040, avec l'alternance de
     miroir et l'intermédiaire `oneknee` (+1000 ms) ;
   - geste : surcharge, puis arrêt après la durée (défaut 3000, transition
     1000), retour vers le gabarit ;
   - `moveto`, IK, fin de clip.

   Valeur = slerp ou lerp(base, cible, poseProgress(t − at, d)), où la base
   est la valeur de la propriété à `at`, calculée récursivement.
4. **Clip** (`clip-sampler.ts`).
   - Clip actif : échantillon à `(t − startAt)·speed`, en boucle si `loop`,
     figé à la fin sinon.
   - Mélange avec la pose de base, poids `min(1, (t − startAt)/500)`.
   - À la fin ou au release : reprise des gestes (1000 ms) et changement de
     pose vers le gabarit (2000 ms, ou `durationMs` du release), la base étant
     l'échantillon du clip à cet instant.
   - Les postures spontanées sont suspendues pendant un clip ou une posture
     imposée ; elles reprennent au release.
5. **Deltas** : les morphs virtuels de l'étape 2 donnent des Euler, multipliés
   sur la pose. L'overlay remplace le delta des os qu'il anime pendant sa
   durée.
6. **Équilibrage hanches-pieds.**
7. **Système** : contact visuel (TH l. 2642-2652) à partir de l'orientation de
   Head, si le contact est actif, qu'il vienne de l'humeur ou du regard `on`.
   **Regard** (`gaze-model.ts`) :
   - `camera` et `target` : rotation corps et yeux de TH l. 3976-4046,
     recalculée à t vers la position courante de la caméra ou du perso ;
     mouvement de `durationMs` (défaut 750) avec s₅ depuis la valeur au début
     de l'occurrence ; maintien jusqu'à l'occurrence suivante ; contact forcé
     à 1 après le mouvement ;
   - `ahead` : `lookAhead` (l. 3895-3931) ;
   - `off` : relâchement vers la baseline.
8. **Limites** : `mtLimits` (l. 723-726), puis min et max.
9. **Écriture** : `rig.writeBones` et `rig.writeMorphs`.

- **IK** (`ik-solver.ts`) : reprend `ikSolve`. Il repart toujours de la pose
  gabarit des maillons, ce qui le rend déterministe. La cible est la position
  monde courante du perso ; le poids passe de 0 à 1 sur `durationMs`
  (défaut 1000) avec `poseProgress`.
- **Mains qui parlent** : `speakWithHands`. Cibles et délais viennent de
  `seedFrom(persoId, 'hands', segmentIndex)`.
- **Variation** : tranches de Δ. Pour la tranche k, le morph est
  `mtRandomized[⌊r₁·20⌋]` et la base vaut `baseline + r₂/5`, avec r₁ et r₂
  tirés de `seedFrom('variation', k)`. Le tirage est ignoré si une instance
  anime ce morph. Historique : 2000 ms (écart 5).
- **Lookup des persos.** Ajouter
  `ThreeSceneTarget.getObject(persoId): Object3D | null`. Les composants Three
  (caméra, lumière, avatar) enregistrent leur objet auprès de l'hôte sous
  `perso.id` et le retirent à leur destruction.
- Tests `tests/avatar/controller.spec.ts`, sur le rig synthétique :
  - priorité : `bodyRotateY` venant d'une anim l'emporte sur la baseline ;
  - visème `aa` à 1000, `durationMs` 300 → `viseme_aa` vaut 0,3 à 975 ms et 0 à
    1450 ms ;
  - humeur `happy` à 0, sans perso idle → `mouthSmileLeft` (l'alias
    `mouthSmile` en donne 0,8) vaut 0,8·0,2·0,3935 à 300 ms (depuis 0) et
    0,8·0,2 une fois posée (1100 ms) ;
  - geste `handup` : pose cible à `at + 1000` ; retour au gabarit après
    `at + 3000 + 1000` ;
  - clip synthétique : poids 0,5 à `startAt + 250`.

#### T2.7 — Persos

- `AvatarFeatureComponent.update(input)` appelle
  `target.contribute(buildContribution(...))`. Aucun `registerAnimation`,
  aucune mémoire. `destroy()` appelle `target.withdraw(perso.id)`.
- Contrat auteur ; les noms d'action portent le choix, `data` les valeurs :
  - `avatar-mood` : `avatar:mood:<nom>` `{ durationMs? }` ;
  - `avatar-expression` (nouveau) : `avatar:expression:<nom>`
    `{ durationMs? }` et `avatar:expression:release`. Initial :
    `{ expression?: string | null }` ;
  - `avatar-gesture` :
    - `avatar:gesture:<nom>` `{ durationMs?, mirror? }`,
      `avatar:gesture:release` ;
    - `avatar:hands:talk`, `avatar:hands:still` ;
    - `avatar:reach:<persoId>` `{ hand?: 'left' | 'right', durationMs? }`,
      `avatar:reach:release` ;
    - initial `talkingHands` (défaut `true`, comme TH) ;
  - `avatar-motion` : `avatar:motion:<clip | posture>` `{ speed?, loop? }`,
    `avatar:motion:release` `{ durationMs? }` ;
  - `avatar-gaze` : `avatar:gaze:on` `{ durationMs? }`,
    `avatar:gaze:off`, `avatar:gaze:away`, `avatar:gaze:<persoId>` ;
  - `avatar-lip-sync` : `avatar:viseme` `{ viseme, durationMs, weight? }`.
    `durationMs` est la durée du visème ; il est requis, sauf si
    `initial.durationMs` existe ;
  - `avatar-idle` : `{ pose?, blink?, breathe?, headDrift?, eyes?, posture?,
    variation? }`, tous à `true` par défaut sauf `pose` (`straight`).
    `blinkSeed` est supprimé : la graine vient du perso ;
  - `avatar` : ajouter `body?: 'M' | 'F'` (option TH, variantes des
    gabarits) ; `mood` initial gardé.
- Mettre à jour `avatar-types.ts`, `avatar-validation.ts` (noms inconnus
  refusés ; pas de `'toString' in table` : utiliser
  `Object.hasOwn`) et `avatar-definitions.ts` (ajouter
  `AVATAR_EXPRESSION_DEFINITION` à `AVATAR_COMPONENTS`).

#### T2.8 — Avatar central

- `initialize()` lance le parse, qui est asynchrone (`parseThreeModel`, T1
  point 2) ; `getTarget()` est valable dès la construction (un
  `ContributionStore` reçoit les contributions avant le modèle) :
  - modèle = `parseThreeModel(initial.src)`, puis `new AvatarRig(…, { morphPrefix,
    retarget })` qui applique le retarget ;
  - puis rotation et position composées : position du perso ajoutée au
    décalage `origin` déjà appliqué, jamais un `position.set` qui l'écrase ;
  - clips = `resolveAvatarAnimation` pour chaque `initial.animations` (source
    FBX : `getThreeClips`) ;
  - une erreur de parse est relancée au prochain `update()`.
- Un seul flux `content`, d'id `avatar-controller`, de `startAt` 0 à
  `endAt` +∞. Sa valeur est `${t}:${modelRevision}:${contributionsRevision}` et
  son `apply` vaut `controller.sample(t)`. L'hôte rend en `commit`.
- `destroy()` :
  - retire le modèle de la scène et son entrée dans l'hôte ;
  - libère les géométries, matériaux et textures propres au clone (ceux que
    partage le cache GLB restent) ;
  - libère le mixer (`uncacheRoot`).

#### T2.9 — Tests Play = Seek et nettoyage

- `tests/avatar/play-seek.spec.ts` : rig synthétique et contributions de
  toutes les classes.
  - Pour chaque t de {0, 517, 1333, 2950, 6100} : le résultat de `sample(t)`
    est identique, à 1e−9 près sur toutes les valeurs écrites, qu'on y arrive
    par pas de 1000/20, 1000/33, 1000/67 ou 1000/133, ou directement ;
  - même chose après un passage à 8000 suivi d'un retour.
- Supprimer `avatar-gesture-engine.spec.ts`, `avatar-morph-binding.spec.ts`,
  `avatar-animation-player.spec.ts`, `avatar-components.spec.ts` et
  `avatar-motion.spec.ts`, une fois couverts par les nouveaux fichiers.

#### T2.10 — Démo

Dans `packages/demos/src/v2/demos/avatar/main.ts` :

- `nod_yes` et `bow` passent sur un perso `avatar-expression` (`expression`).
- `AVATAR_ENTRY_POSITION` et son commentaire disparaissent ; la marche est en
  place.
- Si la démo doit déplacer l'avatar et qu'aucune action ou tween CodPlay ne
  peut animer sa position 3D : **s'arrêter** (règle 5b), ne pas écrire de
  déplacement maison.
- Visèmes : inchangés (`durationMs` = durée du cue).

Fin de T2 : `tsc` et `vitest` (`component-v2`) passent, ainsi que
`npm run test` à la racine.

### T3 — Cœur CodPlay : `engine.formats` (autorisé le 2026-12-22)

1. `packages/codplay/src/runtime/preload/preload-types.ts` : ajouter
   `RuntimeResourceFormat = Readonly<{ type: string; extensions: readonly
   string[]; strategy: RuntimePreloadStrategy; priority?: <type existant de
   policy.priority>; release?: (url: string) => void }>`.
2. `src/facade/facade-types.ts` : ajouter
   `CodPlayEngineOptions.formats?: readonly RuntimeResourceFormat[]`.
3. L'engine conserve les formats. Rejets : type en double, extension en
   double, extension déjà présente dans
   `SCENE_BUILD_CONFIG.resourceTypeByExtension`.
4. `src/facade/codplay-facade.ts`, après `createRuntimePreload` (l. 81) :
   appeler `registerStrategy(type, strategy)` pour chaque format. Appeler
   `release(url)` quand le cache partagé évince l'entrée. Si l'éviction n'est
   pas observable : **s'arrêter**.
5. `src/scene/compiled/scene-builder.ts`, qui dépend déjà de l'engine
   (`validationEngine`) :
   - `inferResourceType(url)` consulte la table native, puis les formats ;
   - `collectResource` parcourt les objets et tableaux à toute profondeur et
     relève chaque `src` avec son chemin. Corriger son commentaire, qui dit
     déjà « recursively » ;
   - `policy.priority` est celle du format ;
   - l'export accepte les types des formats (`inferExportMediaType`) et
     produit les liens de chemins sans `preloadResourceOccurrences`.
6. `packages/demos/src/v2/layout/types.ts` : ajouter `formats` à
   `engineCapabilities`. Le runner les transmet à l'engine.
7. Démo avatar :
   - `engineCapabilities = { ...AVATAR_ENGINE, formats: [THREE_GLB_FORMAT,
     THREE_FBX_FORMAT] }` ;
   - supprimer `preloadStrategies`, `preloadManifest` et
     `preloadResourceOccurrences`.
8. Tests du cœur (`packages/codplay/tests/`, nouveau fichier nommé d'après la
   fonctionnalité) :
   - l'enregistrement d'un format ;
   - le manifeste dérivé pour `initial.animations.walk.src` ;
   - la priorité ;
   - l'appel de `release` ;
   - les rejets de doublons ;
   - l'export.
9. Fin de T3 : `npm run test:gates`, `npm run test` et `npm run build`
   passent.

### T4 — Acceptation

1. Démo avec l'utilisateur : Play, pause, reprise, Seek avant et arrière,
   release, destruction et preload. Puis revue visuelle de l'utilisateur.
   Vérifier aussi le blocage du preload audio (`canplaythrough`, voir le
   [plan média](./media-preload-plan.md)), qui ne s'est pas reproduit pendant
   l'analyse.
2. Contrôle ponctuel de la taille des fonctions de `src/avatar` (script
   jetable, non commité) : signaler toute fonction de plus de 50 lignes.
3. Après validation seulement, mettre à jour les spécifications :
   - [Avatar](../specs/third-party-avatar-spec.md) ;
   - [bibliothèques](../specs/third-party-library-spec.md) et la spécification
     du preload, pour `engine.formats`.

## Critères de clôture

- D1 à D9 appliquées ; aucun écart hors de la liste.
- Play(t) = Seek(t) prouvé par `play-seek.spec.ts` et par la démo.
- L'auteur de la démo ne déclare que les composants et les formats à l'engine.
- La spécification ne décrit que les comportements intégrés et vérifiés.
