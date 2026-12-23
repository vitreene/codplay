# Sighty — scénario, graphe de vues et runtime

## Statut

**En cours — réécriture de la navigation engagée le 2026-09-15.**

Cette spécification décrit le contrat actuellement exécuté par la première
verticale de la réécriture et distingue explicitement trois niveaux :

- l’API auteur, portée par la définition `scenario` ;
- l’API d’intégration, utilisée par l’application hôte qui instancie Sighty ;
- les types internes, produits et utilisés par Sighty pour exécuter le
  scénario.

La première verticale exécute déjà les conditions d’accès et de sortie par
portée (`accessBy`, `exitBy`, `onDenied`), les actions et guards définis sur le
scénario ou en ligne dans les vues, la résolution des données auteur, les
événements de vue `entry`, le reset, les sources de scènes lazy et les mutations versionnées. Ces
comportements sont décrits comme tels dans cette spécification. Une même
`SceneKey` peut avoir une occurrence CodPlay indépendante dans chaque slot
actif qui la sélectionne. Le pilotage d’une télécommande n’existe dans Sighty
que dans le contexte d’un couplage déclaré par le scénario : la scène
telco émet ses événements publics et Sighty règle en interne l’accrochage à la
liaison active. La persistance sérialisée d’un parcours
n’appartient pas à cette reprise et ne constitue pas un contrat Sighty actuel.
Lorsqu’une application hôte aura besoin de persister un parcours, cette
responsabilité relèvera de son intégration et non de Sighty.

La reconstruction et son ordre d’implémentation sont suivis dans le
[plan de reconstruction de la navigation](../plan/2026-09-15-sighty-navigation-reconstruction-plan.md).

## 1. Responsabilités et frontières

Sighty conduit un parcours de vues composé de scènes CodPlay. Il possède le
scénario, son index, la résolution des routes, la composition
logique active et l’admission des événements. Il coordonne également une
présentation physique interne, qui peut conserver une relation de montage
indépendamment de cette composition logique. CodPlay possède la compilation,
les occurrences de scènes, leur telco, leur rendu, leurs ressources et les
montages entre surfaces CodPlay.

Sighty ne crée pas de markup, ne recherche pas d’élément HTML et ne déplace pas
les racines rendues. Il demande les montages au moyen de la façade publique
CodPlay et conserve dans un registre interne les relations physiques et les
handles nécessaires à leur remplacement ou à leur détachement effectif.

La composition logique et la présentation physique sont deux représentations
distinctes d’un même scénario : une sortie logique ferme sa liaison et retire
la sélection de la composition active, mais ne signifie pas à elle seule que
les racines doivent être démontées. Cette distinction permet à un layout de
présenter des carousels, des scènes parallèles ou des imbrications sans que le
routeur Sighty présume leur structure visuelle.

Les démos sont des fixtures de validation non normatives. Elles fournissent un
scénario avec ses vues, ses guards, ses actions et son catalogue de `SceneDoc`.
Aucune démo ne recrée l’index ni le routeur de
Sighty. Leur priorité et leur statut de validation sont suivis dans les plans,
pas dans ce contrat.

## 2. Entrée publique unique

`Sighty` est l’unique point d’entrée du package. Une instance regroupe deux
surfaces publiques distinctes :

```ts
const sighty = new Sighty({
  scenario: { views, scenes, data, actions, guards },
  runtime: { root, instanceIds },
})

const diagnostics = sighty.scenario.validate()
await sighty.runtime.initialize()
await sighty.runtime.dispatch({ name: 'navigation:next' })
sighty.runtime.destroy()
```

`scenario` ne crée ni instance, ni player, ni montage. `runtime` exécute le
scénario validé et raccorde les scènes à CodPlay.

La définition `scenario` est l’unique représentation auteur conservée par
Sighty. Elle porte directement `views`, `guards`, `actions`, `scenes` et les
éventuelles `sceneSources` et `data`. `id`, `version`, `format` et `showMode`
sont également des propriétés directes du scénario. L’index des vues est
calculé depuis `scenario.views` pour la navigation et reconstruit après une
mutation ; il ne constitue pas une seconde définition du parcours. Le runtime
résout les noms d’actions et de guards sur cette même surface `scenario`.

### Paquet de diffusion

La bibliothèque du player est un artefact séparé, construit par
`npm run build --workspace=@codplay/sighty` dans `packages/sighty/dist/sighty.js`.
Son import `codplay` reste externe afin que Sighty utilise le player CodPlay
fourni par l’application hôte. L’export de scénario seul conserve ce format :
il livre le scénario et les paquets de scène, sans player ni engine.

`npm run export --workspace=@codplay/sighty -- --scenario <fichier> --export <dossier>`
bundle le module scénario puis appelle `exportScenePackage()` de CodPlay pour
chaque scène directe connue. Le dossier contient `scenario.mjs`, un manifeste
Sighty qui associe chaque `SceneKey` à un sous-dossier, et un paquet scène
CodPlay complet par entrée. Chaque sous-paquet garde son manifeste, ses
fonctions, son CSS et ses ressources. Le scénario conserve ses callbacks ;
aucun contexte de fonction n’est fusionné entre le scénario et les scènes.

Dans une même production Sighty, le premier paquet scène déclenche une seule
construction de la bibliothèque CodPlay. Son module fournit `CodPlay.build()`
à l’exporteur CodPlay pour compiler toutes les scènes directes ; chaque scène
reçoit toujours un owner neuf et garde son paquet indépendant. En mode
scénario seul, la bibliothèque temporaire est supprimée avant publication. En
mode autonome, `runtime/codplay.js` sert à la compilation puis à la distribution.
Le build distinct de la bibliothèque Sighty produit `runtime/sighty.js` pour le
mode autonome. Un scénario sans scène directe ne construit pas de bibliothèque
CodPlay en mode scénario seul.

Le CLI Sighty importe les builders CodPlay via les sous-chemins du package
`codplay` exposés pour le compositeur. L’adaptateur Elcé résout de la même façon
le point d’entrée `@codplay/sighty/tools/scenario-export/cli.mjs`. Ces accès
réutilisent les builders et le CLI décrits ici ; ils ne calculent pas le chemin
vers les workspaces voisins du monorepo.

Le format historique `sighty.scenario-package.v1` conserve des sources de scène
directes dans `scenario.mjs`. Le loader le reste compatible. La diffusion
compacte actuelle produit `sighty.scenario-package.v2` :

```json
{
  "format": "sighty.scenario-package.v2",
  "scenario": "scenario.mjs",
  "scenes": { "layout": "scenes/scene-0/" }
}
```

En V2, `scenario.mjs` conserve le graphe de vues, les données d’exécution,
toutes les entrées de `scenario.actions` et les guards référencés dans le
graphe. Les actions ne sont pas filtrées selon les références du graphe
initial : le runtime peut utiliser une action après une mutation. `scenes` ne
contient que les clés directes et, lorsqu’elle existe, leur fonction `onReset`.
Il ne contient ni `SceneDoc` ni producteur de scène lazy. Chaque répertoire
référencé garde son paquet CodPlay V1 intact : `scene/scene.json` porte le
`CompiledScene`, accompagné de ses fonctions référencées, de sa CSS et de ses
ressources. Le paquet de chaque scène reste ainsi autonome et remplaçable.

Le CLI garde toutes les entrées de `scenario.actions`, y compris celles qu’une
mutation runtime peut référencer sans qu’elles figurent dans le graphe initial.
Les guards restent limités aux références du graphe. Le test
[`cli.spec.mjs`](../tools/scenario-export/tests/cli.spec.mjs) vérifie qu’une
action absente du graphe est conservée et appelable depuis le scénario exporté,
tandis qu’un export de fonction inutilisé reste exclu.

Pour une fonction Sighty conservée dans `scenario.mjs`, le module d’entrée
désigne le groupe auteur avec `export * as scenarioFunctions from ...`. Pour
les callbacks CodPlay, l’entrée ou le module auteur associé à la scène désigne
`export * as sceneFunctions from ...`. L’exporteur relie les références
compilées aux exports de ce groupe par identité puis ne bundle que les exports
utilisés et leurs dépendances statiques. Toute fonction requise mais absente du
groupe fait échouer l’export. Les constructeurs de scènes ne sont pas livrés.

Le loader prépare chaque paquet CodPlay par `owner.prepare()` et transmet les
builds compilés au runtime Sighty. Le manifeste des slots du layout et les IDs
de stories utilisés pour le reset sont lus depuis les `CompiledScene`
préparées ; les callbacks `onReset` restent dans une table séparée. Le scénario
exposé après chargement ne conserve donc pas les documents auteur des scènes.
Cette préparation ne crée aucune occurrence ; `runtime.initialize()` reste
l’étape explicite qui crée et monte la composition initiale. Les sources lazy
restent refusées en V2 et ne sont jamais appelées pendant l’export.

Pour livrer un dossier autonome avec le runtime configuré, le même exporteur
accepte `--standalone --engine-config <fichier>`. Il compose les builders
CodPlay, Sighty et engine existants, puis ajoute au paquet de scénario :

