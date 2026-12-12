import type { ControllerEmitted } from '../../controller/types'
import type { DecorBridgeContext } from './bridge-context'

/** How the Decor bridge answers what the controller and the coordination announce: a commit, a load, a seek, a tool change, a playback that ended, a scene region bound or released. */
export class DecorBridgeSignals {
  private readonly ctx: DecorBridgeContext
  private readonly coordination: DecorBridgeContext['coordination']
  private readonly motionGeometry: DecorBridgeContext['motionGeometry']
  private readonly session: DecorBridgeContext['session']
  private readonly zones: DecorBridgeContext['zones']

  constructor(ctx: DecorBridgeContext) {
    this.ctx = ctx
    this.coordination = ctx.coordination
    this.motionGeometry = ctx.motionGeometry
    this.session = ctx.session
    this.zones = ctx.zones
  }

    /** The document or the selection changed: flushes the edit at a boundary, then follows the selection. */
  onSceneCommitted({ scene, selection, sceneChanged, selectionChanged }: Extract<ControllerEmitted, { type: "sceneCommitted" }>): void {
    this.ctx.paletteMount.ensureMounted()
    // Frontière d'édition « sélection » (spec d'intégration) : flush avant de resynchroniser la palette sur la
    // nouvelle cible, quelle que soit l'origine (timeline, clic hors CS, etc.).
    if (selectionChanged) {
      this.ctx.edit.flushNow()
      // A deliberate selection (timeline item/KF or ghost) re-establishes its own target. A seek
      // without a selection change must keep following the runtime time instead of the last KF.
      this.session.send({ type: 'PROJECTION_FOLLOWS_SELECTION' })
    } else if (sceneChanged && this.session.getSnapshot().context.pendingCommands !== null) {
      // Frontière d'édition « mutation documentaire externe » (ex. édition timeline) survenue pendant une phase
      // décor en cours : notre propre flush vide `pendingCommands` AVANT d'émettre son propre
      // commit, donc son écho ne peut jamais retomber dans cette branche (pas de boucle).
      this.ctx.edit.flushNow()
    }
    this.ctx.edit.reconcileConsumedTemporaryDecor(scene)
    this.ctx.selectionSync.syncSelection(scene, selection)
  }

    /** A document was loaded: nothing of the previous edit phase survives. */
  onSceneLoaded({ scene }: Extract<ControllerEmitted, { type: "sceneLoaded" }>): void {
    // Un chargement de document supplante toute phase en cours — rien à committer, rien à préserver.
    // The active segment is derived state; reload it from the new document even when IDs match.
    this.ctx.projection.setActiveMotion(null)
    this.session.send({ type: 'ABORTED' })
    this.coordination.snapshot.clear()
    this.session.send({ type: 'PREVIEW_CLEARED' })
    this.session.send({ type: 'PROJECTION_FOLLOWS_SELECTION' })
    this.session.send({ type: 'PRESENTATION_SETTLED' })
    this.ctx.paletteMount.ensureMounted()
    const selection = this.ctx.document().selection
    this.ctx.selectionSync.syncSelection(scene, selection)
  }

    /** Undo or Redo restored the document: the temporary edits no longer apply. */
  onSceneReverted({ scene }: Extract<ControllerEmitted, { type: "sceneReverted" }>): void {
    this.session.send({ type: 'REVERTED' })
    this.coordination.snapshot.clear()
    this.session.send({ type: 'PREVIEW_CLEARED' })
    this.session.send({ type: 'PROJECTION_FOLLOWS_SELECTION' })
    this.session.send({ type: 'PRESENTATION_SETTLED' })
    const selection = this.ctx.document().selection
    this.ctx.selectionSync.syncSelection(scene, selection)
  }

  // Frontière d'édition « seek » : flush immédiat (le rebuild qui suit rejoue la position demandée).
  // Resynchronise aussi la palette après coup — l'alignement kf/décor temporaire dépend de
  // `ctx.authorTimeMs` (`specs/editor-v2-integration-spec.md`) ; sans ce resync explicite,
  // un seek qui ne flush rien (rien en attente) laisserait la palette affichant l'instant précédent.
    /** The author time moved: flushes the edit and follows the time. */
  onSeek({ timelineMs }: Extract<ControllerEmitted, { type: "seek" }>): void {
    this.ctx.authorTimeMs = timelineMs
    this.session.send({ type: 'PRESENTATION_SETTLED' })
    // The controller intentionally retains the last explicit KF until scrub release. The visual
    // CS must nevertheless follow the time being sought, including when that selection is stale.
    this.session.send({ type: 'PROJECTION_FOLLOWS_TIME' })
    this.ctx.edit.flushNow()
    // A temporary snapshot belongs to the old presented time. Keep its coordination candidate
    // for a possible return to that time, but clear the runtime preview before the asynchronous
    // seek so it cannot paint the old edit over the new base frame.
    if (this.session.getSnapshot().context.previewActive) {
      this.ctx.edit.clearSnapshotPreview()
    }
    const { scene, selection } = this.ctx.document()
    if (scene) this.ctx.selectionSync.syncSelection(scene, selection)
  }

