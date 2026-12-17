# Elcé — export d’un paquet Sighty

## Statut

**Fini le 22 octobre 2026.** L’action « Exporter le scénario », son
adaptateur de ressources, sa route ZIP et la structure autonome de son contenu
sont vérifiés. Le loader et le runtime partagés sont exercés visuellement par
la démo Sighty Demo 5.

## Contrat

Dans un projet éditable, « Exporter le scénario » prend le document présent
dans l’acteur XState, y compris les changements qui ne sont pas encore
synchronisés. Elcé construit les scènes par `createElcePlayerScenario`, le
même producteur DOM-free que la preview. Les pages du catalogue restent
exclues. Le client transmet le document et les seuls fichiers média référencés
par ces scènes au serveur local Elcé.

Le lancement de l’export ne suspend ni l’accès d’édition ni la synchronisation
ordinaire du projet. Il conserve le document et les sources média présents au
démarrage de l’action : une commande auteur acceptée pendant la génération
modifie le document actif et suit son circuit de synchronisation habituel,
sans changer le snapshot déjà transmis à l’export. Les routes d’export ne
modifient pas la persistance du projet ; aucune suspension spécifique de la
synchro avec la base n’est nécessaire.

Dans l’espace éditable, le bouton « Exporter » se trouve à droite dans la barre
de titre du projet et ouvre une modale de diffusion. Son action « Exporter le
scénario » conserve le traitement, le ZIP et le téléchargement décrits ici ;
« Prévisualiser » reste dans la barre de commandes du workspace. L’action
SCORM y est séparée et suit le [plan d’export SCORM](../plan/2026-10-21-elce-scorm-export-plan.md).

Le serveur adapte les sources temporaires au CLI Sighty existant en lui
fournissant les capacités engine d’Elcé et demande sa distribution autonome.
Il résout le CLI via l’entrée de package
`@codplay/sighty/tools/scenario-export/cli.mjs` et lance le processus depuis le
répertoire de travail du projet appelant. L’adaptateur n’a pas besoin de
connaître la racine du monorepo ; le chemin de source temporaire normalisé suit
ce même répertoire de travail.
Le ZIP est prêt à être extrait et chargé par `loader.mjs`. Il contient une
seule copie de CodPlay, de Sighty et de l’engine configuré dans `runtime/`, le
manifeste de distribution, puis le manifeste Sighty, `scenario.mjs` et un
paquet CodPlay autonome par scène directe. Le module d’intégration fourni par
Elcé est nommé `runtime/elce-engine.js`, avec son manifeste
`runtime/elce-engine-manifest.json`, pour le distinguer du moteur CodPlay dans
`runtime/codplay.js`. Chaque paquet de scène contient la scène compilée dans
`scene/scene.json`, ses fonctions, sa feuille de style et ses ressources. Le
player et l’intégration Elcé ne sont pas recopiés dans les paquets enfants ;
chaque paquet scène reste intégral et remplaçable.
Les styles communs du lecteur restent sur la scène layout et les styles
produits par un builder restent sur la scène de page qui les utilise. Les règles
partagées du Graphe sont fournies à la feuille layout depuis leur CSS canonique
de lecture ; elles sont transportées comme texte CSS de scène et compilées dans
le paquet. L’export ne dépend pas des feuilles globales de l’application auteur.

`elce-engine.js` fournit les capacités Rive du catalogue et les options HTML
partagées avec la Preview. Le loader transmet `codplayOptions.htmlHost` au
lecteur pour raccorder la [source clavier Elcé](../src/resources/viewport-expansion/viewport-expansion-keyboard-source.ts)
de l’agrandissement. `scroll-container`, sa progression et ses observations
font partie du cœur embarqué par `codplay.js`.

