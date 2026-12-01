import type { SnapshotFrom } from 'xstate'
import type { controllerMachine } from '../../controller/controller-machine'
import { rootPlacementModeForScene } from '../root-placement-commands'

/**
 * Why a new item cannot be created now, or null when it can. The creation buttons and the drop of
 * a media on the scene follow this single rule.
 */
export function creationDisabledReason(snapshot: SnapshotFrom<typeof controllerMachine>): string | null {
  const { scene, sceneSwitch } = snapshot.context
  if (scene === null) return 'Charger une scène pour créer'
  if (rootPlacementModeForScene(scene) === null) return 'Définir la grille racine pour créer'
  if (sceneSwitch !== null) return 'Changement de scène en cours'
  if (snapshot.matches('playing')) return 'Arrêter la lecture pour créer'
  if (snapshot.matches('creating')) return 'Terminer ou annuler la création en cours'
  return null
}
