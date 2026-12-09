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

## Exemples illustratifs

- Un jeu comme Space Bubbles illustre une scène créée hors des deux
  applications. Le projet peut demander le lancement d'une partie et
  exploiter le résultat publié à sa fin.
- Un chronomètre illustre une story fournie à Editor par une factory.
  L'auteur de la scène choisit sa durée et son apparence lors de l'insertion.
