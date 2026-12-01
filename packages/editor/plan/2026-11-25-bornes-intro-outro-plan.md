# Bornes intro/outro : placement, décor et transitions — plan

Statut : **Fixe** (B-1 à B-14). Connaissances et sources : [note de référence](./notes/2026-11-25-bornes-intro-outro-note.md).

## Objectif

Appliquer les contraintes énoncées par l’utilisateur : un item naît à la tête de
lecture (D-NAISS, fait) ; intro et outro sont toujours des KF dont le placement est
hérité de la capsule ou fixé par l’auteur ; une borne n’est jamais entièrement
virtuelle (placement, décor et transition sont trois attributs, chacun hérité ou
fixé) ; une action hors de la fenêtre recale la tête sur la borne la plus proche
(D-HORS-PLAGE) ; les transitions d’apparition et de disparition sont visibles dans
la timeline.

## Décisions

| Id | Décision | Statut |
| --- | --- | --- |
| B-1 | Une borne a trois attributs indépendants : placement (hérité ou verrouillé), décor (hérité ou propre), transition (héritée ou explicite). | Énoncée par l’utilisateur (2026-11-25) |
| B-2 | Forme : `Keyframe.autoBound?: 'intro' \| 'outro'`. Un KF lié porte un décor (et éventuellement une transition) ; son instant est toujours recalculé par la distribution, `timeMs` n’en est que le reflet ; il ne verrouille pas l’enfant. SQLite : colonne `auto_bound` de la table `keyframes` (migration `ALTER TABLE`), comme `rotation_mode`. Vocabulaire : une borne est **implicite** (aucun KF, tout hérité — l’ancienne « borne virtuelle »), **liée** (KF `autoBound`, placement automatique) ou **verrouillée** (KF sans `autoBound`, instant fixé par l’auteur). | Forme et vocabulaire acceptés (2026-11-25) |
| B-3 | Capsule Automation est l’unique propriétaire de la résolution des bornes des enfants : distribution, verrous par borne, transition effective (explicite, défaut de la capsule, fusion aux bords). Une capacité publique et pure, indépendante de l’éditeur (entrées primitives, sans type Editor), réutilisable par un autre éditeur qui appliquerait la même logique ; la timeline et le Builder l’appellent avec les mêmes entrées. `CapsuleDistribution`, `TransitionTiming` et `CapsulePreset` (purs, sans dépendance) passent de `scene-factory` à Capsule Automation. Revient sur la répartition du 2026-07-08, sans recréer un second calcul. | Décidée par l’utilisateur (2026-11-25) |
| B-4 | Une action de l’auteur sur une borne héritée (cadre ou palette) crée un KF lié (B-2) avec un décor propre (copy-on-write) ; le placement reste automatique. Glisser ou double-cliquer la borne la verrouille (matérialisation inchangée, [intégration V2](../specs/editor-v2-integration-spec.md#interaction-des-bornes-de-capsule)). | Décidée par l’utilisateur (2026-11-25) |
| B-5 | D-HORS-PLAGE : recalage dès le début de l’interaction (appui sur le cadre, première modification de la palette) ; la preview suit en direct sur l’item à la borne ; le commit reste à la validation. | Énoncée par l’utilisateur (2026-11-25) |
| B-7 | Fusion aux bords d’une capsule : une borne d’enfant héritée qui coïncide (écart nul) avec la borne de même nom de sa capsule ne reçoit pas de transition par défaut ; la transition de la capsule la couvre. Une transition explicite posée par l’auteur sur cet enfant est conservée : un choix de l’auteur prime sur un défaut. Elle fait partie de la transition effective résolue par l’action 1. | Décidée par l’utilisateur (2026-11-25) |
| B-6 | La timeline montre les transitions d’apparition et de disparition de toutes les bornes en rampe : pleine pour une transition explicite, en pointillés pour une transition héritée. Essai, ajustable à l’usage. | Décidée par l’utilisateur (2026-11-25), forme à ajuster |
| B-8 | Entrer dans une capsule à placement temporel automatique désactive le placement temporel propre de l’item : ses bornes deviennent liées (B-2), leurs décors sont conservés. Une seconde action intentionnelle (glisser ou double-cliquer la borne) le libère en la verrouillant. Un dépôt dans une telle capsule place aussi l’item dans sa zone par défaut ; le temps suit. Une création dans cette capsule fait naître l’intro liée (D-NAISS précisée). Exception : capsule à placement libre, où la règle est sans objet — le mode « Libre » (grille 1 × 1) et sa variante à grille fine (90 × 160, placement par spans), c’est-à-dire les deux modes de placement de la racine (`rootPlacementModeForScene` : `transform`, `fine-grid`). Sortie d’une capsule vers un placement libre : les bornes liées sont figées à leur instant calculé et verrouillées ; l’item ne bouge pas dans le temps. | Décidée par l’utilisateur (2026-11-25) |
| B-9 | KF intermédiaires d’un item dont la fenêtre est recalculée (entrée dans une capsule, redistribution) : ils gardent leur position relative dans la fenêtre, compressée ou élargie à proportion. Un KF aligné sur un label garde ce lien et son instant — les labels sont les cues de texte, les noms de KF et, plus marginalement, les marqueurs auteur (`markerId`) ; s’il sort de la fenêtre, il devient **indisponible** — conservé dans le document, ignoré par le Builder, signalé dans la timeline — et redevient disponible quand il y revient. Il n’est jamais effacé : l’auteur peut le rendre inaccessible le temps de ses manipulations. | Décidée par l’utilisateur (2026-11-25) ; écart : seul `markerId` est un lien durable — la spec des cues dit qu’aimanter un KF sur une cue « ne crée pas de lien durable », et un nom de KF n’est pas un lien ; forme du lien à décider (B-10) |
| B-11 | **Remplacée le 1er déc. (utilisateur) : une capsule distribue son intervalle intro–outro ; les transitions s’ajoutent autour, au rendu seulement ([plan Capsules et zones](./2026-11-25-capsules-zones-plan.md), action 2).** Ancien texte : Fenêtre distribuée par une capsule à ses enfants : sa présence complète, du début de sa transition d’entrée à la fin de sa transition de sortie — qu’elle soit elle-même verrouillée ou héritée. Le Builder ne la déduit plus des KF des enfants (aujourd’hui `[0, dernier KF des enfants]` : des enfants sans KF d’une capsule à 1000–4000 ms sortent à 300 ms). | Décidée par l’utilisateur (2026-11-25) |
| B-12 | La fusion aux bords (B-7) ne s’applique pas à la racine : ses enfants gardent la transition par défaut de la racine, jouée dans le pré-roll. Intervalle de la racine : `[0, max(durée de la scène, dernier KF)]`, sans le pré-roll (1er déc.). | Décidée par l’utilisateur (2026-11-25) |
| B-13 | L’instant d’une borne est celui d’un KF réel : fin de la transition d’entrée pour l’intro, début de la transition de sortie pour l’outro. La timeline affiche une borne héritée à cet instant (aujourd’hui : au début de la transition d’entrée). | Décidée par l’utilisateur (2026-11-25) |
| B-14 | L’ordre de distribution est `scene.meta.capsuleOrder`, pour la timeline et le Builder ; `DisplayConfig.capsuleOrder` disparaît. | Décidée par l’utilisateur (2026-11-25) |
| B-15 | L’instant en millisecondes d’une borne liée est une projection, due en principe au seul Builder et à l’export. Par défaut, elle est écrite dans `timeMs` après chaque commande (façade de commandes, même commit) ; l’éditeur ne devrait pas, à terme, raisonner sur cette valeur. | Décidée par l’utilisateur (2026-11-25) ; cible : étape 4b. Règle dès l’action 3 : tout nouveau lecteur prend l’instant d’une borne dans la résolution (`resolveSceneBounds`), jamais dans `timeMs`. |
| B-10 | Lien durable d’un KF à un label. **Cues de texte** : reporté au chantier des cues (prématuré). **Nom de KF** : deux sens retenus — un KF qui suit un autre KF nommé (prématuré) ; un nom qui sert de repère global sur lequel plusieurs KF s’alignent (à traiter en premier). L’existant fournit déjà un repère global durable : `Marker` (`label`) et `Keyframe.markerId`. Reste à décider, au moment de le traiter, comment un nom de KF devient ou rejoint un tel repère. | Décidée par l’utilisateur (2026-11-25) : cues reportées, repère nommé global en premier |

## Actions (dans l’ordre)

0. Mettre à jour `decisions-a-prendre.md` : le défaut d’échelle des trajectoires est
   corrigé dans le cœur (spec CodPlay « Interpolation de la pose ») ; retirer la
   correction Editor prévue.
1. **Résolution unique des bornes dans Capsule Automation (B-3, B-7). Faite
   (2026-11-25)**, vérifiée par tests (capsule-automation 75, éditeur 608 dont
   `tests/scene-bounds/scene-bounds.spec.ts`), typecheck et build ; contrat :
   [spec de distribution](../../authoring/capsule-automation/specs/capsule-distribution-spec.md)
   §5–§9 et [intégration V2, « Résolution des bornes »](../specs/editor-v2-integration-spec.md#résolution-des-bornes).
   Reste :
   - Safari (2026-11-25, copie « Test bornes (copie) ») : bornes de la timeline aux
     instants résolus ; Seek de 500 à 4600 ms conforme (enfant fusionné caché avant
     la capsule, fondu croisé A→B, sortie avec la capsule). Deux défauts du Builder
     révélés et corrigés : sortie sans valeur de départ après une entrée `cut`
     (existait avec un `cut` explicite) ; capsule imbriquée visible avant son intro.
     **Reste** : Play complet, puis revue manuelle.
   - Bornes parentes de la timeline et points capsule non implémentés : déplacés
     dans le [plan Capsules et zones](./2026-11-25-capsules-zones-plan.md)
     (actions 3 et 5).
   - Écart assumé : un item à un seul KF n’émet plus le `transitionOut` nommé de ce KF
     (son outro est implicite) ; aucune interface ne pose ce cas aujourd’hui.

2. **Modèle (B-2). Fait (2026-11-25)**, vérifié par tests (éditeur 614, dont
   `tests/scene-bounds/linked-bounds.spec.ts` et l’aller-retour SQLite), typecheck et
   build : `Keyframe.autoBound`, migration `20261125120000_add_keyframe_auto_bound`,
   persistance, adaptateur (borne liée), projection B-15 après chaque commande,
   `moveKeyframe` verrouille une borne liée. Specs : modèle de document, persistance
   SQLite, intégration V2. Reste : aucune commande ne crée encore de KF lié (actions 3
   et 3b) ; validation de cohérence (`autoBound` hors canal `pose`, double marque) non
   faite, faute de cas créé par l’interface.
3. **Écriture sur une borne héritée (B-4). Fait (2026-11-25)**, vérifié par tests
   (éditeur 620), typecheck et build ; contrat : [intégration V2, « Interaction des
   bornes »](../specs/editor-v2-integration-spec.md#interaction-des-bornes-de-capsule).
   Décisions de l’utilisateur : la cible est la borne quand la tête est sur son
   instant (un clic sur la poignée virtuelle y place la tête et sélectionne l’item) ;
   une édition de palette crée un KF lié de canal **décor** (la borne reste implicite
   pour le placement), un geste du cadre le KF lié de pose ; KF lié dessiné plein à
   contour pointillé, verrouillé par glisser ou double-clic (`lockKeyframeBound`).
   Safari (2026-11-25, copie « Test bornes (copie) ») : clic sur une borne virtuelle
   (tête placée, item sélectionné, aucune écriture) ; palette → KF décor lié
   enregistré ; geste du cadre → promu en KF de pose lié ; double-clic → verrouillé ;
   Undo/Redo sur ces états ; capsule glissée de 1000 à 1500 ms → entrée liée de B
   réécrite de 2800 à 3050 ms dans le même commit ; persistance au rechargement.
   Reste : revue manuelle.
3b. **Entrée dans une capsule et sortie (B-8, B-9).** Déplacée dans le
   [plan Capsules et zones](./2026-11-25-capsules-zones-plan.md), action 2.
4. **D-HORS-PLAGE (B-5).** Coordination : port en lecture de la fenêtre d’un item
   (action 1). Session Décor : état `gesture.relocating` et édition palette retenue
   jusqu’au seek acquitté.
4b. **Instant en ms des bornes liées = projection (B-15).** Après l’action 4 et
   l’action 2 du [plan Capsules et zones](./2026-11-25-capsules-zones-plan.md), quand
   tous les lecteurs d’une borne liée existent. Commencer par un test qui fait bouger
   une capsule sans réécrire les instants liés. Recenser les lecteurs de `timeMs` qui
   peuvent tomber sur un KF lié (au moins : tri des KF de pose, cibles et seeks du pont
   Décor, sélection au temps de la tête de lecture, segments du Builder, intro du
   copy-on-write `introKeyframe`, bornes dessinées par `track-row` et
   `timelineBoundaryKeyframes` ; tous fautifs quand une outro liée précède l’intro) et les faire
   passer par la résolution ; puis retirer `syncLinkedBoundTimes` de la façade de
   commandes, la projection n’ayant lieu qu’à l’entrée du Builder et à l’export. À
   décider alors : `timeMs` d’un KF lié conservé comme indication ou supprimé.
5a. **Repère nommé global (B-10).** Design à soumettre : relation entre nom de KF et
   repère global (`Marker`/`markerId` existants), alignement durable de plusieurs KF,
   comportement hors fenêtre (B-9).
5. **Transitions dans la timeline (B-6).** `render/track-row.ts` : rampes pour les
   transitions effectives des bornes (action 1). Rejoint le chantier retenu
   « Édition des transitions de KF » (interface d’édition, durée par défaut).

## Invariants

- Documents existants inchangés : un KF sans `autoBound` reste verrouillé.
- Le runtime ne voit que des bornes résolues ; aucune notion de borne héritée dans
  la `SceneDoc`.
- La timeline et le Builder placent toute borne au même instant.
- Copy-on-write (D-C) et naissance à la tête de lecture (D-NAISS) conservés.

## Acceptation

- Tests : résolution unique (timeline = Builder, racine et capsule, ordres, durée
  d’entrée par défaut, fusion : premier enfant à écart nul sans transition propre,
  enfant décalé avec transition héritée) ; KF lié (instant recalculé, décor propre, pas de verrou) ;
  migration SQLite et rechargement ; D-HORS-PLAGE (cadre et palette, bornes
  réelles et héritées) ; rendu des rampes.
- Suite Editor, typecheck, build ; Safari MCP sur une copie de scène : création à la
  tête de lecture, édition sur une outro héritée (décor propre, borne toujours
  placée par la capsule), verrouillage par glisser, recalage hors fenêtre, rampes
  explicites et héritées, Undo/Redo, Play/Seek, rechargement. Puis revue manuelle.
