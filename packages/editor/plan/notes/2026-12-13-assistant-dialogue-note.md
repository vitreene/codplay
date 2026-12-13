# Assistant de dialogue pilotant Editor — note de réflexion

Note d’exploration : rien ici n’est un contrat ni un plan accepté. Les
décisions de l’utilisateur sont signalées comme telles ; le reste est une
proposition à discuter.

## Intention

Un bot de discussion à qui l’auteur demande, par dialogue, de créer des effets
d’apparition, de placer ou modifier du texte de soutien à une voix, etc. Il
agit sur le document par une facade, comme un auteur de plus.

## Études existantes à prolonger

- [Pilotage IA — WebMCP, Elcé, Editor](../../../../prospective/pilotage-ia/2026-11-18-pilotage-ia-webmcp-elce.md) :
  agent par dialogue sur les deux éditeurs, indépendance au focus, résultats
  des façades, état périmé, inspection visuelle, reconstruction depuis une
  vidéo (§ 6).
- [Finalisation d’Editor](./finalisation/synthese.md) : le bot prolonge les
  étapes 7 ([préconstruction depuis un scénario](./finalisation/preconstruction-projet-scenario.md),
  le profil scénariste) et 8 ([pilotage par MCP](./finalisation/pilotage-mcp.md)).
- **Le document appartient à Elcé** : Elcé pilote le projet, Editor est son
  application satellite de scène ; une scène Editor est une page Elcé
  ([pont Elcé–Editor](./finalisation/integration-elce-editor.md)). Le projet,
  la charte (apparence Elcé, palettes, rôles de couleur), le dosage entre
  scènes, les ressources et la vue des textes relèvent donc d’Elcé ; le bot
  d’Editor travaille sur une scène et reçoit ce contexte par le pont.

## Décisions de l’utilisateur (13 déc.)

- **Bot réduit** : en étape principale, le bot se réduit à l’interface de
  dialogue et à l’application des règles. Toute la logique (modèles,
  fourchettes, consignation, conflits, rematérialisation) appartient à Editor.
- **Ordre** : l’ensemble des prérequis identifiés par l’évaluation
  (adaptations A à G ci-dessous) est codé d’abord ; la formalisation des
  requêtes et la mise en place du bot viennent ensuite.
- **Piste retenue : document d’intentions** (comparaison ci-dessous, option 2),
  co-conçue avec l’option 3 (Claude Code + skill + API Editor) pour établir
  les réglages.
- **Lieu** : dans un premier temps, le bot vit dans Editor, pour donner un
  retour immédiat à l’auteur. Le choix d’un transport externe (MCP, Claude
  Code) est prématuré.
- **Mode d’application** : appliquer directement (annulable par tour) et
  proposer un aperçu à valider sont tous deux pertinents. S’il faut choisir,
  la vocation du bot est la **proposition**.
- **Enchaînement avec le son** : la transcription est rapide ; le travail sur
  le bot peut s’enchaîner avec le [plan son minimal](../2026-12-09-son-minimal-plan.md)
  sans attendre un jalon séparé.
- **Modèles de conception et dosage** : le bot doit s’appuyer sur des modèles
  de conception types pour proposer d’emblée des présentations valables, et
  doser la variation (peu ou beaucoup) sur plusieurs scènes d’un même projet.
- **Contexte** : animatiques de présentation — effets d’apparition et
  enchaînements fondés sur un propos.
- **Catalogue à part** : les modèles décrivent des **séquences**
  (enchaînements), pas les animations elles-mêmes. Il est distinct des
  animations préconçues ; sa forme n’est pas encore définie.
- **Entrées fournies par l’auteur** : les médias et les termes à valoriser. Le
  bot ne les invente pas.
- **Phase de mise au point par dialogue** : ajouter ou retirer un terme, réagir
  à des expressions relatives comme « plus dynamique », « moins coloré », « le
  logo plus gros ».
- **Dosage lié au projet** : sur un document long, des parties relativement
  monotones peuvent s’enchaîner avec quelques moments de rupture plus
  dynamiques. L’appréciation revient à l’auteur, selon l’intérêt du contenu,
  que le bot ne peut pas juger seul (manque de contexte).
