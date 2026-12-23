import { describe, expect, it } from 'vitest'
import { ElceQuestionService } from '../../../resources/bdcs/question/domain/question-service'
import { QuizHuntDocumentService } from '../document/quiz-hunt-document-service'
import { applyQuizHuntCommand } from './quiz-hunt-command-test-utils'

describe('Quiz Hunt authoring commands', () => {
  const documents = new QuizHuntDocumentService()

  it('creates and edits the required Question through its shared resource service', () => {
    const initial = documents.createInitialDocument()
    const bank = initial.chapters.find((chapter) => chapter.type === 'questions')!
    const created = applyQuizHuntCommand(initial, { type: 'page.create', chapterId: bank.id, name: 'Une épreuve' })
    const page = created.pages.at(-1)!
    const bdc = created.bdcs.find((candidate) => page.bdcIds.includes(candidate.id))!
    const questions = new ElceQuestionService()
    const edited = questions.setPrompt(bdc.question!, 'Quel est le satellite naturel de la Terre ?')
    const changed = applyQuizHuntCommand(created, { type: 'bdc.question.update', bdcId: bdc.id, question: edited })
    const question = changed.bdcs.find((candidate) => candidate.id === bdc.id)!.question!
    const answerIds = question.answers.map((answer) => answer.id)
    const expectedIds = question.answers.filter((answer) => answer.correct).map((answer) => answer.id)
    const selection = questions.selectAnswer(answerIds, 'single', [], expectedIds[0]!)

    expect(question.prompt).toBe(edited.prompt)
    expect(questions.validateAnswer(answerIds, expectedIds, selection).isCorrect).toBe(true)
    expect(created.bdcs.find((candidate) => candidate.id === bdc.id)!.question!.prompt).toBe('')
  })

  it('adds Sections on both sides of a Question without changing the Question BDC', () => {
    const initial = documents.createInitialDocument()
    const bank = initial.chapters.find((chapter) => chapter.type === 'questions')!
    const created = applyQuizHuntCommand(initial, { type: 'page.create', chapterId: bank.id, name: 'Question illustrée' })
    const page = created.pages.at(-1)!
    const questionId = page.bdcIds[0]!
    const before = applyQuizHuntCommand(created, { type: 'section.create', pageId: page.id, index: 0 })
    const after = applyQuizHuntCommand(before, { type: 'section.create', pageId: page.id, index: 2 })
    const ids = after.pages.find((candidate) => candidate.id === page.id)!.bdcIds

    expect(ids[1]).toBe(questionId)
    expect(ids.map((id) => after.bdcs.find((bdc) => bdc.id === id)!.type)).toEqual(['section', 'question', 'section'])
    expect(created.bdcs.find((bdc) => bdc.id === questionId)).toEqual(after.bdcs.find((bdc) => bdc.id === questionId))
  })

  it('renames banks without changing their role or page membership', () => {
    const initial = documents.createInitialDocument()
    const bank = initial.chapters.find((chapter) => chapter.type === 'finals')!
    const created = applyQuizHuntCommand(initial, { type: 'page.create', chapterId: bank.id, name: 'Finale thématique' })
    const renamed = applyQuizHuntCommand(created, { type: 'chapter.rename', chapterId: bank.id, name: 'Défis ultimes' })
    const changed = renamed.chapters.find((chapter) => chapter.id === bank.id)!

    expect(changed.name).toBe('Défis ultimes')
    expect(changed.type).toBe(bank.type)
    expect(changed.pageIds).toEqual(created.chapters.find((chapter) => chapter.id === bank.id)!.pageIds)
  })

  it('clears a deleted color in both banks while preserving page and BDC identities', () => {
    const initial = documents.createInitialDocument()
    const group = { id: 'ocean', name: 'Océan', color: '#24618b' }
    let assigned = applyQuizHuntCommand(initial, { type: 'group.set', group })
    for (const chapter of assigned.chapters) {
      assigned = applyQuizHuntCommand(assigned, { type: 'page.create', chapterId: chapter.id, name: `Contenu ${chapter.type}` })
      assigned = applyQuizHuntCommand(assigned, { type: 'page.color.set', pageId: assigned.pages.at(-1)!.id, colorId: group.id })
    }
    const removed = applyQuizHuntCommand(assigned, { type: 'group.delete', colorId: group.id })
    const assignedPageIds = assigned.pages.filter((page) => page.colorId === group.id).map((page) => page.id)

    expect(assignedPageIds.map((pageId) => removed.pages.find((page) => page.id === pageId)!.colorId)).toEqual([null, null])
    expect(removed.pages.map((page) => page.id)).toEqual(assigned.pages.map((page) => page.id))
    expect(removed.bdcs).toEqual(assigned.bdcs)
    const reassigned = applyQuizHuntCommand(removed, {
      type: 'page.color.set', pageId: removed.pages.at(-1)!.id, colorId: removed.settings.groups[0]!.id,
    })
    expect(reassigned.pages.at(-1)!.colorId).toBe(removed.settings.groups[0]!.id)
  })

  it('allows progressive authoring and mandatory choices beyond the four displayed slots', () => {
    const initial = documents.createInitialDocument()
    const bank = initial.chapters.find((chapter) => chapter.type === 'questions')!
    let authored = initial
    for (let index = 0; index < 6; index += 1) {
      authored = applyQuizHuntCommand(authored, { type: 'page.create', chapterId: bank.id, name: `Épreuve ${index}` })
      authored = applyQuizHuntCommand(authored, { type: 'page.mandatory.set', pageId: authored.pages.at(-1)!.id, mandatory: true })
    }

    expect(authored.pages.filter((page) => page.mandatory)).toHaveLength(6)
    expect(authored.chapters.find((chapter) => chapter.type === 'finals')!.pageIds).toEqual([])
    expect(authored.pages.filter((page) => page.chapterId !== null).every((page) => page.colorId === null)).toBe(true)
  })
})
