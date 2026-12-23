# CodPlay V2 — déclaration et compilation d'une scène

> Version de référence : CodPlay V2 — 2026-11-11.

## Périmètre vérifié

Cette spécification décrit le chemin structurel vérifié
`SceneDoc → CodPlay.build → CompiledScene`. Les profils de composant et les
comportements runtime sont définis par leurs spécifications respectives.

## Document auteur

`SceneDoc` possède un `id` et des `stories` nommées. Chaque `StoryDoc` possède
son `id` et ses `persos`. Un `PersoDoc` possède un `id`, un type de composant,
un état `initial` facultatif et des `actions` nommées facultatives. Un perso
peut également déclarer un `name`, des sources `emit` et un champ `list`
destiné à la capacité list. Les [types auteur](../src/scene/types.ts)
fixent les autres champs acceptés par cette fondation ; les profils de
composants et leurs validateurs décident des champs propres à chaque type.

## Noms, références et conventions

Dans la conception de CodPlay, le nom identifie une déclaration ou une
référence ; sa formulation ne décrit pas une instruction à exécuter. Les noms
de scène, story, perso, événement ou strap ne déterminent pas une action par
leur vocabulaire, leur préfixe, leur suffixe ou leur séparateur. Des conventions
de nommage différentes sont admissibles dans les formats acceptés, avec des
références cohérentes.

Le comportement est porté par les déclarations et associations explicites :
une action est sélectionnée par sa clé, `listen.on` compare le nom exactement,
les straps sont résolus dans leur collection et `type` sélectionne une
définition enregistrée. Une chaîne telle que `question:next` ne programme
aucune navigation sans cette association. La portée vient de l'adresse et de
`visibility`, pas d'un préfixe `scene:` ou `story:` dans le nom.

Les conventions libres ne remplacent pas les clés de l'API ni les symboles
explicitement reconnus par un contrat. Les tokens de montage et de format sont
définis dans [`scene-build.ts`](../src/scene/config/scene-build.ts), les
identifiants de tracks dans [`track.ts`](../src/runtime/config/track.ts), les
événements de contrôle dans
[`track-events.ts`](../src/runtime/config/track-events.ts). Le nom terminal
reconnu par le player est défini par
[`sequence-end.ts`](../src/runtime/player/runtime-player/sequence-end.ts).
Ces identités sont opérantes parce qu'une configuration ou une branche
explicite les consomme, sans interprétation linguistique de leur nom.
Changer ces valeurs suppose de maintenir leurs producteurs et consommateurs
cohérents ; leur présence dans un fichier de configuration n'établit pas une
API publique de renommage à chaud.

## Exemple de document auteur

```ts
import type { SceneDoc } from 'codplay'

const scene: SceneDoc = {
  id: 'message',
  stories: {
    main: {
      id: 'main',
      persos: [{
        id: 'texte',
        type: 'tag',
        initial: { tag: 'p', content: 'Avant', move: '@root' },
        actions: { changer: { content: 'Après' } },
      }],
      eventimes: [{ name: 'changer', startAt: 1_000 }],
    },
  },
}
```

L'eventime de story s'applique dans cette story. Un eventime déclaré sur la
scène est compilé comme occurrence relative commune à ses stories ; la borne
`sequence:end` peut y être déclarée. Seul `sequence:end` a un sens pour le
runtime : la fin terminale de la séquence. La fin métier de la scène porte le
nom fixé `scene:end` ; c'est un eventime ordinaire de l'auteur, sans traitement
du runtime ; la séquence
peut continuer après elle, par exemple sur une animation d'attente, jusqu'à
`sequence:end`. Les spécifications du
[pipeline événementiel](./event-pipeline-v2-spec.md) et du
[player](./engine-player-v2-spec.md) définissent leur interprétation.
L'[exemple des composants](../../demos/src/v2/demos/components/components-scene.ts)
montre les deux niveaux de déclaration.

## Stories et parenté visuelle

Les stories sont des groupes plats de `PersoDoc` dans la scène. Une story ne
crée pas à elle seule un conteneur visuel et `StoryDoc` ne désigne pas un perso
racine. Si une story a un point d'entrée visuel unique, celui-ci est une
convention auteur portée par une `PersoDoc` ; le schéma de story ne l'impose pas.
La parenté visuelle se construit avec les placements `move` de chaque perso,
y compris lorsqu'une story est présentée dans une autre partie de la scène. La
portée d'événements reste attachée à la story déclarante ; elle ne détermine pas
la parenté visuelle.

