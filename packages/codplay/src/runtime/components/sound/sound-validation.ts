import { isPlainRecord } from '../../../shared'
import type { ValidationFunction } from '../../../services'
import { reportInvalidServiceValue } from '../../../services/service-validation-report'
import { BROADCAST_COMMANDS, validateBroadcast } from '../broadcast-validation'

/** Validates the source and clock mode declared by one sound perso. */
export const validateSoundInitial: ValidationFunction = (value, context) => {
  if (!isPlainRecord(value) || typeof value.src !== 'string' || value.src.length === 0) {
    reportInvalidServiceValue(context.diagnostics, 'AUTHOR_SOUND_SRC_INVALID', 'sound.src must be a non-empty string.', context)
    return
  }
  if (value.sync !== undefined && value.sync !== 'auto' && value.sync !== 'master') {
    reportInvalidServiceValue(context.diagnostics, 'AUTHOR_SOUND_SYNC_INVALID', 'sound.sync only accepts "auto" or "master".', context)
  }
}

/** Validates the broadcast carried by one sound action; the source and clock mode are initial only. */
export const validateSoundAction: ValidationFunction = (value, context) => {
  if (!isPlainRecord(value)) return
  if ('sync' in value || 'src' in value) {
    reportInvalidServiceValue(context.diagnostics, 'AUTHOR_SOUND_INITIAL_ONLY', 'sound.src and sound.sync are initial configuration and cannot be changed by an action.', context)
  }
  validateBroadcast(value.broadcast, context, BROADCAST_COMMANDS)
}
