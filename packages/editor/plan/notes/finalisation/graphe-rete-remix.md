# Graphe de stories et renderer Rete dans Remix

## Interface retenue

Le graphe est un composant d'interface d'Editor. Il présente les stories et
leurs liaisons événementielles. Chaque type d'élément du graphe doit avoir une
représentation distincte. La sélection ouvre la story dans la vue centrale.
La représentation du placement reste à préciser avec le [modèle de scène](./scenes-multi-story.md).
Le choix d'une vue unique ou de plusieurs vues reste ouvert.

Le POC [Rete/Remix](../../../rete-poc.html) utilise des stories fictives. On
peut ajouter, déplacer et retirer des nœuds, créer une liaison depuis un port et
supprimer une liaison. Une flèche provisoire accompagne le geste et les
connexions suivent les ports quand les stories bougent. Le POC fournit le
principe d'interface retenu pour les [liaisons entre stories](./liaisons-evenementielles.md).

## Organisation visée

Le module partagé appartient à `packages/authoring/`. Il comprend un renderer
Remix et une classe métier qui décrit les types d'éléments, leurs capacités et
leurs entrées et sorties. Editor consomme le module par un pont vers son
document et ses opérations. Une fois l'intégration exercée, la page, le
code et les dépendances propres au POC sont retirés d'Editor. Le package
précis et les contrats sont suivis dans le [plan d'extraction](../../2026-12-07-editor-rete-poc-plan.md).

## Ce que le POC reprend de Rete

`AreaPlugin` fournit les hôtes des nœuds et connexions et signale leur rendu
et leur démontage. `ConnectionPlugin` fournit le geste de connexion.
Les ports font partie du JSX des nœuds. Leur montage et démontage alimentent
le suivi de position `getDOMSocketPosition`. Le renderer doit gérer le
premier rendu avant que les deux extrémités soient connues et la connexion
provisoire pendant le geste. Voir le [guide des connexions](https://retejs.org/docs/guides/connections/)
et l'[API de rendu](https://retejs.org/docs/api/rete-render-utils/).

Le [code du POC](../../../src/app/rete-graph-poc/rete-graph-poc.tsx)
utilise les racines Remix via `createRoot`, `render` et `dispose`.
`area.update` réémet le signal Rete de la vue concernée. `handle.update()`
sert à actualiser l'état local d'un composant selon le
[cycle de vie Remix](https://docs.remix.run/api/component/).
`ConnectionLine` est une vue JSX locale qui dessine la flèche et réutilise
`classicConnectionPath` pour la courbe. Son SVG est alimenté par les positions
de ports suivies par Rete.

Le [renderer Lit officiel](https://retejs.org/docs/guides/renderers/lit/)
sert de référence pour comparer les nœuds, connexions, ports et contrôles.
La sélection des liens, une zone de clic élargie, la sélection multiple
et le cadrage de la vue sont des fonctions à choisir selon le besoin
Editor. Les guides Rete séparent [la sélection des liens](https://retejs.org/docs/guides/selectable/connections/)
des [extensions de l'éditeur de base](https://retejs.org/docs/guides/basic/).

## Pistes comparées

L'[étude Sighty](../../../../../prospective/sighty-tv/2026-10-20-sequence-scheduler-study.md)
comparait React Flow et Sequential Workflow Designer. L'objectif d'Editor
est un composant de représentation et d'édition de relations compatible
avec Remix. React Flow dépend de React et Sequential Workflow Designer
propose un éditeur de workflows complet. [AntV X6](https://x6.antv.antgroup.com/en/),
[maxGraph](https://maxgraph.github.io/maxGraph/docs/intro/),
[JointJS](https://docs.jointjs.com/learn/integration/typescript/) et
[LogicFlow](https://github.com/didi/LogicFlow) ont servi de pistes de comparaison.
X6 reste une référence pour les [connecteurs dynamiques](./connecteurs-dynamiques.md).
Le [guide communautaire Rete](https://github.com/nealepetrillo/claude-skills-retejs/blob/main/.claude/skills/retejs/SKILL.md)
signale aussi la possibilité d'un rendu DOM sans framework.
