import { SCENARIO_ENTRY_KIND } from '../organization/learning-organization-config'
import type { LearningBdc, LearningChapter, LearningDocumentData, LearningPage, MediaId, MediaMetadata, PageId } from './learning-document-types'
import { authoredTextToPlainText } from '../../../core/document/rich-text-utils'
import { isRichTextDocument, parseInlineTextTokens } from '../inline-text/learning-inline-text-value'
import { migrateLegacyCarouselCueDurations } from '../../../resources/bdcs/carousel/domain/carousel-service'
import type { LegacyCarouselContent } from '../../../resources/bdcs/carousel/domain/carousel-service'
import { assertDocumentIdentifiers } from './learning-document-identifiers'
import { scenarioPageIdsInOrder } from '../organization/learning-scenario-tree'
import { CARD_BDC_TYPE, CARD_PRESET_ID } from '../../../resources/bdcs/card/card-config'
import { ElceCardService } from '../../../resources/bdcs/card/domain/card-service'
import type { CardContent } from '../../../resources/bdcs/card/domain/card-types'
import {
  EVALUATION_RESULT_BRANCH,
  EVALUATION_RESULT_CONFIG,
} from '../evaluation/learning-evaluation-config'
import type { EvaluationResultBranch } from '../evaluation/learning-evaluation-config'

export const ELCE_DOCUMENT_VERSION = 18 as const

/** Owns the serializable Learning document value and its versioned codec. */
export class LearningDocument {
  public readonly data: LearningDocumentData
  /** Scenario page order, computed on first use: the data of a document never changes. */
  private scenarioPageIdsCache: readonly PageId[] | undefined
  /** BDCs by identifier, built on first use. */
  private bdcIndex: ReadonlyMap<string, LearningBdc> | undefined
  /** Pages by identifier, built on first use. */
  private pageIndex: ReadonlyMap<string, LearningPage> | undefined

  public constructor(data: LearningDocumentData) {
    this.data = data
  }

  public get id(): string {
    return this.data.id
  }

  public get chapters(): readonly LearningChapter[] {
    return this.data.chapters
  }

  public get pages(): readonly LearningPage[] {
    return this.data.pages
  }

  public get scenarioPageIds(): readonly PageId[] {
    this.scenarioPageIdsCache ??= scenarioPageIdsInOrder(this.data)
    return this.scenarioPageIdsCache
  }

  public get catalogPageIds(): readonly PageId[] {
    return this.data.catalogPageIds
  }

  public get bdcs(): readonly LearningBdc[] {
    return this.data.bdcs
  }

  public get medias() {
    return this.data.medias
  }

  /** Returns one BDC, or undefined when the document has none with this identifier. */
  public bdc(bdcId: string): LearningBdc | undefined {
    this.bdcIndex ??= new Map(this.data.bdcs.map((bdc) => [bdc.id, bdc]))
    return this.bdcIndex.get(bdcId)
  }

  /** Returns one page, or undefined when the document has none with this identifier. */
  public page(pageId: string): LearningPage | undefined {
    this.pageIndex ??= new Map(this.data.pages.map((page) => [page.id, page]))
    return this.pageIndex.get(pageId)
  }

  /** Returns one media record, or undefined when the document has none with this identifier. */
  public media(mediaId: MediaId): MediaMetadata | undefined {
    return this.data.medias.find((candidate) => candidate.id === mediaId)
  }

  /** Returns the structured-clone-safe value stored in IndexedDB. */
  public toJSON(): LearningDocumentData {
    return this.data
  }

