import { DocumentUnitStore } from '../../../core/units/document-unit-store'
import type { UnitPatch } from '../../../core/units/unit-patch'
import { unitKindOf } from '../../../core/units/unit-key'
import type { LearningDocument } from '../document/learning-document'
import { LearningUnitCodec } from '../units/learning-unit-codec'
import { LEARNING_UNIT_KIND } from '../units/learning-unit-types'
import type { LearningPlayer } from '../reading/learning-player'
import { learningTestStateService } from '../reading/learning-test-state-service'
import type { LearningPreviewSnapshot } from './learning-preview-session'

/** What the session must do after one patch. */
export type LearningUnitFollowResult =
  | Readonly<{ kind: 'ignored' }>
  | Readonly<{ kind: 'resync' }>
  | Readonly<{ kind: 'applied'; snapshot: LearningPreviewSnapshot }>

/** What the follower reads from the session each time a patch arrives. */
export type LearningUnitFollowContext = Readonly<{
  snapshot: LearningPreviewSnapshot
  composition: LearningPlayer | null
  /** Resolves the media sources of a document that holds new media. */
  resolveMediaSources: (document: LearningDocument) => Promise<Readonly<Record<string, string>>>
}>

/**
 * Keeps the preview's document in step with the editor's unit patches and applies each one
 * to the running player. It holds the document as units, so a patch costs the units it
 * carries; the reader falls back to a full snapshot (`resync`) for anything it cannot apply.
 */
export class LearningPreviewUnitFollower {
  /** The document as units, built when the first patch arrives; `null` until then. */
  private units: DocumentUnitStore<LearningDocument> | null = null
  /** Rank of the last patch the shown document includes; `null` when it is unknown. */
  private sequence: number | null = null

  /** Starts following from a snapshot the session presented; `sequence` is the last patch it includes. */
  public reset(sequence: number | null): void {
    this.units = null
    this.sequence = sequence
  }

  /** Applies one patch received in order, or says why the session must ask for a full snapshot. */
  public async apply(
    message: Readonly<{ sequence: number; patch: UnitPatch }>,
    context: LearningUnitFollowContext,
  ): Promise<LearningUnitFollowResult> {
    if (this.sequence === null) return { kind: 'resync' }
    if (message.sequence <= this.sequence) return { kind: 'ignored' }
    if (message.sequence !== this.sequence + 1 || context.composition === null) return this.fail()
    this.units ??= LearningUnitCodec.createStore(context.snapshot.documentModel)
    this.units.applyPatch(message.patch)
    const documentModel = this.units.view()
    const keys = message.patch.units.map((unit) => unit.key)
    const hasNewMedia = keys.some((key) => unitKindOf(key) === LEARNING_UNIT_KIND.MEDIA)
    const mediaSources = hasNewMedia ? await context.resolveMediaSources(documentModel) : context.snapshot.mediaSources
    const testState = learningTestStateService.reconcileProjectTestState(documentModel, context.snapshot.testState)
    if (testState !== context.snapshot.testState) return this.fail()
    const applied = await context.composition.applyDocumentChange(documentModel, keys, mediaSources)
    if (!applied) return this.fail()
    this.sequence = message.sequence
    return { kind: 'applied', snapshot: { ...context.snapshot, documentModel, mediaSources } }
  }

  /** Forgets the units: the full snapshot that follows replaces the document they describe. */
  private fail(): LearningUnitFollowResult {
    this.reset(null)
    return { kind: 'resync' }
  }
}
