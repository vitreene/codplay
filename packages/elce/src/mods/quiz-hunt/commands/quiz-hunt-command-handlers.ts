import { createStableId } from '../../../core/document/stable-id'
import { insertAt, removeValue } from '../../../core/document/collection-operations'
import { CARD_BDC_TYPE, CARD_PRESET_ID } from '../../../resources/bdcs/card/card-config'
import { ElceCardService } from '../../../resources/bdcs/card/domain/card-service'
import { QUESTION_BDC_TYPE, QUESTION_PRESET_ID } from '../../../resources/bdcs/question/question-config'
import { ElceQuestionService } from '../../../resources/bdcs/question/domain/question-service'
import { SECTION_BDC_TYPE, SECTION_PRESET_ID } from '../../../resources/bdcs/section/section-config'
import { createEmptyRichTextDocument } from '../../../resources/bdcs/section/domain/section-service'
import type { QuizHuntDocument, QuizHuntPage, QuizHuntRootEntry } from '../document/quiz-hunt-document-types'
import type { QuizHuntCommand } from './quiz-hunt-command-types'
import { QuizHuntUnitIndex } from './quiz-hunt-unit-index'
import { QuizHuntUnitTransaction } from './quiz-hunt-unit-transaction'

/** Picks one command type out of the Quiz Hunt command union. */
export type QuizHuntCommandOf<Type extends QuizHuntCommand['type']> = Extract<QuizHuntCommand, { type: Type }>

/** Applies one command through its owner and the units it changes. */
export type QuizHuntCommandHandler<Type extends QuizHuntCommand['type']> = (
  transaction: QuizHuntUnitTransaction,
  index: QuizHuntUnitIndex,
  command: QuizHuntCommandOf<Type>,
) => void

/** Requires a direct unit handler for every Quiz Hunt command. */
export type CompleteQuizHuntCommandHandlers = {
  readonly [Type in QuizHuntCommand['type']]: QuizHuntCommandHandler<Type>
}

