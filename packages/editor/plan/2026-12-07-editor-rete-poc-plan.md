# Module de graphe de stories — suite du POC Rete

**Statut : En cours** (repris le 12 déc.) — le premier état (lecture seule) est réalisé ; le point 4 du
[plan des machines implicites](./2026-12-11-machines-implicites-plan.md), qui avait suspendu la suite, est fait. Le second
état est réalisé et vérifié dans Safari ; la revue manuelle de l'utilisateur est en attente (voir « État »). L'interface du POC est retenue ; les
contrats du module et ses frontières restent à définir avant son extraction.

## Objectif

Faire évoluer le POC Rete/Remix retenu vers un module réutilisable de construction
des liens entre stories, indépendant d'un projet appelant. Le POC reste une
page autonome et ses stories restent fictives ; il ne lit ni ne modifie
`EditorScene`, une story CodPlay, la façade Editor ou la persistance.

## Décisions acceptées

- L'interface du POC est retenue comme principe d'édition des liens entre
  stories ; le POC Rete/Remix est la base de travail.
- Le module sera indépendant du projet qui l'intègre.
- Le module sera placé sous `packages/authoring/`, dans le package `story-graph` (`@codplay/story-graph`).
- Après l'extraction et l'intégration, aucun code ni dépendance propre au POC
  ne restera dans `packages/editor/` ; le pont Editor sera l'intégration
  produit, distincte du prototype.
- Trois responsabilités seront isolées : le renderer du graphe avec les
  composants Remix ; une classe métier pour les entrées, sorties, types
  d'éléments et capacités ; un pont entre ce module et l'application Editor.
- Réutiliser le geste de timeline des KFs d'item pour tracer les KFs d'intro
  et d'outro des stories. Le Builder doit synchroniser les événements de la
  scène avec les temps relatifs à l'instant zéro de chaque story.
- **Vue graphe dans Editor** (utilisateur, 11 déc.) : elle remplace la scène au centre tant qu'elle est
  ouverte. Un bouton unique en haut de l'onglet « Scène » bascule entre les deux (« Graphe des stories » ouvre la vue,
  « Scène » la ferme) ; la vue porte en plus une petite icône de fermeture (utilisateur, 12 déc.). Premier état, en lecture seule : les stories de la scène en nœuds (le layout compris),
  un lien de chaque bloc vers la story qu'il montre ; cliquer une story l'ouvre dans la scène. Second état :
  tirer un lien d'un bloc vers une story l'attache, supprimer le lien la détache.
- Le son de scène est représenté par une liste de pistes. Pour cette version,
  la validation fixe le maximum à deux pistes. Ce maximum pourra évoluer sans
  changer la structure de la liste.
- La piste master permet le choix de la langue. Pour la version sélectionnée,
  ses portions audibles sont disjointes sur le temps de scène. L'élagage
  conserve le fichier source et les sons peuvent se chevaucher visuellement
  dans la timeline.

## État

