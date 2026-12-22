# Machines implicites — inventaire (11 déc. 2026)

Preuves du [plan d'intervention](../2026-12-11-machines-implicites-plan.md), sous les mêmes numéros. Relevé par
recherche dans le code puis lecture des fichiers ; ce qui n'est pas vérifié est dit tel. Aucun point n'est un bug
constaté ; la seule divergence qui produit un effet est le point 2 (l'état `graph` n'est lu que par une partie des outils).

Déjà dans XState, rien à faire : `idle`, `editing`, `creating`, `playing`, `switchingScene`, `graph` du contrôleur ; la
session d'édition du décor ; la machine de la timeline ; la machine du lecteur de scène.

## Point 2 — la règle « la scène est suspendue »

`decor-editor-bridge.ts` : `playbackActive()` (:235, ne lit que `playing`) et `activeCreationMode()` sont combinés
différemment en :464 (éditeur de capsule), :1550 (cadre de sélection), :1556 et :1566, :1659, :1732, :2239, :2254
(surcouche de trajectoire : quatre formules). Autres lecteurs de la même idée : `decor-editor-region.tsx:95`,
`story-tab-panel.tsx:24`, `creation-availability.ts:17-19`, `scene-selection.ts:104`, `zone-surface-binding.ts:123-142`.
Copies locales du « suspendu » : `motion-editor/overlay.ts:211`, `transition-controls.ts:40`, `decor-editor/mount.ts:24`,
`capsule-editor/mount.ts:61`, `block-move-control.ts:48`.
L'état `graph` est lu par la sélection, la palette et la création, pas par le cadre de sélection, la surcouche de
trajectoire, l'éditeur de capsule ni la surcouche de zones.

## Point 3 — le panneau de l'inspecteur

`decor-editor-region.tsx:40-41` (`panelTarget`, `panel`) → `bridge.setInspectorPanel` (:61) → `inspectorPanel`
(`decor-editor-bridge.ts:166`) → lu par la surcouche de zones. Le contrôleur a un créneau voisin, `openPanels` avec
`OPEN_PANEL`/`CLOSE_PANEL` (`controller/types.ts:24,66,137`), que seuls ses propres tests utilisent (vérifié par recherche).

## Point 4 — le geste de déplacement de bloc et la visibilité des zones

`zone-surface-binding.ts:116-142` combine `zonesVisible`, `authoringMode`, `hideZonesInBlockMode`, la lecture, la
création, le panneau d'inspecteur (hors machine) et `blockMoveGestureActive` (drapeau privé posé par des rappels,
`decor-editor-bridge.ts:1635-1636`). Non vérifié : si ce geste lève aussi la phase `editing`.

## Point 5 — le pont de décor

`decor-editor-bridge.ts`, lecture complète des écritures. Hors de la machine de session (`coordination.editSession`, qui
garde geste, registre, édition temporaire, aperçu actif, candidat de commit, présentation) se trouvaient : `lastObservedScene`
et `lastSelectionKey` (le pont reconstituait l'origine d'un `sceneCommitted` : un écho de son propre flush ou une mutation
externe) et `resizeProjectionQueued` (drapeau de coalescence) : ces trois sont entrés dans le contrôleur
(`observed`, indicateurs `sceneChanged`/`selectionChanged`) et dans la machine de session (région `resize`).
Restent dans le pont : `frameTarget`, `authorFramePx`, `displayFramePx`, `frameLogicalValue`, `activeMotion` (valeurs de la
projection courante, réécrites par les projections et les gestes) ; `resizeFrameRequest` (identifiant d'une image
d'animation) ; `lastKnownTimelineMs` (dernier temps demandé au lecteur, écrit à deux endroits : signal `seek` et
réconciliation de la lecture, lu une cinquantaine de fois). Le séquenceur met sa tête à jour avant d'émettre `seek`
(`sequence-editor/mount.ts:683`, l'écriture dans la machine précède `onPlayheadChange`), donc les deux valeurs coïncident
sur ce chemin ; elles divergent sur la capture de keyframe différée, qui appelle `coordination.requestSeek` sans passer
par `PLAYHEAD.SET` (`sequence-editor-bridge.ts:216`). Remplacer la valeur par `coordination.getAuthorTimeMs()` n'est donc pas neutre.

## Point 6 — la barre de lecture

`sequence-editor/mount.ts` : `loopRestarting` (levé jusqu'à la fin d'une promesse de `restartAt`), `lastPlayheadMs` (référence
du relais, comparée dans `render`, et condition à cinq termes du bouton Stop). Ces drapeaux sont entrés dans la machine de
la timeline (`relayedMs`, `loopRestarting`) ; le premier relais d'un montage reste explicite (`PLAYHEAD.RELAY`, test
`playhead-relay.spec.ts`). Lu pour le choix : la valeur de la machine n'est pas parallèle et `mount.ts` la compare à `'idle'`
(deux endroits), d'où un champ de contexte pour la phase de redémarrage.

## Point 7 — la file d'enregistrement

`editor-scene-persistence.ts` : `status` (`ready`/`warning`/`error`), `deletingSceneId`, `pendingSnapshots`, `writeQueues`, `activation`.
Attente, écriture, activation, suppression et erreur n'existaient qu'en combinaison (l'erreur bloquait la suppression). Ces champs sont
entrés dans `persistence-machine.ts` ; restent dans la classe les caches de scènes, les révisions et les requêtes (`fetch`), fournis aux
machines comme ports. Le contrôleur échange avec elle par événements (`sceneSwitchRequested`, `SCENE_LOADED`, `SCENE_SWITCH_ABANDONED`,
`SCENE_SWITCH_ACTIVATED`), sans promesse entre eux.

## Observés, sans intervention proposée

- Poignée de hauteur de la timeline : `app-layout.tsx:54-56` (`timelineResizeStart`, `timelineSyncFrame`, quatre
  écouteurs de document, classe CSS posée à la main) ; `preferredTimelineHeight` (null : automatique, nombre : fixé).
- Surcouche de trajectoire : `overlay.ts:211-214` (`suspended`, `drag`, `draftControl`, `controlGesture`) ; l'orientation
  est relue dans le DOM (`aria-pressed`, :223) alors que `Item.rotationMode` est dans le document.
- Adaptateur du graphe : `story-graph-view.tsx` (`placing`, `queue`, `shownKey`).
- `scrollSyncing` (`sequence-editor/mount.ts:650`, :701-703, :833-844) n'est pas un état : le drapeau est levé et baissé
  dans le même bloc synchrone, l'événement `scroll` est livré plus tard, drapeau baissé (vérifié dans Safari sur une
  réplique à deux conteneurs). Aucun dysfonctionnement observé.
- Bibliothèque partagée `authoring/selection-frame` (13 variables dans `selection-frame.ts`, 5 dans `zone-editor.ts`) :
  signalée, non touchée.
- Interface purement visuelle, sans effet sur le comportement : onglet du menu, recherche de scène, menu ouvert, brouillon de nom.