/** Builds Quiz Hunt's direct command table with the shared Question and Card services. */
export function createQuizHuntCommandHandlers(
  questions: ElceQuestionService,
  cards: ElceCardService,
): CompleteQuizHuntCommandHandlers {
  return {
    'document.rename': (transaction, _index, command) => {
      transaction.writeDocument({ ...transaction.document(), name: command.name })
    },
    'chapter.rename': (transaction, _index, command) => {
      const chapter = transaction.chapter(command.chapterId)
      if (chapter !== undefined) transaction.writeChapter({ ...chapter, name: command.name })
    },
    'page.rename': (transaction, _index, command) => {
      const page = transaction.page(command.pageId)
      if (page !== undefined) transaction.writePage({ ...page, name: command.name })
    },
    'page.create': (transaction, index, command) => createPage(transaction, index, questions, command.chapterId, command.name),
    'page.delete': (transaction, index, command) => deletePage(transaction, index, command.pageId),
    'page.color.set': (transaction, index, command) => {
      const document = transaction.document()
      if (command.colorId !== null && !document.settings.groups.some((group) => group.id === command.colorId)) {
        throw new Error('La couleur choisie est absente du sommaire.')
      }
      const page = transaction.page(command.pageId)
      if (page === undefined) return
      const overrides = new Map<string, QuizHuntPage | null>()
      const updated = { ...page, colorId: command.colorId }
      transaction.writePage(updated)
      overrides.set(page.id, updated)
      fillMissingFinalColors(transaction, index, updated, overrides)
      clearInvalidExtraTrigger(transaction, index, overrides)
    },
    'page.mandatory.set': (transaction, index, command) => {
      const page = transaction.page(command.pageId)
      if (page === undefined) return
      const overrides = new Map<string, QuizHuntPage | null>()
      const updated = { ...page, mandatory: command.mandatory }
      transaction.writePage(updated)
      overrides.set(page.id, updated)
      fillMissingFinalColors(transaction, index, updated, overrides)
      clearInvalidExtraTrigger(transaction, index, overrides)
    },
    'group.set': (transaction, _index, command) => {
      const document = transaction.document()
      const exists = document.settings.groups.some((group) => group.id === command.group.id)
      const groups = exists
        ? document.settings.groups.map((group) => group.id === command.group.id ? command.group : group)
        : [...document.settings.groups, command.group]
      transaction.writeDocument({ ...document, settings: { ...document.settings, groups } })
    },
    'group.delete': (transaction, index, command) => {
      const document = transaction.document()
      const overrides = new Map<string, QuizHuntPage | null>()
      for (const pageId of index.pagesWithColor(command.colorId)) {
        const page = transaction.page(pageId)
        if (page === undefined) continue
        const updated = { ...page, colorId: null }
        transaction.writePage(updated)
        overrides.set(pageId, updated)
      }
      transaction.writeDocument({
        ...document,
        settings: { ...document.settings, groups: document.settings.groups.filter((group) => group.id !== command.colorId) },
      })
      clearInvalidExtraTrigger(transaction, index, overrides)
    },
    'settings.update': (transaction, index, command) => {
      const document = transaction.document()
      transaction.writeDocument({ ...document, settings: { ...document.settings, ...command.settings } })
      clearInvalidExtraTrigger(transaction, index)
    },
    'section.create': (transaction, _index, command) => {
      const page = transaction.page(command.pageId)
      if (page === undefined) return
      const bdcId = createStableId('bdc')
      transaction.writeBdc({
        id: bdcId,
        type: SECTION_BDC_TYPE,
        presetId: SECTION_PRESET_ID,
        pageId: page.id,
        parentBdcId: null,
        question: null,
        section: { title: '', markup: '', content: createEmptyRichTextDocument(), revelation: { intro: null, outro: null } },
      })
      transaction.writePage({ ...page, bdcIds: insertAt(page.bdcIds, bdcId, command.index) })
    },
    'section.delete': (transaction, _index, command) => {
      const bdc = transaction.bdc(command.bdcId)
      if (bdc?.type !== SECTION_BDC_TYPE || bdc.pageId === null) return
      const page = transaction.page(bdc.pageId)
      if (page === undefined) return
      transaction.writePage({ ...page, bdcIds: removeValue(page.bdcIds, bdc.id) })
      transaction.removeBdc(bdc.id)
    },
    'section.update': (transaction, _index, command) => {
      const bdc = transaction.bdc(command.bdcId)
      if (bdc?.type !== SECTION_BDC_TYPE) throw new Error('Ce BDC n’est pas une Section.')
      transaction.writeBdc({ ...bdc, section: command.section })
    },
    'bdc.move': (transaction, _index, command) => {
      const page = transaction.page(command.pageId)
      const bdc = transaction.bdc(command.bdcId)
      if (page === undefined || !page.bdcIds.includes(command.bdcId) || bdc?.pageId !== command.pageId || bdc.parentBdcId !== null) return
      const remaining = removeValue(page.bdcIds, command.bdcId)
      transaction.writePage({ ...page, bdcIds: insertAt(remaining, command.bdcId, Math.max(0, Math.min(command.index, remaining.length))) })
    },
    'bdc.question.update': (transaction, _index, command) => {
      questions.assertValid(command.question)
      const bdc = requireQuestionBdc(transaction, command.bdcId)
      transaction.writeBdc({ ...bdc, question: command.question })
    },
    'bdc.question.media.set': (transaction, _index, command) => {
      const bdc = requireQuestionBdc(transaction, command.bdcId)
      transaction.writeBdc({ ...bdc, question: { ...bdc.question!, mediaId: command.mediaId } })
    },
    'bdc.question.media.attach': (transaction, _index, command) => {
      const bdc = requireQuestionBdc(transaction, command.bdcId)
      if (!transaction.hasMedia(command.media.id)) transaction.writeMedia(command.media)
      transaction.writeBdc({ ...bdc, question: { ...bdc.question!, mediaId: command.media.id } })
    },
    'bdc.question.delete': (transaction, _index, command) => deleteQuestion(transaction, command.bdcId),
    'bdc.card.update': (transaction, _index, command) => {
      cards.assertValid(command.card)
      const bdc = requireCardBdc(transaction, command.bdcId)
      transaction.writeBdc({ ...bdc, card: command.card })
    },
    'bdc.card.layout.set': (transaction, _index, command) => {
      const bdc = transaction.bdc(command.bdcId)
      if (bdc?.type !== CARD_BDC_TYPE || bdc.card == null) return
      if (command.layoutId === CARD_PRESET_ID.LIST && bdc.card.list == null) return
      transaction.writeBdc({ ...bdc, presetId: command.layoutId })
    },
    'bdc.card.media.set': (transaction, _index, command) => {
      const bdc = requireCardBdc(transaction, command.bdcId)
      transaction.writeBdc({ ...bdc, card: { ...bdc.card!, mediaId: command.mediaId } })
    },
    'bdc.card.media.attach': (transaction, _index, command) => {
      const bdc = requireCardBdc(transaction, command.bdcId)
      if (!transaction.hasMedia(command.media.id)) transaction.writeMedia(command.media)
      transaction.writeBdc({ ...bdc, card: { ...bdc.card!, mediaId: command.media.id } })
    },
  }
}

