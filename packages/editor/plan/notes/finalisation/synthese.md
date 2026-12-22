# Finalisation d'Editor

Editor doit permettre de composer et de relier plusieurs stories dans une
scène en s'appuyant sur les capacités existantes de CodPlay. Les étapes
ci-dessous proposent un ordre de travail. Les décisions et l'acceptation
du module de graphe restent suivies dans son [plan](../../2026-12-07-editor-rete-poc-plan.md).

## Ordre proposé

| Étape | Résultat visé |
|---|---|
| 1. [Stories et placement](./scenes-multi-story.md) ([plan](../../2026-12-09-scenes-multi-story-plan.md)) | Décrire la story de layout, l'appartenance des items et le root désigné. Définir les opérations de façade pour regrouper les items existants et ajouter une story fille. |
| 2. [Graphe Rete/Remix](./graphe-rete-remix.md) et [liaisons événementielles](./liaisons-evenementielles.md) | Isoler le module partagé et le relier à de vraies stories. Ouvrir la story sélectionnée et établir une première liaison temporelle : la fin d'une story lance la suivante (`<A>:end` → `<B>:enter`, [action 7](../../2026-12-09-scenes-multi-story-plan.md)). |
| 3. [Audio de scène](./audio-de-scene.md), [préparation des voix](./preparation-voix.md) et [vidéo master](./video-master.md) | Raccorder les voix aux pistes audio et exposer leurs cues. Cadrer la vidéo narrative dans le layout, les incrustations dans les stories filles et les [sous-titres](./sous-titres.md) issus de la transcription. |
| 4. [Variantes par langue](./localisation-contenus.md) et [calages manuels](./recalage-reperes-voix.md) | Faire varier le contenu et l'enregistrement selon la langue. Conserver un lien stable pour chaque repère et enregistrer son calage par variante. |
| 5. [Échanges de textes](./echange-textes.md) | Importer des textes à placer et faire un aller-retour de traduction dans un tableau Word ou Excel. L'interface et la CLI utilisent les mêmes références et règles de réimport. |
| 6. [Pont Elcé–Editor](./integration-elce-editor.md) | Intégrer Editor comme application satellite pilotée par Elcé au niveau du projet, dans une suite modulaire. Mettre les ressources et les textes à disposition et [empaqueter les scènes](./paquet-scene-editor.md) avec leurs raccords au projet. Séquence Editor en page Diapo spéciale ou en BDC ; publication compilée et visibilité ; accès réservé au type de contenu Editor (forme fixée à la refonte) ; gabarits alimentés par des données variables et contrats de rôle. |
| 7. [Préconstruction depuis un scénario](./preconstruction-projet-scenario.md) | Dans le projet commun, étudier comment préparer la structure Elcé, les scènes Editor et leurs références aux ressources à partir d'un document de scénario. |
| 8. [Pilotage de la construction par MCP](./pilotage-mcp.md) | Préparer les deux skills sur les opérations stabilisées d'Elcé et d'Editor, puis exercer un parcours de construction commun via le pont. |
| 9. [Assistant de dialogue](../2026-12-13-assistant-dialogue-note.md) | Formaliser les requêtes et mettre en place le bot, réduit au dialogue et à l'application des règles, une fois tous ses [prérequis](../../../../../prospective/pilotage-ia/2026-12-13-assistant-dialogue-prerequis-plan.md) codés. |

## Extensions qui peuvent avancer en parallèle

- **Prérequis de l'assistant de dialogue** (blocs A, B, D, E du
  [plan provisoire](../../../../../prospective/pilotage-ia/2026-12-13-assistant-dialogue-prerequis-plan.md)) : indépendants des
  étapes ci-dessus, ils peuvent avancer dès maintenant. Les blocs C (voix) et
  F (contexte projet) suivent les étapes 3–4 et 6. La facade d'intentions sert
  aussi l'étape 8.

- **Définitions d'actions — à reprendre.** Des animations rattachées à une
  action et non à la timeline générale, pour qu'une story réagisse à un
  événement extérieur (ex. feu rouge : « passe au rouge » émis par le master,
  reçu par chaque instance). Enrichissement majeur d'Editor ; préalable aux
  [interactions](./interactions.md). Voir le
  [plan multi-story](../../2026-12-09-scenes-multi-story-plan.md#reporté).
  Les gabarits interactifs (un quiz construit dans Editor) en dépendent
  aussi.
- **Copier-coller une story d'un document à l'autre.** Le master qu'elle
  exploite est porté par `scene-layout` : la copie doit l'emporter avec elle.
  La bibliothèque de stories (insérer une story conçue dans un autre projet)
  prolonge ce point ; elle dépend des instances de story.
  [Bibliothèques](./integration-elce-editor.md#bibliothèques).

- Les [interactions](./interactions.md) suivent la définition des liaisons
  temporelles. Le premier cas à étudier est le clic sur un bouton qui
  déclenche une story.
- Les [connecteurs dynamiques](./connecteurs-dynamiques.md) peuvent être
  étudiés à partir du graphe. Le rapprochement avec le glisser-déposer
  CodPlay reste un sujet distinct.
- L'[intégration de composants et scènes tiers](./composants-tiers.md)
  concerne Elcé et Editor. Le jeu Rive demande notamment de définir les
  commandes, la remontée du résultat et le cycle de vie.
- **Instances et paramètres de story.** Définir les informations à fournir
  pour qu'Elcé puisse intégrer et piloter une scène créée hors application,
  puis appliquer le même principe aux stories paramétrables dans Editor :
  champs déclarés (listes comprises), valeurs par bloc, variantes, détacher,
  origine visible des valeurs. Peut avancer dès maintenant ; prérequis des
  gabarits de l'étape 6.
  [Scènes et stories réutilisables](./scenes-et-stories-reutilisables.md).
- **Résolveur d'intentions.** Module commun prévu pour Elcé TV et Diyapo :
  traduire des intentions (posé, vif) en réglages d'animation concrets. À
  étudier maintenant ; son emploi dans Editor (par exemple avec les
  [animations préconçues](../../2026-12-05-animations-preconcues-plan.md))
  reste à évaluer.
  [Étude Diyapo, section 6](../../../../../prospective/diyapo/2026-12-22-diyapo-architecture-study.md#6-résolveur-dintentions).
- **Gestion documentaire et bibliothèque de contenus — portées par Elcé.**
  Gestion des quiz (liaison, import, export de données structurées), fiches
  associées à un gabarit, contenus paramétrables à insérer. Elcé en est le
  premier bénéficiaire ; reliées aux étapes 6 et 7.
  [Gestion documentaire](./integration-elce-editor.md#gestion-documentaire-piste-annexe).
- Le [pilotage des avatars](./pilotage-avatar.md) vient après l'audio de
  scène. Le module partagé ajoute des pistes de visèmes et d'expressions
  pour les avatars Rive ou Three.js. La capture de mouvements synchronisés
  avec la voix en est une extension, à partir du suivi de tête déjà présent
  dans le parcours Avatar d'Elcé.
- Le [recalage assisté par SimAlign](./recalage-reperes-voix.md#simalign-pour-proposer-les-calages-entre-langues)
  se greffe sur les calages manuels par variante et sur des mots déjà
  horodatés. Il peut être étudié en parallèle des échanges de textes.
