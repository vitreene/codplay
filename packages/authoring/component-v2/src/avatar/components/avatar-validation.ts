/** Authoring validation for the public Avatar component definitions. */
import type { ValidationFunction } from 'codplay'
import { isComponentRecord, reportInvalidComponentValue } from 'codplay/runtime/components/component-validation'
import { AVATAR_MOODS } from '../data/avatar-moods'
import { GESTURE_TEMPLATES } from '../data/th-gestures'
import { TH_POSES } from '../data/th-poses'
import { getAvatarMotion } from '../gesture/motion-catalog'
import { AVATAR_ACTION_PREFIX, AVATAR_RELEASE, AVATAR_VISEMES, AVATAR_VISEME_ACTION } from './avatar-actions'

type ValidationContext = Parameters<ValidationFunction>[1]

/** Reports the shape of a payload; returns the record when it is one. */
function record(value: unknown, context: ValidationContext, code: string, message: string): Record<string, unknown> | undefined {
  if (isComponentRecord(value)) return value
  reportInvalidComponentValue(context, code, message)
  return undefined
}

/** Reports a number that is present but not finite. */
function finiteNumber(value: unknown, context: ValidationContext, property: string): void {
  if (value === undefined || (typeof value === 'number' && Number.isFinite(value))) return
  reportInvalidComponentValue(context, 'AUTHOR_AVATAR_NUMBER_INVALID', `${property} must be a finite number.`, property)
}

/** Reports a value that is present but not a boolean. */
function boolean(value: unknown, context: ValidationContext, property: string): void {
  if (value === undefined || typeof value === 'boolean') return
  reportInvalidComponentValue(context, 'AUTHOR_AVATAR_BOOLEAN_INVALID', `${property} must be a boolean.`, property)
}

/** Reports a name that is not in the table. */
function known(name: unknown, table: object, context: ValidationContext, code: string, label: string, property?: string): void {
  if (name === undefined || (typeof name === 'string' && Object.hasOwn(table, name))) return
  reportInvalidComponentValue(context, code, `${String(name)} is not a supported Avatar ${label}.`, property)
}

/** The part of the action name that follows `prefix`, when the validator runs on an action. */
function actionSuffix(context: ValidationContext, prefix: string): string | undefined {
  const { actionName } = context
  return actionName?.startsWith(prefix) === true ? actionName.slice(prefix.length) : undefined
}

/** Reports an action whose name has none of the prefixes. */
function prefixed(context: ValidationContext, prefixes: readonly string[]): void {
  if (context.actionName === undefined || prefixes.some((prefix) => context.actionName!.startsWith(prefix))) return
  reportInvalidComponentValue(context, 'AUTHOR_AVATAR_ACTION_UNKNOWN', `${context.actionName} is not an action of this Avatar component.`)
}

/** Validates the stable model fields understood by the Avatar core. */
export const validateAvatarInitial: ValidationFunction = (value, context) => {
  const initial = record(value, context, 'AUTHOR_AVATAR_INITIAL_INVALID', 'Avatar initial state must be a plain object.')
  if (initial === undefined) return
  if (typeof initial.src !== 'string' || initial.src.length === 0) {
    reportInvalidComponentValue(context, 'AUTHOR_AVATAR_SRC_INVALID', 'src must be a non-empty string.', 'src')
  }
  if (initial.morphPrefix !== undefined && typeof initial.morphPrefix !== 'string') {
    reportInvalidComponentValue(context, 'AUTHOR_AVATAR_MORPH_PREFIX_INVALID', 'morphPrefix must be a string.', 'morphPrefix')
  }
  known(initial.mood, AVATAR_MOODS, context, 'AUTHOR_AVATAR_MOOD_NAME_INVALID', 'mood', 'mood')
  if (initial.body !== undefined && initial.body !== 'M' && initial.body !== 'F') {
    reportInvalidComponentValue(context, 'AUTHOR_AVATAR_BODY_INVALID', 'body must be "M" or "F".', 'body')
  }
  finiteNumber(initial.modelRotationY, context, 'modelRotationY')
  validatePosition(initial.position, context)
  validateRetarget(initial.retarget, context)
  validateAnimationSources(initial.animations, context)
}

/** Validates the mood perso: its initial mood and the `avatar:mood:<name>` actions. */
export const validateAvatarMood: ValidationFunction = (value, context) => {
  const data = record(value, context, 'AUTHOR_AVATAR_MOOD_INVALID', 'Avatar mood state must be a plain object.')
  if (data === undefined) return
  known(data.mood, AVATAR_MOODS, context, 'AUTHOR_AVATAR_MOOD_NAME_INVALID', 'mood', 'mood')
  finiteNumber(data.durationMs, context, 'durationMs')
  prefixed(context, [AVATAR_ACTION_PREFIX.mood])
  known(actionSuffix(context, AVATAR_ACTION_PREFIX.mood), AVATAR_MOODS, context, 'AUTHOR_AVATAR_MOOD_NAME_INVALID', 'mood')
}