/** Creates one page and its required Question or Introduction Section units. */
function createPage(
  transaction: QuizHuntUnitTransaction,
  index: QuizHuntUnitIndex,
  questions: ElceQuestionService,
  chapterId: string | null,
  name: string,
): void {
  const resolvedChapterId = chapterId ?? ensureIntroductionChapter(transaction)
  const chapter = transaction.chapter(resolvedChapterId)
  if (chapter === undefined) throw new Error('La banque demandée est absente.')
  const pageIds = transaction.scenario(resolvedChapterId) as readonly string[]
  if (chapter.type === 'introduction' && pageIds.length > 0) return
  const pageId = createStableId('page')
  const bdcId = createStableId('bdc')
  const questionPage = chapter.type !== 'introduction'
  const page: QuizHuntPage = {
    id: pageId,
    name,
    type: 'flux',
    chapterId: resolvedChapterId,
    bdcIds: [bdcId],
    colorId: chapter.type === 'finals' ? questionColorForTitle(transaction, index, name) : null,
    mandatory: false,
  }
  transaction.writePage(page)
  transaction.writeScenario(resolvedChapterId, [...pageIds, pageId])
  transaction.writeBdc(questionPage
    ? {
      id: bdcId, type: QUESTION_BDC_TYPE, presetId: QUESTION_PRESET_ID, pageId, parentBdcId: null,
      question: questions.createDefault(), section: null,
    }
    : {
      id: bdcId, type: SECTION_BDC_TYPE, presetId: SECTION_PRESET_ID, pageId, parentBdcId: null,
      question: null, section: { title: '', markup: '', content: createEmptyRichTextDocument(), revelation: { intro: null, outro: null } },
    })
}

/** Creates the optional Introduction chapter when a root page is requested. */
function ensureIntroductionChapter(transaction: QuizHuntUnitTransaction): string {
  const chapters = transaction.keysOfKind('chapter')
    .map((key) => key.slice(key.indexOf(':') + 1))
    .flatMap((chapterId) => {
      const chapter = transaction.chapter(chapterId)
      return chapter?.type === 'introduction' ? [chapter] : []
    })
  const existing = chapters[0]
  if (existing !== undefined) return existing.id
  const chapterId = createStableId('introduction')
  const rootEntries = transaction.scenario(null) as readonly QuizHuntRootEntry[]
  const summaryIndex = rootEntries.findIndex((entry) => entry.kind === 'page' && transaction.page(entry.pageId)?.type === 'summary')
  transaction.writeChapter({ id: chapterId, name: 'Introduction', type: 'introduction' })
  transaction.writeScenario(chapterId, [])
  transaction.writeScenario(null, insertAt(rootEntries, { kind: 'chapter', chapterId }, summaryIndex < 0 ? 0 : summaryIndex))
  return chapterId
}

/** Removes one page, its BDC tree and the relationships that point to them. */
function deletePage(transaction: QuizHuntUnitTransaction, index: QuizHuntUnitIndex, pageId: string): void {
  const page = transaction.page(pageId)
  if (page === undefined || page.type === 'summary') return
  const removedBdcIds = new Set<string>()
  const addBdcTree = (bdcId: string): void => {
    removedBdcIds.add(bdcId)
    index.childrenOf(bdcId).forEach(addBdcTree)
  }
  page.bdcIds.forEach(addBdcTree)
  for (const bdcId of removedBdcIds) transaction.removeBdc(bdcId)
  if (page.chapterId === null) {
    const rootEntries = transaction.scenario(null) as readonly QuizHuntRootEntry[]
    transaction.writeScenario(null, rootEntries.filter((entry) => entry.kind !== 'page' || entry.pageId !== pageId))
  }
  if (page.chapterId !== null) {
    const pageIds = transaction.scenario(page.chapterId) as readonly string[]
    transaction.writeScenario(page.chapterId, pageIds.filter((candidateId) => candidateId !== pageId))
  }
  const catalog = transaction.catalog()
  const catalogPageIds = removeValue(catalog.pageIds, pageId)
  const catalogBdcIds = catalog.bdcIds.filter((bdcId) => !removedBdcIds.has(bdcId))
  if (catalogPageIds.length !== catalog.pageIds.length || catalogBdcIds.length !== catalog.bdcIds.length) {
    transaction.writeCatalog({ pageIds: catalogPageIds, bdcIds: catalogBdcIds })
  }
  transaction.removePage(pageId)
  clearInvalidExtraTrigger(transaction, index, new Map([[pageId, null]]))
}

