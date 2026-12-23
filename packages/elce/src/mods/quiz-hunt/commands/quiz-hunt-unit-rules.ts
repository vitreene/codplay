import type { UnitRule } from '../../../core/units/unit-rules'
import type { UnitChange, UnitReader } from '../../../core/units/unit-types'
import { unitIdOf } from '../../../core/units/unit-key'
import { ElceCardService } from '../../../resources/bdcs/card/domain/card-service'
import { CARD_BDC_TYPE } from '../../../resources/bdcs/card/card-config'
import { CAROUSEL_BDC_TYPE } from '../../../resources/bdcs/carousel/carousel-config'
import { ElceCarouselService } from '../../../resources/bdcs/carousel/domain/carousel-service'
import { ElceQuestionService } from '../../../resources/bdcs/question/domain/question-service'
import { QUESTION_BDC_TYPE } from '../../../resources/bdcs/question/question-config'
import { SECTION_BDC_TYPE } from '../../../resources/bdcs/section/section-config'
import { STATISTICAL_GRAPH_BDC_TYPE } from '../../../resources/bdcs/statistical-graph/statistical-graph-config'
import type { QuizHuntDocument, QuizHuntPage, QuizHuntRootEntry } from '../document/quiz-hunt-document-types'
import {
  CATALOG_UNIT_KEY,
  DOCUMENT_UNIT_KEY,
  QUIZ_HUNT_UNIT_KIND,
  ROOT_SCENARIO_KEY,
  bdcUnitKey,
  chapterScenarioUnitKey,
  chapterUnitKey,
  mediaUnitKey,
  pageUnitKey,
} from '../units/quiz-hunt-unit-types'
import type { QuizHuntCatalogUnit, QuizHuntChapterUnit, QuizHuntDocumentUnit } from '../units/quiz-hunt-unit-types'

const SUPPORTED_BDC_TYPES = new Set<string>([
  QUESTION_BDC_TYPE,
  SECTION_BDC_TYPE,
  CAROUSEL_BDC_TYPE,
  CARD_BDC_TYPE,
  STATISTICAL_GRAPH_BDC_TYPE,
])

/** Creates the rules shared by authoring commands and server unit patches. */
export function createQuizHuntUnitRules(): readonly UnitRule[] {
  return [
    {
      name: 'document-settings',
      triggers: [QUIZ_HUNT_UNIT_KIND.DOCUMENT],
      check: assertDocumentSettings,
    },
    {
      name: 'chapter-roles',
      triggers: [QUIZ_HUNT_UNIT_KIND.CHAPTER],
      check: assertChapterRoles,
    },
    {
      name: 'scenario-links',
      triggers: [QUIZ_HUNT_UNIT_KIND.SCENARIO],
      check: assertScenarioLinks,
    },
    {
      name: 'page-relations',
      triggers: [QUIZ_HUNT_UNIT_KIND.PAGE],
      check: assertPageRelations,
    },
    {
      name: 'bdc-content-and-placement',
      triggers: [QUIZ_HUNT_UNIT_KIND.BDC],
      check: assertBdcContentAndPlacement,
    },
    {
      name: 'catalog-links',
      triggers: [QUIZ_HUNT_UNIT_KIND.CATALOG],
      check: assertCatalogLinks,
    },
  ]
}

/** Checks unique colors and the two result Card references after settings change. */
function assertDocumentSettings(reader: UnitReader, changes: readonly UnitChange[]): void {
  for (const change of changes) {
    if (change.after === undefined) throw new Error('Le document Quiz Hunt ne peut pas être supprimé par un patch d’unités.')
    const document = change.after as QuizHuntDocumentUnit
    const groupIds = document.settings.groups.map((group) => group.id)
    assertUnique(groupIds, 'Couleur dupliquée.')
    const catalog = reader.read(CATALOG_UNIT_KEY) as QuizHuntCatalogUnit
    const resultCardIds = [document.settings.successCardBdcId, document.settings.failureCardBdcId]
    assertUnique(resultCardIds, 'Les Cartes de résultat doivent être différentes.')
    for (const bdcId of resultCardIds) {
      const bdc = reader.read(bdcUnitKey(bdcId)) as QuizHuntDocument['bdcs'][number] | undefined
      if (bdc?.type !== CARD_BDC_TYPE || bdc.card == null || !catalog.bdcIds.includes(bdcId)) {
        throw new Error('Les Cartes de résultat du Sommaire sont invalides.')
      }
    }
    const triggerPageId = document.settings.extraTriggerPageId
    if (triggerPageId !== null) {
      const page = reader.read(pageUnitKey(triggerPageId)) as QuizHuntPage | undefined
      const chapter = page?.chapterId === null || page?.chapterId === undefined
        ? undefined
        : reader.read(chapterUnitKey(page.chapterId)) as QuizHuntChapterUnit | undefined
      if (page === undefined || chapter?.type !== 'questions'
        || !page.bdcIds.some((bdcId) => (reader.read(bdcUnitKey(bdcId)) as QuizHuntDocument['bdcs'][number] | undefined)?.question != null)) {
        throw new Error('Le déclencheur extra doit viser une page Questions jouable.')
      }
    }
  }
}

