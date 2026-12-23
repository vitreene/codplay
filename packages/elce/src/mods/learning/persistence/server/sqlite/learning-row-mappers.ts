import { BDC_TYPE } from '../../../learning-definition'
import { CHAPTER_TYPE, SCENARIO_ENTRY_KIND } from '../../../organization/learning-organization-config'
import {
  DEFAULT_EVALUATION_SETTINGS,
  EVALUATION_RESULT_BRANCH,
  EVALUATION_RESULT_CONFIG,
} from '../../../evaluation/learning-evaluation-config'
import type { EvaluationResultAction, EvaluationResultBranch } from '../../../evaluation/learning-evaluation-config'
import type { LearningBdc, LearningChapter, LearningDocumentData, LearningPage } from '../../../document/learning-document-types'
import type { MediaMetadata } from '../../../../../core/document/content-document-types'
import type { ListContent } from '../../../../../resources/list/domain/list-types'
import { contentBlockFromSqliteRows } from '../../../../../resources/document/persistence/sqlite/content-block-queries'
import { decodeSqliteText as decodeSqlText } from '../../../../../resources/document/persistence/sqlite/sqlite-text-values'
import {
  sqliteNullableNumber as nullableNumber,
  sqliteNullableText as nullableText,
  sqliteNumberValue as numberValue,
  sqliteStringValue as stringValue,
} from '../../../../../core/persistence/sqlite/sqlite-query-types'
import { cardContentFromSqliteRow } from '../../../../../resources/bdcs/card/persistence/sqlite/card-queries'
import { carouselContentFromSqliteRows } from '../../../../../resources/bdcs/carousel/persistence/sqlite/carousel-queries'
import { questionContentFromSqliteRows } from '../../../../../resources/bdcs/question/persistence/sqlite/question-queries'
import { sectionContentFromSqliteRow } from '../../../../../resources/bdcs/section/persistence/sqlite/section-queries'
import { statisticalGraphContentFromSqliteRow } from '../../../../../resources/bdcs/statistical-graph/persistence/sqlite/statistical-graph-queries'
import type { AppearanceSettings } from '../../../../../config/appearance/appearance-types'
import type { LearningDocumentUnit } from '../../../units/learning-unit-types'
import { byPosition, type SqlRow } from '../../../../../core/persistence/sqlite/sqlite-statements'

// Pure conversions from the rows of the Learning relational schema to document
// values. The whole-document read and the per-unit read both use them.

/** Recreates one chapter and its ordered page references from scenario rows. */
export function chapterFromRow(row: SqlRow, scenarioRows: readonly SqlRow[]): LearningChapter {
  const type = stringValue(row, 'chapter_type') as LearningChapter['type']
  const base: LearningChapter = {
    id: stringValue(row, 'chapter_id'),
    name: decodeSqlText(stringValue(row, 'name')),
    type,
    pageIds: scenarioRows
      .filter((entry) => entry.parent_chapter_id === stringValue(row, 'chapter_id'))
      .filter((entry) => entry.chapter_id === null)
      .sort(byPosition)
      .map((entry) => stringValue(entry, 'page_id')),
    entries: scenarioRows
      .filter((entry) => entry.parent_chapter_id === stringValue(row, 'chapter_id'))
      .sort(byPosition)
      .map(scenarioEntryFromRow),
  }

  switch (type) {
    case CHAPTER_TYPE.EVALUATION:
      return {
        ...base,
        evaluationThreshold: nullableNumber(row, 'evaluation_threshold') ?? DEFAULT_EVALUATION_SETTINGS.threshold,
        evaluationAttemptLimit: nullableNumber(row, 'evaluation_attempt_limit'),
        evaluationRetryScope: nullableText(row, 'evaluation_retry_scope') as LearningChapter['evaluationRetryScope']
          ?? DEFAULT_EVALUATION_SETTINGS.retryScope,
      }
    case CHAPTER_TYPE.STANDARD:
      return base
    default:
      return base
  }
}