- **Persistance du modèle** : un modèle appliqué reste attaché au document.
  Changer un média (ou la voix) ne change pas l’intention de l’auteur sur le
  fond : le modèle est conservé et rematérialisé avec les nouvelles entrées,
  jusqu’à ce que l’auteur estime qu’il doit être revu.
- **Retouches manuelles** : les corrections de l’auteur sur les médias, le
  texte et le placement sont ses choix. Certains choix peuvent se contredire
  (un texte placé, puis édité trop long, oblige à modifier sa position) ; le
  dialogue permet de résoudre ponctuellement ces conflits. Côté interface, on
  peut imaginer un système de **consignation** qui protège certains éléments.
- **Consignation par item** : on consigne l’item entier. La maîtrise du
  contenu (médias, texte) appartient déjà à l’auteur ; la consignation ne
  porte que sur les **initiatives du bot** (placement, timing, animation,
  choix du modèle pour cet item).
- **Consignation automatique** : une retouche manuelle de l’auteur provoque la
  consignation de l’item ; la déconsignation est un geste de l’auteur.
- **Dosage par fourchettes** : déterminer le dosage demandera beaucoup
  d’essais. Les variations portent sur les types d’animatiques, leur nombre,
  leur intensité… Le dosage se fait dans des fourchettes de valeurs.
- **Deux profils d’utilisateurs** portent les décisions (ruptures, termes,
  indications de motion) par des voies différentes :
  - le **scénariste** a préparé son projet et se fait aider pour la
    réalisation. Il peut fournir un texte qui sera repris en STT, ou déjà
    pré-enregistré, sur lequel des **didascalies** sont portées comme
    indications de motion ;
  - le **client**, utilisateur peu spécialisé, est aidé pas à pas, avec
    beaucoup de changements de décision : c’est le **dialogue** qui porte les
    décisions.

## Façons de coder le bot (comparaison)

La différence décisive : qui décide des opérations, le LLM (boucle d’outils)
ou Editor (qui applique un document d’intentions rempli par le LLM).

| # | Option | Pour | Contre |
|---|---|---|---|
| 1 | Agent à outils dans Editor | Souple | Prérequis les plus lourds (tour = Undo, préconditions par outil, résultats), moins prévisible |
| 2 | **Document d’intentions** : à chaque réplique, le LLM reçoit le document courant (termes, modèle, dimensions, ruptures) et en rend une version validée par schéma ; Editor la matérialise | Bot réduit au dialogue ; une réplique = une transaction = un Undo ; testable sans LLM, reproductible par seed ; un appel par réplique | Le bot n’agit que dans ce que le document sait exprimer (voulu) |
| 3 | Claude Code / Agent SDK + skill + API Editor | Rien à construire côté interface ; banc d’essai immédiat ; étape 8 de la synthèse | Retour hors d’Editor ; l’API écrit par `PUT` sans historique ; pas pour un client |
| 4 | WebMCP | Outils dans la page | Chrome en essai, WebKit opposé |
| 5 | Managed Agents | Pas de boucle à écrire | Bêta, coût de session, aller-retour par outil |
| 6 | Modèle local navigateur | Gratuit, privé | Qualité française à mesurer, poids |
| 7 | Sans LLM, vocabulaire fermé | Déterministe | Scénariste à balisage seulement, pas le client |

**Retenu (utilisateur)** : option 2, co-conçue avec l’option 3 pour établir
les réglages (format du document d’intentions, modèles, fourchettes,
dimensions) avant tout code de bot. Combinaisons possibles ensuite : option 7
pour les didascalies balisées, petit modèle pour les répliques simples.

Conséquence sur les prérequis (à reporter au plan) : le regroupement d’un tour
de plusieurs outils, les préconditions par outil et le retour de résultats au
LLM s’allègent ; le modèle appliqué, la consignation et la rematérialisation
deviennent le cœur, avec le document d’intentions comme entrée.

## Principe proposé : outils typés sur le modèle, pas pilotage de l’UI

> Section écrite pour l’option 1 ; reste valable pour la lecture
> (`describeScene`) et pour l’option 3.