La diffusion Elcé utilise le format compact Sighty V2. `scenario.mjs` contient
le graphe et les données nécessaires à l’exécution ainsi que les seuls
callbacks Sighty référencés ; il ne contient ni `ElceDocument`, ni `SceneDoc`,
ni les constructeurs auteur de scène. Les métadonnées runtime des chapitres
conservent leur identifiant, leur nom auteur, leur type et leurs pages, afin que
le paquet SCORM puisse afficher les noms de chapitres sans utiliser les IDs
techniques comme libellés. Chaque enfant contient le paquet CodPlay
V1 de sa scène compilée (`scene/scene.json`), avec ses seules fonctions
référencées, sa CSS et ses médias. L’entrée temporaire fournie au CLI réutilise
le builder de scénario de la preview, puis désigne explicitement ses groupes
`scenarioFunctions` et `sceneFunctions`. CodPlay vérifie les références de
fonction par identité avant de générer le module compact de chaque paquet.
Ce contrat s’applique à tout BDC projeté dans le scénario de diffusion.
Pour un strap, la preview et l’export emploient la même fonction de premier
niveau, regroupée dans [`scene-functions.ts`](../src/builders/scene-functions/scene-functions.ts).
Le builder transmet les paramètres propres à la scène dans l’état initial de
la portée qui déclare le strap.

La Liste à déclenchement live déclare `revealListRowsStrap` dans sa story et
indexe par le nom exact de ce strap son calendrier sérialisable, ses événements
d’entrée et de sortie et sa clé d’échéances en cours. Les projections Section,
Carte et Carousel fournissent cet état à leur story. Une Liste à déclenchement
compilé fournit son calendrier sous forme d’`eventimes`. Le
[test d’export Elcé](../src/mods/learning/persistence/server/learning-scenario-exporter.test.ts)
exerce le paquetage compact avec des Listes en Section, Carte et Carousel.

Les actions et gardes conservés par le scénario compact utilisent les fonctions
top-level nommées exportées par
[`scenario-functions.ts`](../src/builders/scenario/scenario-functions.ts).
Les gardes `PAGE_ACCESS` et `PAGE_EXIT` utilisent ces mêmes fonctions en
lecture normale et dans le scénario compact. Le mode Auteur lie ces gardes
à son instance de preview pour appliquer ses dérogations de navigation.
Les closures propres à ce mode restent dans la preview. Les
[tests du builder](../src/mods/learning/reading/learning-scenario-builder.test.ts)
vérifient cette différence d’accès et de sortie.

L’export fournit des ressources. Il n’appelle ni le loader ni
`runtime.initialize()`, ne démarre pas la lecture et ne sérialise pas la
progression du test auteur. À la consommation, `loadSightyPackage({ root })`
prépare le paquet depuis le loader inclus ; l’application appelle ensuite
explicitement `runtime.initialize()` au moment de créer les occurrences.

La route `POST /api/exports/sighty` reçoit un formulaire multipart. Elle
valide le document et les octets transmis, appelle l’exporteur Sighty, puis
renvoie `application/zip` avec un nom de téléchargement dérivé du projet. La
route ne persiste ni document ni média. Le navigateur démarre le téléchargement
`<nom-du-projet>.sighty.zip` seulement après réception d’un ZIP valide ; il
annonce l’attente, le nom du fichier ou l’erreur à l’aide d’un état accessible.
Un document ou média invalide, ou une erreur de paquetage, n’entraîne pas de
téléchargement partiel.

Les deux mods utilisent les capacités partagées de `core/export/` pour lire
uniquement les médias référencés, contrôler leur taille, soumettre le formulaire
et valider le type ZIP ainsi que le nom transmis. Le téléchargement commun
retire son lien temporaire après le clic et révoque son Object URL après une
seconde. Les messages et les routes restent fournis par chaque mod.

## Preuves

