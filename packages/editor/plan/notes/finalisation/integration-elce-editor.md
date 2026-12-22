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

### Une suite logicielle

Vision (utilisateur, 22 déc.) : plutôt qu'une grosse application, des modules
qui se complètent, chacun avec une capacité propre, comme le duo
InDesign / InCopy. Elcé et Editor forment une suite cohérente pour la
création de projets ; les parties qui demandent du motion design sont
traitées dans Editor, avec des droits spéciaux. Le pont pilote l'injection de
données. Un document Editor fait partie du projet, comme un article InCopy
fait partie de la publication ; son lieu de stockage est un détail du pont.

Vocabulaire de cette note : le **client** est tout utilisateur d'Elcé qui
n'a pas accès à Editor ; un **gabarit** est une story Editor qui déclare des
champs à remplir par des données ; la **publication** est la scène compilée
d'un document Editor, seule version montrée au client.

| InDesign / InCopy | Suite Elcé–Editor |
| --- | --- |
| InDesign : maquette et gabarits | Editor : séquences et gabarits, par l'éditeur avancé |
| InCopy : rédaction dans les blocs confiés | Elcé : contenus et pages, par le client |
| Affectation d'un lot de blocs | Page Diapo spéciale qui confie un document Editor |
| Extraction (*check-out*) par article | Droit d'édition propre au document Editor |
| Panneau Liens : contenu modifié, mise à jour | La page montre la séquence publiée ; une publication la remplace |

### Rôles, accès et publication

- **Accès au type de contenu Editor.** L'écriture des documents Editor est
  réservée : la prise en main d'Editor demande une formation et des
  aptitudes propres. Celui qui y a accès peut produire des séquences comme
  des gabarits, et ce peut être deux personnes différentes. La forme de cet
  accès sera fixée à la refonte du projet (utilisateur, 22 déc.) : un mod, ou
  la capacité pour l'administrateur de mettre à disposition certains types
  de contenu, dont Editor. Les deux formes existent dans la note ACL d'Elcé
  (branche `elce`, `packages/elce/notes/2026-12-16-acl-roles-note.md`) :
  mods, rôles (root, auteur, contributeur), capacités et délégations.
- **Travail simultané.** Un client édite les pages Elcé qui lui sont
  ouvertes pendant qu'une autre personne travaille sur les documents Editor.
  Le document est co-construit, réuni dans un projet cohérent : c'est le
  principe de co-construction de la note ACL. La
  [spec d'accès d'édition](../../../../elce/specs/editor-window-access-spec.md)
  décrit un seul éditeur actif par projet. La réserve par page (« une page,
  un éditeur », bail par portée) est proposée dans la note ACL et préparée
  par l'enregistrement granulaire de la branche `elce` ; elle n'est pas
  encore acquise. La page Diapo spéciale qui porte un document Editor
  s'inscrira dans cette réserve par page.
- **Visibilité.** Celui qui édite le document Editor et root voient le
  travail en cours. Tous les autres, client compris, voient la version
  publiée, en lecture. L'éditeur décide de publier, pour ne pas montrer
  prématurément une page en cours d'élaboration. Écart avec la note ACL : son
  niveau « visionnage » montre une partie telle qu'elle sera lue ; pour une
  page Editor, il montre la publication, pas le travail en cours.
- **Publication.** La version publiée est une scène compilée (build du
  SceneDoc), prête à être lue par Sighty ; ce n'est pas un second document
  Editor.

### Page Diapo spéciale

- Pour les clients, elle donne accès à la séquence publiée, en lecture.
- En mode éditeur, un bouton ou une interface de gestion permet d'éditer,
  publier, retirer, supprimer et connecter des données.
- La page peut être visible et vide avant même la création d'une séquence,
  avec une note visible : on est en mode auteur, en train de construire le
  projet.
- Les pages non publiées ne seraient pas prises en compte par l'export (à
  voir plus tard).