- Premier état (lecture seule) réalisé et validé dans Safari Technology Preview sur la démo multi-story : bouton
  « Graphe des stories » en haut de l'onglet « Scène », vue qui remplace la scène, bascule par ce même bouton ou par l'icône de fermeture, clic sur une
  story pour l'ouvrir. Code : package `packages/authoring/story-graph` (données, disposition, vue Rete/Remix) et
  `src/app/story-graph/` côté Editor (document → graphe, région). Le graphe est un état de la machine du contrôleur
  (`graph`, frère d'`idle`, `creating` et `playing`) : la scène n'est ni visible ni atteignable, la création, les
  gestes d'édition et la palette n'ont pas de transition ni d'effet dans cet état. Revue manuelle de l'utilisateur en
  attente.
- Second état (tirer un lien d'un bloc vers une story pour l'attacher, cliquer un lien pour le détacher) : réalisé le
  12 déc., **vérifié dans Safari Technology Preview** (souris réelle, copie jetable de la démo multi-story, supprimée
  ensuite) ; revue manuelle de l'utilisateur en attente. La vue ne garde aucun lien : un lien tiré ou cliqué est signalé
  à l'hôte (`onAttach`, `onDetach`) et le graphe se redessine d'après le document ; le premier dessin cadre le graphe,
  les suivants gardent la vue de l'auteur. Écriture par `attachStory` et `detachStory` de la façade, devenues commandes
  de document (utilisateur, 12 déc. : les règles d'association ne sont pas arrêtées, rien n'est fermé définitivement, à
  éprouver à l'usage) : elles atteignent le bloc de n'importe quelle story, un Undo par lien. Un bloc montre une seule
  story (attacher remplace) ; une story peut être montrée par plusieurs blocs. Une commande refusée arrête l'éditeur
  (`COMMAND_FAILED` mène à l'état final `failed`) : le graphe interroge donc d'abord `canAttachStory` (story-model,
  qui réutilise `validateStories`) et n'envoie pas un lien que le document refuserait (story absente, layout, cycle) ;
  le refus est silencieux, le graphe reste tel quel. Vérifié : détacher par clic, attacher par glissement, déplacer le
  lien d'un bloc, bloc d'une story qui n'est pas la story éditée, cycle refusé sans arrêt de l'éditeur ni lien
  d'aperçu résiduel, vue conservée après chaque lien, Undo/Redo avec redessin. Non fait : un retour visible du refus
  (message, port refusé) — à décider à l'usage. Le POC (`rete-poc.html`) reste jusqu'à l'intégration complète (action 8).

## Décisions ouvertes

- Quelles dépendances constitueront l'API publique du package `story-graph`.
- Quel contrat expose la classe métier pour les ports, types d'éléments et
  capacités ; le POC ne tranche pas leur sémantique.
- Comment le module reçoit les straps fournis par l'application et sérialise
  leur référence et leurs paramètres éventuels ; l'intention actuelle est que
  l'application fournisse leur catalogue et leur comportement.
- Comment la structure des liaisons temporelles du premier état prendra en
  compte l'ajout ultérieur des interactions ; les extrémités, leur déclaration
  et leur persistance restent à définir.
- Préciser le calage d'une entrée de story depuis le graphe avec la timeline
  de scène visible : cue du master, marqueur auteur ou instant saisi.
  Définir la relation entre ce calage et les KFs d'intro et d'outro.
- Modèle multi-story, création et transfert d'items, compilation : suivis
  par le [plan multi-story](./2026-12-09-scenes-multi-story-plan.md).
- Cadrer dans Editor la persistance des pistes et de leurs plages, des effets
  de volume et des références aux événements d'activation et de désactivation.
  Définir comment leurs repères sont exposés pendant l'édition d'une story
  fille et alignés sur son segment.
- Pour l'extension i18n, étudier un mécanisme commun de variantes de contenu
  par langue pour les textes, les sons, les images et les vidéos. Définir le
  calage par variante des repères utilisés par les KFs et les événements.
  Étudier le recalage automatique et désactivable dans un second temps.
- Quel contrat relie le renderer à la classe métier et quel contrat relie le
  module au circuit documentaire et aux opérations d'Editor.

## Actions

1. [x] Construire et exercer le POC Rete/Remix isolé, avec stories fictives,
   ports, liens fléchés, déplacement et suppression.
2. [x] Fixer l'emplacement général sous `packages/authoring/`.
3. [x] Package retenu : `packages/authoring/story-graph`.
4. Définir les contrats de la classe métier et les capacités des types
   d'éléments, sans les déduire du seul rendu du POC, en tenant compte de
   l'ajout ultérieur des interactions au traitement des événements.
5. Définir la frontière du renderer Remix et du moteur Rete avec la classe
   métier.
6. Identifier le point d'intégration Editor et définir le contrat du pont avec
   le modèle et les opérations Editor applicables, notamment l'exposition des
   événements des sons master au contexte d'édition d'une story fille.
7. Extraire le module dans son emplacement retenu, puis relier Editor au module
   par ce pont.
8. Après validation de l'intégration, retirer de `packages/editor/` la page
   `rete-poc.html`, `src/app/rete-graph-poc/`, l'entrée Vite dédiée et les
   dépendances Rete utilisées uniquement par le POC.

## Invariants

- Le module ne dépend pas du projet appelant ; Editor le consomme par un pont.
- L'implémentation finale d'Editor ne conserve aucun renderer ou runtime local
  au POC ; le rendu partagé appartient à `packages/authoring/`.
- Le renderer reste compatible avec le runtime JSX Remix et ne crée pas de
  dépendance React ou Lit.
- Les responsabilités métier des entrées/sorties, types et capacités ne sont
  pas cachées dans les vues Remix.
- Aucun contrat de document, opération Editor ou comportement CodPlay n'est
  inventé par le POC.

## Acceptation

- Le module peut être appelé depuis un projet sans dépendre de l'application
  Editor.
- Le renderer Remix affiche les types et capacités fournis par la classe
  métier, et ses connexions suivent les ports pendant les déplacements.
- Le pont Editor relie le module aux contrats documentaires et aux opérations
  existants, sans circuit documentaire parallèle.
- Après extraction, aucun artefact de code ou dépendance propre au POC ne reste
  dans `packages/editor/` ; seul le pont produit consomme le module partagé.
- L'intégration Editor est exercée sur le vrai chemin de lecture et d'édition
  une fois ces contrats définis.

## Références

- [Synthèse des sujets de finalisation](./notes/finalisation/synthese.md)
- [Graphe de stories et renderer Rete dans Remix](./notes/finalisation/graphe-rete-remix.md)
- [Modèle de scène multi-story et placement](./notes/finalisation/scenes-multi-story.md)
- [Liaisons événementielles](./notes/finalisation/liaisons-evenementielles.md)
- [Audio de scène et piste master](./notes/finalisation/audio-de-scene.md)
- [Contrat d'intégration Editor V2](../specs/editor-v2-integration-spec.md)
- [Modèle de document Editor](../specs/editor-document-model-spec.md)