```text
loader.mjs
distribution-manifest.json
runtime/codplay.js
runtime/sighty.js
runtime/<engine-name>.js
runtime/<engine-name>-manifest.json
README.md
```

Chaque artefact runtime est présent une seule fois à la racine. Les imports de
Sighty et de la configuration d’intégration pointent vers ce même
`runtime/codplay.js`, qui contient le moteur d’exécution CodPlay. Le module
`<engine-name>.js` contient la configuration et les capacités fournies par
l’application ; son nom par défaut est `engine.js`. L’option facultative
`--engine-name <kebab-case-name>` permet de préciser son rôle ; Elcé utilise
`elce-engine.js` et `elce-engine-manifest.json`. Les paquets CodPlay des scènes
restent intacts dans `scenes/scene-N/` et ne recopient aucun runtime. Ce mode
refuse les bibliothèques engine déclarées comme `remote` ou `platform`, car
elles ne seraient pas incluses au dossier autonome.
`distribution-manifest.json` porte le format `sighty.application-package.v1`
et référence le loader, le manifeste scénario et les chemins runtime publiés.

`loader.mjs` exporte `loadSightyPackage({ root, packagePath?, codplay?,
runtime? })`. Il utilise l’engine empaqueté et appelle le `owner.load()` déjà
existant ; il met ainsi le scénario et ses ressources à disposition sans
initialiser le runtime. L’intégrateur garde cette étape explicite :

```js
import { loadSightyPackage } from './loader.mjs'

const course = await loadSightyPackage({ root: '#player' })
await course.runtime.initialize()
```

```ts
const owner = new Sighty({ codplay: { engine: engineCapabilities } })
const course = await owner.load('/exports/course/', { root })

// Le chargement rend les ressources disponibles ; il ne crée pas d’occurrence.
await course.runtime.initialize()
await course.runtime.play('layout')
owner.destroy()
```

`load(path, { root })` prépare le scénario et tous ses paquets CodPlay au moyen
de `owner.prepare()`, puis retourne la même instance Sighty, avec ses surfaces
`scenario` et `runtime` disponibles. `runtime.initialize()` garde la
responsabilité de créer et monter la composition initiale. Les sources directes
sont incluses même si elles ne sont pas dans la composition de départ. Les
producteurs `sceneSources` lazy sont refusés sans être appelés ; leur export et
leur résolution à la demande restent reportés.

Les tests de production du paquet et de sélection des fonctions sont dans
[`tools/scenario-export/tests/cli.spec.mjs`](../tools/scenario-export/tests/cli.spec.mjs).
Ils vérifient le manifeste V2, l’absence des scènes source dans le scénario,
les paquets CodPlay intacts et le tree-shaking des deux groupes. Les tests de
[`loader-compat.spec.mjs`](../tools/scenario-export/tests/loader-compat.spec.mjs)
gardent aussi le chargement V1 et vérifient la séparation des métadonnées de
reset en V2. Les tests résolvent les builders par leurs sous-chemins de
package ; le test de distribution autonome vérifie le loader, l’unicité des
artefacts runtime et les imports relatifs vers CodPlay.
Les tests de préparation CodPlay sont dans
[`scene-package-loader.spec.ts`](../../codplay/tests/facade/scene-package-loader.spec.ts).
Le parcours Safari du 2026-10-20 a chargé un paquet déplacé sans ses sources,
vérifié l’absence d’occurrence avant `initialize()`, puis le rendu du layout
et d’une scène enfant après son initialisation.

La démo navigateur du cours Demo 5 confirme le dossier autonome : l’unique
player `codplay.js`, `sighty.js` et l’engine partagé dans `runtime/`, ainsi que
les quinze paquets CodPlay directs. Après `loadSightyPackage()`, le cours
affiche « aucune occurrence créée » ; `runtime.initialize()` monte ensuite sa
première page. Le parcours Safari vérifie aussi le repère bas, la transition
vers le quiz et une réponse correcte. Voir la
[spécification de la démo exportée](../../demos/specs/sighty-export-demo-spec.md)
pour l'acceptance visuelle et la vérification réseau.

## 3. API auteur publique

Cette section concerne uniquement ce que l’auteur écrit ou qu’un outil
d’authoring produit. Elle ne décrit ni l’index, ni la composition active, ni
les occurrences CodPlay.

### 3.1. Forme déclarative

Le champ direct `scenario.views` est un graphe récursif de listes et de maps :

```ts
type ViewGraph<SceneKey, SlotName> =
  | readonly ViewListEntry<SceneKey, SlotName>[]
  | {
      start: string
      views: Record<string, GraphView<SceneKey, SlotName>>
      actions?: Record<string, ViewAction>
      showMode?: 'reset' | 'maintain' | 'rewind'
    }

type ViewListEntry<SceneKey, SlotName> =
  GraphView<SceneKey, SlotName> & { id: string }

type GraphView<SceneKey, SlotName> = {
  view: {
    scene?: SceneKey
    views?: ViewGraph<SceneKey, SlotName>
    slots?: Partial<Record<SlotName, ViewGraph<SceneKey, SlotName>>>
  }
  replace?: CodPlayInstanceMountReplace
  actions?: Record<string, ViewAction>
  coupling?: CouplingDescriptor<SlotName>
  accessBy?: SightyCondition
  exitBy?: SightyCondition
  onDenied?: RouteTarget
  entry?: CodPlayEventime | readonly CodPlayEventime[]
  data?: Record<string, unknown>
  showMode?: 'reset' | 'maintain' | 'rewind'
}

type CouplingDescriptor<SlotName> = {
  couplingId: string
  controllerSlot?: SlotName
  controlledSlot: SlotName
  commands: Record<string, TelcoCommand | readonly TelcoCommand[]>
}

type TelcoCommand =
  | 'play'
  | 'pause'
  | 'togglePlay'
  | 'setRate'
  | 'seek'
  | 'rewind'
  | 'reset'

type ViewAction = {
  action?: `action:${string}:${string}` | SightyActionHandler
  go?:
    | { path: string }
    | { label: string }
    | { direction: 'next' | 'previous' | 'up' | 'down' }
  reset?: readonly string[]
}
```

`reset` demande des effets de reprise sur l’action qui la porte. Son absence
ne demande aucun reset. La liste doit contenir au moins une clé texte non vide ;
`all` doit apparaître seul. `context` est la clé Sighty intégrée. Les autres
clés sont transmises aux callbacks `onReset` des scènes et restent définies par
elles, par exemple `quiz` ou `solutions`.

Une `ViewList` utilise l’ordre déclaré pour `next` et `previous`, mais chaque
entrée possède un `id` stable. Une `ViewMap` utilise ses clés et son `start`.
Les graphes de `views` et de `slots` peuvent être imbriqués sans devenir une
liste plate de placements.

Un slot déclaré peut ne contenir aucune vue visible : liste vide, ou vues
toutes retirées ou masquées. Il reste déclaré dans le layout et n'a alors
aucune sélection : rien n'y est monté, `getMountedSceneKey` renvoie `undefined`
et `onSlotChange` reçoit `undefined`. Une `ViewMap` garde sa vue `start`, que
`remove-view` refuse de retirer. Une vue ajoutée ou affichée dans un slot vide
le remplit à la publication de cette demande, par la vue de départ du slot.

`replace` est porté par la vue entrante. Sur une entrée de liste, l'auteur le
déclare à côté de `id` et `view` pour choisir l'effet de son passage :

```ts
{
  id: 'page-b',
  replace: { transition: 'mask-reveal', shape: 'star', duration: 850 },
  view: { scene: 'scene-b' },
}
```

Une liste de vues utilise des `id` stables sur toutes ses entrées, y compris
celles de ses slots. Aucun format de placement antérieur n’est normalisé.

### 3.2. Scènes, slots et identifiants auteur

`SceneKey` désigne une scène fournie dans le scénario.
`SlotName` désigne le nom d’un slot déclaré dans la scène layout. `ViewId`
désigne la clé d’une vue de map ou l’identifiant stable d’une entrée de liste.

Une ressource de scène accepte un `SceneDoc` seul ou un descripteur
`{ sceneDoc, styleSheet?, onReset? }`. La feuille CSS texte est associée à la
scène sans devenir un champ de `SceneDoc`. `onReset(keys)` peut traduire les clés
de reprise en un `CodPlayEventime`, ou retourner `undefined` si la scène ne
prend pas en charge cette demande. Une source différée peut retourner l’une ou
l’autre forme ; son callback n’est disponible qu’une fois la source résolue.

Le catalogue de scènes n’est pas figé à la création : l’application hôte ajoute,
remplace et retire une scène pendant la lecture par `runtime.mutate` (§ 7.5),
sans recharger les autres scènes.

Le scénario décrit ces références. Il ne décrit pas l’instance physique qui
sera créée pour les exécuter. Les formes `ViewAddress`, `SlotAddress`,
`OccurrenceId`, `BindingId`, `Generation` et `Revision` ne sont pas des champs
que l’auteur doit écrire.