- Plus tard : des variantes d'une page, soumises à approbation.

Une séquence Editor peut aussi être importée dans un BDC d'une page
ordinaire, à côté d'autres BDC : par exemple une séquence animée, suivie d'un
BDC Section qui explique l'animation. La page Diapo spéciale reste le cas
d'une séquence qui occupe toute la page. Voir « BDC ou mode d'intégration »
ci-dessous.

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

## Gabarits Editor et données variables

Direction (utilisateur, 22 déc.) : Editor ne gère ni le publipostage ni la
logique d'une activité (quiz). Sa complexité croîtrait vite à prendre en
charge ces capacités, qu'Elcé traite déjà. Le pont Elcé–Editor saurait
assigner un flux de données à des gabarits Editor, dispatchés ensuite comme
pages dans Elcé. Le modèle de référence est le publipostage d'InDesign : une
source de données, des champs placés dans un gabarit, une page par
enregistrement.

Avec une interface constante par rôle, un quiz pourrait choisir un gabarit
Editor plutôt qu'une carte, pour le même rôle. Le rôle fixe les champs
attendus (pour une Question : énoncé, liste de réponses, validation) et les
événements à émettre ; une carte Elcé et un gabarit Editor l'implémentent
chacun à sa façon. Cette interface prolonge la description versionnée des
[scènes et stories réutilisables](./scenes-et-stories-reutilisables.md)
(contexte attendu, commandes reçues, événements émis).

La capacité de corréler un contenu à une séquence est intégrée à Editor,
sans présumer du type de page auquel elle sera assignée : une story déclare
ses champs, liste comprise, et est livrée avec sa description dans le paquet
de scène.

Le point de départ n'est pas fixé (utilisateur, 22 déc.). Deux flux sont
possibles, à étudier du côté de l'interface plutôt que des fonctionnalités :

- partir d'Elcé : des données publiées dans Elcé sont mises à disposition
  d'Editor, qui construit leur présentation ;
- partir d'Editor : un modèle créé dans Editor est ensuite connecté à des
  données dans Elcé.

Séquence et gabarit ne correspondent pas forcément à deux types de page ;
la question reste ouverte.

Points ouverts :

- Les contrôles de saisie d'un gabarit interactif (choisir une réponse,
  valider) : portés par le gabarit, ce qui suppose les actions utilisateur
  dans Editor, encore indisponibles, ou fournis par Elcé.
- Le calcul d'un temps de lecture ne vaut pas pour une activité que
  l'utilisateur interrompt ; il reste pertinent en lecture linéaire.

### Gestion documentaire (piste annexe)

Une interface de gestion documentaire éditerait les ressources qui
alimentent les générateurs : par exemple un système de gestion des quiz, avec
liaison, import et export de données structurées, ou un modèle de contenus
pour des fiches associées à un gabarit. Une fiche y joue le rôle d'un
enregistrement du publipostage. Elcé en sera le premier et principal
bénéficiaire. L'idée rejoint aussi le modèle de contenus de
[Diyapo](../../../../../prospective/diyapo/2026-12-22-diyapo-architecture-study.md),
où un contenu polyvalent est présenté par des diapos.

### Bibliothèques

Deux capacités distinctes reposent sur le même contrat :

- **Bibliothèque de stories, côté Editor** : insérer dans une séquence une
  story conçue dans un autre projet.
- **Bibliothèque de contenus, côté auteur Elcé** : insérer dans son document
  un contenu tiré d'une bibliothèque. Certains contenus sont paramétrables,
  par exemple un jeu à interaction simple dont on règle le libellé et le
  nombre de réponses.

L'élément de bibliothèque est un maître ; l'insérer crée une instance. Ses
paramètres sont déclarés avec leur type et leur valeur par défaut, dans la
description versionnée des
[scènes et stories réutilisables](./scenes-et-stories-reutilisables.md)
(factory de story, point 5 « Portée de la relation »).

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
