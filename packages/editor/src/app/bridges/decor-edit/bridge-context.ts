import type { Actor } from 'xstate'
import { DecorEditorController } from '../../../decor-editor/controller'
import type { DecorEditorCatalogs } from '../../../decor-editor/controller'
import { DEFAULT_PALETTE, DEFAULT_PRESETS } from '../../../decor-editor/default-palette'
import type { ItemMediaFile } from '../../../decor-editor/types'
import { createMotionGeometryStore } from '../../../motion-editor/geometry-store'
import type { EditorScene } from '../../commands/types'
import type { controllerMachine } from '../../controller/controller-machine'
import { editedSceneOf } from '../../controller/edited-scene'
import { shownInspectorPanel } from '../../controller/inspector-panel'
import type { Selection } from '../../controller/types'
import type { EditorActionsFacade } from '../../facades/editor-actions-facade'
import type { EditorCoordinationBridge } from '../editor-coordination-bridge'
import { DecorBridgeSignals } from './bridge-signals'
import { resolveTarget } from './decor-target'
import type { Target } from './decor-target'
import { EditPhase } from './edit-phase'
import { FrameGestures } from './frame-gestures'
import { MotionCommits } from './motion-commits'
import { PaletteEdits } from './palette-edits'
import { PaletteMount } from './palette-mount'
import { PlacementCommits } from './placement-commits'
import { PresentationReader } from './presentation-reader'
import { SceneOverlays } from './scene-overlays'
import { SelectionProjection } from './selection-projection'
import { SelectionSync } from './selection-sync'
import { TrajectoryOverlay } from './trajectory-overlay'
import { ZoneSurfaceBinding } from './zone-surface-binding'

/** What the Decor bridge is given when it is created. */
export type DecorBridgeInput = Readonly<{
  /** Where the Decor palette is mounted. */
  container: HTMLElement
  machine: Actor<typeof controllerMachine>
  coordination: EditorCoordinationBridge
  actions: EditorActionsFacade
  options: Readonly<{
    capsuleDefinitionHost?: HTMLElement
    /** The imported media a media item shows, by its id: its name and size, for the panel. */
    mediaOf?: (mediaId: string) => ItemMediaFile | undefined
  }>
}>

/**
 * What the classes of the Decor bridge share: the ports they are given, and the classes themselves,
 * each one a precise competence (reading the presentation, the projection of the selection, the edit
 * phase, the gestures, the commits, the palette, the answers to the controller's signals). The
 * bridge owns the one instance; every class receives it, copies the ports it uses, and reaches the
 * other classes through it when it needs them.
 */
export class DecorBridgeContext {
  readonly container: HTMLElement
  readonly machine: Actor<typeof controllerMachine>
  readonly coordination: EditorCoordinationBridge
  readonly actions: EditorActionsFacade
  readonly options: DecorBridgeInput['options']
  readonly catalogs: DecorEditorCatalogs = { presets: DEFAULT_PRESETS, palette: DEFAULT_PALETTE }
  /** The Decor palette's controller. */
  readonly controller = new DecorEditorController(this.catalogs)
  readonly motionGeometry = createMotionGeometryStore()
  /** Phases of the current Decor edit; read synchronously after each `send`. */
  readonly session: EditorCoordinationBridge['editSession']
  /** Zone Editor overlay of the selected capsule or of the scene root. */
  readonly zones: ZoneSurfaceBinding
  readonly projection: SelectionProjection
  readonly overlays: SceneOverlays
  readonly trajectory: TrajectoryOverlay
  readonly edit: EditPhase
  readonly reader: PresentationReader
  readonly gestures: FrameGestures
  readonly motion: MotionCommits
  readonly placementCommits: PlacementCommits
  readonly palette: PaletteEdits
  readonly paletteMount: PaletteMount
  readonly selectionSync: SelectionSync
  readonly signals: DecorBridgeSignals
  /** The last time asked of the player: a seek, or the time a playback hand-off adopted. */
  authorTimeMs = 0

  constructor(input: DecorBridgeInput) {
    this.container = input.container
    this.machine = input.machine
    this.coordination = input.coordination
    this.actions = input.actions
    this.options = input.options
    this.session = input.coordination.editSession
    this.zones = new ZoneSurfaceBinding({
      machine: this.machine,
      actions: this.actions,
      presentation: () => this.coordination.presentation.get(),
      inspectorPanel: () => shownInspectorPanel(this.machine.getSnapshot().context.inspector),
    })
    // Every class copies the ports it uses when it is built, so they are all built after the ports.
    this.projection = new SelectionProjection(this)
    this.overlays = new SceneOverlays(this)
    this.trajectory = new TrajectoryOverlay(this)
    this.edit = new EditPhase(this)
    this.reader = new PresentationReader(this)
    this.gestures = new FrameGestures(this)
    this.motion = new MotionCommits(this)
    this.placementCommits = new PlacementCommits(this)
    this.palette = new PaletteEdits(this)
    this.paletteMount = new PaletteMount(this)
    this.selectionSync = new SelectionSync(this)
    this.signals = new DecorBridgeSignals(this)
  }

  /** The document the author edits (the edited story's view) and the selection, as the controller holds them now. */
  document(): Readonly<{ scene: EditorScene | null; selection: Selection }> {
    const context = this.machine.getSnapshot().context
    return { scene: editedSceneOf(context), selection: context.selection }
  }

  /** The decor target the selection designates at the author time; null without a selected item. */
  target(scene: EditorScene, selection: Selection): Target | null {
    return resolveTarget(scene, selection, this.authorTimeMs)
  }
}