### 3.3. Scénario et fonctions d’auteur

Le scénario auteur n’est pas limité par principe à JSON. Comme dans
CodPlay, l’API auteur peut exposer des fonctions ou d’autres mécanismes
exécutables dans la forme écrite par l’auteur.

La forme compilée/exportable est une représentation différente. À cette
frontière, les fonctions peuvent être extraites, référencées ou remplacées
par une représentation portable selon le contrat de compilation. Cette
contrainte appartient à l’export, pas à une interdiction artificielle imposée
au scénario auteur.

Les propriétés `scenario.actions` et `scenario.guards` nomment les fonctions
que les vues peuvent référencer. Une clé d’action enregistrée suit la forme
lisible `action:<domaine>:<verbe>` et une clé de guard suit la forme
`guard:<domaine>:<prédicat>` ; le préfixe et le rôle final rendent la différence
immédiate pour le lecteur et séparent explicitement ces registres des `SceneKey`
et des identifiants de vues.
Les clés des tables d’événements `actions` restent les noms d’événements et ne
prennent pas ces préfixes. Une vue peut aussi contenir directement une
fonction d’action ou de guard inline : elle est exécutée sans entrée de
registre et n’a donc pas de clé à nommer. Le runtime résout les références
dans les propriétés du scénario ; il ne reprend pas le modèle des scènes
compilées CodPlay. La représentation compilée/exportable de ces fonctions
reste une question de frontière d’export, pas une seconde exécution.

### 3.5. Politique d’affichage d’une scène

`showMode` est la propriété auteur qui règle le traitement d’une occurrence
lorsqu’une vue est admise. Elle accepte exclusivement `reset`, `maintain` ou
`rewind`. La valeur peut être placée sur le scénario, un graphe (notamment le
graphe d’un slot), une vue parente ou la vue active ; elle est héritée selon la
même priorité de portée que les conditions : vue active, graphe contenant,
puis vues parentes. Une valeur locale remplace la valeur héritée.

En l’absence d’une déclaration auteur, la valeur par défaut est `rewind`.
L’absence d’une déclaration n’empêche donc pas une scène nouvellement admise
de démarrer, tandis qu’une déclaration `maintain` ou `reset` modifie
explicitement le comportement d’une réadmission.

- `reset` demande le reset logique CodPlay de l’occurrence conservée pour cette
  liaison ; il ne détruit ni ne recrée l’instance. La remise à zéro de l’état
  logique et des entrées runtime de la session suit le contrat CodPlay ; les
  eventimes auteur compilés restent ceux de la scène. Demo 4 ne conserve donc
  pas les entrées utilisateur d’une réadmission.
- `maintain` conserve l’occurrence, sa position, son état de lecture, son
  débit et son état logique. Une réadmission reprend uniquement si elle était
  en lecture au moment de sa sortie.
- `rewind` conserve l’occurrence et son état logique, appelle
  `telco.rewind`, puis démarre la scène admise.

La politique ne s’exécute que pour une sélection entrante d’une transition de
vue. Elle ne s’exécute pas sur un `play`, `pause`, `seek`, changement de
progression ou changement d’état de lecture. `runtime.initialize()` conserve
son contrat de ne pas démarrer implicitement toutes les telcos ; les entrées
issues d’une navigation admise passent, elles, par le coordinateur de
transition unique qui livre les données puis termine la lecture selon
`showMode`.

### 3.4. Conditions de parcours

La verticale exécutable retient deux usages distincts :

1. `accessBy` admet une entrée lorsqu’il renvoie vrai. La déclaration la plus
   spécifique parmi la vue, les graphes contenants et les vues parentes est
   utilisée. En cas de refus, `onDenied` est résolu comme une route déclarée ;
   à défaut, la route `next` est essayée. Une absence de cible ou une boucle de
   redirection produit un diagnostic et aucune composition partielle.
2. `exitBy` autorise la sortie d’une vue active lorsqu’il renvoie vrai. La
   condition la plus spécifique applicable est évaluée avant la
   réconciliation physique ;
   un refus bloque la transition.

Les portées auteur sont conservées par identité, même lorsqu’une vue et son
graphe `views` partagent le même chemin. Une `exitBy` héritée est évaluée pour
chaque sélection descendante qui sort ; garder sa vue parente active ne
supprime pas ce contrôle.

Une condition reçoit l’événement de la demande, la `SceneKey`, les `data`
résolues, le contexte courant et l’état lisible de l’occurrence. Elle ne
modifie aucune de ces valeurs et ne fabrique pas de destination.

Les champs `accessBy`, `exitBy` et `onDenied` sont donc le vocabulaire exécuté
par cette verticale, tout en restant soumis à la validation de la forme
exportable. La fin d’une scène n’est pas, par elle-même, la fin d’une vue.
`scene:end` est un signal fonctionnel adressé à Sighty : la scène indique
qu’elle a terminé et laisse Sighty décider de la suite ; ce signal ne détache
ni ne libère l’occurrence. `sequence:end` conserve le comportement CodPlay
existant : il termine la séquence du player, arrête sa lecture, annule ses
captures actives, appelle le hook de fin et publie l’état de transport. Il ne
détruit ni l’instance, ni le montage, ni ses ressources. Un changement de vue
peut ensuite modifier la composition logique ; il ne provoque pas par lui-même
le détachement physique d’un montage qui reste possédé par la présentation.
Les deux signaux peuvent être associés à une action `go`
déclarée dans la vue, ou être observés par l’application hôte qui réinjecte une
intention avec `runtime.dispatch`. Dans les deux cas, l’admission Sighty reste
l’unique chemin de navigation ; l’émission d’un signal n’entraîne aucune
navigation implicite.

## 4. API d’intégration publique

L’application hôte porte la logique métier que Sighty projette. Elle fournit
les scènes et les options d’exécution, envoie des événements vers Sighty et
peut souscrire aux événements que Sighty rend accessibles à l’extérieur.

### 4.1. Surface `scenario`

La surface `scenario` expose :

- `views`, `scenes`, `data`, `actions` et `guards` directement ;
- `sceneKeys`, `getScene(sceneKey)` et `getData(dataKey)` ;
- `getView(sceneKey)` ;
- `getSlotNames(sceneKey)` ;
- `validate()`.

Elle réalise la normalisation et la validation auteur, mais aucun travail de
rendu ou d’exécution. La validation vérifie les références du scénario : la
scène que désigne chaque vue, les routes, et l’existence de l’implémentation
(`actions`, `guards`) de chaque action ou garde qu’une vue nomme. Ses lectures suivent la version courante du scénario, y
compris après l’ajout, le remplacement ou le retrait d’une scène (§ 7.5). Elle
indexe une fois les chemins et les labels du graphe de vues : le contrôle d’une
route ne parcourt pas le graphe, de sorte que valider une mutation coûte un
parcours du scénario, non un parcours par route.

### 4.2. Entrée vers Sighty

`runtime.dispatch` est le point d’admission des événements et intentions
fournis par l’application hôte :

```ts
await sighty.runtime.dispatch({
  name: 'navigation:next',
  data: { origin: 'remote' },
})
```

La `sourceSceneKey`, lorsqu’elle est utilisée, est une identité auteur stable.
L’application ne fournit pas de génération, d’adresse interne, d’identifiant
d’occurrence ou de handle. Les demandes sont sérialisées par un coordinateur
unique et ne deviennent pas un historique permanent.

Lorsqu’une entrée externe fournit `sourceSceneKey`, cette scène doit posséder
une liaison active unique. Une source inactive ou ambiguë est ignorée avant la
résolution de l’action ; le nom de scène ne permet pas de contourner
l’invalidation d’une liaison sortie.

### 4.3. Sortie vers l’application hôte

La surface de sortie est le pendant de `dispatch` :

```ts
const unsubscribe = sighty.runtime.events.onEvent((event) => {
  host.receive(event.name, event.data, event.sourceSceneKey)
})
```

L’événement actuellement exposé est :

```ts
type SightyPublicEvent<SceneKey extends string = string> = {
  name: string
  sourceSceneKey?: SceneKey
  timeMs?: number
  data?: Readonly<Record<string, unknown>>
}
```

Cette enveloppe ne contient ni player, ni montage, ni handle, ni adresse,
génération ou révision interne. Elle peut transporter les événements publics
de télécommande, les intentions de navigation et les informations produites
par une interaction de scène, y compris un formulaire, lorsque la scène les
déclare comme événements publics CodPlay.

Pour un événement public CodPlay issu d’une scène, `timeMs` est le temps
logique de cette scène au moment de l’événement. Sighty le transmet sans le
recalculer à l’abonné hôte et à l’action qui reçoit le même événement après
admission. Il est facultatif pour les événements fournis directement à
`runtime.dispatch`.

Sighty écoute les événements publics des instances CodPlay. Pour une scène
active, il les adapte, les rend disponibles à l’hôte et les place dans le
même coordinateur d’admission que `dispatch`. Un événement d’une scène sortie
est abandonné avant publication et avant tout effet de navigation.

