# Scènes et stories réutilisables

Le [pont d'empaquetage](./paquet-scene-editor.md) doit permettre à Elcé
d'intégrer et de piloter une scène créée dans Editor ou directement en
code. Une convention d'échange donnerait aux auteurs qui travaillent hors
d'Elcé et d'Editor la structure à livrer et la façon de déclarer les
capacités de leur scène.

## De quoi Elcé a besoin pour dialoguer avec une scène

Une description versionnée accompagnerait la scène. Elle donnerait à
Elcé les informations nécessaires pour l'intégrer au projet et pour
exposer ses entrées et sorties dans le scénario.

| Information | Rôle |
|---|---|
| Identification et chargement | Donner l'identifiant, la version, le point d'entrée et les ressources nécessaires pour charger la scène. |
| Contexte attendu | Déclarer les variables du projet, les éléments d'apparence partagés et les paramètres propres à l'insertion. Préciser leurs types et leurs valeurs par défaut le cas échéant. |
| Commandes reçues | Indiquer les actions que le projet peut demander, quand elles sont utilisables et les données attendues. Chaque commande publiée indique l'événement à envoyer et sa cible. |
| Événements émis | Indiquer ce que la scène signale, à quel moment, et les données transmises. Le scénario Elcé choisit les suites à donner à ces événements. |

Le cycle de vie doit préciser ce qui se passe à l'entrée et à la sortie
de la scène, et à quel moment ses commandes deviennent disponibles. Une
scène interactive peut publier une commande de lancement et signaler la
fin de l'activité avec un résultat. Le scénario décide quand passer à la
scène suivante.

Le paquet CodPlay sert déjà à la diffusion des scènes exportées par Elcé.
Les entrées et sorties de Sighty fournissent un circuit pour les échanges
pendant la lecture. La forme de la description et le mode de remise d'une
scène créée hors application restent à définir.
[Paquet de scène CodPlay](../../../../codplay/specs/scene-package-export-v1-spec.md),
[export Elcé vers Sighty](../../../../elce/specs/sighty-export-spec.md),
[événements de vue et sorties Sighty](../../../../sighty/specs/authoring-library-spec.md).

## Application à une story fournie à Editor

Une factory de story déclarerait son point d'entrée, ses ressources et
ses paramètres de construction, avec leurs types et valeurs par défaut.
Editor pourrait présenter ces paramètres à l'auteur, fournir l'identité
d'instance et le placement lors de l'insertion, puis ajouter le `StoryDoc`
produit à la scène. Les entrées et sorties éventuellement publiées
permettraient de relier la story au graphe. Le mode de distribution des
factories reste à définir.

## Story paramétrée et catalogue

Idée retenue, traitée plus tard (point entier, hors du premier état) : une story peut être employée en instances qui
portent des valeurs de paramètres (la couleur ou la forme d'un emoji qui rebondit), et un catalogue propose les
stories disponibles. Le chronomètre en est l'exemple : durée, apparence, son de l'alarme. Les valeurs d'une instance
sont portées par son bloc, jamais par la story.

## Symbole, instance et forme hybride

Une story qui sert le récit est un élément principal de sa scène. Une story créée pour un usage ailleurs (une
animation rangée dans le chutier ou un catalogue) est employée par instances, une par emploi. Deux relations sont
possibles entre la source et ses instances :

- **symbole** : le lien est gardé, une modification de la source est reportée sur toutes ses instances. Editor le
  fait déjà quand plusieurs blocs tiennent la même story (`resolveStoryInstances` : une édition, une instance
  compilée par bloc) ;
- **hybride**, la forme visée : certains éléments restent symbole, d'autres sont propres à l'instance. Exemple : une
  story « quiz » dont la présentation (question, réponses, validation) est symbole et dont les textes sont ajustés
  par instance.

Points à décider :

1. **Ce qui varie est déclaré.** Deux voies : des paramètres déclarés par l'auteur de la story (tout le reste est
   symbole), ou une surcharge libre de toute propriété avec « revenir au symbole ». La première correspond à la
   story paramétrée ci-dessus et à la façon dont une story expose ses entrées et sorties ; la seconde laisse une
   surcharge oubliée masquer une modification de la source.
2. **Structure variable.** Un quiz à trois réponses ici et cinq ailleurs n'est pas une surcharge de texte : le
   symbole décrit la présentation d'une réponse, l'instance la liste des réponses. Paramètre de type liste, porté
   par une capsule, plutôt qu'une copie partielle de la story.
3. **Identité.** Les surcharges sont rangées par item de la source ; un item supprimé dans la source laisse une
   surcharge orpheline à signaler, jamais perdue en silence. « Détacher » une instance revient à la dupliquer en
   story indépendante (`duplicateStory`).
4. **Superposition avec la langue.** Surcharge par instance et variante par langue portent sur les mêmes textes :
   un seul mécanisme de valeurs superposées (source → instance → langue), pas deux circuits. Voir
   [localisation des contenus](./localisation-contenus.md) et [échange de textes](./echange-textes.md).
5. **Portée de la relation.** La source peut vivre dans le même fichier (une story de la scène), dans le même
   document ou projet (catalogue partagé entre ses scènes), ou dans un domaine Elcé (bibliothèque commune à
   plusieurs projets). La portée décide où la source est stockée, qui peut la modifier, comment une modification
   atteint les instances (immédiatement dans le fichier ; par mise à jour proposée au-delà ?) et ce qu'emporte un
   paquet de scène exporté (la source résolue, jamais une référence externe). Voir le
   [pont Elcé–Editor](./integration-elce-editor.md).

Côté CodPlay, rien n'est à inventer : chaque instance est déjà une story compilée avec ses propres identifiants,
et les surcharges s'y appliquent au build.

## Exemples illustratifs

- Un jeu comme Space Bubbles illustre une scène créée hors des deux
  applications. Le projet peut demander le lancement d'une partie et
  exploiter le résultat publié à sa fin.
- Un chronomètre illustre une story fournie à Editor par une factory.
  L'auteur de la scène choisit sa durée et son apparence lors de l'insertion.
