import type { ChapterId } from '../../../../core/document/content-document-types'
import { indexAtEndOrRequested, insertAt } from '../../../../core/document/collection-operations'
import { authoredTextToPlainText } from '../../../../core/document/rich-text-utils'
import { DEFAULT_EVALUATION_SETTINGS } from '../../evaluation/learning-evaluation-config'
import type { LearningChapter } from '../../document/learning-document-types'
import { CHAPTER_TYPE, MAX_SCENARIO_CHAPTER_DEPTH, SCENARIO_ENTRY_KIND } from '../../organization/learning-organization-config'
import { scenarioChapterDepth, scenarioParentChapterId } from '../../organization/learning-scenario-tree'
import type { LearningCommandHandlers } from '../processing/learning-command-handlers'
import { fail } from '../operations/command-helpers'
import { chapterSubtreeHeight } from '../rules/scenario-checks'
import { readEntries, writeEntries } from './scenario-entries'

/** Collects a chapter and every chapter nested beneath it. */
function chapterSubtreeIds(chapters: readonly LearningChapter[], chapterId: ChapterId): ReadonlySet<ChapterId> {
  const chaptersById = new Map(chapters.map((chapter) => [chapter.id, chapter]))
  const chapterIds = new Set<ChapterId>()
  const visit = (currentId: ChapterId): void => {
    if (chapterIds.has(currentId)) return
    chapterIds.add(currentId)
    chaptersById.get(currentId)?.entries.forEach((entry) => {
      if (entry.kind === SCENARIO_ENTRY_KIND.CHAPTER) visit(entry.chapterId)
    })
  }
  visit(chapterId)
  return chapterIds
}

/** Fails when an Evaluation chapter would hold a sub-chapter or be nested. */
function assertEvaluationNesting(parent: LearningChapter | undefined, chapterType: LearningChapter['type'] | undefined): void {
  if (parent?.type === CHAPTER_TYPE.EVALUATION) fail('Un chapitre Évaluation ne peut pas contenir de sous-chapitre.')
  if (parent !== undefined && chapterType === CHAPTER_TYPE.EVALUATION) fail('Un chapitre Évaluation ne peut pas être imbriqué.')
}

/** Fails when a chapter name is empty once its rich text is flattened. */
function assertChapterName(name: LearningChapter['name'], chapterId: ChapterId): void {
  if (authoredTextToPlainText(name).trim().length === 0) fail(`Le nom du chapitre ne peut pas être vide : ${chapterId}`)
}

