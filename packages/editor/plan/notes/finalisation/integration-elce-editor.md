# Pont Elcé–Editor pour les scènes et les projets

## Projet commun Elcé–Editor

Editor est destiné à devenir une application satellite d'Elcé pour la
création de scènes multimédias complexes. Elcé pilote le projet. Il ouvre
Editor avec le contexte de la scène et du projet, et pilote la mise à jour
des données partagées. Editor reste responsable de la création et de
l'édition des scènes.

Une fois les fonctions d'Editor réalisées, le projet commun doit définir
le pont au niveau de la scène et du projet. Il doit aussi définir
le [raccord au paquet de scène](./paquet-scene-editor.md).

## Au niveau de la scène

Une scène Editor correspond à une page Elcé d'un type spécial dérivé de Diapo.
Le pont doit relier l'identité de la page à celle de la scène et définir
comment ouvrir la scène dans Editor et la présenter dans Elcé. Elcé conserve
l'ordre de lecture du projet et gère la succession entre pages, notamment
le passage de la fin d'une scène au début de la suivante. Le modèle de page
et la projection Diapo existants servent de point de départ.
[Modèle de document Elcé](../../../../elce/specs/document-model-spec.md),
[builder Diapo](../../../../elce/specs/diapo-scene-builder-spec.md).

## BDC ou mode d'intégration

Un BDC est une piste pour rattacher une scène à une page. Un mode
d'intégration à l'échelle du projet paraît plus probable pour coordonner
l'ouverture d'Editor, les ressources et les réglages partagés. Ces deux
niveaux peuvent se combiner, avec un mode qui gère le contexte et un BDC
qui porte la scène dans la page. La forme exacte reste à déterminer,
notamment le rapport entre ce mode et les mods actuels d'Elcé.
[Session documentaire et compositions Elcé](../../../../elce/specs/project-session-spec.md),
[contributions au builder Diapo](../../../../elce/specs/diapo-scene-builder-spec.md).

L'accueil de [composants ou scènes tiers](./composants-tiers.md) concerne
également les deux applications. Il fait l'objet d'une étude dédiée.

## Au niveau du projet

Elcé porte l'organisation du projet. Le pont doit permettre de retrouver les
scènes qui y sont intégrées et de mettre à leur disposition les ressources du
projet, textes compris. Les références aux ressources, leur propriétaire et
les règles de mise à jour restent à définir à partir des catalogues et
opérations existants des deux applications.

Le niveau projet ouvre aussi un sujet d'aide à la création.
Voir la [préconstruction d'un projet depuis un scénario](./preconstruction-projet-scenario.md).

### Vue des textes à l'échelle du projet

Elcé proposerait une vue d'ensemble des contenus textuels du projet. Elle
permettrait de les consulter et de les éditer en dehors de leur mise en
situation, avec leurs variantes par langue. Dans un projet sonorisé, elle
rassemble deux types de contenus traduisibles.

- Les **transcripts des voix** sont rattachés aux prises. Ils servent au
  travail sur la narration et peuvent alimenter la préparation des voix
  localisées ou des sous-titres.
- Les **textes de scène** sont rattachés aux contenus des items. Ils servent
  à afficher les messages, titres et incrustations dans la scène.

Editor fournit les contenus et leurs références stables. Elcé rassemble les
textes des scènes intégrées et fournit l'interface d'édition au niveau du
projet. Les modifications portent sur les contenus référencés dans Editor.
Le contrat de lecture et d'écriture entre les deux applications reste à
définir dans le projet commun.

Les points d'appui existants sont le catalogue et les fichiers média côté
Elcé, ainsi que les contenus et la persistance des scènes côté Editor.
[API des projets Elcé](../../../../elce/specs/project-api-spec.md),
[modèle de contenu Editor](../../../specs/editor-document-model-spec.md),
[persistance des scènes Editor](../../../specs/editor-sqlite-persistence-spec.md).
