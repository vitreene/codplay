# Preload V2 — service de préparation des ressources

> Version de référence : CodPlay V2 — 2026-12-23.

## Périmètre certifié

Cette spécification décrit le chargement, le partage de cache, le transfert
vidéo et le CSS en mémoire couverts par les suites citées ci-dessous. Le
chargement intégré des paquets, dont leurs médias et fontes locales, relève
de la [spécification du paquet de scène](./scene-package-export-v1-spec.md).

## Chargement et résultat

La façade `CodPlay` expose le service `preload`. Le chargement d'une image
attend `load`, puis attend `decode()` lorsque cette méthode est fournie. Les
stratégies peuvent retourner des métadonnées ; elles apparaissent dans le
résultat par URL. Les ressources chargées sont rendues dans l'ordre du
manifeste même si leurs stratégies finissent dans un ordre différent.

Le helper `mergeRuntimePreloadManifests()` fusionne un tableau de manifestes,
conserve l'ordre de première déclaration et déduplique par URL. Un type de
ressource personnalisé peut être traité par une stratégie fournie au
constructeur du service.

Si une ressource échoue, le mode par défaut `broadcast` retourne un résultat
réussi avec un avertissement ; en mode `author`, le résultat est un échec
`RUNTIME_PRELOAD_RESOURCES_UNAVAILABLE`.

## Formats déclarés à l'engine

Une intégration qui prépare un format que le core ne connaît pas le déclare à
l'engine, dans `engine.formats` :

```ts
type RuntimeResourceFormat = {
  type: string                 // par exemple 'three-glb'
  extensions: readonly string[] // par exemple ['.glb']
  strategy: RuntimePreloadStrategy
  priority?: 'high' | 'normal' | 'low'
  release?: (url: string) => void
}
```

L'auteur déclare ainsi les formats dont sa scène a besoin ; le core ne
dépend d'aucune intégration. Le catalogue refuse un type vide, un type déjà
déclaré, et une extension que la table native ou un autre format réclame
déjà.

Le builder déduit le type d'une ressource par son extension : la table native
d'abord, puis les formats de l'engine. Il relève les chaînes `src` à toute
profondeur de l'`initial` et des actions de chaque perso, et les place dans
`CompiledScene.resources` avec la priorité de leur format. La façade
`CodPlay` enregistre la stratégie de chaque format dans son service preload.
Quand le cache retire une entrée — à la dernière libération, cache partagé
compris — elle appelle le `release` du format de cette URL ; elle cesse de le
faire après `destroy()`.

À l'export, chaque `src` d'un format est relié à son chemin exact dans la
scène compilée, sans liste d'occurrences. Une URL distante y est refusée par
un diagnostic, comme pour toute autre ressource.

## Sons décodés `audio-buffer`

`audio-buffer` est un type natif réservé aux sources des persos `sound`
([spécification sound](./sound-v2-spec.md)) : le builder le leur donne quelle
que soit l'extension, y compris pour une URL qu'un perso `media` déclare aussi
sous son type d'extension. Il figure dans `CompiledScene.resources`.

Sa stratégie télécharge le fichier puis le décode sur le contexte audio partagé
de la page, une fois par URL ; le son décodé est gardé par URL pour le
composant jusqu'à sa libération. Le résultat porte les métadonnées
`{ type: 'audio-buffer', durationMs }`. Les sources figurent aussi dans les
ressources requises de la scène (`requirements.resources`).

Un son qui ne se décode pas suit les modes d'échec communs : avertissement en
`broadcast`, `RUNTIME_PRELOAD_RESOURCES_UNAVAILABLE` en `author`. Quand le cache
de la façade retire une URL, le son décodé de cette URL est libéré. Une scène
sans perso `sound` ne crée aucun contexte audio.

## Cache et transfert vidéo

Deux services qui partagent explicitement un cache partagent une même opération
de chargement en cours. Après succès, la première libération ne retire pas
l'entrée tant qu'un autre service en détient une référence ; la dernière
libération retire l'entrée.

