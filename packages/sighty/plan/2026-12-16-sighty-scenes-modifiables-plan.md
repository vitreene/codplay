# Sighty — ajouter, remplacer et retirer une scène en cours de lecture

## Objet

Permettre à l'application hôte d'ajouter, de remplacer et de retirer une scène
d'un scénario en cours de lecture, sans recharger le reste du scénario.

Le besoin est posé par la [note d'intention](../notes/2026-07-28-sighty-premiere-intention.md) :

- § 1 : « selon ce que l'app demande, Sighty met à jour ou reconstruit une
  scène », avec reprise au temps local de l'ancienne version ou départ de
  zéro ;
- § 6.1 (affichage dynamique) : « remplacer une promotion, changer une valeur
  ou une image, réordonner les vues » ;
- « Le scénario change à chaud, et la modification vient d'en amont » : la
  diffusion ne s'interrompt pas parce que le scénario a changé.

Aujourd'hui, `runtime.mutate` ne porte que sur les vues
([spécification, § 7.5](../specs/authoring-library-spec.md)). Les scènes sont
lues une fois dans le scénario fourni à la création, et la politique `reload`
recompile toutes les scènes depuis ces mêmes sources.

Ce chantier est un préalable à la
[reconstruction d'Elcé](../../elce/plan/2026-12-16-elce-realignement-domaine-plan.md),
dont la preview remplace une scène à chaque geste, et au
[programme d'affichage dynamique](../../elce/mods/plan/2026-11-11-digital-signage-calendar-program-plan.md).

## Exigences

- Une opération sur une scène ne touche que cette scène. Les autres scènes ne
  sont ni recompilées, ni recréées, ni rechargées, et leurs feuilles de style
  ne sont pas réinstallées.
- Le coût d'une opération suit ce qu'elle change, et non le nombre de scènes
  ou de vues du scénario. Le scénario de référence compte 1500 scènes : celui
  d'un document Elcé de 1500 pages.
- Une demande qui regroupe plusieurs opérations (une scène et la vue qui la
  montre) est publiée entière ou pas du tout. Un échec ne laisse ni instance,
  ni montage, ni ressource, ni feuille de style introduits par la tentative
  (règle actuelle du § 7.5).
- Les demandes passent par le coordinateur unique existant
  (`RuntimeOperationCoordinator`).
- Une opération sur une scène est une édition d'auteur, pas un moment de la
  lecture : aucune transition n'est jouée, aucune superposition n'est ménagée
  (note d'intention, § 1).
- Le code est fait de classes, une responsabilité par fichier. Chaque classe,
  fonction et variable importante porte un commentaire JSDoc qui dit ce
  qu'elle tient ou fait, et pourquoi.

## Vocabulaire

- _entrée de scène_ : tout ce que Sighty tient pour une scène : sa source, son
  document, son build, sa feuille de style, son traitement de reset, les
  adresses de ses ressources, son identifiant d'instance de base, son origine
  (directe, différée ou issue d'un paquet) et sa version.
- _registre de scènes_ : la classe qui possède les entrées de scène, indexées
  par clé de scène.
- _demande de mutation_ : une liste ordonnée d'opérations, de vues ou de
  scènes, appliquée en une fois avec une politique de rechargement.

## Opérations

Trois opérations rejoignent l'union `SightyScenarioMutation` :

| Opération | Contenu | Refusée si |
| --- | --- | --- |
| `add-scene` | `sceneKey`, `source` | la clé existe déjà |
| `replace-scene` | `sceneKey`, `source` | la clé n'existe pas |
| `remove-scene` | `sceneKey` | une vue du scénario résultant désigne encore la scène |

`source` accepte les formes d'une ressource de scène (§ 3.2) : un `SceneDoc`,
un descripteur `{ sceneDoc, styleSheet?, onReset? }` ou une source différée.

`runtime.mutate` accepte une opération ou une liste d'opérations. Une liste
est appliquée dans l'ordre, puis le scénario résultant est validé une fois.
Exemples :

- créer une page : `add-scene`, puis `add-view` ;
- supprimer une page : `remove-view`, puis `remove-scene` ;
- modifier une page : `replace-scene` seul.

## Comportement à l'exécution

### Ajouter une scène

Le registre crée l'entrée. Une source directe est compilée immédiatement :
une scène invalide est refusée au moment de la demande, sans attendre son
entrée à l'écran. Aucune occurrence n'est créée tant qu'aucune vue ne
sélectionne la scène. Les ressources sont préchargées à l'entrée de la scène,
comme pour une source différée.

### Remplacer une scène sans occurrence active

L'entrée prend la nouvelle source et sa version augmente. La nouvelle source
est compilée immédiatement (refus au moment de la demande). Le build, la
feuille de style et les ressources de l'ancienne version sont libérés, sauf
les ressources encore employées par une autre entrée.

### Remplacer une scène qui a des occurrences actives

Pour chaque occurrence active de la scène :

1. capturer son état de lecture : temps local, vitesse, lecture en cours ou
   non ;
2. compiler la nouvelle source, préparer ses bibliothèques, précharger ses
   nouvelles ressources, installer sa feuille dans le slot de style de la
   scène (`sighty-scene:<SceneKey>`) ;
3. créer la nouvelle occurrence CodPlay ;
4. la monter à l'adresse de slot de l'ancienne, puis détacher et détruire
   l'ancienne ;
5. fermer la liaison de l'ancienne occurrence (ses événements sont ignorés,
   comme ceux d'une scène sortie, § 4.3) et ouvrir celle de la nouvelle ;
6. appliquer la politique :
   - `preserve` : se placer au temps local capturé, borné à la durée de la
     nouvelle version, et reprendre la lecture si elle était en cours ;
   - `rewind` : partir de zéro.

Les politiques `reset` et `reload` gardent leur définition actuelle : elles
portent sur toute la composition, à la demande explicite de l'hôte.

Les autres occurrences, montées ou non, ne sont pas touchées.

### Remplacer la scène de la vue de départ

La scène de la vue de départ porte les slots où sont montées les autres
occurrences. Après la création de sa nouvelle occurrence, les occurrences
enfants sont détachées de l'ancienne et montées dans les slots de même nom de
la nouvelle, sans être recréées. Un slot absent de la nouvelle version détache
son occurrence, comme une vue retirée.

### Retirer une scène

L'entrée est supprimée : sa feuille de style est effacée, son traitement de
reset oublié, ses ressources libérées si aucune autre entrée ne les emploie.
Aucune de ses occurrences n'est active, puisque la validation refuse une
demande qui laisse une vue désigner la scène.

### Identifiants d'instance

L'option `instanceIds` reste acceptée pour les scènes déclarées à la création,
sans changement pour ses appelants (Elcé, démos). Une scène ajoutée reçoit un
identifiant dérivé par le registre : préfixe du scénario, puis clé de scène.
Pendant un remplacement, l'ancienne et la nouvelle occurrence coexistent :
l'identifiant d'une occurrence porte donc la version de son entrée.

### Ressources

Le registre compte, pour chaque adresse de ressource, les entrées qui
l'emploient. Une adresse est libérée quand ce compte tombe à zéro. Ce compte
remplace le recalcul de l'union des ressources de toutes les scènes
(`pruneUnusedScenes`).

## Réécrire, modifier, conserver

L'état du runtime est aujourd'hui un objet partagé de 34 champs
(`SightyRuntimeState`) que lisent et modifient neuf gestionnaires. Les
données d'une scène y sont réparties entre neuf tables parallèles. Une
modification par scène y est impossible sans toucher toutes ces tables : les
parties qui les tiennent sont réécrites.

| Partie | Sort | Contenu |
| --- | --- | --- |
| `runtime/state.ts` | Réécrit | Les données des scènes en sortent pour le registre ; l'état restant ne tient que la composition, la navigation et le cycle de vie. |
| `runtime/scene-manager.ts` | Réécrit | Remplacé par deux classes : le registre de scènes (entrées, versions, compte des ressources, feuilles) et les occurrences de scène (création, remplacement, destruction). |
| `runtime/mutation-manager.ts` | Réécrit | Demande de mutation en liste ; le retour arrière défait ce que la tentative a introduit, au lieu de copier toutes les tables avant chaque mutation. |
| `scenario.ts`, partie mutation | Réécrit | Catalogue de scènes modifiable et versionné ; cache des sources différées invalidé par clé. |
| `scenario-package-loader.ts` | Modifié | Les scènes d'un paquet deviennent des entrées d'origine « paquet » du registre. |
| `runtime/composition-manager.ts` | Modifié | Montage d'une nouvelle occurrence à une adresse occupée ; re-montage des enfants après remplacement de la scène de départ. |
| `runtime/binding-manager.ts` | Modifié | Fermeture et ouverture de la liaison d'une seule occurrence. |
| `runtime/controller.ts`, `types.ts` | Modifié | Signature de `mutate` ; nouvelles opérations. |
| `navigation/`, transitions, présentation, couplages, événements publics | Conservés | Ils lisent la composition, pas les scènes. |

Le [diagnostic Sighty](2026-11-25-diagnostic-sighty.md) relève trois points
que cette réécriture traverse et corrige :

- S3 : une seule validation, au moment de la demande, pour les références
  d'actions et de gardes comme pour les scènes ;
- S8 : `destroy()` attend ou annule l'opération en cours, une création
  d'occurrence asynchrone ne continue pas sur des instances détruites ;
- la capture de l'état de lecture, écrite trois fois, devient une seule
  fonction, employée aussi par le remplacement.

## Étapes

Chaque étape laisse les tests existants verts.

### 1. Spécification

Mettre à jour [authoring-library-spec.md](../specs/authoring-library-spec.md) :
§ 7.5 (opérations de scène, liste d'opérations, comportement par politique,
scène de départ, ressources), § 4.5 (identifiants d'instance) et § 3.2.

Vérifier par un test sur la façade CodPlay qu'une occurrence enfant se détache
d'un slot (`mount` et son handle) et se monte dans le slot d'une autre
instance sans être recréée
([spécification slot](../../codplay/specs/slot-component-spec.md)). Si CodPlay
ne le permet pas, le chantier s'arrête pour décider de la suite.

### 2. Banc et compteurs

Un scénario de 1500 scènes et 1500 vues. Des compteurs, indépendants de la
machine, pour une demande donnée : builds compilés, occurrences créées et
détruites, adresses préchargées et libérées, feuilles installées et effacées,
reconstructions de l'index des vues. Ces compteurs sont les critères
d'acceptation des étapes suivantes. Le banc mesure aussi le coût actuel
d'une mutation de vue sur ce scénario.

### 3. Registre de scènes

Réécriture de l'état des scènes en registre, sans nouvelle opération : même
comportement, tests existants verts.

### 4. Demande de mutation

Réécriture de la mutation : liste d'opérations, validation unique, retour
arrière par ce qui a été introduit. Les opérations de vue gardent leur
comportement.

### 5. Ajouter et retirer une scène

`add-scene` et `remove-scene`, avec le compte des ressources.

Acceptation : ajouter une scène compile un build et ne crée aucune
occurrence ; la retirer libère ses seules ressources.

### 6. Remplacer une scène

Dans cet ordre : scène sans occurrence active, scène active (`preserve` et
`rewind`), scène de la vue de départ.

Acceptation : remplacer une scène active compile un build, crée une
occurrence et en détruit une ; aucune autre occurrence n'est créée, détruite
ou replacée dans le temps.

### 7. Démo dédiée

Une démo autonome, hors des démos de présentation : une vue fractionnée en
zones ; l'hôte remplace une scène en cours de lecture, en ajoute une avec sa
vue, en retire une autre. Vérification dans Brave.

## Vérification

À chaque étape : les tests de Sighty, les compteurs de l'étape 2, le typecheck
et le build. Avant de clore : la preview d'Elcé et l'export SCORM sur un
projet réel, et les démos Sighty existantes, sans les modifier.

## Limites

- Avec `preserve`, le temps repris est celui de l'ancienne version. Si le
  remplacement change les durées, il ne désigne plus le même moment : c'est
  une approximation, comme le dit la note d'intention.
- `reset` et `reload` restent des opérations sur toute la composition, par
  définition.
- Seul le remplacement sur place est spécifié. L'attente visible avant
  republication et la mise à jour d'une valeur sans rechargement de la scène
  sont d'autres méthodes de mise à jour, hors de ce chantier : elles
  s'examinent avec Elcé après les tests, et donnent lieu, si besoin, à un
  complément de ce plan.
- Une opération de vue reconstruit aujourd'hui l'index entier des vues et
  valide tout le scénario. Le banc de l'étape 2 en mesure le coût sur 1500
  vues ; s'il compte pour un geste, l'index devient incrémental dans un
  complément de ce plan.
- Aucune mutation ne porte sur la portée d'un graphe de vues (vue de départ,
  conditions d'accès, route de repli). Un changement de la première page d'un
  chapitre ou du scénario (retrait, déplacement ou ajout en tête) ne s'exprime
  donc pas, et la preview d'Elcé reconstruit alors le lecteur. Décision ouverte :
  ajouter une opération de graphe (`update-graph`, portant le champ changé), ou
  garder ce repli.