Les plugins hébergés dans une scène publient leurs messages sur le même canal.
Sighty leur ajoute la `sourceSceneKey` de la scène porteuse et ne fournit pas de
`timeMs` : leur contenu ne suit pas une timeline CodPlay. Les noms sortants
doivent correspondre à `interface.emits` de la définition du plugin ; un nom
absent de cette interface est écarté avec un avertissement. La fermeture de la
liaison d’une vue désabonne ses messages sans détruire une occurrence que la
présentation physique conserve.

L’écoute interne est attachée à la liaison active de la sélection, et non à la
durée de vie générale de l’instance CodPlay. Elle est ouverte après le commit
d’une entrée et fermée avant le détachement d’une sortie. Une même `SceneKey`
peut ainsi être conservée ou réadmise sans laisser une ancienne liaison
recevoir les événements de la composition courante.

Cette écoute interne ne constitue pas une API de pilotage supplémentaire. Elle
est activée par la déclaration de couplage et l’admission de la composition ;
la scène telco reste la source de ses événements publics. Les événements
optionnels `on` et `off` peuvent être déclarés par cette scène lorsqu’un
scénario veut activer volontairement une fonctionnalité. Sighty les laisse
emprunter le même circuit d’événements ; il ne les fabrique pas et n’ajoute pas
de cycle automatique d’activation ou de désactivation.

La surface de sortie ne possède pas de `emit` parallèle : l’entrée vers Sighty
reste `dispatch`. L’abonnement retourne une fonction de désabonnement ; les
erreurs d’un observateur ne doivent ni interrompre les autres observateurs ni
le routage du scénario. La destruction supprime les abonnements et les
livraisons ultérieures.

`runtime.getInstance(sceneKey)` reste un sélecteur d’intégration permettant
d’atteindre l’instance dont l’interface `CodPlayTelco` est canonique lorsque la
scène est unique dans la composition active. Ce sélecteur n’est pas une
seconde API de commande : la telco CodPlay est le seul port d’exécution et
d’observation, que Sighty ne recopie pas. Les démos ne doivent pas introduire
une voie de commande concurrente.

`runtime.getInstanceAt(slotAddress)` accepte le chemin auteur dérivé d’un slot
et permet de viser son occurrence active lorsque la même `SceneKey` apparaît
plusieurs fois ; l’instance
retournée expose la surface `instance.telco` complète de CodPlay, c’est-à-dire
l’interface `CodPlayTelco` et le port telco unique
(`commandInFlight`, `rate`, `getState`, `getProgress`, `play`, `pause`,
`togglePlay`, `setRate`, `seek`, `rewind`, `reset`, `onChange` et `onProgress`). Le
chemin est dérivé de la déclaration ; il ne
permet pas de fournir une génération, une liaison ou un handle interne. Ces
surfaces ne font
pas partie de l’API auteur et ne doivent pas être utilisées pour contourner la
publication Sighty des événements destinés à l’application hôte.

### 4.4. État courant du scénario

`runtime.scenarioState` expose une lecture générique de l’exécution sans
ajouter d’état de lecture à la surface auteur `scenario`. `current` retourne
toutes les sélections logiques actives avec `slotName`, une référence auteur
`view` de type `SightyViewReference` et `sceneKey`. `active` retourne la
sélection unique suivie par le pointeur interne `next`/`previous` ; elle permet
à l’application de lire la vue de parcours courant sans rechercher elle-même
un slot dans `current`. `context` retourne le contexte durable courant. Le
helper n’expose ni adresses de slot ni sélections internes. Ces valeurs sont
en lecture seule et ne permettent pas de modifier la composition.

`active` suit la sélection initiale, les navigations admises, la destination
réelle d’un repli `onDenied`, le reset et les mutations qui préservent ou
remplacent la composition. Il vaut `undefined` tant qu’aucune sélection ne
peut être suivie. `current` reste l’ensemble des slots actifs, y compris les
slots persistants du layout.

Le runtime crée une instance de la classe `SightyScenarioState` pour chaque
exécution ; les types publics `SightyScenarioSelection` et
`SightyScenarioStateApi` décrivent sa surface d’accès.

Le même helper est fourni aux handlers d’action dans leur paramètre
`scenarioState`. Une action peut ainsi mettre à jour le contexte (par exemple
`context.signet`), puis interroger les gardes qui lisent cette nouvelle valeur
avant d’envoyer les événements de présentation aux scènes actives.

`canAccess(reference, event)` résout une vue par `path` ou `label`, puis
réutilise la résolution de portée et l’évaluateur des conditions de
navigation. Une référence non résolue retourne `false` ; une vue sans
`accessBy` retourne `true`. Une sélection déjà active reste admise sans
réévaluer `accessBy`, comme lors d’une navigation qui la conserve. La méthode
retourne la décision d’accès de la garde ; elle n’applique pas le repli
`onDenied` et ne navigue pas.

`canExit(reference, event)` répond pour une sélection actuellement active ;
une référence absente ou inactive retourne `false`, et une vue sans `exitBy`
retourne `true`. Pour une vue gardée, la méthode transmet l’événement donné à
la même condition que la navigation. L’appelant fournit l’événement de sortie
qu’il souhaite présenter. La méthode ne résout pas de destination et ne
modifie pas la composition.

Les résultats sont asynchrones parce que les fonctions auteur de condition
peuvent renvoyer une promesse. Le helper partage avec `dispatch` les données
résolues, le contexte courant, l’état lisible CodPlay et l’évaluateur runtime ;
il ne crée donc pas un second circuit de guards. Les tests de contrat et le
parcours Demo 5 qui valident cette surface sont consignés dans
[`runtime-features.spec.ts`](../tests/runtime-features.spec.ts) et la
[spécification de la démo](../../demos/specs/sighty-scroll-course-demo-spec.md).

### 4.5. Montage et pilotage

La vue de départ du graphe racine porte la scène hôte dans `view.scene` et ses
slots. Sighty la déduit du scénario ; `runtime` ne reçoit ni propriété
`layout`, ni `storyId` séparé.

`runtime.initialize()` valide le scénario et compile les documents de scène,
puis demande à CodPlay de créer et d’initialiser les occurrences nécessaires via
`owner.instances.create` avant de monter la composition initiale. Il ne
réimplémente pas l’initialisation du player. Le preload est un service séparé :
il prépare et enregistre les ressources avant la création lorsqu’il est requis,
mais ne constitue pas une primitive d’initialisation CodPlay. Le runtime ne
démarre pas implicitement toutes les telcos. `runtime.play(sceneKey)` démarre
l’occurrence active ciblée, puis les sélections actuellement actives sous la
vue de cette scène, dans l’ordre parent-enfant. Pour la scène de la vue de
départ, ce chemin démarre toute la composition active ; il ne joue pas les
scènes auteur qui ne sont pas sélectionnées. `runtime.playAll(sceneKeys)` démarre les occurrences
nommées, une fois chacune et dans l’ordre fourni, sans parcourir leurs vues
descendantes. Les transitions de navigation démarrent leurs sélections
entrantes par le coordinateur commun et leur `showMode`. `runtime.updateContext`
met à jour le contexte utilisé par les gardes et les handlers d’action. Les
scènes reçoivent des événements déclarés dans `entry` ou envoyés explicitement
par une action Sighty. `runtime.reset()`
demande le reset logique CodPlay sur les occurrences existantes, restaure le
contexte initial et réconcilie la composition ; il ne recrée pas les
occurrences et ne déclenche pas le preload. `runtime.mutate` publie une
nouvelle version validée du scénario, graphe de vues et catalogue de scènes,
selon la politique `preserve`, `rewind`, `reset` ou `reload`.

L’identifiant CodPlay d’une occurrence est interne à Sighty. `instanceIds`
fournit l’identifiant de base des scènes déclarées à la création ; une scène
ajoutée en reçoit un dérivé de l’identité du scénario et de sa clé. L’application
n’en suppose pas la stabilité : elle lit les occurrences par
`runtime.getInstance` ou `runtime.getInstanceAt`, y compris après un
remplacement.

Avant `owner.instances.create`, le runtime prépare les bibliothèques CodPlay
déclarées par une scène directe au moyen de
`owner.engine.prepareScene(build.compiledScene)`. Il n’appelle cette méthode
que si `compiledScene.requirements.libraries` contient une entrée. La
préparation est attendue avant la création de l’occurrence ; la déduplication
des bibliothèques déjà chargées reste la responsabilité de CodPlay. Le preload
des ressources reste séparé. Les scènes issues d’un paquet sont déjà
préparées par `owner.prepare()` dans le loader Sighty : le runtime ne répète pas
cette préparation. Le test
[`runtime-features.spec.ts`](../tests/runtime-features.spec.ts) vérifie
l’ordre pour les scènes directes et différées, l’absence de chargement quand
aucune bibliothèque n’est requise, et la réutilisation d’une bibliothèque
entre deux scènes. La vérification Rive sur le player Elcé est suivie dans le
[plan de tête parlante](../../elce/plan/2026-11-04-talking-head-plan.md) et
utilise son
[fixture MCP](../../elce/src/mods/learning/integration/browser/rive-talking-avatar-poc-mcp.ts).