/** Keeps one Questions and one Finales bank and at most one Introduction. */
function assertChapterRoles(reader: UnitReader, changes: readonly UnitChange[]): void {
  const chapters = reader.keysOfKind(QUIZ_HUNT_UNIT_KIND.CHAPTER)
    .map((key) => reader.read(key) as QuizHuntChapterUnit)
  const questions = chapters.filter((chapter) => chapter.type === 'questions')
  const finals = chapters.filter((chapter) => chapter.type === 'finals')
  const introductions = chapters.filter((chapter) => chapter.type === 'introduction')
  if (questions.length !== 1 || finals.length !== 1 || introductions.length > 1 || chapters.length !== 2 + introductions.length) {
    throw new Error('Une banque Questions et une banque Finales sont requises.')
  }
  for (const change of changes) {
    if (change.after === undefined) continue
    const chapter = change.after as QuizHuntChapterUnit
    if (chapter.type === 'introduction') {
      const pageIds = reader.read(chapterScenarioUnitKey(chapter.id)) as readonly string[]
      if (pageIds.length > 1) throw new Error('Introduction ne peut contenir qu’une page.')
    }
  }
}

/** Checks changed root and chapter scenario links without loading unrelated pages. */
function assertScenarioLinks(reader: UnitReader, changes: readonly UnitChange[]): void {
  for (const change of changes) {
    if (change.after === undefined) {
      if (change.key === ROOT_SCENARIO_KEY) throw new Error('Le scénario racine Quiz Hunt ne peut pas être supprimé.')
      if (reader.has(chapterUnitKey(unitIdOf(change.key) as string))) throw new Error('Le scénario d’une banque ne peut pas être supprimé.')
      continue
    }
    if (change.key === ROOT_SCENARIO_KEY) {
      const entries = change.after as readonly QuizHuntRootEntry[]
      const entryIds = entries.map((entry) => `${entry.kind}:${entry.kind === 'page' ? entry.pageId : entry.chapterId}`)
      assertUnique(entryIds, 'Une entrée racine Quiz Hunt est dupliquée.')
      const summaryIds = entries.flatMap((entry) => {
        if (entry.kind !== 'page') return []
        const page = reader.read(pageUnitKey(entry.pageId)) as QuizHuntPage | undefined
        if (page === undefined || page.chapterId !== null) throw new Error('Page racine incohérente.')
        return page.type === 'summary' ? [page.id] : []
      })
      if (summaryIds.length !== 1) throw new Error('Un Sommaire racine est requis.')
      entries.filter((entry) => entry.kind === 'chapter').forEach((entry) => {
        if (!reader.has(chapterUnitKey(entry.chapterId))) throw new Error('Banque référencée absente.')
      })
      continue
    }
    const chapterId = unitIdOf(change.key) as string
    const chapter = reader.read(chapterUnitKey(chapterId)) as QuizHuntChapterUnit | undefined
    if (chapter === undefined) throw new Error('Banque référencée absente.')
    const before = change.before as readonly string[] | undefined
    const after = change.after as readonly string[]
    assertUnique(after, 'Une page est présente deux fois dans sa banque.')
    if (chapter.type === 'introduction' && after.length > 1) throw new Error('Introduction ne peut contenir qu’une page.')
    const previousIds = new Set(before ?? [])
    const nextIds = new Set(after)
    const changedPageIds = new Set([
      ...after.filter((pageId) => !previousIds.has(pageId)),
      ...(before ?? []).filter((pageId) => !nextIds.has(pageId)),
    ])
    for (const pageId of changedPageIds) {
      const page = reader.read(pageUnitKey(pageId)) as QuizHuntPage | undefined
      if (nextIds.has(pageId) && page?.chapterId !== chapterId) throw new Error('Page de banque incohérente.')
      if (!nextIds.has(pageId) && page?.chapterId === chapterId) throw new Error('La page conserve un placement de banque supprimé.')
    }
  }
}