Un `layout` peut exposer des outlets par `data-part`. Un perso d'une autre story
peut viser cet identifiant avec `move.target` ; le perso devient alors enfant du
layout propriétaire de la part. Une story qui doit former un sous-arbre peut
donc placer son propre perso `layout` directement dans l'outlet hôte, puis
placer ses autres persos dans les parts de ce layout. Ce perso est une
déclaration ordinaire de la story, sans enveloppe créée pour la story. Les
identifiants de cibles de placement sont résolus dans la scène entière ; ils
ne portent pas implicitement de préfixe de story. Les règles de placement sont
détaillées dans la [spécification de `move`](./move-v2-spec.md), celles des
parts dans la [spécification de `layout`](./layout-component-spec.md).

```ts
const scene: SceneDoc = {
  id: 'screen',
  stories: {
    host: {
      id: 'host',
      persos: [{
        id: 'stage',
        type: 'layout',
        initial: {
          move: '@root',
          markup: `
            <main id="stage">
              <section id="stage-content" data-part="content"></section>
            </main>
          `,
        },
        actions: {},
      }],
    },
    page: {
      id: 'page',
      persos: [{
        id: 'page-root',
        type: 'layout',
        initial: {
          move: { target: 'content' },
          markup: `
            <article id="page">
              <div id="page-heading" data-part="page-heading"></div>
            </article>
          `,
        },
        actions: {},
      }, {
        id: 'page-title',
        type: 'tag',
        initial: { tag: 'h1', content: 'Bonjour', move: { target: 'page-heading' } },
        actions: {},
      }],
    },
  },
}
```

