# Elcé — calcul du résultat d’un chapitre Évaluation

## Contrat

`ElceChapterEvaluation.evaluate(questionPageIds, questionResults, threshold)`
calcule le résultat d’un chapitre à partir des identifiants de ses pages
Question et des réponses validées reçues pendant la lecture. Chaque page
Question vaut un point. Une réponse absente ou fausse ne rapporte aucun point.
Le score est le nombre de réponses justes divisé par le nombre de Questions.
Le seuil par défaut est `DEFAULT_EVALUATION_THRESHOLD` (`0.8`), et la réussite
inclut l’égalité au seuil.

Dans la preview auteur, le seuil du chapitre s’applique toujours. En lecture
SCORM, un seuil LMS non nul remplace le seuil auteur pour le résultat et le
garde de sortie du chapitre : `cmi.scaled_passing_score` en 2004 et
`cmi.student_data.mastery_score` en 1.2. Une valeur LMS absente, nulle ou non
numérique laisse le seuil auteur en vigueur. Si un état suspendu contient déjà
un résultat, Elcé le recalcule selon le seuil LMS de la nouvelle session sans
modifier les réponses ni le compteur de tentatives.

Sans Question, le service rend un résultat `score: null` et `passed: null` ;
il n’attribue pas un pourcentage fictif. La prévisualisation auteur et le
passage du chapitre vide restent lisibles et franchissables dans le player.

L’auteur crée un chapitre Évaluation avec l’icône dédiée à côté de la création
d’un chapitre standard dans l’en-tête « Scénario ». La commande conserve le
type dans le document et inscrit les défauts configurés : seuil `0.8`, aucune
limite d’essais et reprise de toutes les Questions. Les chapitres déjà stockés
sans les deux derniers champs utilisent aussi ces valeurs par défaut. Le
chapitre standard est identifié par son icône dossier seule. Le chapitre
d’évaluation se distingue par son icône presse-papiers et reçoit le nom
automatique « Évaluation », sans libellé de type répété dans l’arborescence.
Le titre reste modifiable. Une page Flux créée dans ce chapitre reçoit un BDC
Question initial ; l’auteur peut également ajouter des BDC Texte depuis la
barre de la page. `EditorActionsFacade` transmet les commandes de création au
contrôleur XState sans déplacer ces règles dans la vue. L’icône de la page
ajoute un BDC Résultat qui contient les
deux branches, Réussite et Échec, chacune avec un message et un choix d’action
facultatif dans les options configurées. L’icône d’ajout
est une règle de l’interface auteur ; elle ne crée aucun type de page et
n’ajoute pas de restriction au modèle métier.

Cliquer le chapitre ouvre ses réglages dans la zone centrale. Le seuil auteur
de 80 % est affiché et reste fixe pour ce POC ; un LMS peut lui fournir un
seuil de lecture SCORM prioritaire. L’auteur peut enregistrer une limite
d’essais positive ou laisser le champ vide pour des essais illimités. Il peut
choisir de reprendre toutes les Questions ou seulement celles dont la réponse
est fausse ou absente. Ces valeurs sont conservées dans le document par la
commande `chapter.evaluation.settings.update`.

La commande `bdc.evaluation-result.update` enregistre les deux branches et
leurs actions ; `bdc.evaluation-result.delete` retire le BDC de la page. Le
builder produit deux cartes indépendantes, au preset Carte « Texte court » :
une story et un article par issue, chacun avec le titre de branche, son message
facultatif et son bouton facultatif. Ces éléments sont des enfants directs de
l’article Carte ; les messages et boutons reprennent les classes partagées de
Carte. Chaque racine commence détachée (`move: '@off'`). À l’admission d’une
page portant le BDC, l’action de route Sighty lit l’état d’Évaluation dans son
contexte et envoie à la scène l’événement Réussite ou Échec ; la story de cette
issue déplace sa carte vers `mountPartId`, le repère du BDC dans l’article, et
détache l’autre carte. Cette règle s’applique aussi si une nouvelle tentative
change l’issue affichée. Aucune classe `pending` ni règle `display:none` ne
choisit la branche. Sans Question dans le chapitre, Sighty n’envoie aucun
événement de branche : les deux cartes restent détachées et les autres BDC de
la page continuent de s’afficher.

Dans la preview auteur, le choix Réussite ou Échec permet d’afficher directement
la branche correspondante sur la page Résultat, sans créer ni enregistrer une
réponse, un score ou une tentative. Automatique laisse la route utiliser le
résultat réel. Ce réglage est propre à la session de preview ; il n’est pas
fourni à la lecture exportée. Sans Question, aucune branche forcée ne monte une
Carte.

Dans l’éditeur, les panneaux des deux issues sont disposés l’un sous l’autre,
Réussite puis Échec.

L’éditeur Résultat reçoit ses opérations de branche depuis
`LearningEditorFacade`, qui utilise `ElceEvaluationResultService` pour les
actions disponibles, leur libellé et la mise à jour typée d’une branche. Les
champs Carte continuent d’utiliser les actions partagées de `ElceCardFacade`.
Le composant d’édition ne construit pas de service métier.