- Piloter l’interface (captures, clics) est lent, fragile et rejoue des gestes
  que la machine traite comme des interruptions.
- Le bot reçoit des outils typés qui passent par la même couche que l’UI :
  [EditorActionsFacade](../../src/app/facades/editor-actions-facade.ts) route
  les intentions vers l’acteur XState ; l’union `Command`
  ([types.ts](../../src/app/controller/types.ts)) est déjà un vocabulaire typé
  traduisible en schémas d’outils.
- `PUT /api/scenes` est écarté : il contourne la machine et l’historique et
  change la scène active.

## Facade d’intentions (proposition)

La facade actuelle mêle intentions (`createItem`, `setItemTransition`,
`runTransaction`, `undo`) et gestes UI (`pressBlockMove`,
`beginAuthorGesture`, `toggleOffsetGesture`). Le bot ne voit que les
intentions, regroupées en peu d’outils de haut niveau :

| Outil | Rôle |
|---|---|
| `describeScene()` | Résumé compact : items (label, type, intro/outro, zone), stories, sélection |
| `describeProject()` | Contexte de projet fourni par Elcé via le pont : scènes, modèles déjà employés, charte, dosage |
| `listTranscript(fromMs, toMs)` | Phrases et mots horodatés (cues du plan son) |
| `listSequenceModels()` | Catalogue des modèles de séquence disponibles |
| `applySequenceModel({ model, media, terms, cues, dimensions })` | Matérialise un modèle en une transaction |
| `adjustDimensions({ target, changes })` | Mise au point relative (« plus dynamique », « logo plus gros ») |
| `addSupportText({ text, cueStart, cueEnd, zone, style })` | Texte calé sur des cues |
| `setAppearance({ item, role, transition })` | Transition du catalogue `ChoosableTransitionKey` |
| `editText`, `moveItem` | `assignContent`, `attachItem` / décor |
| `undoLastTurn()` | Annule le dernier tour du bot |

Règles envisagées :

- Items désignés par label ou par la sélection, jamais par id inventé ;
  ambiguïté renvoyée comme erreur lisible.
- Choix dans des catalogues fermés (transitions, animations préconçues,
  easings, polices, zones) ; pas de CSS libre ni de px.
- Le calcul déterministe reste dans le code (temps depuis les cues, géométrie) ;
  le LLM décide découpage, emphase, choix de modèle et style.
- Un tour du bot = une transaction = une entrée d’historique.
- Mode proposition : la transaction est d’abord matérialisée en aperçu
  (document copié, comme le texte en cours de frappe) puis validée ou rejetée.
- Validation à la frontière (schémas) ; une erreur revient au modèle, qui se
  corrige (boucle ReAct).

## Modèles de séquence et dosage (piste à approfondir)

But : que la première proposition soit déjà présentable, et qu’un projet de
plusieurs scènes ne répète pas mécaniquement la même présentation.

### Modèles de séquence (catalogue à part)

- Un modèle décrit un **enchaînement** sur un propos : ordre d’entrée des
  médias et des termes, rythme par rapport à la voix, rôles (terme valorisé,
  média principal, logo, soutien), recouvrements et sorties. Il **référence**
  les animations du catalogue existant sans les redéfinir.
- Exemples à éprouver : mot-clé isolé, accumulation progressive de termes,
  média puis légende, révélation d’un chiffre, rupture plein cadre.
- Matérialisé par du code à partir des entrées fournies (médias, termes,
  cues de la voix), pas improvisé par le LLM.
- Variantes : chaque modèle expose des paramètres bornés (placement, rythme,
  famille de transitions, taille relative des rôles).

### Entrées et mise au point par dialogue

- L’auteur fournit les médias et les termes à valoriser ; le bot repère dans
  le transcript où ils tombent, choisit un modèle et propose.
- Les expressions relatives se traduisent en déplacements de paramètres
  nommés, appliqués à la proposition courante plutôt qu’en régénération :
  - « plus dynamique » → rythme plus serré, transitions plus marquées,
    davantage de mouvement ;
  - « moins coloré » → charte de couleurs atténuée ;
  - « le logo plus gros » → taille du rôle logo.
