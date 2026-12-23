import { createControllerMachine } from '../../../core/controller/controller-machine'
import type { ControllerMachineServices } from '../../../core/controller/controller-machine'
import type { ElceProjectSummary } from '../../../core/persistence/project-api/project-api-types'
import type { DocumentStore } from '../../../core/persistence/indexed-db/document-store-types'
import type { ProjectSessionOperation, ProjectSessionPort } from '../../../core/projects/project-session-types'
import type { SectionContent } from '../../../resources/bdcs/section/domain/section-types'
import type { ElceSectionChange } from '../../../resources/anchoring/domain/anchor-types'
import type { SectionSelection } from '../../../resources/bdcs/section/authoring/section-selection-types'
import { SECTION_BDC_TYPE } from '../../../resources/bdcs/section/section-config'
import type { MediaMetadata } from '../../../core/document/content-document-types'
import type { UnitReader } from '../../../core/units/unit-types'
import { unitIdOf, unitKindOf } from '../../../core/units/unit-key'
import { createObjectUrl, resolveImportedMedia } from '../../../core/media/media-import-service'
import { QuizHuntDocumentService } from '../document/quiz-hunt-document-service'
import { QuizHuntUnitCodec } from '../units/quiz-hunt-unit-codec'
import { QuizHuntCommandProcessor } from '../commands/quiz-hunt-command-processor'
import type { QuizHuntDocument } from '../document/quiz-hunt-document-types'
import type { QuizHuntCommand } from '../commands/quiz-hunt-command-types'
import { bdcUnitKey, QUIZ_HUNT_UNIT_KIND, pageUnitKey } from '../units/quiz-hunt-unit-types'

export type { QuizHuntCommand } from '../commands/quiz-hunt-command-types'

export type QuizHuntCompositionEvent =
  | Readonly<{ type: 'question.media.file.import'; bdcId: string; file: File; media: MediaMetadata }>
  | Readonly<{ type: 'card.media.file.import'; bdcId: string; file: File; media: MediaMetadata }>
  | Readonly<{
    type: 'section.change'
    sectionBdcId: string
    change: ElceSectionChange
    historyGroupKey?: string
    selectionBefore?: SectionSelection
    selectionAfter?: SectionSelection
  }>

export interface QuizHuntSelection {
  readonly pageId: string | null
  readonly chapterId: string | null
  readonly sectionSelection: SectionSelection | null
}

export type QuizHuntChange =
  | Readonly<{ kind: 'command'; command: QuizHuntCommand; recordedAt: number; groupKey: string | null; recordHistory: boolean }>
  | Readonly<{ kind: 'page-create'; command: Extract<QuizHuntCommand, { type: 'page.create' }>; recordedAt: number }>
  | Readonly<{
    kind: 'section-edit'
    bdcId: string
    change: ElceSectionChange
    recordedAt: number
    groupKey: string | null
    selectionBefore?: SectionSelection
    selectionAfter?: SectionSelection
  }>
  | Readonly<{ kind: 'question-media-import'; bdcId: string; file: File; media: MediaMetadata }>
  | Readonly<{ kind: 'card-media-import'; bdcId: string; file: File; media: MediaMetadata }>

type PageCreateEvent = Extract<QuizHuntCommand, { type: 'page.create' }>
type QuizHuntControllerServices = ControllerMachineServices<
  QuizHuntDocument, QuizHuntCommand, QuizHuntChange, QuizHuntSelection,
  ElceProjectSummary, ProjectSessionOperation, DocumentStore<QuizHuntDocument>,
  ProjectSessionPort<QuizHuntDocument>, PageCreateEvent, QuizHuntCompositionEvent, null
>

/** Resolves the current Section content for a queued rich-text transaction. */
function findSection(units: UnitReader, bdcId: string): SectionContent {
  const bdc = units.read(bdcUnitKey(bdcId)) as QuizHuntDocument['bdcs'][number] | undefined
  if (bdc?.type !== SECTION_BDC_TYPE || bdc.section === null) throw new Error('La Section Quiz Hunt est absente.')
  return bdc.section
}