`runtime.styles` reçoit les feuilles CSS fournies par l’application hôte. Sighty
les enregistre par `owner.preload.css.set()` avant le montage. Une feuille
`styleSheet` fournie avec une scène suit ce même canal CSS, dans le slot stable
`sighty-scene:<SceneKey>`, avec `runtime.root` comme conteneur `@scope`. Les
scènes directes sont préparées avant le montage initial ; une scène différée
installe sa feuille avant la création de son occurrence. Quand une scène est
retirée du graphe, Sighty efface son slot CSS. La destruction de CodPlay retire
les feuilles restantes. Le test
[`runtime-features.spec.ts`](../tests/runtime-features.spec.ts) couvre les
sources directes et différées, le scope, le nettoyage à la destruction et le
retrait après mutation.

Le `reset` de `instance.telco` reconstruit l'état logique à zéro dans la même
instance CodPlay et efface les faits runtime de sa session. Les eventimes auteur
compilés ne sont pas effacés. Il ne produit pas `sequence:end`, n'exécute pas
son hook auteur et ne détruit ni ne remonte l'occurrence. Après un
`sequence:end`, le play CodPlay réutilise cette reconstruction avant de relancer
la lecture ; les actions auteur et le hook de `sequence:end` restent propres au
traitement de cet événement terminal.

Le mode de lecture par défaut est `rewind`. Le scénario et les portées auteur
peuvent le remplacer selon la règle de `showMode` décrite en §3.5.

Sighty transmet `runtime.codplay` à CodPlay sans modifier sa configuration
d’inactivité. L’option `runtime.codplay.engine.idle` est donc héritée selon le
contrat CodPlay lorsque l’application hôte la fournit ; l’absence de cette
option ne devient pas une valeur `false` injectée par Sighty et ne constitue
jamais un effet implicite de la telco.

Pour la composition et le parcours, la définition du scénario est la
surface publique auteur. Les changements de sélection passent par les routes,
actions et mutations déclarées, résolues par `dispatch` ou `mutate`. Le
montage et le détachement physiques sont des opérations internes du
réconciliateur ; aucune primitive `mountSlot` ou `detachSlot` n’appartient à
l’API d’intégration Sighty. La sélection courante d’un slot reste observable
par `getMountedSceneKey` et `onSlotChange` ; ces observations ne permettent pas
de modifier directement la composition.

### 4.6. Plugins hébergés dans une scène

Une application peut déclarer des plugins dans `runtime.plugins` sous la forme
`{ register, override }`, avec les mêmes groupes de capacités que l’engine
CodPlay. Une définition décrit son `type`, les noms ou préfixes des messages
qu’elle reçoit et émet, `createPort(host, initial, persoId)` et, si nécessaire,
`validateInitial`. Sighty dérive un composant externe de cette définition et le
compose dans les capacités de l’engine ; une définition explicitement inscrite
dans `override` ou déjà enregistrée dans l’engine est remplacée par ce composant
runtime.

Le port est créé après que CodPlay a matérialisé la racine HTML du composant.
Le fournisseur possède le contenu intérieur de cette racine et nettoie ses
ressources dans `destroy()`. Sighty fournit `createPluginScene({ sceneId,
type, initial })`, qui renvoie un `SceneDoc` direct composé d’une story et d’un
perso, avec une identité de perso stable dérivée de `sceneId` et `move:
'@root'`. Les données initiales doivent être sérialisables. Une scène est
reconnue comme scène plugin à partir du type compilé du perso ; elle doit
contenir exactement cette story et ce perso. Un même ID de perso plugin ne peut
désigner deux clés de scène.

L’application envoie les messages entrants depuis une action Sighty avec
`context.send(sceneKey, eventime, target)`. Pour une scène plugin, Sighty
transmet au port uniquement `name` et `data`, valide ces champs et le nom contre
`interface.receives`, puis ignore `target` ; aucun événement n’est injecté
automatiquement dans le port. Le message est livré au port vivant le plus récent
pour l’ID du perso. Les messages arrivés avant l’inscription du port sont remis
dans leur ordre d’arrivée. Pendant un remplacement, l’ancien et le nouveau port
peuvent coexister ; retirer une occurrence n’enlève que son propre port.

Les messages sortants autorisés par `interface.emits` sont adaptés en
`SightyPublicEvent`, portent la clé de la scène hôte et empruntent le même
coordinateur d’admission que les événements CodPlay. Ils n’ont pas de `timeMs`.
Un message non déclaré est écarté avec un avertissement ; une émission issue
d’une liaison fermée est ignorée. La liaison suit la sélection logique, tandis
que le port suit le cycle matériel de son composant : une sélection sortie peut
donc perdre son abonnement sans détruire une occurrence que la présentation
conserve. Le port est détruit avec son composant.

`runtime.pluginMessages` permet de régler les commandes de contrôle `on`, `off`
et `pause`, ainsi que le message de données, nommé `sighty:data` par défaut.
Ces noms sont acceptés comme messages entrants en plus de
`interface.receives`; Sighty ne les fabrique pas et ne leur associe pas de cycle
automatique.

Pour un paquet autonome, l’engine du site déclare les composants de compilation
avec `createPluginComponents(plugins)` dans `engineCapabilities` et transmet les
mêmes définitions dans `runtimeOptions.plugins`. Le loader généré fusionne ces
options à la création du runtime. La scène compilée reste un paquet de données
CodPlay indépendant et ne contient pas la définition du fournisseur. Les tests
[`plugin-scene.spec.ts`](../tests/plugin-scene.spec.ts) et
[`plugin-circuit.spec.ts`](../tests/plugin-circuit.spec.ts) couvrent les
contrats auteur, le cycle et les échanges ;
[`plugin-integration.spec.ts`](../tests/plugin-integration.spec.ts) vérifie
l’indépendance de deux fournisseurs au travers d’un jeu et d’un plugin URL ;
[`plugin-package.spec.mjs`](../tools/scenario-export/tests/plugin-package.spec.mjs)
vérifie l’export autonome, le chargement avant initialisation et la réception
d’un message après initialisation.

## 5. Types internes

Les types suivants sont dérivés par Sighty et ne sont pas exportés comme
contrats à construire par l’auteur ou l’application :

- l’index immuable des graphes, des entrées et des slots ;
- `ActiveSelection` et `ActiveComposition` ;
- les chemins complets des vues et des slots ;
- les générations et l’état des liaisons actives ;
- les plans `retained`, `entered` et `exited` d’une transition ;
- les handles de montage, les instances CodPlay et l’état d’exécution local.

L’index est construit une seule fois pour une version de scénario. La
composition active est une map interne par adresse de slot ; deux slots de
même nom appartenant à des branches distinctes restent indépendants. Le
registre de présentation physique est séparé de cette map : il peut contenir
une relation conservée pour une sélection sortie, sans la rendre active ni lui
rouvrir une liaison.

## 6. Navigation exécutable

### 6.1. Résolution des actions

Pour chaque événement admis, Sighty examine les sélections de la composition
active et les portées suivantes, de la plus spécifique à la plus générale :

1. la vue sélectionnée ;
2. le graphe qui la contient ;
3. les vues parentes et leurs graphes.

Une action locale est essayée avant une action héritée. La source de scène
départage les actions de même niveau. Une route `path` désigne une adresse
déclarée, une route `label` une clé non ambiguë et une route directionnelle le
voisin du graphe approprié.

`next` et `previous` suivent l’ordre d’une liste. À une borne, Sighty poursuit
la recherche de la même intention dans les portées parentes ; il ne fabrique
pas une sortie implicite. Ces directions partent de la vue `scenarioState.active`
suivie par Sighty et ne nécessitent pas de `sourceSceneKey`. Si une liste est
imbriquée dans un graphe enfant et atteint sa borne, la recherche remonte au
graphe parent par défaut et peut sélectionner la vue sœur suivante ou
précédente. `up` et `down` restent des routes explicites vers un niveau parent
ou vers le départ d’un graphe enfant lorsque cette cible est adressable dans la
composition.

Une action peut porter une route, une référence `action:<domaine>:<verbe>`, une fonction
inline, ou les deux. Une référence est exécutée depuis `scenario.actions` après
la transition déclarée. Si elle porte aussi `reset`, la route est d’abord
résolue, admise et appliquée ; Sighty traite ensuite `reset`, puis exécute le
handler. Si la route est refusée, les effets de reprise et le handler ne sont
pas exécutés. Sans route, `reset` s’applique à la composition courante. Le
handler reçoit l’événement d’intégration et `send`, qui utilise la surface
publique d’événements de l’occurrence visée. Le handler ne crée pas de
destination absente du scénario et ne touche pas au DOM.

### 6.2. Composition et cycle de transition