- Proposition : un petit ensemble de **dimensions** (dynamisme, couleur,
  densité, taille par rôle) lisibles par l’auteur ; chaque réplique du dialogue
  modifie une ou deux dimensions et l’aperçu se met à jour.
- Ajouter ou retirer un terme modifie l’entrée ; le modèle est rematérialisé.

### Modèle appliqué, objet du document

- Le document garde l’application du modèle : le modèle choisi, ses entrées
  (médias, termes, cues), ses dimensions et les items qu’il a produits.
- Changer un média, un terme, la voix ou une dimension rematérialise le même
  modèle ; l’intention est préservée.
- Seul l’auteur décide de revoir le modèle (en changer ou s’en détacher).

### Retouches, conflits et consignation (proposition)

- Une retouche manuelle (média, texte, placement) est une **surcharge** de
  l’auteur posée sur ce que le modèle produit ; la rematérialisation la
  conserve.
- **Conflit** : quand une surcharge et une autre décision deviennent
  incompatibles (texte allongé qui déborde de sa zone, média remplacé d’un
  autre format), le code détecte le conflit et le bot le **pose en question**
  dans le dialogue, avec une ou deux options ; il ne tranche pas en silence.
- **Contenu** : le bot ne réécrit jamais de lui-même un média ou un texte ;
  il le propose et l’auteur décide (déjà acquis, hors consignation).
- **Consignation** : un item est consigné par une retouche de l’auteur et déconsigné par un geste de l’auteur. Le bot ne prend plus
  d’initiative sur cet item ; s’il le juge nécessaire, il le signale et
  demande la levée de la consignation. Les gestes de l’auteur ne sont pas
  concernés.
- La consignation est visible dans l’interface (marque sur l’item, levée en
  un geste) et dans `describeScene()` pour le bot.

### Dosage lié au projet

- **Charte de projet** : ce qui reste constant (polices, couleurs, familles de
  transitions) pour que la variation reste cohérente.
- **Profil de dosage** : propriété du projet. Une base relativement calme sur
  la majorité des parties, et des **moments de rupture** plus dynamiques.
- **L’auteur désigne les ruptures** (et leur intensité) ; le bot ne juge pas
  l’intérêt du contenu. Il peut proposer des emplacements candidats (début de
  partie, chiffre, changement de sujet) que l’auteur retient ou non.
- **Fourchettes (proposition)** : le code porte des fourchettes par variable
  de dosage — types d’animatiques admis, nombre par partie ou par minute,
  intensité — distinctes pour la base calme et pour les ruptures. Le bot (ou
  le tirage seedé) choisit **dans** les fourchettes ; il ne les franchit pas.
  Partage des rôles : le code garantit les bornes, le LLM choisit selon le
  propos et le dialogue.
- **Calibrage par essais (proposition)** : les fourchettes sont des réglages
  de configuration lisibles et faciles à modifier, pas des constantes enfouies.
  Un banc d’essai génère plusieurs variantes d’un même projet (seeds
  différentes, fourchettes différentes) pour les comparer et ajuster les
  bornes.
- **Mémoire du projet** : `describeProject()` donne au bot, depuis Elcé, les
  modèles et variantes déjà employés, pour éviter la répétition mécanique sur la base
  calme.
- **Hasard** : selon la règle du dépôt, toute variation pseudo-aléatoire part
  d’une seed éditable et stable, pour que les propositions soient
  reproductibles.

### Deux voies d’entrée des décisions (proposition)

- Les deux profils produisent les **mêmes données d’intention** : termes à
  valoriser, ruptures et leur intensité, indications de motion, dimensions.
  Seule la source diffère ; le bot et les modèles de séquence n’en lisent
  qu’une forme.
- **Voie scénariste** : le script annoté est une entrée. L’alignement
  script ↔ voix (STT ou enregistrement existant) place chaque didascalie dans
  le temps ; le bot les traduit en ruptures, termes et choix de modèle, puis
  propose l’ensemble. Le dialogue sert surtout à corriger.
- **Voie client** : pas de script préalable ; le bot pose les questions, propose,
  et chaque réplique met à jour les données d’intention. Les changements de
  décision fréquents s’appuient sur la persistance du modèle (rematérialisation)
  et sur l’annulation par tour.
