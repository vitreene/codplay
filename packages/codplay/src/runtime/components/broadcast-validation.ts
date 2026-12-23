import { isPlainRecord } from '../../shared'
import type { ValidationFunction } from '../../services'
import { reportInvalidServiceValue } from '../../services/service-validation-report'
import { parseEase } from 'ace'

/** Properties a broadcast transition can animate. */
const TRANSITION_PROPERTIES = ['volume'] as const

/** Playback commands every sound-carrying perso accepts. */
export const BROADCAST_COMMANDS = ['START', 'PAUSE', 'STOP'] as const

/**
 * Commands of a `media` perso: `RESUME` is a concession to the Elcé carousel's independent
 * video, kept on `media` alone until another component needs it.
 */
export const MEDIA_BROADCAST_COMMANDS = ['START', 'RESUME', 'PAUSE', 'STOP'] as const

/**
 * Validates one optional broadcast action of a sound-carrying perso (`media`, `sound`).
 * `type` and `transition` are independent: a broadcast may carry either or both; `type` is
 * one of the `commands` the perso accepts.
 */
export function validateBroadcast(
  value: unknown,
  context: Parameters<ValidationFunction>[1],
  commands: readonly string[],
): void {
  if (value === undefined) return
  if (!isPlainRecord(value)) {
    reportInvalidServiceValue(context.diagnostics, 'AUTHOR_MEDIA_BROADCAST_INVALID', 'media action broadcast must be an object.', context)
    return
  }
  if (value.type !== undefined && (typeof value.type !== 'string' || !commands.includes(value.type))) {
    reportInvalidServiceValue(context.diagnostics, 'AUTHOR_MEDIA_BROADCAST_TYPE_INVALID', `media action broadcast.type must be ${commands.join(', ')}.`, context)
  }
  if (value.type === undefined && value.transition === undefined) {
    reportInvalidServiceValue(context.diagnostics, 'AUTHOR_MEDIA_BROADCAST_EMPTY', 'media action broadcast needs a type, a transition, or both.', context)
  }
  for (const name of ['startAt', 'endAt'] as const) {
    const position = value[name]
    if (position !== undefined && (typeof position !== 'number' || !Number.isFinite(position) || position < 0)) {
      reportInvalidServiceValue(context.diagnostics, 'AUTHOR_MEDIA_BROADCAST_POSITION_INVALID', `media action broadcast.${name} must be a finite non-negative number.`, context)
    }
  }
  if (typeof value.startAt === 'number' && typeof value.endAt === 'number' && value.endAt < value.startAt) {
    reportInvalidServiceValue(context.diagnostics, 'AUTHOR_MEDIA_BROADCAST_WINDOW_INVALID', 'media action broadcast.endAt must not be before startAt.', context)
  }
  validateTransition(value.transition, context)
}

/** Validates the transition of a broadcast: one animation per property, written like a style tween. */
function validateTransition(value: unknown, context: Parameters<ValidationFunction>[1]): void {
  if (value === undefined) return
  if (!isPlainRecord(value)) {
    reportInvalidServiceValue(context.diagnostics, 'AUTHOR_MEDIA_BROADCAST_TRANSITION_INVALID', 'media action broadcast.transition must be an object.', context)
    return
  }
  for (const [property, animation] of Object.entries(value)) {
    if (!(TRANSITION_PROPERTIES as readonly string[]).includes(property)) {
      reportInvalidServiceValue(context.diagnostics, 'AUTHOR_MEDIA_BROADCAST_TRANSITION_PROPERTY_INVALID', `media action broadcast.transition.${property} is not an animatable property; use { ${TRANSITION_PROPERTIES.join(', ')} }.`, context)
      continue
    }
    if (!isPlainRecord(animation)
      || typeof animation.to !== 'number' || !Number.isFinite(animation.to)
      || typeof animation.duration !== 'number' || !Number.isFinite(animation.duration) || animation.duration <= 0
      || (animation.from !== undefined && (typeof animation.from !== 'number' || !Number.isFinite(animation.from)))) {
      reportInvalidServiceValue(context.diagnostics, 'AUTHOR_MEDIA_BROADCAST_TRANSITION_VALUES_INVALID', `media action broadcast.transition.${property} must be { from?: number, to: number, duration: number > 0, ease?: string }.`, context)
      continue
    }
    if (animation.ease !== undefined && !isKnownEase(animation.ease)) {
      reportInvalidServiceValue(context.diagnostics, 'AUTHOR_MEDIA_BROADCAST_TRANSITION_EASE_INVALID', `media action broadcast.transition.${property}.ease is not a known easing.`, context)
    }
  }
}

/** Whether the common engine knows this easing name. */
function isKnownEase(ease: unknown): boolean {
  if (typeof ease !== 'string') return false
  try {
    parseEase(ease)
    return true
  } catch {
    return false
  }
}