  /**
   * `'seek'` ci-dessus est émis à la DEMANDE (synchrone), avant que `telco.seek()` (asynchrone,
   * `scene-player-bridge.ts`) n'ait réellement appliqué la position au runtime — le
   * `syncSelection` immédiat ci-dessus capture donc systématiquement l'état D'AVANT le seek pour
   * tout champ lu dans le snapshot temporaire. Bug constaté en direct : la couleur d'un décor
   * temporaire restait figée sur le keyframe précédent pendant qu'un scrub répété faisait
   * progresser la position. Le CS, lui, est resynchronisé depuis `instance.presentation` au même
   * rendez-vous de fin ; `'seekApplied'` referme aussi l'écart de palette sans nouvel appel
   * `telco.seek()`.
   */
    /** The player presented the sought time: the projection is rebuilt from it. */
  onSeekApplied(): void {
    // Under a gesture, the only presentation is the instance published for it (the held variant,
    // P1): the gesture's current preview is given to it again, the projection stays the gesture's.
    const patches = this.session.getSnapshot().context.previewPatches
    if (this.session.getSnapshot().context.gesture !== null) {
      if (patches !== null) this.coordination.snapshot.set(patches)
      return
    }
    if (this.session.getSnapshot().matches({ presentation: 'awaitingPresentation' })) {
      this.session.send({ type: 'PRESENTATION_SETTLED' })
      // The contribution belonged to the old instance, which the rebuild has now discarded.
      this.ctx.edit.clearSnapshotPreview(false)
    }
    const { scene, selection } = this.ctx.document()
    if (scene) this.ctx.selectionSync.syncSelection(scene, selection)
  }

  /**
   * État `playing` — aucune écriture de
   * preview live pendant que `isPlaying === true`. Le pont `scenePlayer` conserve l'instance pour
   * un simple Play/Seek et réapplique la pose runtime avant de jouer ; le gel empêche donc la
   * palette de réinjecter une preview périmée pendant ce handoff.
   * `mountHandle.setPreviewSuspended` — pas `controller.detach()` — préserve le panneau actif à
   * travers un cycle play→pause : un détachement suivi d'un rattachement le réinitialise
   * (`decor-editor/machine.ts`), ce que ce chantier ne veut pas faire pour un simple play/pause.
   * `syncSelection` à la sortie : la resynchronisation se fait sur le node dont la pose a déjà été
   * réappliquée par le runtime, `setPreviewSuspended(false)` déclenche alors une seule écriture,
   * déjà à jour.
   */
    /** The scene tools went off or on. */
  onToolsOffChanged({ off }: Extract<ControllerEmitted, { type: "toolsOffChanged" }>): void {
    if (off) {
      this.ctx.paletteMount.mountHandle?.setPreviewSuspended(true)
      this.ctx.paletteMount.capsuleDefinitionEditor?.setDisabled(true)
      this.ctx.overlays.selectionFrame?.setSuspended(true)
      this.ctx.overlays.blockMoveControl?.setValue(null)
      this.ctx.overlays.imageFramingControl?.render(null)
      this.ctx.trajectory.setSuspended(true)
      this.zones.syncVisibility()
      return
    }
    this.ctx.paletteMount.ensureMounted()
    const { scene, selection } = this.ctx.document()
    if (scene) this.ctx.selectionSync.syncSelection(scene, selection)
    this.ctx.paletteMount.mountHandle?.setPreviewSuspended(false)
    this.ctx.trajectory.followTools()
    this.ctx.overlays.syncControlSurfaces(this.motionGeometry.get().selection?.geometry.frame ?? null)
  }

    /** A playback ended: the author adopts the time it reached. */
  onPlaybackReconciled(timelineMs: number): void {
    this.ctx.authorTimeMs = timelineMs
    const { scene, selection } = this.ctx.document()
    if (scene) this.ctx.selectionSync.syncSelection(scene, selection)
  }

    /** The creation mode entered or left. */
  onCreationModeChanged({ mode }: Extract<ControllerEmitted, { type: "creationModeChanged" }>): void {
    this.ctx.overlays.selectionFrame?.setCreationMode(mode === null ? null : this.ctx.overlays.selectionModeFor())
    this.zones.syncVisibility()
    this.ctx.overlays.syncControlSurfaces(this.motionGeometry.get().selection?.geometry.frame ?? null)
    this.ctx.trajectory.followTools()
    if (mode === null) {
      const { scene, selection } = this.ctx.document()
      if (scene) this.ctx.selectionSync.syncSelection(scene, selection)
    }
  }

    /** The scene region was bound or released: the tools follow it. */
  onSceneHostChanged(host: HTMLElement | null): void {
    if (host === null) {
      this.ctx.overlays.unmountSelectionFrame()
      return
    }
    this.ctx.overlays.mountSelectionFrame(host)
    const { scene, selection } = this.ctx.document()
    if (scene) this.ctx.selectionSync.syncSelection(scene, selection)
  }

  /** Starts listening to the controller and the coordination; returns what stops it. */
  subscribe(): Array<() => void> {
    const { machine, coordination } = this.ctx
    return [
      machine.on('sceneCommitted', this.onSceneCommitted.bind(this)),
      machine.on('sceneLoaded', this.onSceneLoaded.bind(this)),
      machine.on('sceneReverted', this.onSceneReverted.bind(this)),
      machine.on('seek', this.onSeek.bind(this)),
      machine.on('seekApplied', this.onSeekApplied.bind(this)),
      machine.on('toolsOffChanged', this.onToolsOffChanged.bind(this)),
      machine.on('creationModeChanged', this.onCreationModeChanged.bind(this)),
    ].map((subscription) => () => subscription.unsubscribe()).concat(
      coordination.onPlaybackReconciled(this.onPlaybackReconciled.bind(this)),
      coordination.onSceneHostChange(this.onSceneHostChanged.bind(this)),
    )
  }
}