/** Deletes a Question only when its bank page keeps another Question. */
function deleteQuestion(transaction: QuizHuntUnitTransaction, bdcId: string): void {
  const bdc = transaction.bdc(bdcId)
  if (bdc?.question == null || bdc.pageId === null) return
  const page = transaction.page(bdc.pageId)
  if (page === undefined) return
  const hasRemainingQuestion = page.bdcIds.some((candidateId) => candidateId !== bdcId
    && transaction.bdc(candidateId)?.question != null)
  if (page.chapterId !== null && !hasRemainingQuestion) return
  transaction.writePage({ ...page, bdcIds: removeValue(page.bdcIds, bdcId) })
  transaction.removeBdc(bdcId)
}

/** Requires an editable Question BDC. */
function requireQuestionBdc(transaction: QuizHuntUnitTransaction, bdcId: string): QuizHuntDocument['bdcs'][number] & { readonly question: NonNullable<QuizHuntDocument['bdcs'][number]['question']> } {
  const bdc = transaction.bdc(bdcId)
  if (bdc?.type !== QUESTION_BDC_TYPE || bdc.question == null) throw new Error('Ce BDC n’est pas une Question.')
  return bdc as QuizHuntDocument['bdcs'][number] & { readonly question: NonNullable<QuizHuntDocument['bdcs'][number]['question']> }
}

/** Requires an editable Card BDC. */
function requireCardBdc(transaction: QuizHuntUnitTransaction, bdcId: string): QuizHuntDocument['bdcs'][number] & { readonly card: NonNullable<QuizHuntDocument['bdcs'][number]['card']> } {
  const bdc = transaction.bdc(bdcId)
  if (bdc?.type !== CARD_BDC_TYPE || bdc.card == null) throw new Error('Ce BDC n’est pas une Carte.')
  return bdc as QuizHuntDocument['bdcs'][number] & { readonly card: NonNullable<QuizHuntDocument['bdcs'][number]['card']> }
}

/** Copies the latest same-title Question color to still-uncolored Finales. */
function fillMissingFinalColors(
  transaction: QuizHuntUnitTransaction,
  index: QuizHuntUnitIndex,
  sourcePage: QuizHuntPage,
  overrides: Map<string, QuizHuntPage | null>,
): void {
  const questionPages = index.pagesMatchingTitle(sourcePage.name)
    .filter((page) => page.chapterId !== null && transaction.chapter(page.chapterId)?.type === 'questions')
    .flatMap((page) => {
      const current = transaction.page(page.id)
      return current === undefined ? [] : [current]
    })
  const lastQuestion = questionPages.at(-1) ?? sourcePage
  if (lastQuestion.colorId === null) return
  for (const page of index.pagesMatchingTitle(sourcePage.name)) {
    if (page.chapterId === null || transaction.chapter(page.chapterId)?.type !== 'finals') continue
    const current = transaction.page(page.id)
    if (current === undefined || current.colorId !== null) continue
    const updated = { ...current, colorId: lastQuestion.colorId }
    transaction.writePage(updated)
    overrides.set(updated.id, updated)
  }
}

/** Resolves the latest same-title Question color for a newly created Finale. */
function questionColorForTitle(transaction: QuizHuntUnitTransaction, index: QuizHuntUnitIndex, name: string): string | null {
  const questionPages = index.pagesMatchingTitle(name)
    .filter((page) => page.chapterId !== null && transaction.chapter(page.chapterId)?.type === 'questions')
    .flatMap((page) => {
      const current = transaction.page(page.id)
      return current === undefined ? [] : [current]
    })
  return questionPages.at(-1)?.colorId ?? null
}

/** Clears the configured extra trigger when the updated unit values make it unplayable. */
function clearInvalidExtraTrigger(
  transaction: QuizHuntUnitTransaction,
  index: QuizHuntUnitIndex,
  overrides: ReadonlyMap<string, QuizHuntPage | null> = new Map(),
): void {
  const document = transaction.document()
  const triggerPageId = document.settings.extraTriggerPageId
  if (triggerPageId === null || index.isExtraTriggerCandidate(triggerPageId, document, overrides)) return
  transaction.writeDocument({ ...document, settings: { ...document.settings, extraTriggerPageId: null } })
}