- Un même projet peut mêler les deux : un scénariste qui affine en dialogue,
  un client qui colle un texte.

### À déterminer par l’expérience (décision utilisateur)

Prématuré à ce stade : ces points se fixeront par le retour d’expérience en
construisant le projet. Quelle que soit leur forme, le câblage peut être
préparé par avance.

- Forme du catalogue de séquences.
- Forme des didascalies (texte libre interprété ou balisage convenu).
- Variables de dosage et fourchettes ; portée produit ou projet.
- Liste et sens des dimensions de mise au point.

### Câblage préparable par avance (proposition)

Indépendant des formes ci-dessus, qui viennent s’y brancher :

- **Facade d’intentions** pour le bot, au-dessus d’`EditorActionsFacade`,
  avec validation des arguments à la frontière.
- **Lecture** : `describeScene()`, `describeProject()`, `listTranscript()`.
- **Tour du bot** : une transaction, une entrée d’historique ; mode
  proposition (aperçu sur copie du document, puis validation ou rejet).
- **Objet « modèle appliqué »** dans le document : référence de modèle,
  entrées, dimensions, items produits, surcharges de l’auteur ; et marque de
  **consignation** par item.
- **Registres ouverts** : catalogue de séquences, dimensions, fourchettes de
  dosage, lecteur de didascalies — vides ou minimaux au départ, remplis par
  l’expérience.
- **Transport** : panneau de dialogue dans Editor, appel du LLM via le serveur
  Editor (clé côté serveur).
- **Banc d’essai** : variantes seedées d’un même projet pour comparer et
  calibrer.

## Texte de soutien à une voix

Repose sur le plan son minimal (transcript corrigé, alignement forcé, cues par
mot). Parcours : demande de l’auteur → lecture des cues → choix des segments et
du modèle → proposition en une transaction → validation ou un seul Ctrl-Z.

## Adaptations préalables d’Editor (étude du 13 déc.)

Ce qu’Editor doit offrir pour qu’un bot vienne s’y brancher. Chaque point
prolonge un circuit existant ; aucun ne demande de toucher CodPlay.
Décision utilisateur : tous ces prérequis sont codés avant la formalisation
des requêtes et la mise en place du bot.

### A. Agir — prêtes à préparer maintenant

1. **Origine des commandes** : chaque commande porte son origine (auteur ou
   bot). C’est la condition de la consignation automatique (une retouche
   auteur consigne l’item) et de la protection des items consignés.
2. **Résultats des intentions** : la plupart des méthodes de la facade
   retournent `void` (quelques-unes, comme `createStory`, retournent déjà un
   id). Le bot doit recevoir ids créés, erreurs et état obtenu.
3. **Préconditions sur l’état courant** : une proposition calculée avant une
   retouche peut être périmée ; elle est confrontée au document actuel (item
   supprimé, consigné, déplacé) avant application.
4. **Un tour = une entrée d’historique** : `DocumentHistory` enregistre des
   paires avant/après par transaction ; un tour du bot enregistre un seul
   « avant » au début et un seul « après » à la fin, dans la même classe.
5. **Facade d’intentions** séparée des gestes d’interface (voir plus haut),
   écrite une fois pour le bot intégré et pour les futurs outils MCP / skill
   « construction d’une scène Editor ».

### B. Lire — prêtes à préparer maintenant

6. **Résumé de scène** depuis l’état du contrôleur, jamais le DOM : items,
   labels, bornes résolues (résolution existante de l’intégration V2),
   stories, zones, sélection, consignation.
7. **Références stables des contenus** : même besoin que l’
   [échange de textes](./finalisation/echange-textes.md) et la vue des textes
   Elcé ; à concevoir une seule fois.

### C. Temps et voix — dépendent des étapes 3 et 4 de la finalisation

8. **Audio de scène et préparation des voix** : pistes master, transcript
   corrigé, cues ; la segmentation en phrases du
   [module de prétraitement](./finalisation/sous-titres.md) (regroupement
   stable-ts) sert aussi au bot pour découper le propos.