/** Recreates a page, its scenario parent and its ordered direct BDCs. */
export function pageFromRow(row: SqlRow, scenarioRows: readonly SqlRow[], placementRows: readonly SqlRow[]): LearningPage {
  const pageId = stringValue(row, 'page_id')
  const scenarioEntry = scenarioRows.find((entry) => entry.page_id === pageId)
  return {
    id: pageId,
    name: decodeSqlText(stringValue(row, 'name')),
    type: stringValue(row, 'page_type') as LearningPage['type'],
    chapterId: nullableText(scenarioEntry ?? {}, 'parent_chapter_id'),
    bdcIds: placementRows
      .filter((placement) => placement.page_id === pageId)
      .sort(byPosition)
      .map((placement) => stringValue(placement, 'content_block_id')),
    ...optionalAppearance(row),
    ...optionalPageEarlyExit(row),
  }
}

/** Recreates a BDC common record and its type-specific detail rows. */
export function bdcFromRows(
  row: SqlRow,
  placementsByBlock: ReadonlyMap<string, SqlRow>,
  avatarsByBlock: ReadonlyMap<string, SqlRow>,
  listsByBlock: ReadonlyMap<string, SqlRow>,
  sectionsByBlock: ReadonlyMap<string, SqlRow>,
  questionsByBlock: ReadonlyMap<string, SqlRow>,
  answerRows: readonly SqlRow[],
  resultRows: readonly SqlRow[],
  carouselsByBlock: ReadonlyMap<string, SqlRow>,
  cardsByBlock: ReadonlyMap<string, SqlRow>,
  statisticalGraphsByBlock: ReadonlyMap<string, SqlRow>,
  allPlacementRows: readonly SqlRow[],
): LearningBdc {
  const id = stringValue(row, 'content_block_id')
  const placement = placementsByBlock.get(id) ?? {}
  const avatar = avatarsByBlock.get(id)
  const list = listsByBlock.get(id)
  const section = sectionsByBlock.get(id)
  const question = questionsByBlock.get(id)
  const carousel = carouselsByBlock.get(id)
  const card = cardsByBlock.get(id)
  const statisticalGraph = statisticalGraphsByBlock.get(id)

  return {
    ...contentBlockFromSqliteRows(row, placement),
    type: stringValue(row, 'content_block_type') as LearningBdc['type'],
    ...(avatar === undefined ? {} : { avatar: JSON.parse(stringValue(avatar, 'content_json')) as NonNullable<LearningBdc['avatar']> }),
    ...(list === undefined ? {} : { list: JSON.parse(stringValue(list, 'content_json')) as ListContent }),
    section: section === undefined ? null : sectionContentFromSqliteRow(section),
    question: question === undefined ? null : questionContentFromSqliteRows(question, answerRows),
    evaluationResult: resultContentFromRows(id, resultRows),
    carousel: carousel === undefined ? null : carouselContentFromSqliteRows(carousel, allPlacementRows),
    card: card === undefined ? null : cardContentFromSqliteRow(card),
    ...(statisticalGraph === undefined
      ? stringValue(row, 'content_block_type') === BDC_TYPE.LIST ? { statisticalGraph: null } : {}
      : { statisticalGraph: statisticalGraphContentFromSqliteRow(statisticalGraph) }),
  }
}

/** Reconstructs both result branches when a result BDC has persisted rows. */
export function resultContentFromRows(id: string, rows: readonly SqlRow[]): LearningBdc['evaluationResult'] {
  const branches = rows.filter((row) => row.result_content_block_id === id)
  const success = branches.find((row) => row.branch === 'success')
  const failure = branches.find((row) => row.branch === 'failure')
  if (success === undefined || failure === undefined) return null

  return {
    success: resultBranchFromRow(success, EVALUATION_RESULT_BRANCH.SUCCESS),
    failure: resultBranchFromRow(failure, EVALUATION_RESULT_BRANCH.FAILURE),
  }
}

