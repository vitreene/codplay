import { RIVE_ENGINE } from '@codplay/component-v2'

export {
  RIVE_COACH_ARTBOARD,
  RIVE_COACH_SRC,
  RIVE_COACH_STATE_MACHINE,
  buildRiveCoachVisemeEventimes,
  buildRiveCoachWordEventimes,
  createScene,
} from './scene'

/** Supplies the Rive integration, its `.riv` format included, to the shared V2 demo engine. */
export const engineCapabilities = RIVE_ENGINE