/** Handles the chapter commands: each reads and writes the chapter units and the entry lists it touches, never a page. */
export const CHAPTER_HANDLERS = {
  'chapter.create': (transaction, command) => {
    if (transaction.hasChapter(command.chapterId)) fail(`Chapitre déjà présent : ${command.chapterId}`)
    const parentChapterId = command.parentChapterId ?? null
    const parent = parentChapterId === null ? undefined : transaction.chapter(parentChapterId)
    assertEvaluationNesting(parent, command.chapterType)
    if (parentChapterId !== null && scenarioChapterDepth(transaction.scenarioTree(), parentChapterId) >= MAX_SCENARIO_CHAPTER_DEPTH) {
      fail(`La profondeur maximale est de ${MAX_SCENARIO_CHAPTER_DEPTH} niveaux.`)
    }
    const chapter: LearningChapter = {
      id: command.chapterId,
      name: command.name,
      type: command.chapterType ?? CHAPTER_TYPE.STANDARD,
      pageIds: [],
      entries: [],
      ...(command.chapterType === CHAPTER_TYPE.EVALUATION ? {
        evaluationThreshold: DEFAULT_EVALUATION_SETTINGS.threshold,
        evaluationAttemptLimit: DEFAULT_EVALUATION_SETTINGS.attemptLimit,
        evaluationRetryScope: DEFAULT_EVALUATION_SETTINGS.retryScope,
      } : {}),
    }
    transaction.writeChapter(chapter)
    writeEntries(transaction, parentChapterId, [...readEntries(transaction, parentChapterId), { kind: SCENARIO_ENTRY_KIND.CHAPTER, chapterId: chapter.id }])
  },
  'chapter.rename': (transaction, command) => {
    const chapter = transaction.chapter(command.chapterId)
    assertChapterName(command.name, chapter.id)
    transaction.writeChapter({ ...chapter, name: command.name }, chapter)
  },
  'chapter.evaluation.settings.update': (transaction, command) => {
    const chapter = transaction.chapter(command.chapterId)
    if (chapter.type !== CHAPTER_TYPE.EVALUATION) fail(`Les réglages d’évaluation ne s’appliquent pas au chapitre ${command.chapterId}`)
    if (command.attemptLimit !== null && (!Number.isInteger(command.attemptLimit) || command.attemptLimit < 1)) {
      fail('La limite de tentatives doit être un entier positif ou illimitée')
    }
    transaction.writeChapter({ ...chapter, evaluationAttemptLimit: command.attemptLimit, evaluationRetryScope: command.retryScope }, chapter)
  },
  'chapter.delete': (transaction, command) => {
    const chapter = transaction.chapter(command.chapterId)
    if (chapter.entries.length > 0) fail(`Impossible de supprimer un chapitre non vide : ${command.chapterId}`)
    const parentChapterId = scenarioParentChapterId(transaction.scenarioTree(), chapter.id)
    writeEntries(
      transaction,
      parentChapterId,
      readEntries(transaction, parentChapterId).filter((entry) => entry.kind !== SCENARIO_ENTRY_KIND.CHAPTER || entry.chapterId !== chapter.id),
    )
    transaction.removeChapter(chapter.id)
  },
  'chapter.move': (transaction, command) => {
    const targetParentChapterId = command.parentChapterId ?? null
    const tree = transaction.scenarioTree()
    const chapter = transaction.chapter(command.chapterId)
    const targetParent = targetParentChapterId === null ? undefined : transaction.chapter(targetParentChapterId)
    assertEvaluationNesting(targetParent, chapter.type)
    if (targetParentChapterId !== null && chapterSubtreeIds(tree.chapters, chapter.id).has(targetParentChapterId)) {
      fail('Un chapitre ne peut pas être déplacé dans sa propre sous-arborescence.')
    }
    const targetDepth = targetParentChapterId === null ? 0 : scenarioChapterDepth(tree, targetParentChapterId)
    if (targetDepth + chapterSubtreeHeight(tree.chapters, chapter.id) > MAX_SCENARIO_CHAPTER_DEPTH) {
      fail(`La profondeur maximale est de ${MAX_SCENARIO_CHAPTER_DEPTH} niveaux.`)
    }
    const sourceParentChapterId = scenarioParentChapterId(tree, chapter.id)
    const sourceEntries = readEntries(transaction, sourceParentChapterId)
    const sourceIndex = sourceEntries.findIndex((entry) => entry.kind === SCENARIO_ENTRY_KIND.CHAPTER && entry.chapterId === chapter.id)
    if (sourceIndex < 0) fail(`Entrée de chapitre absente : ${chapter.id}`)
    const targetIndex = indexAtEndOrRequested(readEntries(transaction, targetParentChapterId).length, command.index)
    const insertionIndex = sourceParentChapterId === targetParentChapterId && sourceIndex < targetIndex ? targetIndex - 1 : targetIndex
    writeEntries(
      transaction,
      sourceParentChapterId,
      sourceEntries.filter((entry) => entry.kind !== SCENARIO_ENTRY_KIND.CHAPTER || entry.chapterId !== chapter.id),
    )
    writeEntries(
      transaction,
      targetParentChapterId,
      insertAt(readEntries(transaction, targetParentChapterId), { kind: SCENARIO_ENTRY_KIND.CHAPTER, chapterId: chapter.id }, insertionIndex),
    )
  },
} satisfies LearningCommandHandlers