/** Reconstructs one branch's Card reference and optional configured action. */
export function resultBranchFromRow(row: SqlRow, branch: EvaluationResultBranch): NonNullable<LearningBdc['evaluationResult']>[EvaluationResultBranch] {
  const action = nullableText(row, 'action') as EvaluationResultAction | null
  const actionLabel = nullableText(row, 'action_label')
  const defaultActionLabel = action === null
    ? ''
    : EVALUATION_RESULT_CONFIG[branch].actions.find((option) => option.value === action)?.label ?? action
  const decodedActionLabel = decodeSqlText(actionLabel ?? defaultActionLabel)
  if (typeof decodedActionLabel !== 'string') throw new Error(`Le libellé de l’action ${branch} doit être du texte.`)
  return {
    cardBdcId: stringValue(row, 'card_content_block_id'),
    action: action === null ? null : {
      type: action,
      label: decodedActionLabel,
    },
  }
}

/** Recreates the model media record without exposing server storage metadata. */
export function mediaFromRow(row: SqlRow): MediaMetadata {
  return {
    id: stringValue(row, 'media_id'),
    name: stringValue(row, 'name'),
    mimeType: stringValue(row, 'mime_type'),
    size: numberValue(row, 'size_bytes'),
    caption: nullableText(row, 'media_caption') ?? '',
  }
}

/** Restores one root scenario entry as a page or chapter reference. */
export function scenarioEntryFromRow(row: SqlRow): LearningDocumentData['scenarioEntries'][number] {
  switch (row.chapter_id) {
    case null:
      return { kind: SCENARIO_ENTRY_KIND.PAGE, pageId: stringValue(row, 'page_id') }
    default:
      return { kind: SCENARIO_ENTRY_KIND.CHAPTER, chapterId: stringValue(row, 'chapter_id') }
  }
}

/** Parses one JSON document column from SQLite. */
export function parseJsonColumn<Value>(row: SqlRow, key: string): Value {
  const value = stringValue(row, key)
  try {
    return JSON.parse(value) as Value
  } catch {
    throw new Error(`Valeur JSON invalide en base : ${key}`)
  }
}

/** Reads a nullable SQLite boolean and rejects values outside its stored domain. */
export function nullableBoolean(row: SqlRow, key: string): boolean | undefined {
  const value = row[key]
  if (value === null || value === undefined) return undefined
  if (value === 0 || value === 0n) return false
  if (value === 1 || value === 1n) return true
  throw new Error(`Valeur booléenne invalide en base : ${key}`)
}

/** Restores an optional page exit override from its nullable SQLite column. */
export function optionalPageEarlyExit(row: SqlRow): Readonly<{ allowEarlyExit?: boolean }> {
  const value = nullableBoolean(row, 'allow_early_exit')
  return value === undefined ? {} : { allowEarlyExit: value }
}

/** Restores sparse appearance settings from one nullable relational column. */
export function optionalAppearance(row: SqlRow): Readonly<{ appearance?: AppearanceSettings }> {
  const value = nullableText(row, 'appearance_json')
  if (value === null) return {}
  try {
    return { appearance: JSON.parse(value) as AppearanceSettings }
  } catch {
    throw new Error('Réglages d’apparence JSON invalides en base.')
  }
}

/** Recreates the `document` unit from the project row: every field that is not a list. */
export function documentUnitFromRow(row: SqlRow): LearningDocumentUnit {
  return {
    id: stringValue(row, 'project_id'),
    version: numberValue(row, 'format_version') as LearningDocumentUnit['version'],
    name: stringValue(row, 'name'),
    customAppearanceColors: parseJsonColumn<readonly string[]>(row, 'custom_appearance_colors_json'),
    ...optionalAppearance(row),
    revelationDefaults: {
      intro: stringValue(row, 'default_intro_transition_ref') as LearningDocumentData['revelationDefaults']['intro'],
      outro: stringValue(row, 'default_outro_transition_ref') as LearningDocumentData['revelationDefaults']['outro'],
    },
    summary: parseJsonColumn(row, 'summary_json'),
    profile: parseJsonColumn(row, 'profile_json'),
  }
}