  /** Rehydrates legacy documents, including Carousel timing and custom palette formats. */
  public static fromJSON(value: unknown): LearningDocument {
    if (!isRecord(value) || (value.version !== 7 && value.version !== 8 && value.version !== 9 && value.version !== 10
      && value.version !== 11 && value.version !== 12 && value.version !== 13 && value.version !== 14
      && value.version !== 15 && value.version !== 16 && value.version !== 17 && value.version !== ELCE_DOCUMENT_VERSION)) {
      const version = isRecord(value) ? value.version : undefined
      throw new Error(`Version de document Elcé non supportée : ${String(version)}`)
    }
    const v11Data = value.version === 7
      ? migrateV9Document(migrateV7Document(value))
      : value.version === 8
        ? migrateV9Document(migrateV8Document(value))
        : value.version === 9 || value.version === 10
          ? migrateV9Document(value)
          : value
    const currentData = v11Data.version === 11 ? migrateV11Document(v11Data) : v11Data
    const v12Data = currentData.version === 12 ? migrateV12Document(currentData) : currentData
    const v14Data = v12Data.version === 13 ? migrateV13Document(v12Data) : v12Data
    const v15Data = v14Data.version === 14
      ? migrateV14Document(v14Data)
      : v14Data as unknown as LearningDocumentData
    const v16Data = v15Data.version === 15
      ? migrateV15Document(v15Data as Record<string, unknown>)
      : v15Data as Record<string, unknown>
    const v17Data = v16Data.version === 16
      ? migrateV16Document(v16Data)
      : v16Data
    const data = v17Data.version === 17
      ? migrateV17Document(v17Data)
      : v17Data as unknown as LearningDocumentData
    const document = new LearningDocument(normalizeQuestionAnswerLabels(data))
    assertDocumentIdentifiers(document.data)
    return document
  }
}

/** Promotes a v8 document to the v9 shape that introduced page early exit. */
function migrateV8Document(value: Record<string, unknown>): Record<string, unknown> {
  return { ...value, version: 9 }
}

/** Upgrades v7 authored text fields while preserving all other document data. */
function migrateV7Document(value: Record<string, unknown>): Record<string, unknown> {
  const migrated: Record<string, unknown> = {
    ...value,
    version: 9,
    summary: mapTextFields(value.summary, ['title', 'description']),
    chapters: mapRecords(value.chapters, (chapter) => mapTextRecordFields(chapter, ['name'])),
    pages: mapRecords(value.pages, (page) => mapTextRecordFields(page, ['name'])),
    bdcs: mapRecords(value.bdcs, migrateBdcTextFields),
  }
  return migrated
}

/** Adds inherited transition defaults and upgrades the document to v11. */
function migrateV9Document(value: Record<string, unknown>): Record<string, unknown> {
  return {
    ...value,
    version: 11,
    bdcs: mapRecords(value.bdcs, (bdc) => {
      if (!isRecord(bdc.card) || bdc.card.revelation !== undefined) return bdc
      return { ...bdc, card: { ...bdc.card, revelation: { intro: null, outro: null } } }
    }),
  }
}

/** Converts legacy Avatar cue starts into the Carousel's persisted durations. */
function migrateV11Document(value: Record<string, unknown>): Record<string, unknown> {
  const records = Array.isArray(value.bdcs) ? value.bdcs.filter(isRecord) : []
  const voiceDurationByPage = new Map(records.flatMap((bdc) => {
    if (bdc.type !== 'avatar' || typeof bdc.pageId !== 'string' || !isRecord(bdc.avatar) || !isRecord(bdc.avatar.take)
      || typeof bdc.avatar.take.durationMs !== 'number') return []
    return [[bdc.pageId, bdc.avatar.take.durationMs] as const]
  }))
  return {
    ...value,
    version: 12,
    bdcs: mapRecords(value.bdcs, (bdc) => {
      if (!isRecord(bdc.carousel) || !Array.isArray(bdc.carousel.cards)) return bdc
      const voiceDurationMs = typeof bdc.pageId === 'string' ? voiceDurationByPage.get(bdc.pageId) : undefined
      return {
        ...bdc,
        carousel: migrateLegacyCarouselCueDurations(bdc.carousel as unknown as LegacyCarouselContent, voiceDurationMs),
      }
    }),
  }
}

/** Adds the project-scoped custom color palette to the v13 document shape. */
function migrateV12Document(value: Record<string, unknown>): Record<string, unknown> {
  return {
    ...value,
    version: 13,
    customAppearanceColors: Array.isArray(value.customAppearanceColors)
      ? value.customAppearanceColors
      : [],
  }
}

/** Converts each v13 chapter's ordered pages into ordered scenario entries. */
function migrateV13Document(value: Record<string, unknown>): Record<string, unknown> {
  return {
    ...value,
    version: 14,
    chapters: mapRecords(value.chapters, (chapter) => ({
      ...chapter,
      entries: Array.isArray(chapter.entries)
        ? chapter.entries
        : (Array.isArray(chapter.pageIds) ? chapter.pageIds : []).map((pageId) => ({ kind: SCENARIO_ENTRY_KIND.PAGE, pageId })),
    })),
  }
}