/** Checks the placement and color fields a changed page owns. */
function assertPageRelations(reader: UnitReader, changes: readonly UnitChange[]): void {
  for (const change of changes) {
    const before = change.before as QuizHuntPage | undefined
    const after = change.after as QuizHuntPage | undefined
    const pageId = unitIdOf(change.key) as string
    if (after === undefined) {
      if (before?.chapterId === null) {
        const root = reader.read(ROOT_SCENARIO_KEY) as readonly QuizHuntRootEntry[]
        if (root.some((entry) => entry.kind === 'page' && entry.pageId === pageId)) throw new Error('Page racine encore référencée.')
      }
      if (before?.chapterId !== null && before?.chapterId !== undefined) {
        const pageIds = reader.read(chapterScenarioUnitKey(before.chapterId)) as readonly string[]
        if (pageIds.includes(pageId)) throw new Error('Page de banque encore référencée.')
      }
      continue
    }
    if (before === undefined || before.chapterId !== after.chapterId) {
      if (after.chapterId === null) {
        const root = reader.read(ROOT_SCENARIO_KEY) as readonly QuizHuntRootEntry[]
        if (!root.some((entry) => entry.kind === 'page' && entry.pageId === pageId)) throw new Error('Page racine absente de son scénario.')
      } else {
        if (!reader.has(chapterUnitKey(after.chapterId))) throw new Error('Banque référencée absente.')
        const pageIds = reader.read(chapterScenarioUnitKey(after.chapterId)) as readonly string[]
        if (!pageIds.includes(pageId)) throw new Error('Page de banque absente de son scénario.')
      }
    }
    if (before === undefined || before.colorId !== after.colorId) {
      const document = reader.read(DOCUMENT_UNIT_KEY) as QuizHuntDocumentUnit
      if (after.colorId !== null && !document.settings.groups.some((group) => group.id === after.colorId)) {
        throw new Error('Couleur de question inconnue.')
      }
    }
    if (before === undefined || before.bdcIds !== after.bdcIds) {
      assertUnique(after.bdcIds, 'Un BDC est dupliqué dans l’ordre de page.')
      const previousIds = new Set(before?.bdcIds ?? [])
      const nextIds = new Set(after.bdcIds)
      for (const bdcId of after.bdcIds.filter((id) => !previousIds.has(id))) {
        const bdc = reader.read(bdcUnitKey(bdcId)) as QuizHuntDocument['bdcs'][number] | undefined
        if (bdc?.pageId !== pageId || bdc.parentBdcId !== null) throw new Error(`Affectation de page incohérente : ${bdcId}`)
      }
      for (const bdcId of (before?.bdcIds ?? []).filter((id) => !nextIds.has(id))) {
        const bdc = reader.read(bdcUnitKey(bdcId)) as QuizHuntDocument['bdcs'][number] | undefined
        if (bdc?.pageId === pageId) throw new Error(`Le BDC ${bdcId} conserve un placement supprimé.`)
      }
      if (after.chapterId !== null) {
        const chapter = reader.read(chapterUnitKey(after.chapterId)) as QuizHuntChapterUnit
        if (chapter.type === 'questions' || chapter.type === 'finals') {
          const bdcs = after.bdcIds.map((bdcId) => reader.read(bdcUnitKey(bdcId)) as QuizHuntDocument['bdcs'][number] | undefined)
          if (!bdcs.some((bdc) => bdc?.question !== null && bdc?.question !== undefined)) {
            throw new Error('Une page de banque doit contenir une Question.')
          }
        }
      }
    }
  }
}

