import { isPlainRecord } from '../../../shared'
import type { ValidationFunction } from '../../../services'
import { reportInvalidServiceValue } from '../../../services/service-validation-report'
import { MEDIA_BROADCAST_COMMANDS, validateBroadcast } from '../broadcast-validation'
import { validateReplaceMedia } from '../replace-media-validation'

/** Validates the source and template options declared by one media perso. */
export const validateMediaInitial: ValidationFunction = (value, context) => {
  if (!isPlainRecord(value) || typeof value.src !== 'string' || value.src.length === 0) {
    reportInvalidServiceValue(context.diagnostics, 'AUTHOR_MEDIA_SRC_INVALID', 'media.src must be a non-empty string.', context)
    return
  }
  if (value.tag !== undefined && value.tag !== 'video' && value.tag !== 'audio') {
    reportInvalidServiceValue(context.diagnostics, 'AUTHOR_MEDIA_TAG_INVALID', 'media.tag only accepts "video" or "audio".', context)
  }
  if (value.controls !== undefined && typeof value.controls !== 'boolean') {
    reportInvalidServiceValue(context.diagnostics, 'AUTHOR_MEDIA_CONTROLS_INVALID', 'media.controls must be a boolean.', context)
  }
  if ('master' in value) {
    reportInvalidServiceValue(context.diagnostics, 'AUTHOR_MEDIA_MASTER_REMOVED', 'media.master has been replaced by media.sync.', context)
  }
  if (value.sync !== undefined && value.sync !== 'auto' && value.sync !== 'master' && value.sync !== 'independent') {
    reportInvalidServiceValue(context.diagnostics, 'AUTHOR_MEDIA_SYNC_INVALID', 'media.sync only accepts "auto", "master" or "independent".', context)
  }
  validateMediaPart(value.video, context, 'video')
}

/** Validates a source replacement carried by one media action. */
export const validateMediaAction: ValidationFunction = (value, context) => {
  if (!isPlainRecord(value)) return
  if ('sync' in value || 'master' in value) {
    reportInvalidServiceValue(context.diagnostics, 'AUTHOR_MEDIA_SYNC_INITIAL_ONLY', 'media.sync is an initial configuration and cannot be changed by an action.', context)
  }
  if (value.src !== undefined && (typeof value.src !== 'string' || value.src.length === 0)) {
    reportInvalidServiceValue(context.diagnostics, 'AUTHOR_MEDIA_SRC_INVALID', 'media action src must be a non-empty string.', context)
  }
  validateMediaPart(value.video, context, 'video')
  validateBroadcast(value.broadcast, context, MEDIA_BROADCAST_COMMANDS)
  validateReplaceMedia(value.replace, context, 'media.replace')
}

/** Validates one optional patch targeted at the native media part. */
function validateMediaPart(
  value: unknown,
  context: Parameters<ValidationFunction>[1],
  name: string,
): void {
  if (value === undefined || isPlainRecord(value)) return
  reportInvalidServiceValue(
    context.diagnostics,
    'AUTHOR_MEDIA_PART_INVALID',
    `media.${name} must be a plain object.`,
    context,
  )
}
