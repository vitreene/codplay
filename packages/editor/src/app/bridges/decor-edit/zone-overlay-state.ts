import type { AuthoringMode } from '../../controller/types'

/** What decides how the zone overlay shows: the tools, the author's tool, the settings, the selection and the gesture. */
export type ZoneOverlayInputs = Readonly<{
  /** The editing tools of the scene are off (it plays, or the graph replaces it). */
  toolsOff: boolean
  /** An item is being traced. */
  tracing: boolean
  /** A block is being moved: the zones show as drop targets. */
  blockMovePreview: boolean
  authoringMode: AuthoringMode | null
  zonesVisible: boolean
  hideZonesInBlockMode: boolean
  /** The settings panel of the selected capsule or of the scene is shown, and the grid is edited there. */
  capsuleGridEditing: boolean
  /** The surface the selection targets has a zone grid to show. */
  hasZoneSurface: boolean
  /** The grid of that surface is the fine root grid. */
  finePlacementGrid: boolean
  /** The surface is a capsule, not the root. */
  onCapsule: boolean
}>

/** Which parts of the zone overlay show, and whether the overlay answers the pointer. */
export type ZoneOverlayState = Readonly<{ grid: boolean; zones: boolean; labels: boolean; inert: boolean }>

/**
 * The zone overlay for one set of inputs. A capsule's cells are implicit zones: a block move shows its grid as targets,
 * with its declared zones; the fine root grid shows only its tracks.
 */
export function zoneOverlayState(inputs: ZoneOverlayInputs): ZoneOverlayState {
  const { toolsOff, tracing, blockMovePreview, authoringMode, zonesVisible, hideZonesInBlockMode, capsuleGridEditing } = inputs
  const shownByTool = zonesVisible || authoringMode === 'zone' || capsuleGridEditing
  const gridDropTarget = blockMovePreview && (inputs.finePlacementGrid || inputs.onCapsule)
  const visible = !toolsOff
    && inputs.hasZoneSurface
    && (shownByTool || blockMovePreview)
    && (!(authoringMode === 'block' && hideZonesInBlockMode) || blockMovePreview)
  const zonesAndLabels = visible && !(blockMovePreview && inputs.finePlacementGrid)
  return {
    grid: visible && (gridDropTarget || (!blockMovePreview && shownByTool)),
    zones: zonesAndLabels,
    labels: zonesAndLabels,
    inert: authoringMode === 'block' || blockMovePreview || toolsOff || tracing,
  }
}
