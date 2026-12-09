# Modèle de scène multi-story et placement

## Intention

Faire évoluer Editor pour éditer une scène composée de plusieurs stories.
La story de layout porte le cadre commun de la scène. La première story de
contenu prend ce layout pour root. Pour une story imbriquée, l'auteur désigne
un item comme root.

## Proposition de création

La façade initialiserait le document de « Nouvelle scène » avec la story de
layout et une première story de contenu, sélectionnée par défaut. Les premiers
items sont créés dans cette story. Lorsque l'auteur ajoute une deuxième story,
les items existants sont déjà regroupés dans la première. Le layout reste
éditable depuis le graphe pour les éléments communs de la scène. Une variante
consiste à créer la première story de contenu au premier ajout d'item.

| Opération envisagée | Effet attendu |
|---|---|
| `createStory` | Créer une story et préciser son placement. Pour une story imbriquée, recevoir la désignation de son item root. |
| `moveItemsToStory` | Transférer les items indiqués et leurs sous-arbres en conservant leurs identifiants. Le transfert doit respecter les parents, les références et le calage attendu. |
| `setStoryRoot` | Désigner ou changer le root d'une story existante, si ce changement est offert après la création. |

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
portées événementielles distinctes. Si Story 1 a besoin d'un déclenchement
ou d'un reset indépendant du layout, la compilation séparée reste possible
dès ce stade. L'ajout d'une deuxième story de contenu produit des stories
distinctes. La règle et le maintien du placement, du temps et du routage
restent à valider sur le chemin de lecture Editor.

## Placement du root

L'item désigné sert directement de conteneur visible à la story imbriquée.
Il pourrait être un type de bloc spécifique, doté de sa propre interface de
connexion entre stories. Le type dédié reste une hypothèse.

## Données à concevoir

Une table `stories` est une proposition pour conserver l'identité, le
libellé et le root de chaque story, ainsi que les données qui définissent
ses bornes temporelles. `items` porterait l'appartenance à une story.
L'arbre d'items réutiliserait les parents et l'ordre actuels. La désignation
du root et sa cible de montage restent à décrire, notamment pour le layout
de base.

Les [liaisons événementielles](./liaisons-evenementielles.md),
l'[audio](./audio-de-scene.md) et les [variantes par langue](./localisation-contenus.md)
ont leurs propres données à définir. Le point de départ reste la
[persistance SQLite du document Editor](../../../specs/editor-sqlite-persistence-spec.md).

## Modèle Editor actuel

- `EditorScene` conserve un tableau d'items dont le parent et l'ordre forment un
  arbre spatial. Les capsules peuvent contenir des items et orchestrer leur
  temps ; la capsule racine Editor est implicite.
- Le Builder V2 émet une unique story fixe `story-main` et un perso `list`
  technique `story-main__root` monté à `@root`. Les capsules/items deviennent
  des persos de cette story ([Builder](../../../src/builder-v2/build-scene.ts),
  [identifiants](../../../src/builder-v2/types.ts)).
- Le document Editor ne porte actuellement ni collection de stories, ni
  appartenance d'un item à une story, ni désignation d'un perso racine par
  story. Ne pas confondre la capsule racine implicite Editor avec la story de
  layout partagée souhaitée.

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