- [`learning-scenario-exporter.test.ts`](../src/mods/learning/persistence/server/learning-scenario-exporter.test.ts)
  vérifie le manifeste Sighty, toutes les scènes directes, un paquet CodPlay
  intact, la CSS du Carousel de page, la CSS du layout, les octets du média,
  l’absence de chemins temporaires, le loader, le manifeste de distribution,
  le nom `elce-engine.js`, l’unicité des fichiers runtime, la résolution du CLI Sighty par son
  entrée de package, les imports relatifs vers l’unique `codplay.js` et
  l’absence de copies runtime dans les scènes. Il contrôle aussi la scène
  compilée, l’absence des documents et constructeurs auteur dans le scénario
  livré, et l’absence de code de construction dans les modules compacts de
  fonction. Il vérifie que `runtime/elce-engine.js` ne contient pas la table de
  couleurs ACE, ainsi que le refus d’octets manquants pour un média utilisé.
  L’export complet s’exécute avec un répertoire de travail temporaire situé
  hors du dépôt.
- [`scene-functions.test.ts`](../src/mods/learning/integration/scene-functions.test.ts)
  vérifie les straps Question, formulaire, Carousel et agrandissement avec des
  paramètres de scène fournis par l’état et les événements.
- [`learning-sighty-export-client.test.ts`](../src/mods/learning/persistence/learning-sighty-export-client.test.ts)
  vérifie l’envoi du document et des médias référencés ainsi que le traitement
  des erreurs.
- [`export-transport.test.ts`](../src/core/export/export-transport.test.ts) et
  [`browser-download.test.ts`](../src/core/export/browser-download.test.ts)
  vérifient l’absence de source pour un média référencé, l’échec de lecture, la taille
  incorrecte, les erreurs HTTP, les réponses non ZIP, le nom manquant et la
  libération de l’Object URL.
- [`sighty-export-api-controller.test.ts`](../src/server/export/sighty-export-api-controller.test.ts)
  vérifie la réponse ZIP et l’absence d’écriture de persistance.
- [`learning-project-application.test.tsx`](../src/mods/learning/authoring/learning-project-application.test.tsx)
  vérifie le bouton à droite de la barre de titre, son action, son état occupé
  et l’annonce du téléchargement. Pendant que la génération Sighty reste en
  attente, le test crée une page par l’interface : l’accès reste actif et le
  snapshot d’export demeure celui pris au démarrage ;
  [`learning-workspace.test.tsx`](../src/mods/learning/authoring/learning-workspace.test.tsx)
  vérifie qu’il n’est plus rendu dans la barre de commandes responsive.
- Safari, le 20 octobre 2026, sur `http://localhost:5175`, exporte le Projet 1
  depuis l’interface avec ses deux médias référencés : les deux lectures
  média répondent `200`, puis `POST /api/exports/sighty` répond `200` avec un
  ZIP de 476 051 octets, `Content-Disposition: attachment; filename="Projet-1.sighty.zip"`
  et `Cache-Control: no-store`. L’interface annonce le téléchargement et la
  console ne contient pas d’erreur. Cette requête ne déclenche aucune
  sauvegarde du document.
- [`learning-scenario-exporter.test.ts`](../src/mods/learning/persistence/server/learning-scenario-exporter.test.ts)
  ouvre l’archive Sighty Learning réellement générée, la transmet au packageur
  SCORM et ouvre l’archive SCORM produite. Le test Quiz Hunt
  [`quiz-hunt-sighty-exporter.test.ts`](../src/mods/quiz-hunt/persistence/server/quiz-hunt-sighty-exporter.test.ts)
  ouvre son export réel et vérifie les références de fonctions compactées par
  identité, y compris les callbacks `onReset` des scènes.
- Les 385 tests Elcé passent sur l’exécution complète et le rerun des tests
  d’intégration qui ouvrent un serveur local ; le typecheck et le build passent.
  Le parcours visuel
  Sighty/CodPlay sur Demo 5 — préparation sans occurrence, initialisation,
  défilement, navigation, réponse au quiz, remise à zéro puis réinitialisation
  — est décrit dans la [spécification de la démo](../../demos/specs/sighty-export-demo-spec.md).
