import type { CompiledResourceManifest, SceneDoc } from 'codplay'
import type { OffsetData } from '../app/commands/types'

/** Stable story identifier used by the current single-story ed2 document model. */
export const EDITOR_V2_STORY_ID = 'story-main'

/** Stable perso identifier of the implicit scene-root capsule. */
export const EDITOR_V2_ROOT_PERSO_ID = `${EDITOR_V2_STORY_ID}__root`

/** Severity carried by a builder diagnostic. */
export type BuilderDiagnosticLevel = 'error' | 'warning'

/** Structured issue produced while translating an EditorScene to a V2 SceneDoc. */
export type BuilderDiagnostic = Readonly<{
  level: BuilderDiagnosticLevel
  code: string
  message: string
  context?: Readonly<Record<string, unknown>>
}>

/** CSS style endpoints that the browser bridge must measure at one item's initial pose. */
export type StyleDefaultRequest = Readonly<{
  itemId: string
  initialTimeMs: number
  properties: readonly string[]
}>

/** Browser-computed values kept transiently with the local cqw conversion at capture time. */
export type StyleDefaultCapture = Readonly<{
  values: Readonly<Record<string, unknown>>
  cqwWidthPx: number | null
}>

/** Successful output of the current native V2 editor-builder increment. */
export type BuildSceneV2Success = Readonly<{
  ok: true
  sceneDoc: SceneDoc
  durationMs: number
  preRollMs: number
  /** CSS emitted by capsule-automation; the browser bridge turns it into its preload resource. */
  styleSheet: string
  /** Resolved scene-root grid used by the editor host for its aspect ratio. */
  rootGrid: Readonly<{ rows: number; cols: number }>
  /** Missing source values that need one transient native CSS measurement before publication. */
  styleDefaultRequests: readonly StyleDefaultRequest[]
  /** Reserved for bridge-owned preload entries; content URLs are also derived by CodPlay.build(). */
  preloadManifest: CompiledResourceManifest
  diagnostics: readonly BuilderDiagnostic[]
}>

/** Failed output: no partial SceneDoc is returned when the input cannot be mapped. */
export type BuildSceneV2Failure = Readonly<{
  ok: false
  diagnostics: readonly BuilderDiagnostic[]
}>

/** Result of the isolated native V2 editor builder. */
export type BuildSceneV2Result = BuildSceneV2Success | BuildSceneV2Failure

/**
 * An item held still at one pose during an author editing gesture (`editing`): its pose segments are
 * not built, its state shows this pose, so the gesture's preview (logical state) is what it shows.
 * The scene is not in reading meanwhile; it is rebuilt normally once the gesture ends.
 */
export type ItemHold = Readonly<{ itemId: string; offset: OffsetData }>
