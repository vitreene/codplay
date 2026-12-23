/**
 * Constants of the Avatar module that come from TalkingHead (met4citizen, MIT)
 * and from its MotionEngine catalogue (lhupyn/motion-engine, MIT).
 * Source: https://github.com/met4citizen/TalkingHead (commit 7dfb8c08)
 */

/** TalkingHead `modelFPS` (talkinghead.mjs l. 149): the frame rate its integrators were tuned at. */
export const MODEL_FPS = 30

/** Duration of one reference frame, in ms. */
export const FRAME_MS = 1000 / MODEL_FPS

/** Sharpness of the default ease in/out (`sigmoidFactory(5)`, l. 699 and 765). */
export const EASING_SHARPNESS = 5

/** Morph targets stop easing once this close to their target (l. 1731 and 1743). */
export const MORPH_SNAP_DISTANCE = 0.005

/** Default morph acceleration, per ms² (l. 700: 0.01 / 1000). */
export const MORPH_ACC_DEFAULT = 0.01 / 1000

/** Acceleration of eyelids and eye-look morphs (l. 701-704: 0.1 / 1000). */
export const MORPH_ACC_FAST = 0.1 / 1000

/** Default morph maximum velocity, per ms (l. 705: 5 / 1000). */
export const MORPH_MAXV_DEFAULT = 5 / 1000

/** Maximum velocity of `bodyRotate*` morphs (l. 706-708: 1 / 1000). */
export const MORPH_MAXV_BODY = 1 / 1000

/** MotionEngine `RAMP` (body.js l. 8): fade in and fade out of a procedural overlay, in ms. */
export const OVERLAY_RAMP_MS = 300

/** MotionEngine `fadeIn` (body.js l. 66): transition into a catalogue hand gesture, in ms. */
export const CATALOG_GESTURE_FADE_IN_MS = 800

/** MotionEngine `fadeOut` (body.js l. 67): arms back to the stance after a catalogue hand gesture, in ms. */
export const CATALOG_GESTURE_FADE_OUT_MS = 1100

/** MotionEngine `cutFade` (body.js l. 68): arms back to the stance when a hand gesture is stopped early, in ms. */
export const CATALOG_GESTURE_CUT_FADE_MS = 100

/** Visemes closer than this belong to one speech: the avatar is `speaking` through the gap (plan, deviation 4). */
export const SPEAKING_GAP_MS = 1000

/** TalkingHead `lookAtCamera(500)` at the start of a speech or an expression (l. 3320, 4655): how long the look is held, in ms. */
export const LOOK_AT_HOLD_MS = 500

/** Duration of the head and eye turn of a look, in ms (the 750 of the `lookat` template, l. 3995). */
export const LOOK_AT_MOVE_MS = 750

/** TalkingHead `setPoseFromTemplate` default transition (l. 1992), in ms. */
export const POSE_TRANSITION_MS = 2000

/** Transition through `oneknee` when the avatar goes from standing to lying or back (l. 1993-2005), in ms. */
export const POSE_INTERMEDIATE_MS = 1000

/** TalkingHead `playGesture` default duration (l. 4596), in ms. */
export const GESTURE_DEFAULT_HOLD_MS = 3000

/** TalkingHead `playGesture` and `stopGesture` default transition (l. 4596, 4693), in ms. */
export const GESTURE_TRANSITION_MS = 1000

/** Fade in of a clip over the pose it starts from (`action.fadeIn(0.5)`, l. 4392), in ms. */
export const CLIP_FADE_IN_MS = 500

/** Transition back to the pose template when a clip ends or is released (`stopAnimation`, l. 4455-4482), in ms. */
export const CLIP_RELEASE_MS = 2000

/** Transition of the gesture override back after a clip ends (l. 4467-4473), in ms. */
export const CLIP_GESTURE_RESUME_MS = 1000

/** How much of the past the idle expression variation looks back over (plan, deviation 5), in ms. */
export const VARIATION_HISTORY_MS = 2000

/**
 * How far back a morph value looks for what it is easing from, in ms. A value
 * that moved longer ago than this counts as settled, so a value depends on a
 * fixed stretch of the timeline and not on every change since the start.
 */
export const MORPH_HISTORY_MS = 15000

/** Default duration of an IK reach, in ms (plan T2.6). */
export const REACH_DEFAULT_MS = 1000

/** Time TalkingHead gives a head move to reach its target (`headmove` template, l. 2650), in ms: [min, max] of each of its four steps. */
export const HEAD_MOVE_STEP_MS = [1000, 2000] as const

/** TalkingHead `speakWithHands` default probability (l. 4188). */
export const TALKING_HANDS_PROBABILITY = 0.5

/** How `lookAtCamera` turns a head angle into a `bodyRotate` morph value (l. 4026-4031): angle divided by this. */
export const LOOK_BODY_X_DIVISOR = 40 / 24
export const LOOK_BODY_Y_DIVISOR = 9 / 4

/** Offset added to the vertical look value toward a perso, so the eyes meet the target slightly above the neutral head (l. 4007). */
export const LOOK_X_OFFSET = 0.2

/** Largest camera rotation, in radians, that a look at the camera follows (`lookAt`, l. 4081-4082). */
export const LOOK_CAMERA_ROTATION_LIMIT = 0.4

/** Range of the `bodyRotateX` and `bodyRotateY` values of a look (l. 4030-4031). */
export const LOOK_X_RANGE = [-0.3, 0.6] as const
export const LOOK_Y_RANGE = [-0.8, 0.8] as const

/** Share of a look's turn that goes to the eyes instead of the head (l. 4036-4040). */
export const LOOK_EYES_X_GAIN = -3
export const LOOK_EYES_X_OFFSET = 0.1
export const LOOK_EYES_Y_GAIN = -5

/** Largest random split between head and eyes in a look, in `bodyRotate` units (l. 4034: `(random - 0.5) / 4`). */
export const LOOK_SPLIT_RANGE = 1 / 4

/** Eye contact (l. 2644-2645): the head angle is amplified, offset and clamped before the eyes follow it. */
export const EYE_CONTACT_X_GAIN = 2
export const EYE_CONTACT_X_OFFSET = -0.5
export const EYE_CONTACT_Y_GAIN = -2.5
export const EYE_CONTACT_LIMIT = 0.9

/** How far the eyelids follow a lowered gaze or brow (`mtLimits`, l. 723-726): the blink morphs never fall below this share of it. */
export const EYELID_FOLLOW_GAIN = 1

/** Mood an avatar starts in when its author names none. */
export const DEFAULT_MOOD = 'neutral'

/** Camera view name that picks the variants of an animation template (`viewName`, l. 150): the avatar is seen full length. */
export const AVATAR_VIEW_NAME = 'full'

/** The idle animations of a mood each switch of the idle perso keeps (plan T2.6). */
export const IDLE_ANIMATIONS = {
  blink: ['blink'],
  breathe: ['breathing'],
  headDrift: ['head'],
  eyes: ['eyes'],
  posture: ['pose'],
  variation: ['mouth', 'misc'],
} as const