Ici, `stage` est monté à la racine de scène, `page-root` est directement
monté dans son outlet et `page-title` dans l'outlet de `page-root`. `page-root`
est le point d'entrée visuel de la story `page` par convention de placement ;
la story elle-même ne génère ni racine ni conteneur. L'activation et
l'isolation d'une story ne montent, ne démontent ni ne masquent son contenu ;
voir la [spécification d'isolation](./story-isolation-spec.md).

Les démos `position` et `events` utilisent ce montage : leur story `main`
expose le stage, et les stories de vue placent chacune leur layout dans un
outlet de ce stage. Le test d'intégration
[`position-demo.spec.ts`](../tests/facade/position-demo.spec.ts) construit
l'instance CodPlay et vérifie la présentation de ces stories dans le DOM. Les
assemblages sont visibles dans [`position/main.ts`](../../demos/src/v2/demos/position/main.ts),
[`position/story-one.ts`](../../demos/src/v2/demos/position/story-one.ts),
[`events/main.ts`](../../demos/src/v2/demos/events/main.ts) et
[`events/frame-story.ts`](../../demos/src/v2/demos/events/frame-story.ts).

Les types core enregistrés sont `tag`, `text`, `img`, `input`, `layout`,
`list`, `media`, `polygon`, `slot` et `scroll-container`. Une capacité optionnelle peut enregistrer
son propre type par la façade avant le premier build. Les profils de
[img](./image-component-v2-spec.md), [input](./input-component-v2-spec.md),
[layout](./layout-component-spec.md), [polygon](./polygon-component-v2-spec.md),
[slot](./slot-component-spec.md) et [scroll-container](./scroll-container-spec.md)
ont leurs spécifications dédiées et leur propre périmètre certifié.

`tag` projette son contenu par le service `content` ; `text` porte du contenu
HTML enrichi. Leurs responsabilités sont décrites dans la
[spécification de matérialisation](./component-materialization-v2-spec.md).

### Type d'un perso externe

Un perso dont le type n'est pas un type core est typé par la forme ouverte
`CustomPersoDoc` : son `initial` et ses `actions` restent des enregistrements
non typés, validés à la compilation par les validateurs de sa définition.
L'interface `PersoTypeRegistry`, exportée par `codplay`, est le point
d'extension de typage : une intégration y déclare son type avec
`initial` et `action`, par une augmentation de module sur
`codplay/scene/types`. Ses persos sont alors typés comme ceux du cœur, et
`SceneDoc<'son-type'>` les accepte. Cette extension n'agit que sur le typage ;
l'enregistrement du composant reste celui de la façade. Aucun test permanent ne
couvre cette augmentation : elle a été vérifiée par un typecheck ponctuel.

## Normalisation des champs auteur

`normalizeSceneDoc` copie les données auteur sans modifier la source. Pour un
perso, `initial` absent devient `{}` ; `actions` absent devient une table vide,
puis la normalisation impose l'entrée interne `actions[perso.id] = null`, même
si l'auteur avait fourni une autre valeur sous cette clé. Cette forme canonique
est vérifiée par les tests de normalisation et de guards.
[`normalize-scene-doc.spec.ts`](../tests/scene/normalization/normalize-scene-doc.spec.ts)
vérifie la complétion de l'auto-référence et l'absence de mutation de la
déclaration source.

Le comportement éventuel de `SceneDoc.defaults` n'est pas certifié par cette
spécification : aucune règle d'application ou de priorité ne doit être déduite
de ce champ.

## Résultat de `build`

`codplay.build({ scene })` utilise le snapshot de validation du catalogue
configuré pour ce propriétaire. Le [builder](../src/scene/compiled/scene-builder.ts)
normalise la forme, valide les profils et leurs références, applique la
sanitation déclarée par les composants, extrait les fonctions auteur puis
produit un `CompiledScene` immuable. L'artefact conserve la scène compilée,
les ressources dérivées, les identités racines, les requirements et les index
dérivés nécessaires à l'exécution. Les fonctions sont remises séparément dans
le résultat du build ; elles ne traversent pas le codec JSON de l'artefact.

Le résultat `ok: false` porte les diagnostics et aucun artefact exécutable.
Le résultat `ok: true` porte `compiledScene`, `functions` et les diagnostics.
Une instance reçoit l'artefact et les fonctions issus de ce même build. Le
[codec](./compiled-codec-v2-spec.md) revalide la forme sérialisée à sa
frontière. Les [tests du builder](../tests/scene/compiled/scene-builder.spec.ts)
et du [codec](../tests/scene/compiled/codec.spec.ts) vérifient ce partage.
Le mode d'export média et ses propriétés `src` reconnues sont décrits ci-dessous.

### Références média d'export

`build(input, { export: true })` applique la fermeture média vérifiée dans la
[spécification du paquet de scène](./scene-package-export-v1-spec.md). Le
résultat expose `resourceReferences` à côté du `CompiledScene` : chaque entrée
porte le type et le chemin compilé exact de chaque occurrence prise en charge.
Cette fermeture inclut les `url()` locaux d'image dans les valeurs `style` de
la scène. L'exporteur ne les redécouvre pas : il consomme les chemins remontés
par le builder et ne relocalise que la copie de diffusion. Le texte auteur et
le `CompiledScene` source restent inchangés.
Les formes non prises en charge énumérées dans cette spécification produisent
un diagnostic bloquant contextualisé dans ce mode. Ces métadonnées ne font pas partie du JSON
`CompiledScene`. Le chemin `build(input)` sans option `export` conserve sa
dérivation de ressources et ses diagnostics auteur actuels.

Les feuilles CSS importées et `styleSheet` sont compilés séparément par l'outil
d'export, car leurs chemins d'origine appartiennent aux fichiers CSS et ne sont
pas des champs de `SceneDoc`. Les règles vérifiées de capture, résolution et
relocalisation appartiennent à la
[spécification du paquet](./scene-package-export-v1-spec.md). La conversion
d'un style de perso en classe est hors du contrat d'export de paquet : les valeurs
restent celles consommées par le moteur, à l'exception de la relocalisation de
leurs URL locales dans la copie de diffusion.

### Références de fonctions exportables

Avec `{ export: true }`, le résultat du build expose aussi
`functionReferences`, une entrée `{ ref, path }` pour chaque fonction extraite.
`path` est le chemin structuré exact depuis le `SceneDoc` d'entrée jusqu'à
l'objet fonction d'origine ; ces métadonnées restent hors du JSON
`CompiledScene`. Le builder vérifie que chaque chemin pointe encore vers
l'objet associé à `ref`. Une référence absente ou divergente bloque le build
export avec `CODPLAY_EXPORT_FUNCTION_REFERENCE_UNSUPPORTED`. Sans l'option
`export`, la forme du résultat et le parcours auteur restent inchangés.

Les tests du builder vérifient les chemins des fonctions de scène, des
transforms, des actions et de capture. Le paquet et son chargement sont décrits
dans la [spécification du paquet](./scene-package-export-v1-spec.md).

## Invariants de compilation

- Le build ne crée ni player, ni composant vivant, ni nœud DOM. Il utilise les
  définitions et validateurs du catalogue, pas les ressources chargées.
- Le player consomme l'artefact compilé et ne répète pas la validation auteur
  sur son chemin de lecture.
- Le temps, les événements reçus pendant la lecture et les mesures de
  présentation restent des données runtime. Ils ne sont pas inventés par la
  compilation.
- Les payloads compilés et leurs index dérivés proviennent de la déclaration
  validée. Leur forme sérialisable et leurs règles de dérivation sont définies
  par les contrats des capacités concernées.
