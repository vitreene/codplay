import { describe, expect, it } from 'vitest'
import { QuizHuntDocumentService } from '../document/quiz-hunt-document-service'
import { applyQuizHuntCommand } from '../commands/quiz-hunt-command-test-utils'
import { createQuizHuntGameDraw, resolveQuizHuntRunSeed } from './quiz-hunt-game-draw'

describe('Quiz Hunt game draw', () => {
  it('reproduces a seeded draw for the same authoring seed', () => {
    const documents = new QuizHuntDocumentService()
    const initial = documents.createInitialDocument()
    const questionBank = initial.chapters.find((chapter) => chapter.type === 'questions')!
    const finalBank = initial.chapters.find((chapter) => chapter.type === 'finals')!
    const group = initial.settings.groups[0]!
    const trialPageId = initial.pages.find((page) => page.chapterId === questionBank.id)!.id
    const withTrialColor = applyQuizHuntCommand(initial, { type: 'page.color.set', pageId: trialPageId, colorId: group.id })
    const withFinalPage = applyQuizHuntCommand(withTrialColor, { type: 'page.create', chapterId: finalBank.id, name: 'Finale rouge' })
    const authored = applyQuizHuntCommand(withFinalPage, {
      type: 'page.color.set', pageId: withFinalPage.pages.at(-1)!.id, colorId: group.id,
    })

    const firstDraw = createQuizHuntGameDraw(authored, authored.settings.seed)

    expect(createQuizHuntGameDraw(authored, authored.settings.seed)).toEqual(firstDraw)
  })

  it('uses the authored seed in editing and renews randomized release runs', () => {
    const documents = new QuizHuntDocumentService()
    const authored = documents.createInitialDocument()
    const randomized = applyQuizHuntCommand(authored, { type: 'settings.update', settings: { random: true, seed: 37 } })
    const fixed = applyQuizHuntCommand(randomized, { type: 'settings.update', settings: { random: false } })

    expect(resolveQuizHuntRunSeed(randomized.settings, 'authoring')).toBe(37)
    expect(resolveQuizHuntRunSeed(randomized.settings, 'release', 123)).toBe(123)
    expect(resolveQuizHuntRunSeed(randomized.settings, 'release')).not.toBe(
      resolveQuizHuntRunSeed(randomized.settings, 'release'),
    )
    expect(resolveQuizHuntRunSeed(fixed.settings, 'release', 123)).toBe(37)
  })

  it('keeps the first four mandatory questions when the author marks more than the slot capacity', () => {
    const documents = new QuizHuntDocumentService()
    const initial = documents.createInitialDocument()
    const questionBank = initial.chapters.find((chapter) => chapter.type === 'questions')!
    const group = initial.settings.groups[0]!
    let authored = initial
    for (let index = 0; index < 6; index += 1) {
      authored = applyQuizHuntCommand(authored, { type: 'page.create', chapterId: questionBank.id, name: `Trial ${index + 1}` })
      const pageId = authored.pages.at(-1)!.id
      authored = applyQuizHuntCommand(authored, { type: 'page.color.set', pageId, colorId: group.id })
      authored = applyQuizHuntCommand(authored, { type: 'page.mandatory.set', pageId, mandatory: true })
    }
    const expectedIds = authored.pages
      .filter((page) => page.chapterId === questionBank.id && page.colorId === group.id && page.mandatory)
      .map((page) => page.id)
      .slice(0, 4)

    const draw = createQuizHuntGameDraw(authored, authored.settings.seed)

    expect(draw.trialSlotsByColor[group.id]?.flatMap((page) => page === null ? [] : [page.id])).toEqual(expectedIds)
  })

  it('keeps the configured extra trigger in the draw across seeds', () => {
    const documents = new QuizHuntDocumentService()
    const initial = documents.createInitialDocument()
    const questionBank = initial.chapters.find((chapter) => chapter.type === 'questions')!
    const finalBank = initial.chapters.find((chapter) => chapter.type === 'finals')!
    const group = initial.settings.groups[0]!
    const firstTrial = initial.pages.find((page) => page.chapterId === questionBank.id)!
    let authored = applyQuizHuntCommand(initial, { type: 'page.color.set', pageId: firstTrial.id, colorId: group.id })
    authored = applyQuizHuntCommand(authored, { type: 'page.mandatory.set', pageId: firstTrial.id, mandatory: true })
    let trials = authored
    for (let index = 0; index < 5; index += 1) {
      trials = applyQuizHuntCommand(trials, { type: 'page.create', chapterId: questionBank.id, name: `Trial ${index + 1}` })
      trials = applyQuizHuntCommand(trials, { type: 'page.color.set', pageId: trials.pages.at(-1)!.id, colorId: group.id })
    }
    const targetPage = trials.pages.at(-1)!
    const withFinal = applyQuizHuntCommand(trials, { type: 'page.create', chapterId: finalBank.id, name: 'Finale rouge' })
    const withFinalColor = applyQuizHuntCommand(withFinal, {
      type: 'page.color.set', pageId: withFinal.pages.at(-1)!.id, colorId: group.id,
    })
    const drawSeeds = Array.from({ length: 20 }, (_, index) => index + 1)

    expect(drawSeeds.some((seed) => !createQuizHuntGameDraw(withFinalColor, seed).trialGridOrder.includes(targetPage.id))).toBe(true)

    const configured = applyQuizHuntCommand(withFinalColor, { type: 'settings.update', settings: { extraTriggerPageId: targetPage.id } })
    drawSeeds.forEach((seed) => {
      const draw = createQuizHuntGameDraw(configured, seed)
      const trialSlots = draw.trialSlotsByColor[group.id]?.flatMap((page) => page === null ? [] : [page.id]) ?? []
      expect(draw.extraPageId).toBe(targetPage.id)
      expect(trialSlots).toContain(targetPage.id)
      expect(trialSlots).toContain(firstTrial.id)
    })
  })

  it('clears the configured trigger when author edits remove its playable color', () => {
    const documents = new QuizHuntDocumentService()
    const initial = documents.createInitialDocument()
    const questionBank = initial.chapters.find((chapter) => chapter.type === 'questions')!
    const finalBank = initial.chapters.find((chapter) => chapter.type === 'finals')!
    const group = initial.settings.groups[0]!
    const trial = initial.pages.find((page) => page.chapterId === questionBank.id)!
    const withTrial = applyQuizHuntCommand(initial, { type: 'page.color.set', pageId: trial.id, colorId: group.id })
    const withFinal = applyQuizHuntCommand(withTrial, { type: 'page.create', chapterId: finalBank.id, name: 'Finale rouge' })
    const withFinalColor = applyQuizHuntCommand(withFinal, {
      type: 'page.color.set', pageId: withFinal.pages.at(-1)!.id, colorId: group.id,
    })
    const configured = applyQuizHuntCommand(withFinalColor, { type: 'settings.update', settings: { extraTriggerPageId: trial.id } })

    expect(applyQuizHuntCommand(configured, { type: 'group.delete', colorId: group.id }).settings.extraTriggerPageId).toBeNull()
  })
})