Une route résolue produit d’abord une composition cible. Sighty calcule alors
les sélections conservées, entrantes et sortantes. Les événements des
sélections sortantes sont invalidés avant toute modification physique. Les
occurrences sortantes sont mises en pause lorsqu’elles sont encore en lecture.
Pour un changement de sélection dans le même slot physique, Sighty demande à
`owner.instances.mount` le remplacement CodPlay lorsque la relation qui occupe
le host appartient encore à une sélection active de la composition précédente
et sort dans cette même transition. CodPlay conserve alors la présentation
sortante pendant le montage de l’entrante. Sans cette transition, l’ancien
montage est détaché avant le nouveau. Une relation conservée après une sortie
logique antérieure ne constitue pas une sortie active de la transition
courante : si un nouveau child doit reprendre son host, Sighty détache cette
relation puis monte l’entrante sans lui appliquer `replace`. Une sortie qui n’a
pas d’entrante dans le même host reste enregistrée dans la présentation
physique ; elle est retirée de la composition logique et sa liaison est fermée,
mais ses racines restent disponibles pour le layout. Le détachement effectif
intervient donc lors d’un conflit de host, d’un remplacement, d’une
reconstruction physique ou de la destruction du runtime.

Pour la présentation d'un enfant dans son slot, `SightyGraphView.replace` de la
sélection entrante a priorité sur le profil `replace` du slot déclaré dans le
manifeste de la scène hôte. Si la vue entrante n'en déclare pas, ce profil hôte
sert de valeur de repli. Sighty ne transmet ce réglage à `owner.instances.mount`
que lorsque la relation sortante active du même host sort dans la transition
courante ; sans cette relation, le montage entrant se fait sans remplacement
visuel. La sélection du profil ne modifie ni la route, ni l'admission, ni le
`showMode`. La page garde donc son profil d'entrée quand l'auteur la réadmet,
y compris en revenant dans la liste.

Le choix entrant et le repli vers le profil hôte sont couverts par
[`replace-presentation.spec.ts`](../tests/replace-presentation.spec.ts). La
suite de démonstration exerce les profils via les boutons CodPlay et la
navigation Sighty dans
[`replace-slot`](../../demos/src/sighty/replace-slot/scenario.ts).

Cette conservation physique n’expose aucun état `active`/`inactive` et ne
change pas les méthodes d’observation publiques : `getMountedSceneKey`,
`getInstanceAt` et le couplage ne voient que la composition logique publiée.
Lorsqu’une même occurrence revient, Sighty réutilise la relation physique
conservée puis applique le `showMode` de la nouvelle admission ; il ne crée
pas d’instance pour effectuer un reset.

Une sélection conservée garde son occurrence et sa position. Deux sélections
actives qui portent la même `SceneKey` ne partagent ni instance, ni telco, ni
état de lecture, ni liaison d’événements. Une sélection entrante provenant
d’une scène absente de la composition est préparée puis traitée par le
`showMode` effectif de sa portée ; en l’absence de déclaration, le défaut
`rewind` est appliqué. En cas d’échec de montage, Sighty restaure la
composition précédente et ne publie pas la composition partielle.

Lorsque le `showMode` effectif vaut `reset` pour une occurrence conservée, le
reset CodPlay est demandé après le montage et l’ouverture de la liaison, mais
avant la livraison des `data` d’entrée. Les données de la nouvelle admission
ne sont donc pas effacées par le reset de la session précédente. Une occurrence
nouvelle n’est pas resetée : elle suit directement la livraison d’entrée puis
le démarrage prévu.

Lorsqu’une mutation échoue après avoir modifié l’exécution, le même principe
s’étend à la transaction : Sighty restaure le scénario et l’index précédents,
les occurrences et montages physiques, les liaisons, les ressources détenues
et l’état de lecture capturé. Les occurrences inchangées sont réutilisées ;
une restauration destructive recrée uniquement celles qui existaient avant la
mutation. Les ressources introduites par la tentative sont libérées selon le
contrat de preload CodPlay.

Les demandes concurrentes empruntent une seule chaîne de navigation. Une
intention qui peut modifier la composition obtient un verrou d’admission
interne avant d’entrer dans cette chaîne ; tant que la machine (§ 6.4) est dans
la phase `changing`, une nouvelle intention de transition est rejetée avec la
valeur `false` et n’est pas mise en attente. Cela empêche un contrôle rapide
de programmer une seconde transition contre une composition déjà en cours de
réconciliation. Les commandes discrètes qui ne changent pas de vue peuvent
continuer à attendre dans la même file et sont réévaluées à leur exécution.
Une demande provenant d’une liaison devenue obsolète est abandonnée avant son
effet.

### 6.3. Événements de scène

CodPlay notifie ses événements déclarés `public` selon son propre contrat
d’observation. Sighty n’ouvre pas un second journal et ne transforme pas une
progression continue en événements normaux. Il vérifie l’appartenance de la
scène à la composition active, publie l’enveloppe Sighty, puis envoie la même
demande au coordinateur de navigation.

`SightyActionContext.send` utilise cette même passerelle pour cibler une
occurrence active. La passerelle émet l’événement déclaré par le port
`instance.events` sans lire ni modifier l’état de lecture CodPlay. Elle
n’appelle pas `telco.seek()` ou `telco.play()` pour provoquer une présentation ;
CodPlay applique les actions auteur de l’événement par son circuit normal de
lecture et de présentation. Sighty ne force pas une projection synchrone par
seek ; cette commande reste réservée à une intention explicite d’auteur ou
d’utilisateur. Le test `runtime.spec.ts` vérifie l’événement transmis sans
seek, et `runtime-features.spec.ts` vérifie l’effet de l’événement `entry` après
sa présentation par la lecture normale de la scène.

Pour `reset`, Sighty restaure une copie du contexte initial lorsque la liste
contient `context` ou `all`. Il ne développe pas les autres clés et n’appelle
pas `telco.reset()` pour l’état métier des scènes. Pour chaque `SceneKey` qui
possède déjà une occurrence conservée, Sighty appelle son `onReset` une fois
avec la liste écrite par l’auteur. Si le callback retourne un événement, la
passerelle l’envoie à chaque occurrence conservée de cette clé, active ou
inactive, en ciblant chaque story déclarée. L’envoi réutilise la conservation
de position et d’état de lecture de la passerelle. Il ne crée pas d’occurrence
et ne résout pas une source différée uniquement pour effectuer un reset.
`all` restaure donc le contexte et est transmis tel quel aux scènes ; chaque
scène choisit les effets qu’elle associe à cette clé. Par exemple, elle peut
remettre à zéro un quiz sans exposer les solutions.

`scene:end` et `sequence:end` peuvent être utilisés comme clés d’actions dans
la déclaration auteur. Une action attachée à la sélection concernée peut donc
porter `go`, auquel cas la résolution et la transition suivent exactement le
même chemin qu’une intention hôte. Une écoute d’intégration peut également
observer l’événement public et appeler `runtime.dispatch`; elle ne peut pas
sélectionner directement une autre vue.

Le couplage d’une télécommande est une déclaration de vue distincte des
`data`. `controllerSlot`, lorsqu’il est fourni, désigne le slot source relatif
à la vue qui porte la déclaration ; `controlledSlot` désigne le slot cible.
Chaque clé de `commands` est un nom d’événement public CodPlay et sa valeur est
une commande telco, ou une séquence de commandes telco exécutées dans l’ordre
par l’interface `CodPlayTelco` unique. `SightyTelcoCommand` est uniquement le
vocabulaire déclaratif du couplage ; Sighty ne fournit pas une interface
concurrente. Il vérifie la cible et le binding, puis délègue l’exécution à ce
port. `on` et `off` restent des événements publics optionnels de la scène telco
lorsque le scénario les utilise pour activer volontairement une fonctionnalité ;
ils ne deviennent ni des commandes Sighty implicites, ni un mécanisme parallèle
d’ouverture ou de fermeture du binding.
Les commandes `setRate` et `seek` lisent respectivement `{ rate }` et
`{ timeMs }` dans `event.data`. Pour un composant d’entrée CodPlay, `seek`
accepte également la valeur native `{ value }`, numérique ou textuelle. Sighty
vérifie les liaisons actives avant chaque commande et ferme le couplage avec la
liaison sortante.

### 6.4. Machine à états du runtime

Le runtime est une machine à états : le scénario déclare ses états et ses
transitions, et la machine en tient seule la position. Un état est ce qui est
monté à un instant donné. Un événement déclenche une transition. Une garde est
la condition qui l’autorise ou la refuse (§ 3.4, 7.3). Le contexte porte les
données de la machine. Les scènes sont des acteurs invoqués : l’entrée dans un
état les invoque, la sortie les arrête, les conserve ou les remplace (§ 6.2).
Ces termes sont ceux des machines à états de type XState.

La machine est l’unique propriétaire de ses phases, de la composition active et
du contexte. Les autres parties du runtime les lisent et lui demandent des
commandes ; aucune ne les assigne.

**Phases.** Deux régions évoluent indépendamment l’une de l’autre.

