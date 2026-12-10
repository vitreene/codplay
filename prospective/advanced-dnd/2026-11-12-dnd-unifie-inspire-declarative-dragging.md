# Exploration — DnD unifié, graphe de positions et composants d'interaction

La cartographie initiale du graphe de positions se rapporte à l'état de la
branche `elce`, commit `38bff92f`. Les contrats V2 et plans actifs référencés
ci-dessous font autorité pour cadrer les évolutions.

> Statut : exploration préparatoire. Aucune API, migration ou évolution du core
> n'est décidée. Le périmètre envisagé doit être cadré dans un plan accepté
> avant toute implémentation.

L'exploration immédiate cherche à comprendre, à partir de plusieurs cas,
quelles responsabilités d'interaction méritent un modèle commun et si un
système composite est justifié. Rendre la capacité motion facultative dans le
package est un objectif V3, distinct du refactor DnD actuel.

## Préoccupation et direction

CodPlay possède un circuit identifiable mais incomplet pour les gestes :
capture, commit/replay et présentation FLIP. L'objectif envisagé est d'étendre
les interactions à partir de ce circuit, avec une seule architecture de DnD
pour les opérations existantes et futures. Il ne s'agit pas d'ajouter un moteur
en concurrence avec le DnD de liste.

Dragology sert de référence pour une interaction décrite par ses états futurs
accessibles et par des comportements composables. Son moteur rend ces états
candidats, extrait la position de l'élément déplacé, puis construit une
interaction continue à partir de ces résultats. Cette méthode éclaire les
candidats, la sélection géométrique et la preview ; elle ne fournit pas un
modèle d'épingles nommées, de chaîne cinématique ou de solveur IK. Le papier
signale aussi le coût de construction de l'espace des états candidats et se
concentre sur les gestes de repositionnement. La bibliothèque source cible
React/SVG ; CodPlay conserverait son modèle HTML/SVG et s'inspirerait des
principes pertinents plutôt que de présumer une intégration directe.

