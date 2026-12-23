import { BDC_LOCATION } from '../../../core/document/content-location'
import { LearningDocument } from '../document/learning-document'
import type { LearningDocumentCommand } from './learning-document-command-types'
import type { LearningDocumentService } from '../document/learning-document-service'
import type { LearningCommandResourceServices } from './learning-command-resource-services'
import { DocumentUnitStore } from '../../../core/units/document-unit-store'
import type { ChangeBatch, UnitReader } from '../../../core/units/unit-types'
import type { UnitStore } from '../../../core/units/unit-store'
import { LearningUnitCodec } from '../units/learning-unit-codec'
import { LearningCommandProcessor } from './processing/learning-command-processor'
import { DOCUMENT_SETTINGS_HANDLERS } from './handlers/document-settings-handlers'
import { createSectionHandlers } from './handlers/section-handlers'
import { CHAPTER_HANDLERS } from './handlers/chapter-handlers'
import { createPageHandlers } from './handlers/page-handlers'
import { createBdcHandlers } from './handlers/bdc-handlers'
import { createAnchorHandlers } from './handlers/anchor-handlers'
import { MEDIA_HANDLERS } from './handlers/media-handlers'
import { createContentHandlers } from './handlers/content-handlers'
import { createAvatarHandlers } from './handlers/avatar-handlers'
import { childBdcIdsOf } from './rules/bdc-relation-checks'
import type { LearningBdc } from '../document/learning-document-types'

/** Dispatches Learning document commands through their owning domain services. */
export class LearningDocumentCommandService {
  private readonly documentService: LearningDocumentService
  private readonly resources: LearningCommandResourceServices
  private readonly processor: LearningCommandProcessor

  public constructor(
    documentService: LearningDocumentService,
    resources: LearningCommandResourceServices,
  ) {
    this.documentService = documentService
    this.resources = resources
    this.processor = new LearningCommandProcessor({ ...DOCUMENT_SETTINGS_HANDLERS, ...createSectionHandlers(resources), ...CHAPTER_HANDLERS, ...createPageHandlers(resources, documentService), ...createBdcHandlers(resources), ...createAnchorHandlers(resources), ...MEDIA_HANDLERS, ...createContentHandlers(resources), ...createAvatarHandlers(resources) }, resources)
  }

  /** Applies one command to a document value and returns the new document value. */
  public applyCommand(document: LearningDocument, command: LearningDocumentCommand): LearningDocument {
    const store = LearningUnitCodec.createStore(document)
    this.processor.apply(store, command)
    return store.view()
  }

  /** Applies one command to the document held by a unit store, writing the units it changes, and returns the batch. */
  public applyToStore(store: DocumentUnitStore<LearningDocument>, command: LearningDocumentCommand): ChangeBatch {
    return this.processor.apply(store, command)
  }

  /** Validates one command through its existing unit handlers without assembling or changing the live document. */
  public validateCommand(units: UnitStore, command: LearningDocumentCommand): void {
    const isolated = DocumentUnitStore.fromEntries(new LearningUnitCodec(), units.snapshot())
    this.processor.apply(isolated, command)
  }

  /** Checks the rules a batch triggers, reading the rest of the document through `reader`; used for a batch that did not come from a command. */
  public checkBatch(reader: UnitReader, batch: ChangeBatch): void {
    this.processor.rules.evaluate(reader, batch)
  }

  /** Verifies the full invariant chain with the resource services in this composition. */
  public assertDocumentInvariants(document: LearningDocument): void {
    this.documentService.assertDocumentInvariants(document, this.resources)
  }

  /** Reads the direct BDC children named by one BDC's authored content. */
  public childBdcIdsOf(bdc: LearningBdc): readonly string[] {
    return childBdcIdsOf(bdc, this.resources)
  }

  /** Checks whether the authoritative move command accepts a destination page. */
  public canMoveBdcToPage(document: LearningDocument, bdcId: string, pageId: string, index: number): boolean {
    try {
      this.applyCommand(document, {
        type: 'bdc.move',
        bdcId,
        placement: { kind: BDC_LOCATION.PAGE, pageId, index },
      })
      return true
    } catch {
      return false
    }
  }
}