/** Validates the expression perso: its initial expression and the `avatar:expression:<name>` actions. */
export const validateAvatarExpression: ValidationFunction = (value, context) => {
  const data = record(value, context, 'AUTHOR_AVATAR_EXPRESSION_INVALID', 'Avatar expression state must be a plain object.')
  if (data === undefined) return
  if (data.expression !== undefined && data.expression !== null) {
    validateExpressionName(data.expression, context, 'expression')
  }
  finiteNumber(data.durationMs, context, 'durationMs')
  prefixed(context, [AVATAR_ACTION_PREFIX.expression])
  const name = actionSuffix(context, AVATAR_ACTION_PREFIX.expression)
  if (name !== undefined && name !== AVATAR_RELEASE) validateExpressionName(name, context)
}

/** Reports a name that is not an expression of the catalogue. */
function validateExpressionName(name: unknown, context: ValidationContext, property?: string): void {
  if (typeof name === 'string' && getAvatarMotion(name)?.motionClass === 'expression') return
  reportInvalidComponentValue(context, 'AUTHOR_AVATAR_EXPRESSION_NAME_INVALID', `${String(name)} is not a supported Avatar expression.`, property)
}

/** Validates the lip-sync perso: its defaults and the `avatar:viseme` action. */
export const validateAvatarLipSync: ValidationFunction = (value, context) => {
  const data = record(value, context, 'AUTHOR_AVATAR_LIP_SYNC_INVALID', 'Avatar lip-sync state must be a plain object.')
  if (data === undefined) return
  if (data.viseme !== undefined && data.viseme !== null
    && (typeof data.viseme !== 'string' || !AVATAR_VISEMES.includes(data.viseme))) {
    reportInvalidComponentValue(context, 'AUTHOR_AVATAR_VISEME_INVALID', 'viseme must be a canonical viseme or null.', 'viseme')
  }
  finiteNumber(data.weight, context, 'weight')
  finiteNumber(data.durationMs, context, 'durationMs')
  if (context.actionName !== undefined && context.actionName !== AVATAR_VISEME_ACTION) {
    reportInvalidComponentValue(context, 'AUTHOR_AVATAR_ACTION_UNKNOWN', `${context.actionName} is not an action of avatar-lip-sync; use ${AVATAR_VISEME_ACTION}.`)
  }
}

/** Validates the gesture perso: talking hands, `avatar:gesture:*`, `avatar:hands:*` and `avatar:reach:*` actions. */
export const validateAvatarGesture: ValidationFunction = (value, context) => {
  const data = record(value, context, 'AUTHOR_AVATAR_GESTURE_INVALID', 'Avatar gesture state must be a plain object.')
  if (data === undefined) return
  boolean(data.talkingHands, context, 'talkingHands')
  if (data.hand !== undefined && data.hand !== 'left' && data.hand !== 'right') {
    reportInvalidComponentValue(context, 'AUTHOR_AVATAR_HAND_INVALID', 'hand must be "left" or "right".', 'hand')
  }
  boolean(data.mirror, context, 'mirror')
  finiteNumber(data.durationMs, context, 'durationMs')
  prefixed(context, [AVATAR_ACTION_PREFIX.gesture, AVATAR_ACTION_PREFIX.hands, AVATAR_ACTION_PREFIX.reach])
  validateGestureName(actionSuffix(context, AVATAR_ACTION_PREFIX.gesture), context)
  const hands = actionSuffix(context, AVATAR_ACTION_PREFIX.hands)
  if (hands !== undefined && hands !== 'talk' && hands !== 'still') {
    reportInvalidComponentValue(context, 'AUTHOR_AVATAR_HANDS_ACTION_INVALID', `${hands} is not a hands action: use talk or still.`)
  }
}

/** Reports a gesture name that is neither a hand template nor a catalogue gesture. */
function validateGestureName(name: string | undefined, context: ValidationContext): void {
  if (name === undefined || name === AVATAR_RELEASE || Object.hasOwn(GESTURE_TEMPLATES, name) || getAvatarMotion(name)?.motionClass === 'gesture') return
  reportInvalidComponentValue(context, 'AUTHOR_AVATAR_GESTURE_NAME_INVALID', `${name} is not a supported Avatar gesture.`)
}

/** Validates the idle perso: the switches and the starting pose. */
export const validateAvatarIdle: ValidationFunction = (value, context) => {
  const data = record(value, context, 'AUTHOR_AVATAR_IDLE_INVALID', 'Avatar idle state must be a plain object.')
  if (data === undefined) return
  known(data.pose, TH_POSES, context, 'AUTHOR_AVATAR_POSE_INVALID', 'pose', 'pose')
  for (const property of ['blink', 'breathe', 'headDrift', 'eyes', 'posture', 'variation']) boolean(data[property], context, property)
}