Références : [Dragology](https://github.com/declarative-dragging/dragology),
[Declarative Dragging](https://declarative-dragging.github.io/),
[article](https://declarative-dragging.github.io/D2.pdf).

## Précédent CodPlay : le graphe de positions

La démo `flip-stress` sert de scénario haut pour le `move` HTML attendu en
V2.5. Elle combine douze échanges de contenu qui se chevauchent, des parents
en transfert, des conteneurs animés et des cibles qui apparaissent pendant la
scène. Ce scénario fixe une référence de complexité fonctionnelle. Les scènes
plus denses qui disposent de leur propre géométrie peuvent être étudiées avec
un rendu Canvas ou WebGPU.

Ce précédent fournit une base temporelle utile : évaluer des poses affines à un
temps absolu, les composer avec les parents et invalider les captures quand le
layout change. Il ne résout pas la projection de candidats DnD. Le graphe reçoit
des occurrences `move` déjà résolues dans un scénario ; il ne transforme pas le
pointeur en état candidat, ne compare pas plusieurs futurs et ne calcule pas
leur interpolation spatiale.

- [Démo `flip-stress`](../../packages/demos/src/v2/demos/flip-stress/main.ts)
- [Spécification motion](../../packages/codplay/specs/motion-frame-v2-spec.md)
- [Plan de préparation motion](../../packages/codplay/plan/motion-live-discovery-invalidation-plan.md)
- [Plan d'acceptation du runner FLIP](../../packages/codplay/plan/runner-flip-integration-study.md)

## Couplage actuel avec `move`

Le couplage est distribué en couches, et le graphe de poses n'est pas à lui
seul un parseur de `move` :

- `buildMotionGraph()` reçoit des `MotionBoundary` et des `MotionIntent`
  normalisés. Le builder du graphe n'inspecte ni `SceneDoc`, ni action auteur,
  ni journal, ni DOM. Il construit les trajectoires à partir de snapshots et
  d'intentions déjà préparés.
- Le modèle de ces intentions reste lié au placement CodPlay. Il transporte
  `targetReflow`, `targetId`, `targetOrder`, les relations parent/enfant et des
  poses affines HTML. Le calcul sait donc distinguer une pose locale d'un
  changement d'ordre/reflow de cible.
- En amont, `createScheduledMotionIntent()` lit directement `action.move`,
  traduit ses transitions en `ScheduledMotionIntent` et marque un move comme
  pouvant provoquer un reflow. Le `MotionController` du runner HTML produit ces
  intentions à partir des occurrences `move` résolues et déclenche la capture
  géométrique correspondante.
- Il existe déjà un point d'extension : le scheduler peut fusionner une
  transition de pose fournie par un résolveur de materializer. Le runner HTML
  l'utilise pour certains tweens de style qui changent la géométrie, avec
  `targetReflow: false`. Le graphe peut donc traiter certaines poses provenant
  d'actions hors `move`, sans que l'ordonnanceur et la capture cessent d'être
  centrés sur les occurrences et les frontières de scène CodPlay.
- `MotionBoundary`, `LayoutSnapshot` et `HtmlMotionSystem` gardent une
  responsabilité de présentation HTML : capture d'ancres HTML, poses affines,
  snapshots FIRST/LAST, invalidation et commit par le host HTML.

Conclusion provisoire : **les calculs affines et l'interpolation sont
réutilisables comme algorithmes ; le `MotionGraph` complet n'est pas un graphe
générique de futurs candidats**. Ses tracks, frontières, reflow et retarget
ont la sémantique d'une trajectoire temporelle issue du placement `move`. Le
code `motion-pose.ts` offre des opérations de composition et d'interpolation
plus isolées, mais leurs types restent `HtmlPose`. Il faut donc décider quelle
partie géométrique mérite une frontière neutre, sans transporter avec elle les
notions de placement, d'événement ou de capture HTML.

Références de code pour cette lecture :
[`motion-graph/graph-builder.ts`](../../packages/codplay/src/runtime/motion/motion-graph/graph-builder.ts),
[`motion-schedule.ts`](../../packages/codplay/src/runtime/motion/motion-schedule.ts),
[`motion-controller.ts`](../../packages/codplay/src/runtime/runner-html/player-runner/motion-controller.ts),
[`capture-intents.ts`](../../packages/codplay/src/runtime/runner-html/motion-capture/capture-intents.ts),
[`graph-pose.ts`](../../packages/codplay/src/runtime/motion/motion-graph/graph-pose.ts),
[`motion-layout.ts`](../../packages/codplay/src/runtime/motion/motion-layout.ts),
[`graph-finalizer.ts`](../../packages/codplay/src/runtime/motion/motion-graph/graph-finalizer.ts),
[`motion-pose.ts`](../../packages/codplay/src/runtime/motion/motion-pose.ts)
et [`motion/types.ts`](../../packages/codplay/src/runtime/motion/types.ts).

## Trois graphes, trois problèmes de projection

Le terme « graphe » masque ici trois modèles distincts. Leur comparaison aide
à décider quoi réutiliser sans fusionner des sémantiques différentes.

| Système | Structure et calcul | Apport à la refonte | Limite pour une réutilisation directe |
| --- | --- | --- | --- |
| Dragology | Un ensemble d'états métier candidats est rendu par une vue fonctionnelle. Les positions visuelles de l'élément déplacé servent aux comportements : `closest` choisit la cible la plus proche ; `between` triangule les positions avec Delaunay et interpole les vues selon les coordonnées barycentriques ; `vary` minimise l'écart pointeur-cible sur des paramètres continus avec COBYLA. | Le rendu du candidat devient la source de vérité géométrique : les conséquences sur les autres nœuds et leurs liens apparaissent dans la preview. Les opérateurs composent choix discret, glissement continu, flottement et snapping. | Ce n'est pas un graphe d'animation ni de bones. Il faut construire les états atteignables ; le coût croît avec leur nombre et `vary` relance des projections à chaque frame. L'interpolation est visuelle : un aperçu entre états valides ne définit pas automatiquement un état métier valide au dépôt. |
| Rigby2D | Une hiérarchie d'os ordonnée parent-avant-enfant calcule les transforms monde. Après la pose animée, une liste de contraintes les applique selon un ordre explicite et recalcule les branches affectées. L'IK à un ou deux os est résolue analytiquement ; pour deux os, la géométrie utilise la loi des cosinus, le sens de pli, un adoucissement près de la portée maximale et des options de compression/étirement. | Modèle utile pour les poses locales/mondes, les épingles comme articulations, les degrés de liberté et un solveur déterministe de chaîne courte. L'ordre et le mélange rendent les interactions entre contraintes visibles à l'auteur. | La hiérarchie et la liste ordonnée de contraintes ne forment pas un graphe général d'états futurs. Les contraintes successives peuvent dépendre de l'ordre ; le modèle est celui d'un rig, pas celui d'une scène de persos CodPlay ni d'une politique DnD. |
| CodPlay `MotionGraph` | Des frontières chronologiques créent des segments de trajectoire par item. Les attachments portent cible et ordre de placement ; un index relie les cibles aux segments actifs à retargeter. À temps absolu, le graphe résout retargets et keyframes puis compose récursivement avec les parents structurels. | Bonne base pour Play/Seek, la continuité temporelle, les poses imbriquées et les trajectoires `move`. Son index de dépendances et son invalidation ciblée sont des motifs utiles à comparer pour les abonnements d'épingles. | Il ne calcule ni états futurs accessibles, ni choix pointeur→état, ni contraintes arbitraires entre épingles. L'index de cibles sert au retarget de segments actifs lors d'un changement de cible structurelle ; la composition suit `parentItemId`. Les attachments et segments gardent les sémantiques de placement et de présentation HTML. |

Dragology et Rigby ne mettent donc pas en œuvre le même « graphe » : le premier
projette des futurs de modèle pour guider un geste ; le second projette une pose
de rig par hiérarchie et passes de contraintes. CodPlay projette une trajectoire
déjà inscrite dans le temps. Les rapprocher sous une seule structure de graphe
masquerait le sens des nœuds, des liens et de l'évaluation.

### Coût de construction et de lecture

Une comparaison de performance absolue serait trompeuse : les trois systèmes
ne font pas le même travail. On peut en revanche comparer leurs coûts par
opération et identifier les points à mesurer. Pour CodPlay, `B` désigne le
nombre de frontières, `N` le nombre d'items par snapshot, `S` les segments,
`A` les références conservées dans l'index de cibles, et `P` les items présentés.
Pour une track donnée, `Tᵢ`, `Rᵢ`, `Kᵢ` et `Zᵢ` désignent ses segments,
retargets, keyframes et barrières de reset.

| Système | Travail dominant | Échelle déductible ou publiée | Lecture |
| --- | --- | --- | --- |
| CodPlay `move` — préparation | Trie les frontières, construit une timeline de layouts naturels, calcule la portée de chaque frontière, puis résout les poses. La timeline copie sa carte d'items pour chaque état retenu. | Le tri coûte jusqu'à `O(B log B)`. Les parcours complets et copies de cartes contribuent chacun jusqu'à `O(B·N)`. Le nettoyage de l'index entier par ajout de segment peut coûter `O(S·A)`. Ces termes décrivent des opérations du code. D'autres phases, dont les parcours d'ancêtres et la capture du layout, ont leur propre coût. | À chaque frontière, une carte peut être copiée même si seuls quelques items changent. |
| CodPlay `move` — frame et Seek | Présente les items motion, résout récursivement leurs parents avec cache de poses pour la frame, puis cherche segments, endpoints, retargets et keyframes dans les tracks. Le graphe est réutilisé entre les frames et reconstruit quand ses frontières ou barrières de reset changent. | Le cache évite de recomposer plusieurs fois un parent dans une frame. Les recherches temporelles restent linéaires dans l'historique d'un track ; les recherches d'endpoint parcourent aussi le track et le filtrent lorsqu'un reset l'exige. Le coût dominant varie avec `P + Σ(Tᵢ + Rᵢ + Kᵢ + Zᵢ)` pour les items résolus et leurs ancêtres nécessaires. | Le Play courant peut trouver rapidement le segment récent ; un Seek vers un temps ancien situé avant beaucoup de segments postérieurs peut parcourir une grande partie de l'historique. Le graphe n'est pas recalculé à chaque frame, avantage important pour l'animation continue. |
| Dragology | Initialise un comportement en projetant les états candidats ; pendant le geste, exécute ce comportement et, pour `vary`, réévalue des rendus de paramètres. `between` construit une triangulation de Delaunay pour interpoler les vues candidates. | Le papier rapporte, pour son exemple de listes, 512 états : moins de 15 ms par frame avec un coût par frame linéaire, mais plus de 1 500 ms pour initialiser le geste, avec un coût quadratique. Il signale aussi plusieurs appels au renderer par frame pour `vary` et avertit que le layout HTML continu peut être prohibitif. | Excellent expressif pour la preview dérivée d'états futurs ; le prix est déplacé vers leur énumération et leur projection. Le benchmark publié concerne leur démonstrateur SVG et n'est pas comparable directement à un graphe CodPlay. |
| Rigby2D | Recalcule la pose des os parent-avant-enfant, puis applique la liste préordonnée des contraintes. L'IK une/deux articulations fait un calcul analytique court ; le solver met ensuite à jour les transforms descendants concernés. | La passe monde est linéaire en nombre d'os. L'ordre des contraintes est trié et gardé en cache ; chaque contrainte peut déclencher un parcours de branche dont l'implémentation inspecte le suffixe du tableau des os. Le coût d'une frame dépend donc des os, contraintes et branches recalculées, jusqu'à `O(C·N)` dans un cas défavorable. Le projet annonce séparément 200 personnages NILA en 5 ms/frame sur un ordinateur portable à quatre cœurs. | Le coût est prévisible pour un nombre borné de rigs et de contraintes, sans énumération de futurs de scène. Le chiffre de release est une mesure publiée par le projet, pas une comparaison contrôlée avec CodPlay ou Dragology. |

Le [plan d'optimisation du rendu](../../packages/codplay/plan/move-drift-correction-plan.md)
documente déjà des compteurs de lectures et d'écritures DOM pour `flip-stress`
(nommé `flip-list` dans les relevés) et `flip-nested`. Ces relevés donnent un
point de départ pour le rendu. Le temps et la mémoire propres à la construction
du graphe restent à isoler.

### Modèles qui réduisent le travail

| Cas | Modèle à comparer | Travail économisé et limite |
| --- | --- | --- |
| `move` avec reflow HTML, jusqu'à `flip-stress` | Garder les segments temporels. Comparer les cartes complètes à une timeline de changements par item avec des états complets espacés pour le Seek. Délimiter les groupes à mesurer seulement quand leurs dépendances de layout sont connues. | Sur une frontière locale, stocker les poses et relations qui changent au lieu de recopier la carte. Cela économise de la mémoire dans la timeline. Le coût de mesure et de comparaison des snapshots reste entier tant que le producteur fournit des cartes complètes. Un état complet espacé borne le nombre de changements à relire au Seek. Les effets de layout peuvent traverser plusieurs conteneurs. |
| Déplacement avec géométrie déjà connue | Piloter la pose ou la cible directement pendant la capture du pointeur. Le `move` géométrique est une sortie possible pour rejouer une trace réduite compatible. | Évite les mesures de layout pour les objets dont la scène fournit la géométrie. |
| Réordonnancement dans une liste de géométrie connue | Déduire le slot à partir du pointeur et des bornes ordonnées des items, puis calculer la preview de cet ordre. Une liste unidimensionnelle à pas fixe permet un calcul direct. Des bornes variables et monotones permettent une recherche dichotomique après préparation. | Évite de projeter l'ensemble de la liste pour chacun des ordres candidats. La mise à jour des items qui changent de slot peut encore toucher une plage de la liste. Une disposition qui varie avec chaque candidat demande une projection plus riche. Le rendu spéculatif de Dragology reste une référence pour ce cas. |
| Liens et attaches | Calculer les épingles depuis les matrices de présentation. Utiliser un index des liens par nœud si les mises à jour sont locales. Pour les attaches en chaîne, propager les changements dans l'ordre des dépendances de pose. | Le déplacement d'un nœud portant trois liens directs demande de recalculer la géométrie de ces trois liens. Un parcours simple de tous les liens peut suffire si leur nombre est faible ou si presque tous bougent. |
| Bras articulé court | Appliquer une contrainte locale à partir d'une cible et de deux longueurs, puis propager les poses obtenues. | Le calcul analytique pour une ou deux articulations a une taille fixe. Le travail de propagation dépend des descendants. `vary` est une référence pour une relation pointeur–état qui demanderait une recherche générale. |

Pour le `move` HTML, le premier gain à vérifier est la suppression des copies
du layout naturel quand les changements sont locaux. Si les recherches dans
l'historique dominent le Seek, comparer un index des intervalles de présentation
à la recherche actuelle. Un tri des débuts de segments seul ne suffit pas
pour distinguer les chevauchements et les fins de segments. Les deux pistes se
jugent sur les mêmes poses aux mêmes instants, avec et sans historique de
lecture, y compris au reparentage, à l'apparition de la cible, au retarget et
au resize.

Un rendu Canvas 2D ou WebGPU peut exploiter des poses calculées dans un repère
commun pour les diagrammes denses. Avec une géométrie fournie par la scène, le
calcul s'affranchit des mesures de layout HTML pour cette surface. WebGPU peut
en plus grouper le dessin de primitives nombreuses. La sélection des cibles et
la propagation des poses ont leur propre coût. Passer au GPU se juge sur le
coût du dessin et des transferts de données de cette surface.
[Spécification WebGPU](https://www.w3.org/TR/webgpu/).

### Ce qui paraît réutilisable

La composition affine et la projection de points locaux sont les primitives
communes, déjà disponibles dans ACE. L'interpolation d'une trajectoire à une
progression donnée peut servir à la présentation d'une transition. Le choix
d'un état à partir du pointeur reste une opération du DnD.

La projection DnD devrait demander au modèle de produire les poses dérivées
d'un candidat — épingles, liens, attaches et contraintes inclus — puis fournir
les repères pertinents au comportement qui choisit ou interpole le preview.
Après le dépôt, le fait canonique permet de recalculer la même scène au Seek ;
le graphe temporel existant reste alors le présentateur des transitions qui
ont une durée. Le solveur de bones se place dans le calcul de pose, pas dans la
composition des comportements DnD.

La faiblesse du modèle actuel au regard de ces nouveaux cas est l'absence d'une
frontière entre état candidat, projection géométrique et évaluation temporelle,
ainsi que d'un graphe d'abonnements à des repères locaux. Ce n'est pas une
lacune du contrat initial de `move` : celui-ci sait suivre des parents
structurels et retargeter des trajectoires quand leur cible de placement
change. Un candidat Dragology peut changer plusieurs propriétés ou la structure
d'une scène ; un solveur Rigby modifie plusieurs transforms dans une pose ; un
segment `move` interpole l'état de présentation d'un item. Les convertir tous
en `MotionBoundary` fictives confondrait candidat, contrainte et temps, et
ferait exécuter les règles de reflow HTML sur des futurs qui ne sont pas encore
validés.

Pour les épingles, le besoin additionnel dépend du sens des relations. Un lien
qui lit deux épingles peut être évalué après ses items propriétaires, dans un
ordre topologique ; le cycle de dépendances structurelles doit alors être
détecté. Une contrainte qui écrit une pose peut rendre les dépendances
cycliques : une résolution récursive simple ne suffit plus. Il faudrait fixer
un ordre de passes, une règle d'itération/convergence ou limiter le modèle à des
chaînes dirigées. L'ordre explicite de Rigby constitue un précédent pour
l'auteur, pas une preuve que ses contraintes convergent dans un graphe
quelconque.

### Graphe possible pour épingles et poses

Les épingles et poses n'ont pas besoin d'utiliser le graphe `move` comme
structure. Leur calcul a une autre forme : prendre les poses de base des items
à l'instant courant, transformer leurs repères locaux en coordonnées monde,
puis recalculer les sorties qui en dépendent. Pour le graphe d'items évoqué,
cela donne un graphe dirigé épingles→liens/attaches. Une modification d'un nœud
marque ses dépendants comme sales ; seules les sorties atteignables depuis ce
nœud sont recalculées. Pour une dépendance sans rétroaction, l'évaluation
topologique coûte `O(V + E)` au premier calcul et `O(Vₐ + Eₐ)` après un
changement local, où `Vₐ` et `Eₐ` sont la fermeture affectée.

Ce graphe de poses consommerait la pose de base fournie par le temps, une
animation ou la preview DnD ; il ne remplacerait pas ces sources. `move` pourrait
continuer à donner la trajectoire d'un item et le graphe d'épingles ferait suivre
ses liens. Pendant un glissement continu, la preview mettrait à jour la pose du
nœud manipulé puis la fermeture dépendante, sans rendre toutes les scènes
candidates. Si le comportement DnD doit aussi choisir entre des cibles ou états
discrets, il peut utiliser séparément une sélection de candidats de type
`closest` ; il n'a pas à réévaluer tout le graphe de pose pour chaque futur si
une projection locale suffit.

Un bone ou une contrainte qui écrit une pose est une autre opération du
résolveur. Une hiérarchie de bones reste un DAG ; l'IK courte de Rigby fournit
un solveur spécialisé. Des contraintes croisées peuvent former des cycles : le
résolveur devra alors choisir entre les interdire, imposer des passes ordonnées
comme Rigby, ou définir une méthode itérative et un critère d'arrêt. Le coût
incrémental du graphe simple ne vaut pas pour ces solveurs tant que cette
sémantique n'est pas fixée.

Cette piste réutilise éventuellement les primitives affines de
`motion-pose.ts` et le principe d'indexation par identités. Elle ne réutilise
pas le stockage en tracks, les frontières temporelles, le retarget de cible ou
les règles de capture HTML de `MotionGraph`. Il s'agit d'une frontière de calcul
à étudier, pas d'une API décidée.

### Conséquence pour l'évolution du modèle

Pour la V2.5, la piste prioritaire est de garder les trajectoires de `move` et
d'utiliser une géométrie directe pour le geste et ses dépendants chaque fois
que la scène la fournit. Le premier cas à comparer est un nœud déplacé par le
pointeur, puis le même geste rejoué depuis sa trace persistée, éventuellement
réduite à un `move`. Les extrémités suivent la pose effectivement présentée
dans un repère commun, couches de transformation comprises. En direct, en
Play et au Seek, les liens sont recalculés à partir des poses du moment.

Une évolution interne de `move` se justifie si `flip-stress` révèle un coût
significatif attribuable à la capture, au stockage, ou à la lecture
temporelle. Chaque cause appelle une modification différente. Les variantes
de calcul direct se jugent sur la latence du geste, le nombre de poses
recalculées et la justesse des attaches.

## Architecture candidate à étudier

La colonne vertébrale à préserver est :

```text
samples de capture
  → comportement d'interaction et poses candidates
  → preview HTML/SVG
  → décision métier au dépôt
  → événement et état CodPlay canoniques
  → replay / Seek et présentation motion
```

Une solution unifiée pourrait remplacer les responsabilités DnD spécialisées
du circuit actuel — politique de cible, comportements et preview — tout en
conservant le journal, la capture et le replay CodPlay. Les opérations de liste
deviendraient un comportement du système commun. FLIP resterait le présentateur
du changement structurel validé ; la propriété de la preview pendant le geste
et sa coordination avec FLIP doivent être décidées explicitement.

Le comportement DnD peut choisir un slot connu pour une liste ou fournir une
pose de contrôle pour un diagramme. Les interactions dont la géométrie dépend
d'un état candidat entier gardent la piste du rendu spéculatif. Le résultat
validé peut ensuite déclencher une transition temporelle.

### Si le circuit DnD actuel est refait

La cible reste un seul circuit DnD pour les opérations existantes et nouvelles.
Si le refactor remplace le circuit actuel, il n'y a pas à faire cohabiter un
module DnD historique et un second module inspiré de Dragology. Dans ce cas,
« adapter une partie » signifie retenir les comportements et principes utiles
dans le circuit refait ; cela ne signifie pas installer une deuxième
implémentation en parallèle. Le travail préparatoire doit identifier ce qui
sera conservé des contrats CodPlay — notamment capture, état canonique, move,
Seek et FLIP — et ce qui sera remplacé dans les politiques de cible et la
preview.

Ce choix supprime le conflit de modules comme contrainte de conception. Le
poids du package et l'optionnalité de la capacité relèvent d'un objectif V3
distinct.

Pour garder les deux objectifs distincts, il faut distinguer l'activation
runtime — ne pas créer le système motion pour une scène qui ne l'utilise pas —
de l'inclusion dans le bundle. Le premier est déjà partiellement vrai ; le
second ne découle pas du seul enregistrement d'une capacité. La séparation du
bundle n'est pas un critère d'acceptation du refactor DnD actuel ; elle sera
reprise en V3.

### V3 : optionnalité du chemin motion dans le package

Le catalogue CodPlay possède déjà un mécanisme de composition pertinent : les
modules peuvent être fournis à la construction de l'engine ou enregistrés sur
`codplay.modules` avant le premier build/load, puis leurs IDs requis sont
dérivés dans `CompiledScene.requirements.modules`. Le catalogue crée une
instance de module par player et signale une capacité absente. Une définition
de composant peut déclarer les modules dont elle dépend. Cette frontière peut
servir à rendre une future capacité d'interaction composable ; cette piste est
réservée à l'étude V3.

Le graphe de positions actuel ne passe toutefois pas par ce catalogue. Le
chemin `CodPlay` → `createInstanceHost` → `HtmlPlayerRunner` importe directement
`HtmlPlayerMotionController`, qui importe capture HTML, scheduling, graphe et
présentation. Le contrôleur n'instancie `HtmlMotionSystem` qu'après avoir
capturé des frontières motion ; c'est une activation paresseuse à l'exécution,
pas une exclusion de ces dépendances du bundle. En outre, les hooks actuels
`RuntimeModuleServiceInstance` participent au cycle player/composants, tandis
que le runner possède directement capture géométrique et présentation :
enregistrer un module seul ne le branche donc pas à ce parcours. Le runner
construit le contrôleur et l'appelle aussi lors de la présentation, du seek, du
reset, du resize, du changement de racine et de la destruction. L'ampleur de
cette couture justifie de traiter l'optionnalité séparément, en V3.

Une lecture statique des imports suffit à établir ce couplage, mais aucune
mesure de bundle produit n'a été faite. Les fichiers de graphe, capture,
présentation et contrôleur examinés représentent environ 5 500 lignes source ;
c'est un indicateur de surface de maintenance, pas une mesure de poids livré.

En V3, il faudra décider si un port léger de capture/présentation suffit à
placer le graphe métier et son adaptateur HTML dans une capacité ou entrée de
package séparée, ou si cela requiert une reprise plus large du runner et des
frontières player. Le catalogue actuel est un point d'assemblage possible,
mais son contrat de module n'expose pas encore ce port runner. Resteraient à
décider la déclaration de dépendance par une scène, un composant ou
l'application, le périmètre concerné (graphe seul ou aussi présentation FLIP),
le comportement des `move` sans cette capacité, et la mesure comparée des
bundles.

La note garde ce constat de couplage comme matériau pour V3, sans faire de la
séparation du package un critère de choix du modèle composite ni du refactor
DnD actuel.

## Hypothèse de composant pouvant remplacer `list`

Le `list` actuel est déjà distribué en responsabilités, malgré son type auteur
unique :

- [`ListComponent`](../../packages/codplay/src/runtime/components/list/list-component.ts)
  ne rend qu'une racine HTML et applique ses services visuels. Il ne crée ni ne
  réordonne ses enfants.
- [`ListCapabilityState`](../../packages/codplay/src/runtime/capabilities/list/list-capability.ts)
  applique la politique d'ordre aux deltas `move` dans la même
  `StructuralTimeline` que la reconstruction et le Seek.
- [`HtmlListDndPreview`](../../packages/codplay/src/runtime/runner-html/list-dnd-preview.ts)
  possède la preview HTML du geste. La fermeture de capture produit ensuite le
  placement logique via `move` et la capacité `list`.

Le remplacement visuel est donc assez direct : une surface d'activité en
HTML/SVG peut prendre la place de la racine `list`. Le vrai travail est de
transférer la politique d'ordre et la preview vers le circuit DnD commun. Le
parcours actuel de résolution géométrique de cible jusqu'au commit capture
n'est d'ailleurs pas encore certifié de bout en bout par la
[spécification DnD/list](../../packages/codplay/specs/list-dnd-v2-spec.md).

### Composition proposée à évaluer

Une liste fournit une emprise et une cible de collection communes. Cette cible
est sa racine ou, si le markup l'exige, un unique `data-part="items"` pour la
zone des items. Tous les items ordinaires rejoignent cette même cible par
`move` ; la liste n'expose pas un outlet par item et ne dépend pas des instances
ou du markup de ses enfants.

```text
surface de liste (layout HTML/SVG ou composant hôte spécialisé)
  ├─ racine ou data-part="items" (une cible et une emprise communes)
  ├─ politique d'ordre (deltas d'ajout, déplacement et retrait)
  ├─ comportement de glissement (relié à la surface par rel)
  └─ items (persos ordinaires, tous move vers la même cible)
```

La politique d'ordre doit connaître les identités structurelles des items pour
calculer la séquence, mais pas leurs instances, leur type visuel ou leurs nœuds.
Elle consomme les deltas de placement (`mount`, `move`, `unmount`, traduits en
ajout, déplacement et retrait de la collection) et laisse la
`StructuralTimeline` reconstruire l'ordre logique.

Le `layout` core sait déjà découvrir les `data-part` et les exposer au
placement ; il ne publie toutefois pas à lui seul une API d'interaction. Si les
composants actifs doivent appeler des opérations de la surface, le fournisseur
doit exposer un contrat typé via `targetProvider`, puis les consommateurs
peuvent s'y relier par `rel`. `rel` donne une identité et une capacité opaque,
pas un canal générique de communication. Le composant hôte peut être un
composant d'intégration spécialisé si le `layout` seul ne suffit pas.

Les comportements ne doivent pas chacun réimplémenter leur propre capture et
leur propre DnD. Un seul circuit commun reçoit les samples de Capture, résout
les candidats et la preview, puis remet au dépôt un résultat métier qui passe
par les événements et les actions `move` canoniques. Les composants spécialisés
fournissent des règles — zone, contraintes, sélection de cible, IK — au même
circuit. Ils ne changent pas directement le parentage DOM. Les outlets qu'ils
produisent peuvent eux-mêmes recevoir des persos ordinaires par `move`, sans
fabriquer implicitement des sous-persos.

### Frontière à résoudre avant de retirer `list`

La politique `list` vérifiée s'initialise depuis les persos de type `list` et
leurs options `initial.config`. Un `layout` core ne déclare que le module
`markup`, donc un simple remplacement de `type: 'list'` par `type: 'layout'`
ne conserve pas automatiquement `reorderOnMove`, `reorderOnAdd`,
`reorderOnRemove`, ni les règles explicites `first`/`last`. La composition devra
soit généraliser cette politique à la cible commune de la collection, soit
introduire une règle d'ordre explicite connectée à cette cible ; elle devra
dans les deux cas consommer les deltas d'ajout/déplacement/retrait et continuer
à alimenter la `StructuralTimeline` existante. La résolution de géométrie et
la preview peuvent examiner les items montés pour proposer un slot ; cette
lecture appartient au circuit DnD HTML, pas au composant ou à la politique de
liste.

L'implémentation de `ListCapabilityState` détecte aussi `perso.list` sur un
perso qui n'est pas de type `list`, mais les spécifications ne définissent pas
ce chemin. Il ne faut pas s'appuyer dessus avant d'avoir clarifié et validé ce
contrat.

Piste de remplacement : partir du réordonnancement actuel comme scénario de
référence ; refaire son emprise avec une racine ou un unique outlet `items`, et
faire `move` de chaque item vers cette cible commune ; brancher les
comportements à la surface par `rel` ; enfin remplacer la preview spécialisée
par l'unique DnD commun tout en conservant l'ordre structurel, Capture, journal
et Seek. On pourra ensuite décider si le composant auteur
`list` est supprimé, conservé comme raccourci de composition, ou gardé pour la
compatibilité. Cette décision dépendra aussi des exemples cible/contraintes et
IK ; aucun de ces scénarios ne justifie à lui seul un composant composite
générique.

Références : [parts et outlets de layout](../../packages/codplay/specs/layout-component-spec.md),
[`rel`](../../packages/codplay/specs/third-party-rel-spec.md),
[capacité `list`](../../packages/codplay/specs/list-capability-v2-spec.md),
[DnD/list](../../packages/codplay/specs/list-dnd-v2-spec.md),
[`move`](../../packages/codplay/specs/move-v2-spec.md),
[Capture](../../packages/codplay/specs/capture-v2-spec.md).

## Hypothèse de démonstrateur : bras articulé IK en SVG

Étudier une scène démonstratrice en HTML/SVG où un bras à segments et pivots
ordinaires suit une cible manipulable. Le geste déplacerait la cible ; un solveur
IK calculerait la pose des segments sous contraintes ; les composants visuels
CodPlay rendraient ces poses. Ce démonstrateur servirait à éprouver une
manipulation continue contrainte, la gestion d'une cible, la preview et le
commit/replay dans la même infrastructure DnD.

Le nom et les capacités exactes de la démo Dragology visée restent à identifier.
L'article de référence expose des glissements continus et contraints, mais ne
décrit pas explicitement un solveur d'inverse kinematics. Le démonstrateur IK
serait donc une application CodPlay à concevoir, inspirée des manipulations de
cibles, pas un portage revendiqué d'une fonctionnalité certifiée de Dragology.

Avant de retenir cet exemple, préciser : le modèle cinématique, les degrés de
liberté, les limites articulaires, la gestion des cibles inatteignables, la
reproductibilité du solveur et les contrôles à conserver au dépôt, par exemple
la trajectoire de la cible et le sens du pli. Le replay peut alors redonner au
solveur ces contrôles au temps demandé.

Référence CodPlay : [spécification capture](../../packages/codplay/specs/capture-v2-spec.md).

## Pertinence des épingles et poses pour la refonte DnD

Oui, ce sujet mérite d'entrer dans `advanced-dnd` comme cas de comparaison
pour la refonte, pas comme définition du DnD lui-même. Il devient pertinent
lorsqu'un geste déplace un item ou une cible et que la preview doit montrer
les liens, attaches ou segments contraints qui en dépendent. Le simple suivi
d'un lien pendant une animation, sans interaction, relève du calcul des poses ;
il sert ici à préciser ce que le nouveau DnD doit pouvoir présenter.

L'étude peut donc tester deux questions liées : le DnD sait-il exprimer le
geste, ses états candidats et son résultat persistant ; un calcul de pose sait-il
représenter ces candidats et recalculer les éléments dépendants ? Le contrat
commun éventuel se situe à leur frontière. Il ne faut pas présumer que pins,
bones et règles DnD forment un même module.

Les contrats V2 consultés ne fournissent pas encore un point géométrique local
réutilisable par plusieurs items. Dans `layout`, `anchor` désigne un commentaire
du markup servant de point d'insertion structurel, sans boîte DOM ;
`move.target` désigne une destination de placement ; `rel.target` désigne une
capacité publiée par une intégration. Une épingle de pose aurait son propre
rôle : un repère local transformé par la pose de son perso.

Il est utile de distinguer trois relations, qui pourraient être éprouvées
ensemble sans les ramener d'emblée à une abstraction unique :

| Relation | Fonction | Exemple CodPlay |
| --- | --- | --- |
| Épingle | Point, ou éventuellement repère local orienté, publié par un item. | Un nœud expose son centre et deux points de connexion. |
| Lien | Géométrie dérivée de deux épingles ; ses extrémités suivent les poses de leurs propriétaires. | Une arête SVG relie deux nœuds déplacés. |
| Segment articulé / bone | Transformations autorisées et contraintes entre articulations ; un solveur calcule la pose à partir d'une cible. | Un bras composé de persos ou d'éléments SVG ordinaires atteint une cible. |

Le lien simple recalcule sa géométrie depuis les poses affines résolues de ses
deux extrémités. Une attache rigide applique un décalage local, éventuellement
orienté, à un item suiveur. Un bone ajoute des degrés de liberté et des
contraintes que le solveur doit résoudre. Ces relations géométriques restent
distinctes de la parenté structurelle que `move` modifie. Un lien qui lit des
poses sans les modifier peut former des cycles visuels sans rétroaction ; des
contraintes qui écrivent des poses soulèvent en revanche des questions d'ordre
de résolution ou d'itération. L'ordre et le mélange des contraintes Rigby
fournissent des exemples à comparer pour ce second cas.

Rigby2D sert ici uniquement de référence de vocabulaire et d'algorithmes. Sa
documentation décrit des bones hiérarchiques, des bones de longueur nulle
utilisés comme pivots, puis des contraintes IK, transform, path, physics et
slider évaluées après les transforms animés. Elle expose aussi des choix
concrets pour l'IK : chaîne d'un ou deux bones, direction de pli, douceur près
de l'extension maximale, compression, étirement et mélange avec la pose animée.
Ces exemples aident à cadrer les questions du solveur CodPlay. CodPlay garderait
ses propres données de scène, son cycle de vie et sa persistance ; Rigby reste
une source de référence algorithmique. Le premier cas du graphe n'a besoin que
de repères et de géométrie de lien. Les contraintes physiques, slots, meshes
pondérés, skins et données d'animation demanderaient des cas d'usage distincts.

### Forme auteur à examiner dans `SceneDoc`

> Proposition à relire. Aucune forme auteur n'est arrêtée.

Le perso propriétaire déclare chaque épingle dans `initial.pins`, avec
un nom explicite. Pour tracer un lien, l'auteur recopie ces noms dans
`fromPin` et `toPin`. Cette forme reprend la convention de `move.target`
et de `rel.target` pour les références auteur par chaîne. L'étude devra
fixer la portée dans laquelle les noms d'épingles sont uniques.

Les coordonnées sont locales à la boîte avant transformation. Dans cet
exemple, `100%` sur l'axe X désigne son bord droit et `50%` sur Y sa
mi-hauteur. Les offsets fixes peuvent être exprimés en `cqw`.

```ts
// Extrait de stories.main.persos. Forme proposée.
[
  {
    id: 'node-a', type: 'tag',
    initial: { tag: 'div', pins: { 'node-a-out': { x: '100%', y: '50%' } } },
  },
  {
    id: 'node-b', type: 'tag',
    initial: { tag: 'div', pins: { 'node-b-in': { x: '0%', y: '50%' } } },
  },
  {
    id: 'edge-a-b', type: 'pin-link',
    initial: {
      fromPin: 'node-a-out',
      toPin: 'node-b-in',
    },
  },
]
```

Un groupe articulé peut déclarer ses bones dans un perso optionnel.
Placer `forearm` dans les `children` de `upper-arm` situe le coude à
l'extrémité du bras. Dans cet exemple, il y a un perso visuel par bone.
Chaque clé de `bones` ou de `children` reprend directement l'identifiant
du perso à orienter. La chaîne IK reprend les mêmes noms dans l'ordre des
articulations. `rootPin` indique où commence le bras et `targetPin`
indique le point que la main cherche à atteindre.

```ts
// Autre entrée de stories.main.persos. Forme proposée.
{
  id: 'arm',
  type: 'pose-rig',
  initial: {
    rootPin: 'stand-shoulder',
    bones: {
      'upper-arm': {
        length: '12cqw',
        children: {
          forearm: { length: '9cqw' },
        },
      },
    },
    ik: {
      chain: ['upper-arm', 'forearm'],
      targetPin: 'hand-target-center',
      bend: 'positive',
    },
  },
}
```

`stand` déclare `stand-shoulder` dans ses `pins`. La poignée
`hand-target` déclare `hand-target-center` et reçoit le geste via le
circuit Capture. `upper-arm` et `forearm` sont déclarés dans `persos`
avec leurs visuels. La correspondance directe est une hypothèse pour ce
premier cas où chaque bone pilote un seul visuel. Un besoin de bone sans
visuel ou de visuels multiples demanderait d'examiner cette correspondance.
La fermeture persiste les valeurs de contrôle utiles au replay et peut
les réduire à un `move` de la poignée. À chaque frame, le solveur déduit
les poses de l'avant-bras et du bras à partir de la cible. Une épingle
publiée sur le bras suit la pose résolue.

`pins` serait une donnée commune aux persos si plusieurs types en ont
besoin. `pin-link` et `pose-rig` sont des types candidats. Pour la première
tranche, les références et la topologie peuvent rester stables pendant la
lecture. Le plan devra préciser la portée des références entre stories,
le comportement d'une épingle indisponible et la composition des poses
résolues avec les transformations de chaque perso.

### Raccord possible avec le DnD

La capture du pointeur pilote l'épingle, la pose ou la cible manipulée.
Pendant la capture et pendant son replay, le calcul de pose met à jour les
liens, les attaches et les éléments contraints.

```text
capture → valeurs de contrôle → poses et liens → aperçu
fin de capture → trace persistée, éventuellement réduite
Play / Seek → valeurs de contrôle au temps demandé → poses et liens
```

Le réordonnancement reste un cas distinct : il choisit un candidat structurel
et valide un `move` avec l'ordre de collection. Le déplacement d'un nœud de
graphe change plutôt une pose, puis les liens sont recalculés. Le déplacement
d'une cible IK change un but géométrique, puis un solver produit les poses des
segments. Ces comportements pourraient partager capture, composition du geste,
preview et sortie au dépôt sans partager leur règle de résultat.

La capture V2 fournit les samples et l'état éphémère de session. `trackCommand`
peut demander des actions live déjà déclarées, mais ne reçoit ni temps ni nœud
de présentation. Un calcul de poses épinglées ou contraintes doit donc avoir
une frontière runtime explicitement cadrée au-delà de ce callback. À la
fermeture, `endCapture` peut produire un événement persistant ; les samples
individuels ne sont pas rejoués au Seek. La frontière entre capture,
comportement d'interaction, solveur et rendu reste à définir dans le cadrage
V2.5.

### Réduire une capture pour la rejouer

La trace persistée peut porter les valeurs qui ont effectivement piloté le
geste, par exemple la position du nœud ou celle de la cible IK dans le repère
de scène. Cette trace tient dans la donnée d'un événement de fin. Les liens
et les poses dérivées sont recalculés à la lecture. Le contrat V2 donne la
durée globale de capture, et les enregistrements du pointeur HTML contiennent
quatre coordonnées ou deltas, sans horodatage individuel. Un replay fidèle
au rythme du geste demanderait donc de relever des temps relatifs à la source
ou lors du suivi. Le repère et le temps font partie de la trace à cadrer.

Pour réduire la trace, on peut remplacer une portion par une interpolation
entre deux points conservés si chaque valeur originale de cette portion
reste dans la tolérance à son instant. Les extrémités et les changements discrets que le
geste doit rejouer, par exemple un accrochage ou un changement de cible, sont
des points à conserver. Une pause ou un retour sur ses pas doit rester visible
si le rythme fait partie du résultat attendu. Le démonstrateur
[`stroke-path`](../../packages/demos/src/v2/demos/stroke-path/main.ts)
montre déjà une réduction de points au dépôt pour un tracé statique. Le
critère de fidélité à chaque instant relève de cette étude.

Un glissement rectiligne à vitesse compatible avec la transition peut se
résumer à un seul `move` géométrique. Un chemin avec virages peut aussi entrer
dans un `move` si la forme et le rythme sont représentables par son chemin
et sa progression. Le contrat vérifié parcourt le chemin selon sa longueur
cumulée et l'easing du segment. Si un nœud marque une pause au milieu du
trajet, deux extrémités et une durée globale perdent cette pause. Il faut
garder les valeurs datées correspondantes ou étudier une suite de
transitions. La conversion se décide en comparant la pose et les épingles
rejouées à celles du geste aux mêmes instants.

Le mot « but » couvre ici trois rôles distincts : l'état futur accessible par
le geste, la cible géométrique que le solveur doit atteindre, et la condition
métier qui détermine si l'objectif de récit ou de jeu est satisfait. Une future
logique de buts pourrait lire le résultat canonique du geste et qualifier les
états candidats ; ses règles ne seraient pas portées par les épingles ni par le
solveur. La [note Quest](../quest/2026-10-15-quest-mod-note.md) décrit le
troisième rôle à l'état exploratoire. Le moment où cette logique filtrerait les
candidats, validerait le dépôt ou réagirait au fait enregistré reste à décider.

### Direction d'exploration

Un ordre de validation raisonnable serait : (1) déplacer deux items et vérifier
qu'un lien suit leurs épingles en présentation et au Seek ; (2) attacher un
élément avec un décalage local et préciser quels axes il hérite ; (3) ajouter
une cible manipulable et une chaîne articulée courte, avec ses cas de limites.
Cela teste d'abord la dépendance de pose sans introduire l'IK dans chaque
interaction. Il restera à décider si ces données appartiennent aux composants,
à une capacité de pose partagée ou à un hôte spécialisé, selon le nombre de cas
qui les réutilisent et les materializers visés.

Pour `advanced-dnd`, le scénario le plus informatif est de déplacer un nœud
interactif et d'observer en preview puis au replay les arêtes et attaches qui
suivent ses épingles ; un cas IK peut ensuite éprouver la manipulation d'une
cible et la résolution de contraintes. Le graphe simple n'exige pas de
document de personnage ni de format d'animation spécialisé. La propriété du
calcul de poses reste une décision distincte à instruire si ces cas le
justifient.

Références : [bones et pivots Rigby2D](https://rigby2d.com/docs/bones-and-slots.html),
[contraintes Rigby2D](https://rigby2d.com/docs/constraints.html),
[format et calcul d'un runtime Rigby2D](https://rigby2d.com/docs/runtime-spec.html),
[solveur de pose Rigby2D](https://github.com/jaisurya-dev-art/rigby2d/blob/main/src/core/pose.js),
[performances publiées par Rigby2D](https://github.com/jaisurya-dev-art/rigby2d/releases),
[frontières CodPlay de `move`](../../packages/codplay/specs/move-v2-spec.md),
[poses motion](../../packages/codplay/specs/motion-frame-v2-spec.md),
[parts de layout](../../packages/codplay/specs/layout-component-spec.md),
[`rel`](../../packages/codplay/specs/third-party-rel-spec.md).

La liste des travaux préparatoires est conservée dans le
[plan V2.5](../../packages/codplay/plan/evolutions/v2.5-plan.md#cadrage-du-dnd-unifié).

## Contrats et plans actuels

- [Capture V2](../../packages/codplay/specs/capture-v2-spec.md) décrit les samples live,
  l'état de capture et les sorties persistantes.
- [DnD/list](../../packages/codplay/specs/list-dnd-v2-spec.md) couvre la preview de liste et
  le commit ; le parcours géométrie → fermeture de capture → Seek navigateur
  reste dans le [plan S6](../../packages/codplay/plan/drag-capture-list-s6-validation-plan.md).
- [V2.5](../../packages/codplay/plan/evolutions/v2.5-plan.md) diffère la décision sur des modules DnD/FLIP séparés,
  leurs frontières avec le runner HTML et leur composition. Cette note
  approfondit cette piste sans en faire un contrat ni ouvrir à elle seule une
  migration.

Toute évolution du core reste soumise à un plan accepté et à l'autorisation
explicite requise par les règles du dépôt.
