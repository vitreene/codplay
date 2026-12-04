# CodPlay V2 — actions de perso, ActionSequence et TweenAction

> Version de référence : CodPlay V2 — 2026-11-11.

## Périmètre certifié

Cette spécification décrit les comportements logiques vérifiés des actions de
perso, des séquences d'actions et des `TweenAction`, ainsi que la présentation
continue de l'opacité d'un `tag` HTML dans le player. Les autres contrats de
rendu des composants relèvent de leurs spécifications de présentation ; les
extensions restantes sont suivies dans le
[plan associé](../plan/action-sequence-tween-plan.md).

Les actions sont reconstruites par le circuit commun du player :

```text
CompiledScene + journal + position temporelle
    -> materialize
    -> resolve
    -> état logique résolu
```

La [spécification de scène](./scene-authoring-spec.md) décrit la compilation et
le transfert des fonctions ; la présente spécification porte sur leur
interprétation logique.

## Comportements vérifiés

### Profil du composant et destinataires

Le `type` du perso désigne la définition enregistrée de son composant. Les
profils `initial` et `action`, les validateurs et les normalisateurs de cette
définition portent les données auteur ; `update()` projette ensuite l'état
résolu, selon la [spécification des composants](./component-materialization-v2-spec.md).
Une action n'est pas un appel de méthode du composant.

La clé d'action est confrontée au nom de l'occurrence, dans la portée de sa
track. Plusieurs persos peuvent déclarer la même clé. Dans le circuit live,
l'index compilé associe le nom aux persos destinataires, indépendamment du perso
qui porte la source. La sélection n'est pas un sélecteur DOM ; `move.target`
et `initial.rel` conservent leurs responsabilités de placement et de liaison
native.

### Patches et données d'occurrence

Le [résolveur de définition](../src/runtime/player/pipeline/action-resolution.ts)
accepte un objet de patch, `true`, `null` ou une séquence. Pour un objet,
`data` surcharge l'objet auteur au premier niveau. Une propriété `data.style`
remplace donc le groupe `style` auteur de cette occurrence, avant l'application
des règles de patch à l'état résolu ; cette surcharge n'est pas une fusion
profonde des deux déclarations.

`true` et `null` utilisent `data` comme patch complet et ne contribuent aucun
patch sans données. `null` ne désigne ni reset ni suppression. L'entrée
`actions[perso.id] = null` réservée par la normalisation suit ce même circuit.
Les séquences conservent les données déclarées dans leurs pas sans appliquer
cette surcharge à partir de `data`.

### Séquence d'actions

Une valeur d'action peut contenir une séquence de `{ action, durationMs? }`.
Dans le cas testé, la durée explicite du premier pas place le pas statique
suivant à la fin de cette durée. Le player reconstruit l'état au franchissement
de cette frontière interne.

Une occurrence ultérieure de la même clé d'action invalide les pas de séquence
précédents qui n'ont pas encore commencé. Les pas précédents déjà actifs restent
dans la reconstruction.

### TweenAction

La forme compilée exercée est `{ duration, fn: { ref } }`. Pour une durée de
100 ms sans `ease`, le résolveur appelle la fonction de la collection de build
avec une progression temporelle bornée : à 50 ms écoulées, la progression vaut
`0.5`, puis elle vaut `1` à l'échéance. Le payload retourné est appliqué à
l'état par le même résolveur d'action que les autres actions.

Le document auteur contient `{ duration, ease?, fn: fonction }`, non une
fonction seule ; la compilation extrait la fonction. Son argument complet est
`{ progress, data }`. `progress` est le ratio temporel borné, après application
de l'easing ; `data` est l'objet d'action complet après surcharge par les
données d'occurrence, avec sa durée et sa référence compilée de fonction.
La fonction retourne un patch de composant ou `undefined`. Le runtime ne lui
fournit pas séparément le nœud, l'état courant ou la session de capture.

Une référence de fonction absente de la collection provoque une erreur explicite.
Le test player confirme que la reconstruction par Seek et celle de Play
produisent le même état logique pour cette forme de `TweenAction`.

### Couche de transformation

Une action déclarée avec `composition: 'add'` forme une couche de
transformation : ses canaux de transformation s'ajoutent à la pose de l'item
au lieu d'écrire dans son état.

```ts
actions: {
  pulse: { composition: 'add', style: { scale: { to: 1.12, duration: 800, ease } } },
  jump: { composition: 'add', orientToPath: true, style: { y: { to: -3, duration: 600, ease } } },
}
```