9. **Lien durable item ↔ repère de voix** : aujourd’hui, l’aimantation sur un
   cue n’enregistre que `timeMs` ; seul `Keyframe.markerId` est un lien
   durable. Pour garder un modèle appliqué quand la voix change, ses keyframes
   doivent référencer un repère lié au cue — c’est le « lien commun et calage
   par variante » du [recalage par langue](./finalisation/recalage-reperes-voix.md),
   à faire une seule fois pour les deux besoins.

### D. Modèle appliqué et proposition

10. **Modèle appliqué dans le document** (référence, entrées, dimensions,
    items produits, surcharges) et **marque de consignation** par item ;
    schéma SQLite adapté sans migration de compatibilité avant RC.
11. **Mode proposition** : aperçu d’un tour sur le circuit temporaire existant
    ou application puis annulation au rejet ; l’aperçu ne devient pas une
    seconde persistance.

### E. Observer le résultat

12. **Diagnostics structurels** : débordement de texte (mesure de
    `text-auto-size`, capture affine), chevauchements ; ils alimentent la
    détection de conflits.
13. **Inspection visuelle** à plusieurs instants sur le vrai player : capacité
    à définir (le navigateur ne capture pas le DOM en image par lui-même).

### F. Contexte projet — dépend du pont Elcé–Editor (étape 6)

14. Charte (apparence Elcé), ressources et médias du projet, termes, dosage
    entre scènes et modèles déjà employés arrivent par le pont. Le
    [chutier médias](../2026-12-01-chutier-medias-plan.md) est le préalable
    côté Editor pour « les médias sont fournis ».
15. Avant le pont, un premier essai reste limité à une scène, avec charte et
    dosage donnés dans le dialogue ; aucun projet local n’est créé dans
    Editor (pas de circuit parallèle à Elcé).

### G. Exécution

16. Editor n’a pas de verrou d’édition par fenêtre (contrairement à Elcé) ;
    l’exigence d’indépendance au focus se reposera quand Elcé ouvrira Editor.
17. Une action du bot suit le chemin d’un geste auteur : elle interrompt Play.
18. Relais LLM : route du serveur Editor ; la clé se saisit dans la modale de
    paramètres prévue par le plan son.

## Contraintes du projet

- Entièrement côté Editor : aucun changement de `packages/codplay` requis.
- Fonctionnalité nouvelle : plan accepté, dossier dédié (ex.
  `src/assistant/`), spec après validation navigateur.
- Évaluation : scénarios « prompt → diff de document attendu » rejoués sur une
  fixture propre avec seed fixe, jamais sur une démo.

## Références

Conception d’agents et d’outils :

- Anthropic, *Building effective agents* (déc. 2024).
- Anthropic, *Writing effective tools for agents* (blog engineering, 2025).
- Doc Claude API : *Tool use*, *Structured outputs*.
- Yao et al., *ReAct: Synergizing Reasoning and Acting in Language Models* (2022).
- Model Context Protocol (modelcontextprotocol.io), Claude Agent SDK (étape
  ultérieure).

Applications pilotées par un LLM via leur modèle :

- tldraw : agent starter kit, expériences « make real » (actions typées sur le
  store d’un canevas).
- Figma : Plugin API, serveur MCP Dev Mode.
- CopilotKit (`useCopilotAction`), Vercel AI SDK (tools + Zod).
- Stately `@statelyai/agent` (agents adossés à XState).
- Patron Command (Gamma et al., *Design Patterns*).

Texte calé sur la voix :

- Descript (montage par le texte, agent Underlord), montage par transcript de
  Premiere Pro.
- Whisper (horodatage par mot), WhisperX, Montreal Forced Aligner, aeneas ;
  existant : `whisper/transcribe-to-cues.ts` dans le prototype Eddy (hors
  dépôt) ; dans le dépôt, `packages/authoring/audio-capture/src/elevenlabs/`
  (speech-to-text, forced-alignment, text-to-speech horodaté).

Modèles de conception et variation :

- Gabarits de mise en page des outils de présentation (Keynote/PowerPoint
  Designer, Canva) : propositions immédiates à partir d’un contenu.
- Systèmes génératifs à contraintes et seed (design génératif) : variation
  bornée et reproductible.