- Le cycle de vie : `created`, `initialized`, `destroyed`. Une initialisation,
  un reset ou une restauration réussis mènent à `initialized`. L’échec d’une
  initialisation ou d’une restauration ramène à `created`. La destruction mène à
  `destroyed`, état final qu’aucune commande ne quitte.
- L’admission : `ready`, `changing`. Une intention qui peut modifier la
  composition obtient le verrou d’admission, et la région passe à `changing` ;
  seul son détenteur le libère, et la région revient à `ready`. Une intention
  qui trouve la région à `changing` est rejetée avec `false` (§ 6.2).

**Composition active.** Elle porte une révision, le chemin de la vue de départ et
les sélections actives. Une réconciliation la publie entière ou pas du tout :
tant qu’elle monte les sélections entrantes, la composition publiée reste la
précédente, et aucune lecture n’observe une composition vide ou partielle. La
révision ne décroît pas d’une publication à l’autre. Seul le retour arrière
d’un échec remet une composition antérieure. Seuls le reset, la destruction et
le retour arrière d’une initialisation échouée publient une composition vide.

**Contexte.** Il est fourni à la construction, fusionné par les mises à jour de
l’hôte et des actions, remis à sa valeur initiale par un reset (§ 6.3, 7.4) et
remis à sa valeur antérieure par le retour arrière d’un échec (§ 7.5).

**Acteurs invoqués.** Deux règles lient les acteurs à la composition.

- Une relation de montage ne survit pas à l’instance qu’elle désigne : détruire
  une instance abandonne, dans le même geste, les relations de montage qui la
  désignent.
- Un slot sans vue visible n’a pas de sélection et ne monte rien (§ 3.1), même
  lorsque l’instance de sa scène reste vivante parce qu’une autre vue l’emploie.

**Événements de scène.** Une liaison est obsolète lorsque sa génération, sa
sélection ou son occurrence ne sont plus celles de la composition publiée. Un
événement reçu par une liaison obsolète est abandonné avant sa publication et
avant tout effet (§ 4.3). Une transition en cours n’est pas, par elle-même, un
motif d’abandon : l’événement d’une scène qui reste dans la composition, reçu
pendant qu’une transition prépare sa cible, est publié puis mis dans la file ;
la vérification de l’exécution décide de son effet.

Les tests vérifient ces règles : la publication de la composition et son retour
arrière ([`composition-publication.spec.ts`](../tests/composition-publication.spec.ts)),
l’événement reçu pendant une transition
([`events-during-transition.spec.ts`](../tests/events-during-transition.spec.ts))
et le slot sans vue visible ([`empty-slot.spec.ts`](../tests/empty-slot.spec.ts)).

## 7. Données, conditions et fonctionnalités différées

### 7.1. Événements d’entrée

Une vue peut déclarer `entry` avec un événement CodPlay ou une liste ordonnée
d’événements :

```ts
type GraphView = {
  entry?: CodPlayEventime | readonly CodPlayEventime[]
}
```

La déclaration appartient à la vue sélectionnée. À chaque admission de cette
sélection, Sighty transmet les événements dans l’ordre déclaré à la scène
active par sa passerelle CodPlay. L’événement est transmis tel quel, y compris
`event.data` ; CodPlay applique ensuite ses actions auteur pour cet événement.
Une liste vide ou un événement sans `name` est refusé par la validation du
scénario auteur.

Cette livraison suit le coordinateur de transition : la sélection est montée
et liée avant l’émission ; les événements `entry` sont envoyés avant que la
transition n’applique `showMode` et ne reprend la lecture de la scène. Les
actions sont ensuite présentées par le cycle normal de lecture CodPlay, sans
seek automatique. Les déclarations et leurs événements imbriqués sont copiés
lors d’une mutation du scénario. Les tests de
[`runtime-features.spec.ts`](../tests/runtime-features.spec.ts) couvrent un
événement unique, une liste ordonnée, les actions CodPlay et la conservation de
`event.data`, y compris après réadmission et présentation par la lecture normale.

### 7.2. `data`

Sighty conserve une seule catégorie déclarative nommée `data`. Le terme
`meta` n’est pas une seconde catégorie dans l’API Sighty : la distinction
n’est pas suffisante et le vocabulaire `data` est déjà celui de CodPlay.

Les données de scénario et de vue sont des valeurs auteur statiques. Les vues
résolvent les valeurs du graphe, des vues parentes puis de la vue sélectionnée ;
une valeur locale remplace la valeur précédente. Ces données sont fournies aux
conditions et aux handlers d’action de Sighty. `runtime.updateContext` ne
convertit pas ces valeurs en événements de scène ; les transmissions aux
scènes utilisent `entry` ou l’envoi explicite par une action Sighty.

### 7.3. Conditions

Les conditions exécutées sont `accessBy` et `exitBy`, sous forme de fonction
inline ou de référence `guard:<domaine>:<prédicat>` dans `scenario.guards`, avec `onDenied` pour la route de repli d’un accès
refusé. Leur résolution par portée et la lecture de `data`, du contexte, de
l’état et de l’événement sont exécutées. Lorsqu’une vue contient plusieurs
scènes, son `exitBy` reste le garde de sortie de la transition : un refus sur
une sélection sortante bloque la vue entière. Cette verticale ne transforme
pas automatiquement une fin de scène en navigation.

### 7.4. Reset et sources lazy

`runtime.reset()` remet le contexte fourni à la construction et demande le
reset logique CodPlay sur les occurrences conservées. Il repart de l’ancre
initiale et réconcilie la composition sans détruire ni recréer les instances.
Les builds et ressources déjà préparés restent réutilisables par le runtime ;
le reset n’est donc ni un simple `telco.rewind` ni une opération de preload.

Une source de scène directe est compilée pendant l’initialisation. Une source
lazy est résolue une seule fois lorsqu’une vue qui la référence doit entrer,
puis son document est mis en cache par le scénario. La même source sert à la
compilation, au preload et à l’acquisition de l’occurrence ; une source absente
ou invalide fait échouer l’opération sans publier de composition incohérente.

### 7.5. Mutations du scénario

`runtime.mutate(mutations, policy)` construit et valide une nouvelle version du
scénario avant de remplacer le scénario et l’index publiés. `mutations` est une
opération ou une liste ordonnée d’opérations. Une liste est appliquée dans
l’ordre à une copie du scénario, validée une seule fois, puis publiée entière
ou pas du tout : une demande qui ajoute une scène et la vue qui la montre ne
publie jamais l’une sans l’autre. La version du scénario augmente d’une unité
par demande, quel que soit le nombre d’opérations. Une liste vide est refusée.
Les demandes passent par le coordinateur d’opérations unique.

Une demande ne traite que ce qu’elle touche : celle qui ne contient aucune
opération sur les vues ne reconstruit pas l’index des vues et ne recalcule pas
la composition ; celle qui ne contient aucune opération sur les scènes ne
copie pas le catalogue.

#### Opérations sur les vues

L’ajout, la modification, le retrait, le masquage et l’affichage d’une vue
(`add-view`, `update-view`, `remove-view`, `hide-view`, `show-view`) sont
ciblés par `path` ou `label` auteur.

#### Opérations sur les scènes

```ts
type SightySceneMutation<SceneKey extends string> =
  | { kind: 'add-scene'; sceneKey: SceneKey; source: SightySceneSource }
  | { kind: 'replace-scene'; sceneKey: SceneKey; source: SightySceneSource }
  | { kind: 'remove-scene'; sceneKey: SceneKey }
```

`source` prend l’une des formes d’une ressource de scène (§ 3.2) : un
`SceneDoc`, un descripteur `{ sceneDoc, styleSheet?, onReset? }` ou une source
différée.

- `add-scene` est refusée si la clé désigne déjà une scène. Une source directe
  est compilée à la demande : une scène invalide est refusée à ce moment, pas à
  son entrée à l’écran. Une source différée est résolue à l’entrée de la scène
  (§ 7.4). Une scène ajoutée n’a aucune occurrence tant qu’aucune vue ne la
  sélectionne ; ses ressources sont préchargées à son entrée, comme pour une
  source différée.
- `replace-scene` est refusée si la clé ne désigne aucune scène. Elle remplace la
  source de la scène, sa feuille de style et son traitement de reset ; la
  résolution différée précédente est invalidée. La nouvelle source directe est
  compilée à la demande. Une source différée est résolue à l’entrée de la
  scène ; si la scène a des occurrences actives, elle l’est avant leur
  remplacement.
- `remove-scene` est refusée si la clé ne désigne aucune scène, ou si une vue du
  scénario résultant désigne encore la scène : elle ne retire aucune vue, la
  liste d’opérations le fait avant elle. Elle efface la feuille de style de la
  scène et oublie son traitement de reset.

#### Politiques

- `preserve` conserve en priorité la sélection suivie par le pointeur de
  navigation si cette vue désigne toujours la même scène. Il garde les
  occurrences compatibles. Les routes et actions modifiées prennent effet
  même si les occurrences montées sont les mêmes. Le
  [test de mutation](../tests/mutation-request.spec.ts) vérifie ce cas sur
  deux slots avec une vue parallèle dont le chemin est plus long.