- **Compilation** : `composition` n'accepte que `'add'` ; `orientToPath` est
  un booléen, accepté seulement avec `composition: 'add'`. Les pas d'une
  séquence suivent la même règle. Une couche ne compose que `x`, `y`,
  `rotate`, `scale`, `scaleX` et `scaleY` ; tout autre canal de transformation
  (inclinaison, canaux 3D, `transform`, `translate`) y est refusé. Les erreurs
  portent le chemin auteur. Une scène sans ces champs produit le même artefact
  compilé.
- **Valeurs** : une animation sans `from` part de l'identité (`0`, ou `1` pour
  une échelle). `x` et `y` sont des longueurs logiques ou des nombres, `rotate`
  des degrés, les échelles des nombres ; une autre unité provoque l'erreur
  `RUNTIME_LAYER_UNIT`.
- **État** : une couche ne modifie pas l'état du perso et n'est pas remise à
  zéro par une action ordinaire ultérieure sur le même canal. Les autres
  propriétés de l'action (couleur, contenu, classes) gardent leur sens.
- **Durée de vie et ordre** : la couche vit tant que son action est active.
  Revenue à l'identité, ses animations terminées, elle disparaît ; tenant une
  valeur finale non neutre, elle reste. Les couches sont rangées dans l'ordre
  des actions actives du perso, qui est l'ordre de Seek ; chacune est une
  fonction pure du temps écoulé depuis son occurrence, en Play comme en Seek.
- **Axes** : par défaut, une couche agit sur les axes du parent. Avec
  `orientToPath: true`, ses axes suivent la tangente de la trajectoire en cours
  de l'item, que cette trajectoire oriente l'item ou non ; sans trajectoire à
  l'instant présenté, elle agit sur les axes du parent. L'orientation ne change
  que les translations et l'échelle non uniforme.

Les couches entrent dans la composition décrite par la
[spécification des transformations](./transform-properties-v2-spec.md#composition-en-couches).
Une résolution qui ne sert qu'à l'ordre structurel de la scène ne calcule pas
les couches : son état et son placement sont ceux de la résolution complète.

### Présentation HTML de l'opacité

Pendant Play, le player évalue l'action active à la position temporelle de
chaque frame et transmet l'état résolu au composant puis au materializer
communs. Pour une `TweenAction` qui retourne `style.opacity` sur un perso `tag`,
le DOM reçoit les valeurs intermédiaires jusqu'à la fin de la durée, selon le
temps CodPlay. Ce parcours ne dépend pas d'une transition CSS ni d'un minuteur
propre au composant. Les autres projections continues et la reconstruction
visuelle Seek de cette intégration restent au plan d'acceptation.

### Arrêt direct

Dans le cas vérifié, un événement `tween:stop` retire de la reconstruction une
`TweenAction` directe déjà commencée à partir de la frontière d'arrêt. Le test
ne certifie pas l'arrêt d'une `TweenAction` contenue dans une séquence.

## Preuves

- [`pipeline.spec.ts`](../tests/runtime/player/pipeline.spec.ts) vérifie le
  chaînage par durée explicite, le remplacement des pas différés, le progrès et
  le remplacement d'une `TweenAction` directe, ainsi que `tween:stop` direct.
- [`runtime-player.spec.ts`](../tests/runtime/player/runtime-player.spec.ts)
  vérifie la même résolution logique en Seek et Play et le franchissement d'une
  frontière interne de séquence.
- [`tween-stop-live.spec.ts`](../tests/facade/tween-stop-live.spec.ts) exerce
  l'arrêt d'une `TweenAction` en cours par un événement live `tween:stop` émis
  par la façade : le player reste en lecture, sa timeline continue et l'action
  ne pilote plus le perso.
- [`action-composition-compiler.spec.ts`](../tests/scene/compiled/action-composition-compiler.spec.ts)
  vérifie les champs `composition` et `orientToPath`, les pas de séquence et le
  refus des canaux non composables ;
  [`transform-layers.spec.ts`](../tests/runtime/player/transform-layers.spec.ts)
  vérifie la couche partie de l'identité sans écrire l'état, sa disparition à
  l'identité, sa conservation après une action ordinaire, l'ordre et
  l'orientation des couches, Seek = Play et la résolution structurelle sans
  couches.

## Limite de certification

La forme `startAt`, la durée implicite d'un `TweenAction` dans une séquence,
`durationMs` qui remplace cette durée implicite, l'arrêt d'un pas séquencé et
les sorties invalides ou les exceptions de fonction ne sont pas couverts par
ces preuves et sont exclus du périmètre certifié de ce document.
