# Pont de décor — état tenu par des classes, fonction divisée en fichiers

Statut : **Fixe** (l'utilisateur, 11 déc. : « on finit les machines, puis on optimise les fonctions lourdes » ; les machines sont finies). Suite du [plan des machines implicites](./2026-12-11-machines-implicites-plan.md) :
les points 5 et 6 ont sorti de la fermeture les vraies phases ; il reste à ranger ce qui reste.

## Constat (mesuré le 11 déc.)

`createDecorEditorBridge` (`bridges/decor-editor-bridge.ts`) est une fonction de 2143 lignes qui contient 79 fonctions. Elles ne
sont pas séparables parce qu'elles partagent 18 variables `let`, de trois natures :

| Nature | Variables | Écrites par |
| --- | --- | --- |
| Projection courante (5) | `frameTarget`, `authorFramePx`, `displayFramePx`, `frameLogicalValue`, `activeMotion` | `syncSelection`, `previewFrame`, `cancelZoneMovePreview`, `commitMotionPath*`, `commitPlacementAssignment`, `setAuthorFrame`, `activateCommittedMotion`, `activateMotionKeyframe`, `syncMotionOverlay`, `refreshProjectionAfterResize`, `unmountSelectionFrame` |
| Ressources montées sur la scène (12) | `mountHandle`, `capsuleDefinitionEditor`, `selectionFrame`, `blockMoveControl`, `imageFramingControl`, `motionOverlay`, `resizeObserver`, `sceneHost`, `sceneRootContentWidthPx`, `resizeFrameRequest`, deux désabonnements | `ensureMounted`, `mountSelectionFrame`, `unmountSelectionFrame` |
| Temps (1) | `lastKnownTimelineMs` (dernier temps demandé au lecteur ; 79 usages) | deux abonnements (`seek`, réconciliation de la lecture) |

Répétitions qui en découlent : 51 lectures de `machine.getSnapshot().context`, 38 `editedSceneOf(…)`, 16 `resolveTarget(scene, selection, lastKnownTimelineMs)`,
six fois la reprise « contexte, scène, sélection, `syncSelection` », deux fois la remise à zéro des quatre variables du cadre.
Fonctions à plusieurs responsabilités : `syncSelection` (151 lignes), `commitMotionDrop` (172), `commitPlacementAssignment` (117),
`mountSelectionFrame` (147), le gestionnaire `onDecorChange` (78).

## Pourquoi c'est la seconde réduction

Taille de `decor-editor-bridge.ts` (git) : 338 lignes le 17 juil., 980 le 2 sept., 2333 le 28 oct., 3737 le 18 nov. (pic), puis 2504 le 25 nov. après la première
réduction (machine de session, dossier `decor-edit/`), 2138 le 1er déc., 2316 le 11 déc. : elle a regrossi de 180 lignes en dix jours, parce que chaque
règle nouvelle (zones, bloc, graphe, panneau) s'ajoutait à l'unique fermeture, qui seule voyait les variables partagées. La première réduction a déplacé
des phases dans une machine mais a laissé la fermeture ; celle-ci supprime la cause (la fermeture et ses variables partagées). La taille n'est pas le défaut :
elle en est le symptôme (une fermeture à variables partagées, des fonctions à plusieurs responsabilités). La taille n'est jamais un critère d'acceptation ni un test qui échoue ; elle est mesurée de temps en temps, et à l'écriture, comme détecteur rapide du symptôme, et c'est la cause qu'on corrige.

## Décision (utilisateur, 11 déc.)

Les classes JavaScript sont recommandées pour tout aspect métier (par opposition à l'interface), règle demandée explicitement pour l'ensemble du dépôt. Ici :
l'état partagé est tenu par des classes (état et opérations qui l'écrivent ensemble) et la fonction est divisée en dossier et sous-fichiers. Une fermeture dont
plusieurs fonctions écrivent les mêmes variables est un défaut de conception, pas un style.
Une classe regroupe, sur une compétence précise, des méthodes et un état interne, et les offre aux agents (les ponts) qui font la relation entre l'interface et le cœur
logique. Pas de fonction longue à plusieurs responsabilités, pas de fonction d'une ligne évitable (un accesseur qui ne fait que renommer une lecture : la lecture est
faite à l'endroit d'usage), méthodes DRY et KISS ; la logique de l'application repose sur des machines d'état, les façades regroupent les appels de haut niveau.
Métier : `DecorBridgeContext`, `SelectionProjection`, `EditPhase`, `FrameGestures`, `MotionCommits`, `PlacementCommits`, `PaletteEdits`, `SelectionSync`.
Interface et raccord : `SceneOverlays` (ressources du DOM) et `DecorBridgeSignals` (abonnements) ; classes aussi, parce qu'elles gardent des ressources à
démonter, pas parce que la règle les y oblige.