/** Validates changed Question and Card payloads and the BDC's immediate placement. */
function assertBdcContentAndPlacement(reader: UnitReader, changes: readonly UnitChange[]): void {
  const questions = new ElceQuestionService()
  const cards = new ElceCardService()
  const carousels = new ElceCarouselService()
  for (const change of changes) {
    const before = change.before as QuizHuntDocument['bdcs'][number] | undefined
    const after = change.after as QuizHuntDocument['bdcs'][number] | undefined
    const bdcId = unitIdOf(change.key) as string
    if (after === undefined) {
      if (before?.pageId !== null && before?.pageId !== undefined) {
        const page = reader.read(pageUnitKey(before.pageId)) as QuizHuntPage | undefined
        if (page?.bdcIds.includes(bdcId)) throw new Error(`Le BDC ${bdcId} est encore placé sur sa page.`)
      }
      if (before?.parentBdcId !== null && before?.parentBdcId !== undefined) {
        const parent = reader.read(bdcUnitKey(before.parentBdcId)) as QuizHuntDocument['bdcs'][number] | undefined
        if (parent?.carousel?.cards.some((entry) => entry.bdcId === bdcId)) throw new Error(`Le BDC ${bdcId} est encore placé dans son Carousel.`)
      }
      const catalog = reader.read(CATALOG_UNIT_KEY) as QuizHuntCatalogUnit
      if (catalog.bdcIds.includes(bdcId)) throw new Error(`Le BDC ${bdcId} est encore placé dans le catalogue.`)
      continue
    }
    if (after.type === QUESTION_BDC_TYPE) {
      if (after.question === null) throw new Error(`Question manquante : ${after.id}`)
      questions.assertValid(after.question)
    }
    if (after.type === SECTION_BDC_TYPE) {
      if (after.section === null || typeof after.section.markup !== 'string' || after.section.content.type !== 'doc') {
        throw new Error(`Section invalide : ${after.id}`)
      }
    }
    if (after.type === CAROUSEL_BDC_TYPE) {
      if (after.carousel == null) throw new Error(`Carousel manquant : ${after.id}`)
      carousels.assertValid(after.carousel)
      for (const entry of after.carousel.cards) {
        const child = reader.read(bdcUnitKey(entry.bdcId)) as QuizHuntDocument['bdcs'][number] | undefined
        if (child?.parentBdcId !== after.id) throw new Error(`Affectation Carousel incohérente : ${entry.bdcId}`)
      }
    }
    if (after.type === CARD_BDC_TYPE) {
      if (after.card == null) throw new Error(`Carte manquante : ${after.id}`)
      cards.assertValid(after.card)
    }
    if (after.type === STATISTICAL_GRAPH_BDC_TYPE && after.statisticalGraph == null) {
      throw new Error(`Graphe manquant : ${after.id}`)
    }
    if (!SUPPORTED_BDC_TYPES.has(after.type)) {
      throw new Error(`Type de BDC Quiz Hunt non pris en charge : ${after.type}`)
    }
    const oldPageId = before?.pageId
    const oldParentId = before?.parentBdcId
    if (before === undefined || oldPageId !== after.pageId || oldParentId !== after.parentBdcId) {
      if (after.pageId !== null) {
        const page = reader.read(pageUnitKey(after.pageId)) as QuizHuntPage | undefined
        if (!page?.bdcIds.includes(bdcId) || after.parentBdcId !== null) throw new Error(`Affectation de page incohérente : ${bdcId}`)
      } else if (after.parentBdcId !== null) {
        const parent = reader.read(bdcUnitKey(after.parentBdcId)) as QuizHuntDocument['bdcs'][number] | undefined
        if (parent === undefined) throw new Error(`Parent BDC absent : ${after.parentBdcId}`)
        if (parent.carousel != null && !parent.carousel.cards.some((entry) => entry.bdcId === bdcId)) {
          throw new Error(`Affectation Carousel incohérente : ${bdcId}`)
        }
      } else {
        const catalog = reader.read(CATALOG_UNIT_KEY) as QuizHuntCatalogUnit
        if (!catalog.bdcIds.includes(bdcId)) throw new Error(`BDC sans emplacement : ${bdcId}`)
      }
    }
    const mediaIds = [after.question?.mediaId, after.card?.mediaId].filter((mediaId): mediaId is string => mediaId != null)
    for (const mediaId of mediaIds) if (!reader.has(mediaUnitKey(mediaId))) throw new Error(`Média absent : ${mediaId}`)
  }
}

/** Checks catalog uniqueness and the immediate owner of newly listed items. */
function assertCatalogLinks(reader: UnitReader, changes: readonly UnitChange[]): void {
  for (const change of changes) {
    if (change.after === undefined) throw new Error('Le catalogue Quiz Hunt ne peut pas être supprimé.')
    const before = change.before as QuizHuntCatalogUnit
    const after = change.after as QuizHuntCatalogUnit
    assertUnique(after.pageIds, 'Page dupliquée dans le catalogue.')
    assertUnique(after.bdcIds, 'BDC dupliqué dans le catalogue.')
    for (const pageId of after.pageIds.filter((id) => !before.pageIds.includes(id))) {
      const page = reader.read(pageUnitKey(pageId)) as QuizHuntPage | undefined
      if (page === undefined || page.chapterId !== null) throw new Error(`Page de catalogue incohérente : ${pageId}`)
    }
    for (const bdcId of after.bdcIds.filter((id) => !before.bdcIds.includes(id))) {
      const bdc = reader.read(bdcUnitKey(bdcId)) as QuizHuntDocument['bdcs'][number] | undefined
      if (bdc === undefined || bdc.pageId !== null || bdc.parentBdcId !== null) throw new Error(`Affectation de catalogue incohérente : ${bdcId}`)
    }
  }
}

/** Throws when a list contains repeated unit identities. */
function assertUnique(values: readonly string[], message: string): void {
  if (new Set(values).size !== values.length) throw new Error(message)
}
