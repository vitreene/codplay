import { describe, expect, it } from 'vitest'
import { PAGE_LOCATION } from '../organization/learning-page-placement'
import { applyDocumentCommand, createDefaultPageCommand, createSummaryBdcCommand } from '../../../domain/commands/document-commands'
import { learningDocumentService } from '../document/learning-document-service'
import { LearningSceneDependencyIndex } from './learning-scene-dependency-index'
import { LearningSceneUpdatePlanner } from './learning-scene-update-planner'

/** Builds a document with two scenario pages, the second one holding a Summary BDC. */
function createFixture() {
  const initial = learningDocumentService.createInitialDocument()
  const second = createDefaultPageCommand(initial, { kind: PAGE_LOCATION.SCENARIO }, 'Page B')
  const withSecond = applyDocumentCommand(initial, second)
  const summary = createSummaryBdcCommand('bdc-summary-b', second.pageId, withSecond.pages.find((page) => page.id === second.pageId)!.bdcIds.length)
  return { base: applyDocumentCommand(withSecond, summary), firstPageId: 'page-a', secondPageId: second.pageId, secondBdcId: second.bdcId }
}

describe('LearningSceneDependencyIndex', () => {
  it('maps a BDC unit to the page that holds it', () => {
    const { base, firstPageId, secondPageId, secondBdcId } = createFixture()
    const index = new LearningSceneDependencyIndex(base)

    expect([...index.pageIdsOf(['bdc:bdc-section-1'])!]).toEqual([firstPageId])
    expect([...index.pageIdsOf([`bdc:${secondBdcId}`])!]).toEqual([secondPageId])
    expect([...index.pageIdsOf([`page:${secondPageId}`])!]).toEqual([secondPageId])
  })

  it('reports a unit that no single page scene reads as unindexed', () => {
    const { base } = createFixture()
    const index = new LearningSceneDependencyIndex(base)

    expect(index.pageIdsOf(['document'])).toBeUndefined()
    expect(index.pageIdsOf(['bdc:bdc-section-1', 'chapter:chapter-1'])).toBeUndefined()
    expect(index.pageIdsOf(['catalog'])).toBeUndefined()
    expect(index.pageIdsOf(['scenario:root'])).toBeUndefined()
  })

  it('lists the pages that show the summary', () => {
    const { base, secondPageId } = createFixture()

    expect([...new LearningSceneDependencyIndex(base).summaryPageIds]).toEqual([secondPageId])
  })
})

describe('LearningSceneUpdatePlanner', () => {
  const planner = new LearningSceneUpdatePlanner()

  it('replaces only the page of an edited BDC', () => {
    const { base, firstPageId } = createFixture()
    const edited = applyDocumentCommand(base, {
      type: 'bdc.section.update',
      bdcId: 'bdc-section-1',
      title: 'Nouveau titre',
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
      markup: '<p></p>',
    })

    expect(planner.plan(base, edited, ['bdc:bdc-section-1'])).toEqual({
      pageIds: [firstPageId],
      addedPageIds: [],
      removedPageIds: [],
      summaryScenesChanged: false,
      structural: false,
    })
  })

  it('leaves scene sources and structure unchanged when a page title is renamed', () => {
    const { base, firstPageId } = createFixture()
    const renamed = applyDocumentCommand(base, { type: 'page.rename', pageId: firstPageId, name: 'Autre nom' })
    const plan = planner.plan(base, renamed, [`page:${firstPageId}`])

    expect(plan).toEqual({
      pageIds: [],
      addedPageIds: [],
      removedPageIds: [],
      summaryScenesChanged: false,
      structural: false,
    })
  })

  it('leaves scene sources and structure unchanged when a chapter title is renamed', () => {
    const { base } = createFixture()
    const chapterId = base.chapters[0]!.id
    const renamed = applyDocumentCommand(base, { type: 'chapter.rename', chapterId, name: 'Autre chapitre' })

    expect(planner.plan(base, renamed, [`chapter:${chapterId}`])).toEqual({
      pageIds: [],
      addedPageIds: [],
      removedPageIds: [],
      summaryScenesChanged: false,
      structural: false,
    })
  })

  it('refuses a document unit: the whole player is rebuilt', () => {
    const { base } = createFixture()

    expect(planner.plan(base, base, ['document'])).toBeUndefined()
    expect(planner.plan(base, base, ['bdc:bdc-section-1', 'document'])).toBeUndefined()
  })

  it('plans the scene and view of a page that enters the scenario, and the summary scenes', () => {
    const { base, secondPageId } = createFixture()
    const command = createDefaultPageCommand(base, { kind: PAGE_LOCATION.SCENARIO }, 'Page C')
    const added = applyDocumentCommand(base, command)
    const plan = planner.plan(base, added, [`page:${command.pageId}`, 'scenario:root'])

    expect(plan).toMatchObject({ addedPageIds: [command.pageId], removedPageIds: [], summaryScenesChanged: true, structural: true })
    expect(plan!.pageIds).toEqual(expect.arrayContaining([command.pageId, secondPageId]))
  })

  it('plans the removal of a page that leaves the scenario', () => {
    const { base, secondPageId } = createFixture()
    const command = createDefaultPageCommand(base, { kind: PAGE_LOCATION.SCENARIO }, 'Page C')
    const added = applyDocumentCommand(base, command)
    const plan = planner.plan(added, base, [`page:${command.pageId}`, 'scenario:root'])

    expect(plan).toMatchObject({ addedPageIds: [], removedPageIds: [command.pageId], structural: true })
    expect(plan!.pageIds).toEqual([secondPageId])
  })

  it('treats a chapter or catalog unit as a structural change', () => {
    const { base } = createFixture()

    expect(planner.plan(base, base, ['chapter:chapter-1'])).toMatchObject({ structural: true, summaryScenesChanged: true })
    expect(planner.plan(base, base, ['catalog'])).toMatchObject({ structural: true })
  })
})