- `rewind` rembobine les occurrences de la composition résultante ;
- `reset` réconcilie la composition depuis l’ancre initiale après le reset
  logique CodPlay des occurrences existantes ;
- `reload` réacquiert explicitement les ressources connues avant cette
  réconciliation ; il ne doit pas être déduit d’un reset.

#### Effet d’un remplacement sur l’exécution

Une scène sans occurrence active prend sa nouvelle version ; ses anciens build,
feuille et ressources sont libérés.

Une scène qui a des occurrences actives est remplacée occurrence par
occurrence. Pour chacune, Sighty prépare la nouvelle version (compilation,
bibliothèques, ressources, feuille de style) avant tout échange, met en pause
l’ancienne si elle jouait, crée la nouvelle occurrence CodPlay, puis, dans un
même pas synchrone, détache l’ancienne de son hôte et monte la nouvelle à sa
place : CodPlay n’accepte pas de monter dans un hôte occupé sauf avec un profil
`replace`, qui est une transition, et aucune transition n’est jouée. L’ancienne
occurrence n’est détruite qu’une fois la demande réussie. La liaison d’événements de l’ancienne occurrence est
fermée avant son détachement et celle de la nouvelle est ouverte après son
montage : un événement d’une occurrence remplacée est abandonné comme celui
d’une scène sortie (§ 4.3).

Seul l’état de lecture de l’occurrence remplacée (temps local, vitesse,
lecture en cours ou non) est repris. Une occurrence que la scène garde sans la
monter n’est pas échangée : elle est détruite et recréée depuis la nouvelle
version quand une vue sélectionne de nouveau la scène. Pour un remplacement, les politiques
`preserve` et `rewind` portent sur les seules occurrences remplacées : les
autres occurrences, montées ou non, ne sont pas touchées par lui.

- `preserve` place chaque nouvelle occurrence au temps local de l’ancienne,
  borné à la durée de la nouvelle version, avec la même vitesse, et reprend la
  lecture si elle était en cours. Si la nouvelle version change les durées, ce
  temps ne désigne plus le même moment : la reprise est une approximation.
- `rewind` fait repartir les nouvelles occurrences de zéro, à la même vitesse et
  dans le même état, en lecture ou non.
- `reset` et `reload` gardent leur définition : elles portent sur toute la
  composition, à la demande explicite de l’hôte.

#### Remplacement de la scène de la vue de départ

La scène de la vue de départ porte les slots où sont montées les autres
occurrences. Quand elle est remplacée, ces occurrences ne sont pas recréées :
elles sont détachées de l’ancienne occurrence puis montées dans les slots de
même nom de la nouvelle, avec leurs racines et leur état de lecture. La nouvelle
occurrence de la scène de départ prend la racine d’exécution de l’ancienne. Un
slot absent de la nouvelle version détache son occurrence, comme une vue
retirée.

#### Ressources et styles

Sighty compte, pour chaque adresse de ressource préchargée, les scènes qui
l’emploient. Une adresse est libérée quand plus aucune scène ne l’emploie, que
ce soit par un remplacement ou par un retrait. La feuille de style d’une scène
occupe le slot `sighty-scene:<SceneKey>` : un remplacement y installe la
nouvelle feuille, un retrait l’efface. Pour une scène issue d’un paquet, le
remplacement et le retrait libèrent aussi la feuille de style et les ressources
que le paquet fournissait à cette scène. Une scène ajoutée ou remplacée dont la
source est directe est compilée à la demande mais ne retient aucune adresse
tant qu’aucune vue ne l’a sélectionnée. Quand une demande laisse sans vue une
scène que l’une d’elles désignait, Sighty libère son build, sa feuille de style
et ses adresses ; une scène qu’aucune vue n’a désignée, comme une scène ajoutée,
est conservée jusqu’à son retrait.

#### Échec et restauration

Une mutation refusée ou échouée restaure la version précédente et ne laisse ni
instance, ni montage, ni ressource, ni feuille de style introduits par la
tentative. Les occurrences d’une scène dont le remplacement échoue gardent leur
ancienne version, leur montage et leur état de lecture. La persistance
sérialisée d’un `RuntimeState` reste hors de cette verticale.

Les tests vérifient ce comportement : la demande en liste et le retour arrière
([`mutation-request.spec.ts`](../tests/mutation-request.spec.ts),
[`undo-log.spec.ts`](../tests/undo-log.spec.ts)), l’ajout et le retrait
([`scene-mutation.spec.ts`](../tests/scene-mutation.spec.ts)), le remplacement
([`scene-replacement.spec.ts`](../tests/scene-replacement.spec.ts)), le registre
et le compte des ressources
([`scene-registry.spec.ts`](../tests/scene-registry.spec.ts)) et le coût de
chaque demande sur un scénario de 1500 scènes, par des compteurs qui ne
dépendent pas de la machine ([`benchmark.spec.ts`](../tests/benchmark.spec.ts)).

### 7.6. Progression et état vivant

La progression reste une observation vivante de la telco. Elle ne passe ni par
`runtime.events`, ni par `dispatch`, ni par le journal normal des événements.
Le plan d’évaluation dédié à la progression reste la référence pour cette
question.

## 8. Validation de la tranche actuelle

La tranche actuelle est considérée comme en cours, avec les preuves suivantes :

- validation auteur sans exécution ;
- définition auteur unique `scenario` avec `views`, `guards` et `actions`
  directs, résolution des registres par le runtime et mutation versionnée de
  cette même définition ; les clés `action:<domaine>:<verbe>` et
  `guard:<domaine>:<prédicat>` sont
  validées, les fonctions inline restent admises ; les [tests auteur](../tests/authoring.spec.ts) et
  [tests de mutation](../tests/runtime-features.spec.ts) font partie des 47
  tests Sighty réussis, avec les typechecks Sighty/démos et le build démos
  après migration des cinq scénarios de démo ;
- index récursif du graphe auteur ;
- navigation `path`, `label`, `next` et `previous` avec héritage ;
- réconciliation des montages, conservation physique hors composition active,
  remplacement et détachement réels via la façade publique CodPlay ;
- remplacement de contenu dans un même slot physique, y compris lorsque les
  adresses logiques des vues diffèrent ;
- slot sans vue visible : vidé par `remove-view` ou `hide-view`, déclaré vide au
  départ, rempli par `add-view` ou `show-view`, avec les observateurs de slot
  ([tests](../tests/empty-slot.spec.ts)) ;
- sérialisation des transitions et invalidation des scènes sorties ;
- conditions d’accès et de sortie par portée, repli `onDenied` et diagnostic
  des refus ;
- résolution des `data` héritées, événements `entry` et mises à jour du
  contexte ;
- reset réel, résolution lazy mise en cache et mutations versionnées avec les
  quatre politiques de rechargement ;
- rollback d’une mutation après création d’une occurrence, échec de montage ou
  reconstruction destructive, avec restauration physique de la composition ;
- validation du descripteur `coupling`, exécution des sept commandes telco et
  invalidation de la source dès sa sortie ;
- occurrences indépendantes et accès exact par chemin de slot lorsque la même
  `SceneKey` est active plusieurs fois ;
- abonnement hôte `runtime.events.onEvent`, données publiques et
  désabonnement, avec isolation des erreurs d’observateur ;
- propriété `reset` des actions, restauration du contexte, ordre après la route
  et avant le handler, et callbacks `onReset` diffusés aux stories des
  occurrences conservées, actives et inactives ; les [tests de reset de
  relecture](../tests/replay-reset.spec.ts) et les validations auteur couvrent
  aussi les listes vides, les clés invalides et `all` combiné ;
- relais d’un événement public de scène par `runtime.events`, sans abonnement
  direct aux événements publics de l’instance telco ;
- nettoyage des instances, montages, abonnements, ressources et CSS lors d’une
  initialisation partiellement échouée ;
- typecheck Sighty et démos, build démos, tests de contrat Sighty et
  intégration du chemin runtime réel pour les scénarios déjà acceptés.

La propriété `reset` est couverte par 51 tests Sighty, le typecheck Sighty, le
typecheck et le build des démos. Le parcours navigateur Demo 5 après cette
modification reste à vérifier avec le MCP du navigateur ; son outil n’était
pas exposé dans cette session. Cette preuve reste ouverte dans le
[plan de relecture](../plan/2026-09-30-sighty-replay-reset-plan.md).

Restent à réaliser avant une stabilisation : la matrice complète des parcours
navigateur et la suite complète des vérifications de cycle de vie et de
ressources. Le smoke test MCP de Demo 4 est déjà exécuté sur l’instance active ;
sa disponibilité ne constitue donc pas une décision ou un blocage d’architecture.
La persistance reste une responsabilité de l’application hôte lorsqu’elle sera
intégrée ; elle ne sera pas ajoutée à l’API Sighty pour cette reprise.