/** Adds the optional Card-hosted List payload to the v15 document shape. */
function migrateV14Document(value: Record<string, unknown>): Record<string, unknown> {
  return {
    ...value,
    version: 15,
    bdcs: mapRecords(value.bdcs, (bdc) => {
      if (!isRecord(bdc.card) || bdc.card.list !== undefined) return bdc
      return { ...bdc, card: { ...bdc.card, list: null } }
    }),
  }
}

/** Adds the standalone List BDC payload slot to the v16 document shape. */
function migrateV15Document(value: Record<string, unknown>): Record<string, unknown> {
  return { ...value, version: 16 }
}

/** Promotes result-variable tokens only inside Evaluation Result messages. */
function migrateV16Document(value: Record<string, unknown>): Record<string, unknown> {
  return {
    ...value,
    version: 17,
    bdcs: mapRecords(value.bdcs, (bdc) => {
      if (!isRecord(bdc.evaluationResult)) return bdc
      return {
        ...bdc,
        evaluationResult: {
          ...bdc.evaluationResult,
          success: migrateEvaluationResultMessage(bdc.evaluationResult.success),
          failure: migrateEvaluationResultMessage(bdc.evaluationResult.failure),
        },
      }
    }),
  }
}

/** Promotes supported result tokens from one legacy branch message. */
function migrateEvaluationResultMessage(value: unknown): unknown {
  if (!isRecord(value) || typeof value.message !== 'string') return value
  return {
    ...value,
    message: parseInlineTextTokens(value.message, { allowEvaluationResultVariables: true }) ?? value.message,
  }
}

/** Converts v17 result messages into real Short Text Card children. */
function migrateV17Document(value: Record<string, unknown>): LearningDocumentData {
  const legacyBdcs = Array.isArray(value.bdcs) ? value.bdcs : []
  const usedBdcIds = new Set(legacyBdcs.flatMap((bdc) =>
    isRecord(bdc) && typeof bdc.id === 'string' ? [bdc.id] : []))
  const cardService = new ElceCardService()
  const bdcs = legacyBdcs.flatMap((item) => {
    if (!isRecord(item)) return [item]
    const bdc = item
    if (bdc.type !== 'evaluation-result' || !isRecord(bdc.evaluationResult)) return [bdc]
    const legacyResult = bdc.evaluationResult
    const branches = Object.values(EVALUATION_RESULT_BRANCH).map((branch) => {
      const legacy = legacyResult[branch]
      const cardBdcId = migratedResultCardId(bdc.id, branch, usedBdcIds)
      const legacyCard = isRecord(legacy) && isRecord(legacy.card) ? legacy.card : {}
      const legacyAction = isRecord(legacy) ? legacy.action : null
      const actionType = typeof legacyAction === 'string'
        ? legacyAction
        : isRecord(legacyAction) && typeof legacyAction.type === 'string' ? legacyAction.type : null
      const actionOption = actionType === null
        ? undefined
        : EVALUATION_RESULT_CONFIG[branch].actions.find((option) => option.value === actionType)
      const actionLabel = isRecord(legacyAction) && typeof legacyAction.label === 'string'
        ? legacyAction.label
        : actionOption?.label ?? (actionType === null ? '' : actionType)
      const message = isRecord(legacy) && legacy.message !== undefined
        ? legacy.message
        : legacyCard.message
      const card = {
        ...cardService.createDefault(),
        overline: migratedCardText(legacyCard.overline, EVALUATION_RESULT_CONFIG[branch].label),
        title: migratedCardText(legacyCard.title, ''),
        description: migratedCardText(legacyCard.description, ''),
        message: migratedCardText(message, ''),
        note: migratedCardText(legacyCard.note, ''),
      }
      const child: LearningBdc = {
        id: cardBdcId,
        type: CARD_BDC_TYPE,
        presetId: CARD_PRESET_ID.TEXT_SHORT,
        pageId: null,
        parentBdcId: typeof bdc.id === 'string' ? bdc.id : null,
        section: null,
        question: null,
        evaluationResult: null,
        carousel: null,
        card,
      }
      return {
        branch,
        child,
        content: {
          cardBdcId,
          action: actionType === null ? null : { type: actionType, label: actionLabel },
        },
      }
    })
    return [
      {
        ...bdc,
        evaluationResult: Object.fromEntries(branches.map(({ branch, content }) => [branch, content])),
      },
      ...branches.map(({ child }) => child as unknown as Record<string, unknown>),
    ]
  })
  return { ...value, version: ELCE_DOCUMENT_VERSION, bdcs } as unknown as LearningDocumentData
}