/** Validates the gaze perso: its starting state and the `avatar:gaze:*` actions. */
export const validateAvatarGaze: ValidationFunction = (value, context) => {
  const data = record(value, context, 'AUTHOR_AVATAR_GAZE_INVALID', 'Avatar gaze state must be a plain object.')
  if (data === undefined) return
  boolean(data.enabled, context, 'enabled')
  finiteNumber(data.durationMs, context, 'durationMs')
  prefixed(context, [AVATAR_ACTION_PREFIX.gaze])
  if (actionSuffix(context, AVATAR_ACTION_PREFIX.gaze) === '') {
    reportInvalidComponentValue(context, 'AUTHOR_AVATAR_GAZE_TARGET_INVALID', 'avatar:gaze: needs on, off, away or a perso id.')
  }
}

/** Validates the motion perso: its starting motion and the `avatar:motion:*` actions. */
export const validateAvatarMotion: ValidationFunction = (value, context) => {
  const data = record(value, context, 'AUTHOR_AVATAR_MOTION_INVALID', 'Avatar motion state must be a plain object.')
  if (data === undefined) return
  if (data.motion !== undefined && data.motion !== null && typeof data.motion !== 'string') {
    reportInvalidComponentValue(context, 'AUTHOR_AVATAR_MOTION_NAME_INVALID', 'motion must be a string or null.', 'motion')
  }
  finiteNumber(data.speed, context, 'speed')
  finiteNumber(data.durationMs, context, 'durationMs')
  boolean(data.loop, context, 'loop')
  prefixed(context, [AVATAR_ACTION_PREFIX.motion])
  if (actionSuffix(context, AVATAR_ACTION_PREFIX.motion) === '') {
    reportInvalidComponentValue(context, 'AUTHOR_AVATAR_MOTION_NAME_INVALID', 'avatar:motion: needs a clip, a posture or release.')
  }
}

/** Validates the serializable resource declarations attached to one Avatar. */
function validateAnimationSources(value: unknown, context: ValidationContext): void {
  if (value === undefined) return
  if (!isComponentRecord(value)) {
    reportInvalidComponentValue(context, 'AUTHOR_AVATAR_ANIMATIONS_INVALID', 'animations must be a plain object.', 'animations')
    return
  }
  for (const [name, source] of Object.entries(value)) {
    const path = `animations.${name}`
    if (!isComponentRecord(source)) {
      reportInvalidComponentValue(context, 'AUTHOR_AVATAR_ANIMATION_SOURCE_INVALID', `${path} must be a plain object.`, path)
      continue
    }
    if (typeof source.src !== 'string' || source.src.length === 0) {
      reportInvalidComponentValue(context, 'AUTHOR_AVATAR_ANIMATION_SRC_INVALID', `${path}.src must be a non-empty string.`, `${path}.src`)
    }
    if (source.format !== undefined && source.format !== 'glb' && source.format !== 'fbx') {
      reportInvalidComponentValue(context, 'AUTHOR_AVATAR_ANIMATION_FORMAT_INVALID', `${path}.format must be "glb" or "fbx".`, `${path}.format`)
    }
    if (source.clip !== undefined && typeof source.clip !== 'string' && (typeof source.clip !== 'number' || !Number.isFinite(source.clip))) {
      reportInvalidComponentValue(context, 'AUTHOR_AVATAR_ANIMATION_CLIP_INVALID', `${path}.clip must be a string or a finite number.`, `${path}.clip`)
    }
    finiteNumber(source.scale, context, `${path}.scale`)
  }
}

/** Validates the retarget settings: a bone name to an adjustment, or a scale. */
function validateRetarget(value: unknown, context: ValidationContext): void {
  if (value === undefined) return
  if (!isComponentRecord(value)) {
    reportInvalidComponentValue(context, 'AUTHOR_AVATAR_RETARGET_INVALID', 'retarget must be a plain object.', 'retarget')
    return
  }
  for (const [name, entry] of Object.entries(value)) {
    const path = `retarget.${name}`
    if (typeof entry === 'number') {
      finiteNumber(entry, context, path)
    } else if (isComponentRecord(entry)) {
      for (const [axis, amount] of Object.entries(entry)) finiteNumber(amount, context, `${path}.${axis}`)
    } else {
      reportInvalidComponentValue(context, 'AUTHOR_AVATAR_RETARGET_INVALID', `${path} must be a number or a plain object.`, path)
    }
  }
}

/** Validates an optional local Three position without constraining its range. */
function validatePosition(value: unknown, context: ValidationContext): void {
  if (value === undefined) return
  if (!Array.isArray(value) || value.length !== 3 || value.some((item) => typeof item !== 'number' || !Number.isFinite(item))) {
    reportInvalidComponentValue(context, 'AUTHOR_AVATAR_POSITION_INVALID', 'position must contain three finite numbers.', 'position')
  }
}