Les messages des deux branches acceptent les variables `score`,
`correctCount`, `questionCount`, `passed` et `attempt`. Le panneau Variables ne
les propose que lorsque le message Résultat est ciblé. Le score est un
pourcentage localisé à une décimale au plus, les nombres suivent la locale,
`passed` s’affiche « Réussi » ou « Échoué ». Sighty envoie uniquement les
valeurs définies de la tentative terminée aux atomes inline de la carte
montée. Une valeur absente ne produit aucun événement et son emplacement
reste vide. Zéro et un résultat d’échec sont des valeurs définies. Les
valeurs restent hors du document auteur.
Le contrat portable des tentatives, de la reprise après échec et de la relecture
après succès est décrit dans la
[spécification de la machine d’Évaluation](evaluation-machine-spec.md). Les
actions configurées des branches Échec et Réussite envoient respectivement
Recommencer et Relire. Sighty valide la source, le BDC, la branche et l’état
courant avant de router vers la première Question et d’appliquer la transition
de la machine. La Question masque ses corrections pendant l’Évaluation ; une
relecture après réussite restaure les sélections avec les corrections visibles.

L’action Retour au menu, proposée quand le Sommaire s’affiche à la racine, route
la page Résultat vers le Sommaire racine, que la branche soit Réussite ou Échec.
Elle est toujours autorisée à quitter la page Résultat, ne remet pas à zéro l’état
de l’Évaluation et actualise la présentation. Dans un export limité à un chapitre
SCORM, le Sommaire n’existe pas et l’action est refusée. Elle est vérifiée dans le
lecteur réel par [`learning-player.test.ts`](../src/mods/learning/reading/learning-player.test.ts).

Un paragraphe de message n’est créé que si l’auteur a saisi un message ; un
bouton n’est créé que si une action est choisie. Les commentaires de montage
des messages et actions n’ajoutent pas de balises vides.

`buildScenario` ajoute une garde au passage entre pages : chaque page doit
d’abord avoir atteint son repère bas, et une page Question doit aussi avoir
produit un résultat. La garde de score s’applique au départ de la dernière page
d’un chapitre Évaluation. Les pages précédentes de ce chapitre restent
franchissables après leurs conditions de page ; un chapitre sans Question ne
reçoit pas de score et reste franchissable en prévisualisation auteur.
L’accès auteur direct et l’émission de l’événement de branche pour la preview
sont gérés dans
[`learning-scenario-actions.ts`](../src/mods/learning/reading/learning-scenario-actions.ts) ;
le choix de branche est conservé dans la session par
[`learning-preview-session.ts`](../src/mods/learning/preview/learning-preview-session.ts).

## Tests de référence

[`chapter-evaluation.test.ts`](../src/domain/evaluation/chapter-evaluation.test.ts)
vérifie 4/5 réussi, 3/5 échoué avec une réponse absente comptée incorrecte, et
le résultat sans score d’un chapitre sans Question.
[`scenario-builder.test.ts`](../src/builders/scenario/scenario-builder.test.ts)
vérifie le garde 4/5, 3/5, les conditions de page avant et après validation, le
cas sans Question et l’absence de paragraphes Résultat vides.
[`app-layout.test.tsx`](../src/app/layout/app-layout.test.tsx) vérifie la
création d’un chapitre Évaluation par la commande XState, ses réglages par
défaut, son nom « Évaluation », son icône, l’ouverture du formulaire central et
l’enregistrement de la limite d’essais et de la portée de reprise.
[`document-commands.test.ts`](../src/mods/learning/commands/learning-document-commands.test.ts)
vérifie la conservation du seuil lors d’une modification et refuse une limite
invalide ou l’application de ces réglages à un chapitre standard. Le passage
refusé/réussi par le score cumulé dans le vrai player reste à valider au plan.
La machine métier est vérifiée par
[`evaluation-machine.test.ts`](../src/domain/evaluation/evaluation-machine.test.ts).
Le seuil fourni par le LMS et le recalcul d’un résultat suspendu sont vérifiés
par [`elce-scorm-adapter.test.ts`](../src/scorm/elce-scorm-adapter.test.ts) ;
son effet sur le garde de navigation SCORM est vérifié dans
[`scenario-builder.test.ts`](../src/builders/scenario/scenario-builder.test.ts).
La création, l’édition et le retrait du BDC Résultat sont vérifiés dans
[`app-layout.test.tsx`](../src/app/layout/app-layout.test.tsx) et
[`document-commands.test.ts`](../src/mods/learning/commands/learning-document-commands.test.ts)
; sa compilation CodPlay l’est dans
[`flux-scene-builder.test.ts`](../src/builders/flux/flux-scene-builder.test.ts)
et
[`diapo-scene-builder.test.ts`](../src/builders/diapo/diapo-scene-builder.test.ts).
[`elce-player-composition.test.ts`](../src/mods/learning/reading/learning-player.test.ts)
vérifie par le parcours Sighty/CodPlay que l’issue lue par Sighty au changement
de page monte une seule branche à `mountPartId` dans l’article Flux, pour la
réussite comme pour l’échec.
[`workspace/page-editor.test.tsx`](../src/app/remix/workspace/page-editor.test.tsx)
vérifie dans la page Remix de production l’édition des messages et actions des
branches Réussite et Échec par le service Résultat et la façade XState.
