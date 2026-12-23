import { patchBetweenFixtures, unitReaderOf, unitStoreOf } from '../integration/fixtures/learning-unit-test-utils'
import { describe, expect, it } from 'vitest'
import { PAGE_LOCATION } from '../organization/learning-page-placement'
import { applyDocumentCommand, createDefaultPageCommand, createSummaryBdcCommand } from '../integration/fixtures/learning-command-fixture'
import { LearningDocument } from '../document/learning-document'
import { LearningUnitCodec } from '../units/learning-unit-codec'
import { BDC_TYPE } from '../learning-definition'
import { learningDocumentService } from '../document/learning-document-service'
import { LearningSceneDependencyIndex } from './learning-scene-dependency-index'
import { createPlaybackBySceneKey, LearningSceneUpdatePlanner } from './learning-scene-update-planner'
import { learningScenarioBuilder } from './learning-scenario-builder'
import { INITIAL_PROJECT_TEST_STATE } from './learning-test-state-types'

/** Builds a document with two scenario pages, the second one holding a Summary BDC. */
function createFixture() {
  const initial = learningDocumentService.createInitialDocument()
  const second = createDefaultPageCommand(unitReaderOf(initial), { kind: PAGE_LOCATION.SCENARIO }, 'Page B')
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

  it('moves a nested media dependency to its new page and removes it when the BDC is deleted', () => {
    const { base, firstPageId, secondPageId, secondBdcId } = createFixture()
    const card = {
      ...base.bdc('bdc-section-1')!,
      id: 'bdc-nested', type: BDC_TYPE.CARD, pageId: null, parentBdcId: 'bdc-section-1', section: null,
      card: { mediaId: 'media-nested' },
    } as NonNullable<ReturnType<LearningDocument['bdc']>>
    const source = new LearningDocument({ ...base.data, bdcs: [...base.bdcs, card] })
    const units = LearningUnitCodec.createStore(source)
    const index = new LearningSceneDependencyIndex(source)
    expect(index.pageIdsOf(['media:media-nested'])).toEqual(new Set([firstPageId]))

    const move = units.applyPatch({ units: [{ key: 'bdc:bdc-nested', value: { ...card, parentBdcId: secondBdcId } }] })
    expect(index.applyContent(units.units, move)).toEqual(new Set([firstPageId, secondPageId]))
    expect(index.pageIdsOf(['media:media-nested'])).toEqual(new Set([secondPageId]))
    expect(index.bdcsOf(firstPageId)).not.toContainEqual(card)
    expect(index.bdcsOf(secondPageId).map(({ id }) => id)).toContain(card.id)

    const removal = units.applyPatch({ units: [{ key: 'bdc:bdc-nested', removed: true }] })
    expect(index.applyContent(units.units, removal)).toEqual(new Set([secondPageId]))
    expect(index.pageIdsOf(['media:media-nested'])).toEqual(new Set())
  })

  it('lists the pages that show the summary', () => {
    const { base, secondPageId } = createFixture()

    expect([...new LearningSceneDependencyIndex(base).summaryPageIds]).toEqual([secondPageId])
  })
})

/** Plans the transition of two authored test snapshots using the real unit patch. */
function planBetween(before: LearningDocument, after: LearningDocument) {
  const store = unitStoreOf(before)
  const runtime = learningScenarioBuilder.runtimeData(before, 'page-a')
  const planner = new LearningSceneUpdatePlanner(before, before, runtime)
  const batch = store.applyPatch(patchBetweenFixtures(before, after))
  return planner.plan(store.units, batch, { ...INITIAL_PROJECT_TEST_STATE, profileEnabled: false },
    runtime, createPlaybackBySceneKey(before))
}

describe('LearningSceneUpdatePlanner', () => {
  it('replaces only the page of an edited BDC', () => {
    const { base, firstPageId } = createFixture()
    const edited = applyDocumentCommand(base, {
      type: 'bdc.section.update',
      bdcId: 'bdc-section-1',
      title: 'Nouveau titre',
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
      markup: '<p></p>',
    })

    const plan = planBetween(base, edited)!
    expect(plan.pages.map(({ page }) => page.id)).toEqual([firstPageId])
    expect(plan.graphChanged).toBe(false)
  })

  it('leaves scene sources and structure unchanged when a page title is renamed', () => {
    const { base, firstPageId } = createFixture()
    const renamed = applyDocumentCommand(base, { type: 'page.rename', pageId: firstPageId, name: 'Autre nom' })
    const plan = planBetween(base, renamed)

    expect(plan).toMatchObject({ pages: [], graphChanged: false, summaryScenesChanged: false })
  })

  it('leaves scene sources and structure unchanged when a chapter title is renamed', () => {
    const { base } = createFixture()
    const chapterId = base.chapters[0]!.id
    const renamed = applyDocumentCommand(base, { type: 'chapter.rename', chapterId, name: 'Autre chapitre' })

    expect(planBetween(base, renamed)).toMatchObject({ pages: [], graphChanged: false, summaryScenesChanged: false })
  })

  it('refuses a document unit: the whole player is rebuilt', () => {
    const { base } = createFixture()

    expect(planBetween(base, new LearningDocument({ ...base.data, name: 'Autre document' }))).toBeUndefined()
  })

  it('plans the scene and view of a page that enters the scenario, and the summary scenes', () => {
    const { base, secondPageId } = createFixture()
    const command = createDefaultPageCommand(unitReaderOf(base), { kind: PAGE_LOCATION.SCENARIO }, 'Page C')
    const added = applyDocumentCommand(base, command)
    const plan = planBetween(base, added)

    expect(plan).toMatchObject({ added: new Set([command.pageId]), removed: new Set(), summaryScenesChanged: true, graphChanged: true })
    expect(plan!.pages.map(({ page }) => page.id)).toEqual(expect.arrayContaining([command.pageId, secondPageId]))
  })

  it('plans the removal of a page that leaves the scenario', () => {
    const { base, secondPageId } = createFixture()
    const command = createDefaultPageCommand(unitReaderOf(base), { kind: PAGE_LOCATION.SCENARIO }, 'Page C')
    const added = applyDocumentCommand(base, command)
    const plan = planBetween(added, base)

    expect(plan).toMatchObject({ added: new Set(), removed: new Set([command.pageId]), graphChanged: true })
    expect(plan!.pages.map(({ page }) => page.id)).toEqual([secondPageId])
  })

  it('does not replan the reader when only the detached catalog changes', () => {
    const { base } = createFixture()
    const command = createDefaultPageCommand(unitReaderOf(base), { kind: PAGE_LOCATION.CATALOG }, 'Page hors scénario')
    const withCatalogPage = applyDocumentCommand(base, command)
    expect(planBetween(base, withCatalogPage)).toMatchObject({ graphChanged: false, pages: [] })
  })
})
