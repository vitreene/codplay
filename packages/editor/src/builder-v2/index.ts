export { buildSceneDocV2 } from './build-scene'
export type { AutoTextContext } from './auto-text/auto-text-style'
export {
  computeStyleDiff,
  hasOffsetData,
  hasZoneAssignment,
  resolveDecorStyle,
  resolveDecorChannelStyle,
  resolvePoseChannelStyle,
  resolveOffsetAsStyle,
  resolveInitialClassName,
  resolveInitialOffset,
  resolveInitialStyle,
  resolveKeyframeClassName,
  resolveKeyframeDecorStyle,
  resolveKeyframePoseStyle,
  resolveKeyframeOffset,
  resolveStyleDefaultsForTarget,
  resolveKeyframeStyle,
  resolveRootClassName,
  resolveRootStyle,
} from './decor-resolution'
export {
  EDITOR_V2_ROOT_PERSO_ID,
  EDITOR_V2_STORY_ID,
  type BuildSceneV2Failure,
  type BuildSceneV2Result,
  type BuildSceneV2Success,
  type StyleDefaultCapture,
  type StyleDefaultRequest,
  type BuilderDiagnostic,
  type BuilderDiagnosticLevel,
} from './types'