/** Reads Quiz Hunt media units for deduplication without assembling the document. */
function readQuizHuntMedia(units: UnitReader): readonly MediaMetadata[] {
  return units.keysOfKind(QUIZ_HUNT_UNIT_KIND.MEDIA).flatMap((key) => {
    const media = units.read(key) as MediaMetadata | undefined
    return media === undefined ? [] : [media]
  })
}

/** Creates the Quiz Hunt composition of the existing queued XState controller. */
export function createQuizHuntControllerMachine(documents = new QuizHuntDocumentService()) {
  const commands = new QuizHuntCommandProcessor(documents)
  const services: QuizHuntControllerServices = {
    document: {
      createInitialDocument: () => documents.createInitialDocument(),
      createUnits: (document) => {
        const units = QuizHuntUnitCodec.createStore(document, documents)
        commands.initialize(units)
        return units
      },
      createPageCommand: (_document, event) => event,
      applyCommand: (units, command) => commands.apply(units, command),
      mergeMedia: (units, canonicalMediaId, duplicateMediaIds) => commands.mergeMedia(units, canonicalMediaId, duplicateMediaIds),
    },
    changes: {
      documentChangeForEvent: (event, recordedAt) => {
        if (event.type === 'question.media.file.import') {
          return { kind: 'question-media-import', bdcId: event.bdcId, file: event.file, media: event.media }
        }
        if (event.type === 'card.media.file.import') {
          return { kind: 'card-media-import', bdcId: event.bdcId, file: event.file, media: event.media }
        }
        if (event.type === 'section.change') {
          if (event.change.kind !== 'content') return null
          return {
            kind: 'section-edit',
            bdcId: event.sectionBdcId,
            change: event.change,
            recordedAt,
            groupKey: event.historyGroupKey ?? null,
            selectionBefore: event.selectionBefore,
            selectionAfter: event.selectionAfter,
          }
        }
        if (event.type === 'page.create') return { kind: 'page-create', command: event, recordedAt }
        if (event.type !== 'document.apply') return null
        return { kind: 'command', command: event.command, recordedAt, groupKey: event.historyGroupKey ?? null, recordHistory: event.recordHistory !== false }
      },
      prepare: async (change, units, store, signal) => {
        if (change.kind !== 'question-media-import' && change.kind !== 'card-media-import') {
          return { operation: change, mediaCreated: false, mediaSource: null }
        }
        if (store === null) throw new Error('Le stockage Quiz Hunt n’est pas configuré pour un import média.')
        const { media, created } = await resolveImportedMedia(change.file, change.media, readQuizHuntMedia(units), store, signal)
        const source = created ? createObjectUrl(change.file) : null
        return {
          operation: { ...change, media },
          mediaCreated: created,
          mediaSource: source === null ? null : { mediaId: media.id, source },
        }
      },
      commandForChange: (change, mediaCreated, units) => {
        if (change.kind === 'page-create') return change.command
        if (change.kind === 'command') return change.command
        if (change.kind === 'section-edit') {
          if (change.change.kind !== 'content') throw new Error('Quiz Hunt édite les Sections sans ancres.')
          const previous = findSection(units, change.bdcId)
          return {
            type: 'section.update',
            bdcId: change.bdcId,
            section: { ...previous, title: change.change.title, content: change.change.content, markup: change.change.markup },
          }
        }
        if (change.kind === 'question-media-import') return mediaCreated
          ? { type: 'bdc.question.media.attach', bdcId: change.bdcId, media: change.media }
          : { type: 'bdc.question.media.set', bdcId: change.bdcId, mediaId: change.media.id }
        return mediaCreated
          ? { type: 'bdc.card.media.attach', bdcId: change.bdcId, media: change.media }
          : { type: 'bdc.card.media.set', bdcId: change.bdcId, mediaId: change.media.id }
      },
      isImportChange: (change) => change?.kind === 'question-media-import' || change?.kind === 'card-media-import',
      historyMetadata: (change, selection) => {
        if (change.kind === 'question-media-import' || change.kind === 'card-media-import') {
          return { kind: 'commit', groupKey: null, recordHistory: true, recordedAt: Date.now(), selectCreatedPage: false }
        }
        if (change.kind === 'page-create') {
          return { kind: 'commit', groupKey: null, recordHistory: true, recordedAt: change.recordedAt, selectCreatedPage: true }
        }
        if (change.kind === 'section-edit') {
          return {
            kind: 'commit',
            groupKey: change.groupKey,
            recordHistory: change.change.kind !== 'anchor-ratio',
            recordedAt: change.recordedAt,
            selectCreatedPage: false,
            ...(change.selectionBefore === undefined ? {} : {
              selectionBefore: { ...selection, sectionSelection: change.selectionBefore },
            }),
            ...(change.selectionAfter === undefined ? {} : {
              selectionAfter: { ...selection, sectionSelection: change.selectionAfter },
            }),
          }
        }
        return {
          kind: 'commit', groupKey: change.groupKey, recordHistory: change.recordHistory,
          recordedAt: change.recordedAt, selectCreatedPage: false,
        }
      },
    },
    selection: {
      initial: (units) => ({ pageId: firstPageId(units), chapterId: null, sectionSelection: null }),
      afterReplace: (units, current) => units.has(pageUnitKey(current.pageId ?? ''))
        ? { ...current, sectionSelection: null }
        : { pageId: firstPageId(units), chapterId: null, sectionSelection: null },
      afterCommand: (units, command, batch, current, selectCreatedPage, selectionAfter) => {
        const createdPageKey = selectCreatedPage && command.type === 'page.create'
          ? batch.changes.find((change) => unitKindOf(change.key) === QUIZ_HUNT_UNIT_KIND.PAGE && change.before === undefined)?.key
          : undefined
        const createdPageId = createdPageKey === undefined ? undefined : unitIdOf(createdPageKey)
        if (createdPageId !== undefined) return { pageId: createdPageId, chapterId: null, sectionSelection: null }
        if (command.type === 'page.delete' && current.pageId === command.pageId) {
          return { pageId: summaryPageId(units), chapterId: null, sectionSelection: null }
        }
        const sectionSelection = selectionAfter?.sectionSelection ?? current.sectionSelection
        return {
          ...current,
          sectionSelection: sectionSelection !== null && units.has(bdcUnitKey(sectionSelection.sectionBdcId))
            ? sectionSelection
            : null,
        }
      },
      selectPage: (_units, current, pageId) => ({ ...current, pageId, chapterId: null, sectionSelection: null }),
      selectChapter: (_units, current, chapterId) => ({ ...current, pageId: null, chapterId, sectionSelection: null }),
    },
    queuedEventTypes: ['question.media.file.import', 'card.media.file.import', 'section.change'],
    additionalEventTypes: [],
    createInitialCompositionState: () => null,
    handleAdditionalEvent: () => ({}),
    isBootstrapOperation: (operation) => operation.kind === 'bootstrap',
  }
  return createControllerMachine(services)
}

/** Returns the first page in the store's stable creation order. */
function firstPageId(units: UnitReader): string | null {
  const firstKey = units.keysOfKind(QUIZ_HUNT_UNIT_KIND.PAGE)[0]
  return firstKey === undefined ? null : unitIdOf(firstKey) as string
}

/** Prefers the required summary page when a selected page was removed. */
function summaryPageId(units: UnitReader): string | null {
  const pageKeys = units.keysOfKind(QUIZ_HUNT_UNIT_KIND.PAGE)
  const summaryKey = pageKeys.find((key) => {
    const page = units.read(key) as QuizHuntDocument['pages'][number] | undefined
    return page?.type === 'summary'
  })
  return summaryKey === undefined ? firstPageId(units) : unitIdOf(summaryKey) as string
}

/** Reports whether a queued Quiz Hunt media import can be cancelled. */
export function isQuizHuntImportChange(change: QuizHuntChange | undefined): boolean {
  return change?.kind === 'question-media-import' || change?.kind === 'card-media-import'
}