La stratégie vidéo testée attend `canplaythrough` et conserve le nœud prêt. Elle
expose une lease permettant de récupérer ce même nœud ; libérer une lease non
adoptée retire le nœud préchargé. Un handle ne transfère son nœud natif qu'une
fois ; un second `take()` ne fournit pas de lease. Le test de façade vérifie ensuite que
`resources.register()` permet au composant `media` d'adopter la node transférée.
Le réemploi des nœuds adoptés au Seek, au reset et au teardown est décrit par
les spécifications du [média](./media-sync-v2-spec.md) et du
[chargement de paquet](./scene-package-export-v1-spec.md).

## Canal CSS en mémoire

`preload.css.set()` applique synchroniquement une feuille limitée au conteneur
fourni. Remplacer le même slot met à jour la feuille sans accumulation. Un slot
peut être effacé individuellement ; `clear()` efface les slots du service et
peut être rappelé sans effet supplémentaire. La destruction de la façade
`CodPlay` retire ses slots CSS. Un identifiant de slot vide est refusé avant la
création d'une feuille.

Ce contrat concerne les feuilles CSS fournies en mémoire. Il ne certifie pas le
chargement d'une ressource CSS par URL.

## Preuves

- [`runtime-preload.spec.ts`](../tests/runtime/preload/runtime-preload.spec.ts)
  couvre l'image, `decode()`, l'ordre, les métadonnées, le cache partagé et les
  modes d'échec.
- [`preload-video-handoff.spec.ts`](../tests/runtime/preload/preload-video-handoff.spec.ts)
  couvre la conservation de la node vidéo et sa lease.
- [`preload-css-slot.spec.ts`](../tests/runtime/preload/preload-css-slot.spec.ts)
  couvre la portée, le remplacement, le nettoyage des slots et le refus d'un
  identifiant vide.
- [`preload-media-node-handoff.spec.ts`](../tests/facade/preload-media-node-handoff.spec.ts)
  couvre le transfert de la node retenue vers un composant média par la façade.
- [`resource-formats.spec.ts`](../tests/facade/resource-formats.spec.ts)
  couvre la déduction du manifeste à toute profondeur, la stratégie de chaque
  format, la libération au retrait du cache partagé, l'arrêt de cette
  libération après `destroy()`, les refus du catalogue et les chemins d'export.
- [`player-runner.spec.ts`](../tests/runtime/runner-html/player-runner.spec.ts)
  couvre deux composants partageant une URL : une seule adopte la node du
  handle, l'autre conserve sa propre node vidéo persistante.
- [`audio-buffer-preload.spec.ts`](../tests/runtime/audio/audio-buffer-preload.spec.ts)
  couvre le décodage une fois par URL, la conservation pour le composant, la
  libération, la préparation par le service depuis une entrée `audio-buffer`
  et les modes d'échec.
- [`sound-build.spec.ts`](../tests/scene/compiled/sound-build.spec.ts) couvre le
  type `audio-buffer` des sources `sound`, y compris pour une URL partagée avec
  un perso `media`, et leur inscription dans les ressources requises.
- [`sound-master.spec.ts`](../tests/facade/sound-master.spec.ts) couvre la
  libération du son décodé quand le cache de la façade retire son URL ;
  [`audio-context-creation.spec.ts`](../tests/facade/audio-context-creation.spec.ts)
  l'absence de contexte audio pour une scène sans son.

## Limites de certification

La stratégie image, le transfert vidéo, le CSS en mémoire et le décodage
`audio-buffer` sont les seules stratégies natives certifiées ici ; `registerStrategy()` n'est certifié qu'à
travers les formats déclarés à l'engine. Le timeout, `state`, `skipped`,
l'annulation concurrente, le nettoyage des handles par
`CodPlay.destroy()`, ainsi que les ressources `audio`, `font` et CSS par URL
sont exclus du contrat isolé de ce service. Le parcours intégré des médias et
fontes de paquet possède son propre périmètre certifié dans la spécification
du paquet de scène.