## Invariants

- Aucun changement de comportement, ni d'ordre des appels : un commit traverse le contrôleur et revient de façon synchrone dans le pont
  (`sceneCommitted` → `syncSelection`) ; le registre d'une édition est effacé avant son commit ; les frontières d'édition de la spec ne bougent pas.
- La machine de session reste propriétaire des phases (geste, édition en attente, aperçu, présentation, redimensionnement). Les classes ne copient rien d'elle.
- `createDecorEditorBridge(container, machine, coordination, actions, options)` garde sa signature et son chemin d'import : les tests existants ne changent pas.
- Rien dans `packages/codplay` ni `authoring/selection-frame`. Jamais `getBoundingClientRect` hors des deux cas autorisés.
- Dépendances en un seul sens (couches ci-dessous) : une classe ne reçoit que celles des couches inférieures ; le seul retour (les gestes de la scène) est passé en argument de `SceneOverlays.mount`, jamais par import croisé.

## Structure cible

Dossier existant `bridges/decor-edit/` (même schéma que `scene-player-bridge.ts` + `scene-player/`) ; le fichier d'entrée garde le chemin `bridges/decor-editor-bridge.ts`.

| Couche | Classe — fichier | Possède | Reçoit de la fonction actuelle |
| --- | --- | --- | --- |
| 0 | `DecorBridgeContext` — `bridge-context.ts` | les ports (`machine`, `session`, `controller`, `coordination`, `actions`, `motionGeometry`, `zones`), le temps (`authorTimeMs`) | `document()` (scène éditée + sélection, remplace les 51 lectures), `target(scene, selection)` (remplace les 16 `resolveTarget`) |
| 1 | `SelectionProjection` — `selection-projection.ts` | les 5 variables de projection | `clear()` (remplace les deux remises à zéro), `setAuthorFrame`, `gestureContext`, `motionView`, `presentedFrameForItem`, `toSnapshotPatches`, `storyCanvasPatches`, `gestureAuthorBase`, `activateCommittedMotion`, `activateMotionKeyframe` |
| 1 | `SceneOverlays` — `scene-overlays.ts` | les ressources montées sur la scène (cadre de sélection, contrôle de bloc, cadrage d'image, observateur de taille, deux désabonnements) ; `mountSelectionFrame` les crée une à une et suit l'état des outils | `syncControlSurfaces`, la projection après redimensionnement, `selectionModeFor` |
| 1 | `TrajectoryOverlay` — `trajectory-overlay.ts` | la surcouche de trajectoire (segments, fantômes, transitions) : montage et réponses à ses rappels | `sync` (ex-`syncMotionOverlay`), `publish`/`clear` (ex-`publishMotionGeometrySnapshot`), `setSuspended`, `followTools` |
| 1 | `PaletteMount` — `palette-mount.ts` | `mountHandle`, `capsuleDefinitionEditor` | `ensureMounted`, `syncInspectorPanels`, `selectedCapsuleDefinition` |
| 2 | `EditPhase` — `edit-phase.ts` | rien (lit la machine de session) | les accesseurs `gesture`, `editRegistry`, `pendingTemporaryEdit`, `previewActive`…, `flushNow`, `abortPhase`, `setDecorEditState`, `clearDecorEditState`, `buildTemporaryDecorCommit`, `commitTemporaryDecor`, `reconcileConsumedTemporaryDecor`, aperçus |
| 3 | `FrameGestures` — `commits/frame-gestures.ts` | rien | `startGesture`, `previewFrame`, `commitSelectionFrameDrop`, `commitZoneOffsetGesture`, `cancelZoneMovePreview`, `restoreFrameGestureDecorEdit`, `zoneOffsetPatchForFrameGesture` |
| 3 | `MotionCommits` — `commits/motion-commits.ts` | rien | `commitMotionDrop`, `commitMotionPath`, `commitMotionPathOrientation` |
| 3 | `PlacementCommits` — `commits/placement-commits.ts` | rien | `commitPlacementAssignment`, `placementAtFrameCenter`, `commitItemCreation` |
| 3 | `PaletteEdits` — `commits/palette-edits.ts` | rien | les quatre abonnements du contrôleur de palette (`onDecorChange`, `onInteractionEnd`, `onRemoveTrajectoryRequest`, `onZonePlacementRequest`), `previewPatch`, `simulateText`, `canRotateSelection` |
| 4 | `SelectionSync` — `selection-sync.ts` | rien | `syncSelection` découpée en quatre étapes (cible et remise à zéro ; rapprochement des éditions temporaires ; calcul des cadres ; données de la palette), puis `syncMotionOverlay` |
| 5 | `DecorBridgeSignals` — `bridge-signals.ts` | rien | les réponses aux signaux du contrôleur et de la coordination (dont `sceneCommitted`, `seek`, `toolsOffChanged`), qui écrivent `authorTimeMs`, et leur abonnement ; les abonnements de la palette, de la phase d'édition, des gestes et de la scène sont dans leurs classes |

Le fichier d'entrée ne garde que : construction du contexte et des classes, `destroy`, retour de la poignée (cible : moins de 120 lignes).
La répartition des fonctions est celle que donne l'analyse des variables lues et écrites ; l'étape 3 la confirme groupe par groupe avant chaque déplacement.

Exemple de ce que devient une écriture de l'état :

```ts
/** Projection courante de la sélection : cible, trois formes du cadre, segment de trajectoire actif. */
export class SelectionProjection {
  target: Target | null = null
  authorFrame: SelectionFrameValue | null = null
  displayFrame: SelectionFrameValue | null = null
  logicalFrame: SelectionFrameValue | null = null
  activeMotion: ActiveMotion | null = null

  /** Oublie le cadre : plus de cible. */
  clear(): void {
    this.target = this.authorFrame = this.displayFrame = this.logicalFrame = null
  }
}
```

## Ordre d'exécution

Chaque étape est un déplacement sans changement de comportement, close par `tsc`, les tests du pont et de `scene-tools`, puis la suite complète ; Safari aux étapes 4 et 7.

1. *Fait.* `DecorBridgeContext` : `document()`, `target()` et le temps (`authorTimeMs`) ; 21 reprises « contexte, scène, sélection », 16 `resolveTarget` et 79 usages du temps remplacés dans la fermeture. Les ports (session, contrôleur de palette, coordination, façade) s'y ajoutent à l'étape 4, avec les premières classes qui en ont besoin.
2. *Fait.* `SelectionProjection` : les cinq variables et `clear()` (test `tests/app/selection-projection.spec.ts`).
3. *Fait pour l'état.* `SceneOverlays` : les dix ressources de la scène, sans leurs méthodes (le montage recevra les gestes en argument quand `mountSelectionFrame` y passera, à l'étape 4). Reste : `PaletteMount`.
4. *Fait.* Les 79 fonctions de la fermeture sont dans les classes du tableau ; le contexte les assemble lui-même (plus de champ lié tardivement), chaque classe s'abonne à ses propres signaux (`subscribe()`), `decor-editor-bridge.ts` ne garde que le câblage et `destroy` (une cinquantaine de lignes). Les accesseurs d'une ligne de la session sont lus à l'endroit d'usage. Outils jetables de déplacement (analyse par le vérificateur de types, hors dépôt) ; tests du pont, `scene-tools` et `app` inchangés, suite complète, build ; Safari sur une copie de test : sélection et cadre alignés, modification de palette enregistrée à la frontière de sélection puis de déplacement de la tête, redimensionnement de la fenêtre, lecture, arrêt, Annuler et Rétablir.
5. *Fait.* Responsabilités séparées : `SelectionSync.syncSelection` (oubli de la sélection, aperçu, lecture de l'édition, trois formes du cadre, palette) ; `SceneOverlays.mountSelectionFrame` (cadre, contrôle de bloc, cadrage d'image, suivi des outils, observation de la taille) ; la surcouche de trajectoire sortie dans `TrajectoryOverlay` (`sync` : rapprochement du mouvement actif, puis projection) ; `MotionCommits.commitMotionDrop` (cadres du dépôt, vidage de la phase, source, coupure, écriture sur le keyframe ou sur un keyframe créé) ; `PlacementCommits.commitPlacementAssignment` (placement proposé, phase vidée, écriture) ; `FrameGestures.commitZoneOffsetGesture` ; `PaletteEdits.onDecorChange` (cadres candidats, affichage, mise en attente). Le type `DecorWrite` (`decor-commands.ts`) dit ce qu'écrit un patch posé sur une cible. Tests inchangés, `tsc`, suite complète, build. Vérifié au pointeur réel (Safari, copies de test supprimées ensuite) : dépôt d'un cadre sur un keyframe (décor copié à l'écriture) puis sur une pose temporaire (keyframe créé), point de contrôle de la trajectoire (chemin écrit), champ de palette (écrit sur le décor du keyframe), bloc déplacé d'une cellule à l'autre d'une capsule, Décalage (translation écrite, cellule conservée), Play/Pause (surcouche et cadre masqués puis rétablis), redimensionnement de la fenêtre (cadre proportionnel à la scène) ; console sans erreur.
   Reporté (décision de l'utilisateur, 12 déc.) jusqu'à la reprise du placement par zone, qu'il juge inachevé : `commitPlacementAssignment` et `commitZoneOffsetGesture` répètent le même circuit (écrire un patch sur le keyframe, sur un keyframe créé ou sur l'état initial, puis la même séquence de fin). Quatre écarts de comportement, dont on ne sait pas lesquels sont voulus : état initial (le placement écrit sur le premier keyframe de pose, le Décalage sur le décor initial) ; pose temporaire (`allowWithoutPoseChain` pour le placement seulement, patch vide refusé par le Décalage seulement) ; matérialisation du remplissage de zone (le Décalage ne la fait pas sur le keyframe créé) ; `setActiveMotion(null)` avant l'écriture (placement seulement). À ce moment : lire les specs du placement en zone et du Décalage, trancher écart par écart, puis une seule méthode « écrire un patch sur la cible » (`DecorWrite`) et une séquence de fin commune.
   Les trois fonctions pures longues sont découpées (décision de l'utilisateur, 12 déc.) : `resolveMotionOverlaySegments` en `resolveEndpointProjections`, `projectSegment`, `segmentActivity`, `tangentEndpointPose` ; `resolveMotionOverlayGhosts` en `ghostAnchorIndices`, `documentGhostGeometry`, `presentedGhostGeometry` ; `resolveGestureCandidate` en `candidateAuthorFrame`, `candidateDisplayFrame`, `candidatePatchBase`. Tests inchangés, `tsc`, suite complète, build ; Safari au pointeur réel à faire (cadre déplacé, redimensionné, tourné sur un item en tangente et sur un item libre, surcouche de trajectoire et fantômes, séparateur de la timeline : `TimelineHeight` lit `offsetHeight`).
6. À faire. Vérification finale : plus d'état partagé par plusieurs fonctions dans une fermeture, une phrase suffit à dire ce que fait chaque méthode, Safari complet (Play, Seek, redimensionnement vérifiés le 12 déc. ; changement de scène par l'interface vérifié par l'utilisateur le 12 déc. ; les gestes au pointeur réel sont vérifiés depuis le 12 déc. : séparateur de la timeline, déplacement, redimensionnement et rotation du cadre, point de contrôle de la trajectoire, déplacement d'un bloc, Échap en cours de glissement), mesure des tailles de fonctions (script ponctuel, sans hook : une surveillance en fin de plan, avant la rédaction des specs), puis, après votre validation, la spec d'intégration V2.

## Stores (11 déc.) : où l'état partagé est tenu par `Store`, où il reste

Classes communes dans `src/app/store/` : `Store` (état remplacé jamais muté, `setState` qui ne notifie qu'une fois et seulement si une clé change, `subscribe`, `subscribeTo` par sélecteur) et `Emitter` (canal d'événements, pour ce qui est dit et non gardé). Appliqué un par un, tests et Safari à chaque pas :
- `SelectionProjection` du pont de décor : état privé, écritures qui disent l'intention (`follow`, `showEditedFrame`, `showDisplayFrame`, `showAuthorFrame`, `setActiveMotion`, `clear`), lues par accesseurs ; `syncSelection` écrit la projection une seule fois à la fin ; `presentedFrameForItem` reçoit la cible et le cadre au lieu de lire la projection. Non fait : abonner la surcouche à la projection, car la plupart des synchronisations de la surcouche suivent un commit du document, pas une écriture de la projection.
- `MediaCatalogue`, `DocumentHistory`, le store de géométrie du mouvement : reposent sur `Store` ; les vues de la persistance suivent directement l'acteur des phases (plus de second ensemble de rappels).
- `Emitter` : contrôleur de la palette (4 canaux), coordination (2), façade du lecteur (2).
- `AppLayout` : les copies du contrôleur et de l'historique sont supprimées (lues à l'affichage) ; la hauteur de la timeline est la classe `TimelineHeight` (`layout/timeline-height/`), qui tient la préférence (enregistrée), le glissement et le rééquilibrage ; ses deux mesures de la région de la timeline lisent `offsetHeight` (mesure de mise en page, insensible aux transformations des parents).
- `mountSequenceEditor` : les copies de l'état et de la progression du lecteur sont supprimées (lues sur le transport), six variables de mémoïsation deviennent une.
Reste : `createMotionOverlay` (cinq données reçues par appels, glissement à mettre dans une machine), avec son propre découpage.

## Acceptation

- Tests existants inchangés (en particulier `decor-editor-bridge-integration-v2.spec.ts`, `decor-editor-bridge-v2.spec.ts`, `tests/scene-tools/`, `tests/app/`), `tsc`, build.
- Plus de fermeture dont plusieurs fonctions écrivent les mêmes variables (le pont ne garde que le câblage et `destroy`) ; chaque classe a une compétence qu'on dit en une phrase ; chaque méthode une responsabilité, sans « et » dans sa description ; pas de fonction d'une ligne évitable.
- Tests nouveaux seulement pour ce que les classes rendent testable seul (`SelectionProjection.clear`, démontage de `SceneOverlays` qui remet toutes les ressources à vide), sans reproduire les tests d'intégration.
- Après validation seulement : la spec d'intégration V2 pointe vers les fichiers propriétaires (sections « Décor et item » et « Sélection, phases et lecture »).

## Suites, même méthode, un plan chacune après validation de celui-ci

`mountSequenceEditor` (807 lignes, dont l'adoption de `runPointerSession` pour les huit gestes), `createMotionOverlay` (590), `createScenePlayerBridge` (347),
`createSequenceEditorBridge` (243), `AppLayout` (234).