/** Chooses a stable, unused identifier for one migrated Result Card. */
function migratedResultCardId(
  resultBdcId: unknown,
  branch: EvaluationResultBranch,
  usedBdcIds: Set<string>,
): string {
  const base = `${typeof resultBdcId === 'string' ? resultBdcId : 'result'}-result-${branch}-card`
  let candidate = base
  let suffix = 2
  while (usedBdcIds.has(candidate)) {
    candidate = `${base}-${suffix}`
    suffix += 1
  }
  usedBdcIds.add(candidate)
  return candidate
}

/** Preserves valid legacy Card text and supplies the new field default. */
function migratedCardText(value: unknown, fallback: string): CardContent['title'] {
  if (typeof value === 'string' || isRichTextDocument(value)) return value
  if (value === null || value === undefined) return fallback
  throw new Error('Texte de Carte invalide dans la migration du BDC Résultat.')
}

/** Promotes legacy inline text tokens in the authored fields of one BDC. */
function migrateBdcTextFields(bdc: Record<string, unknown>): Record<string, unknown> {
  const question = mapTextFields(bdc.question, ['title', 'prompt', 'validationLabel'])
  const statisticalGraph = mapTextFields(bdc.statisticalGraph, [
    'overline', 'title', 'categoryAxisLabel', 'seriesAxisLabel', 'editorialText',
  ])
  if (isRecord(statisticalGraph)) {
    statisticalGraph.categories = mapRecords(statisticalGraph.categories, (category) => mapTextRecordFields(category, ['label']))
    statisticalGraph.series = mapRecords(statisticalGraph.series, (series) => mapTextRecordFields(series, ['label']))
  }
  const evaluationResult = isRecord(bdc.evaluationResult)
    ? {
      ...bdc.evaluationResult,
      success: mapTextFields(bdc.evaluationResult.success, ['message']),
      failure: mapTextFields(bdc.evaluationResult.failure, ['message']),
    }
    : bdc.evaluationResult
  return {
    ...bdc,
    section: mapTextFields(bdc.section, ['title']),
    question,
    card: mapTextFields(bdc.card, ['overline', 'title', 'description', 'message', 'note', 'caption']),
    statisticalGraph,
    evaluationResult,
  }
}

/** Flattens legacy enriched Question answers at the persisted document boundary. */
function normalizeQuestionAnswerLabels(data: LearningDocumentData): LearningDocumentData {
  return {
    ...data,
    bdcs: data.bdcs.map((bdc) => {
      if (bdc.question == null) return bdc
      return {
        ...bdc,
        question: {
          ...bdc.question,
          answers: bdc.question.answers.map((answer) => ({
            ...answer,
            label: questionAnswerLabelToPlainText(answer.label),
          })),
        },
      }
    }),
  }
}

/** Keeps plain labels as stored and uses the saved fallback text for old rich values. */
function questionAnswerLabelToPlainText(value: unknown): string {
  if (typeof value === 'string') return value
  return isRichTextDocument(value) ? authoredTextToPlainText(value) : ''
}

/** Promotes configured string fields without changing ordinary strings. */
function mapTextFields(value: unknown, fields: readonly string[]): unknown {
  if (!isRecord(value)) return value
  return mapTextRecordFields(value, fields)
}

/** Applies inline-token migration to the selected properties of one record. */
function mapTextRecordFields(value: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
  const mapped: Record<string, unknown> = { ...value }
  for (const field of fields) {
    const current = mapped[field]
    mapped[field] = typeof current === 'string' ? parseInlineTextTokens(current) ?? current : current
  }
  return mapped
}

/** Maps valid object entries while retaining malformed values for validation. */
function mapRecords(value: unknown, mapper: (record: Record<string, unknown>) => Record<string, unknown>): unknown {
  if (!Array.isArray(value)) return value
  return value.map((item) => isRecord(item) ? mapper(item) : item)
}

/** Narrows untrusted persisted values before migration reads their properties. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
