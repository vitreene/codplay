# Modèle de scène multi-story et placement

## Intention

Faire évoluer Editor pour éditer une scène composée de plusieurs stories.
La story de layout porte le cadre commun de la scène et ses blocs. Une story de
contenu est montrée par un bloc story, d'un layout ou d'une autre story ; elle n'a
pas de root à désigner. Le modèle retenu est dans le
[plan multi-story](../../2026-12-09-scenes-multi-story-plan.md).

## Proposition de création

La façade initialiserait le document de « Nouvelle scène » avec la story de
layout et une première story de contenu, sélectionnée par défaut. Les premiers
items sont créés dans cette story. Lorsque l'auteur ajoute une deuxième story,
les items existants sont déjà regroupés dans la première. Le layout reste
éditable depuis le graphe pour les éléments communs de la scène. Une variante
consiste à créer la première story de contenu au premier ajout d'item.

| Opération envisagée | Effet attendu |
|---|---|
| `createStory` | Créer une story, montrée ensuite par un bloc story (`attachStory`). |
| `moveItemsToStory` | Transférer les items indiqués et leurs sous-arbres en conservant leurs identifiants. Le transfert doit respecter les parents, les références et le calage attendu. |

« Ajouter une story à partir d'items existants » pourrait enchaîner
`createStory` et `moveItemsToStory` dans un seul commit, avec un seul Undo.
Créer une story vide garde les items dans leur story actuelle. Le Builder
compile ensuite les stories et leurs placements à partir du document créé
par la façade. Les noms des opérations restent indicatifs.

Pour un transfert, il reste à décider ce que l'auteur peut déplacer et
comment reprendre un parent qui reste dans la story source. Si l'auteur
veut retrouver le même instant dans la scène et que la story de destination
débute plus tard, le temps local doit être recalculé. Le cas où un item
tomberait avant l'instant zéro de la destination reste à trancher.

## Compilation d'une scène simple

Le document auteur pourrait conserver la story de layout et Story 1 dès la
création. Dans le cas simple, le Builder Editor regrouperait leurs persos et
événements dans une seule `StoryDoc`, en conservant le layout comme perso
racine. Le regroupement se ferait dans la projection vers `SceneDoc`.

Le cas simple à valider est une scène avec une seule story de contenu calée
sur le temps de scène, dont le layout et le contenu ne dépendent pas de
portées événementielles distinctes. L'ajout d'une deuxième story de contenu produit des stories
distinctes. La règle et le maintien du placement, du temps et du routage
restent à valider sur le chemin de lecture Editor.

## Placement d'une story

Un bloc story est un item dédié : il montre une story, et le bloc est le cadre de cette story (voir le plan). Les
données (`EditorScene.stories`, `Item.storyId`, `Item.storyBlock`) sont décrites dans le
[modèle de document](../../../specs/editor-document-model-spec.md) ; la persistance part de la
[persistance SQLite du document Editor](../../../specs/editor-sqlite-persistence-spec.md).

Les [liaisons événementielles](./liaisons-evenementielles.md), l'[audio](./audio-de-scene.md) et les
[variantes par langue](./localisation-contenus.md) ont leurs propres données à définir.

## Modèle Editor actuel

- `EditorScene` porte un tableau d'items (arbre spatial par parent et ordre), la collection `stories`, le layout
  implicite `scene-layout`, et des blocs story. Chaque item de premier niveau appartient à une story.
- Le Builder V2 émet une `StoryDoc` par instance de story (un bloc qui montre une story) ; les blocs compilent en
  cadre, canevas et voile ([Builder](../../../src/builder-v2/build-scene.ts)). Chaque instance écrit un arbre
  d'eventimes `<instance>:start` → occurrences → `<instance>:end`.
- Ne pas confondre la capsule racine implicite Editor avec la story de layout.

Références : [modèle de document Editor](../../../specs/editor-document-model-spec.md),
[intégration Editor V2](../../../specs/editor-v2-integration-spec.md).

## Contrats CodPlay utiles

- `SceneDoc` accepte plusieurs stories nommées. Une story est un groupe de
  persos, pas un conteneur visuel qui génère sa propre enveloppe.
- Les placements des persos sont définis par leurs opérations `move`. Un perso
  layout d'une story peut être placé dans un outlet exposé par une autre
  story. Les enfants visuels du layout ciblent ses propres parts. Le perso
  layout sert directement de point d'entrée visuel. Dans l'exemple de la
  spécification, `page-root` est le perso déplacé et `content` est la
  destination de son `move`. Son enfant vise ensuite `page-heading`.
- L'activation/isolation d'une story ne signifie pas son montage, démontage ou
  masquage DOM.
- La dérivation et la présentation des persos qui visent directement `@root`
  restent à valider dans le [plan CompiledScene](../../../../codplay/plan/compiled-scene-plan.md).
  Le patron des stories-filles montées dans des outlets nommés ne dépend pas de
  ce point ouvert.

Références normatives : [SceneDoc et stories](../../../../codplay/specs/scene-authoring-spec.md),
[placement `move`](../../../../codplay/specs/move-v2-spec.md),
[isolation des stories](../../../../codplay/specs/story-isolation-spec.md).

Exemples existants :
[position](../../../../demos/src/v2/demos/position/main.ts) et
[story 1 de position](../../../../demos/src/v2/demos/position/story-one.ts),
[events](../../../../demos/src/v2/demos/events/main.ts) et
[story-cadre events](../../../../demos/src/v2/demos/events/frame-story.ts),
[quiz-series](../../../../demos/src/v2/demos/quiz-series/main.ts).

## Édition de la story sélectionnée

Une seule story est éditable à l'écran à la fois. La sélection se fait dans la
vue [graphe de la scène](./graphe-rete-remix.md) et ouvre la story dans la vue centrale.
Le ratio du conteneur y est projeté sous forme de layout de fond.

L'auteur trace les KFs d'intro et d'outro de la story sur la timeline avec
le même geste que pour un item. Les détails du rattachement de ces bornes à
un repère de scène sont étudiés dans les
[liaisons événementielles](./liaisons-evenementielles.md).
