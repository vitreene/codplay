import { patchBetweenFixtures, unitReaderOf, unitStoreOf } from '../integration/fixtures/learning-unit-test-utils'
/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SightyRuntimeApi } from '@codplay/sighty'
import { PAGE_LOCATION } from '../organization/learning-page-placement'
import { applyDocumentCommand, createDefaultPageCommand } from '../integration/fixtures/learning-command-fixture'
import { createQuestionBdcCommand } from '../../../resources/bdcs/question/authoring/question-command-factory'
import { LearningDocument } from '../document/learning-document'
import { learningDocumentService } from '../document/learning-document-service'
import { INITIAL_PROJECT_TEST_STATE } from './learning-test-state-types'
import { ELCE_EVENTS, ELCE_RUNTIME_DATA_CONTEXT_KEY } from './learning-reading-events'
import { LearningPlayer } from './learning-player'
import type { PageSceneCache } from '../../../core/reading/page-scene-cache'

/** Opens a player on a two-page document with a shared scene cache; `free` lets the reader leave a page unfinished. */
async function openPlayer(options: Readonly<{ free?: boolean; question?: boolean; showAtRoot?: boolean; onPageChange?: (pageId: string) => void }> = {}) {
  const initial = learningDocumentService.createInitialDocument()
  const second = createDefaultPageCommand(unitReaderOf(initial), { kind: PAGE_LOCATION.SCENARIO }, 'Page B')
  const withSecond = applyDocumentCommand(initial, second)
  const created = options.question === true
    ? applyDocumentCommand(withSecond, createQuestionBdcCommand('bdc-question-a', 'page-a', 1))
    : withSecond
  const model = options.free === true || options.showAtRoot === true
    ? applyDocumentCommand(created, {
      type: 'summary.settings.update',
      summary: {
        ...created.data.summary,
        ...(options.free === true ? { pageContinuationMode: 'free' as const } : {}),
        ...(options.showAtRoot === true ? { showAtRoot: true } : {}),
      },
    })
    : created
  const stage = document.createElement('div')
  document.body.append(stage)
  const cache: PageSceneCache = new Map()
  const player = new LearningPlayer({
    stage,
    document: model,
    sceneCache: cache,
    testState: { ...INITIAL_PROJECT_TEST_STATE, profileEnabled: false },
    ...(options.onPageChange === undefined ? {} : { onPageChange: options.onPageChange }),
  })
  await player.initialize()
  const api = (player as unknown as { runtime: { api: SightyRuntimeApi } }).runtime.api
  const units = unitStoreOf(model)
  /** Applies real unit patches to the player opened for the test. */
  const update = (next: LearningDocument) => {
    const batch = units.applyPatch(patchBetweenFixtures(model, next))
    return player.applyUnits(units.units, batch, {})
  }
  return { player, api, model, cache, stage, update, secondPageId: second.pageId }
}

describe('LearningPlayer document change', () => {
  let player: LearningPlayer | undefined

  afterEach(() => {
    player?.destroy()
    player = undefined
    document.body.replaceChildren()
    vi.restoreAllMocks()
  })

  it('replaces only the scene of the edited page and keeps the other scenes', async () => {
    const opened = await openPlayer()
    player = opened.player
    const secondSource = opened.cache.get(opened.secondPageId)?.source
    const mutate = vi.spyOn(opened.api, 'mutate')
    const dispatch = vi.spyOn(opened.api, 'dispatch')
    const edited = applyDocumentCommand(opened.model, {
      type: 'bdc.section.update',
      bdcId: 'bdc-section-1',
      title: 'Titre modifié',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Texte modifié' }] }] },
      markup: '<p>Texte modifié</p>',
    })

    const applied = await opened.update(edited)

    expect(applied).toBe(true)
    expect(opened.stage.textContent).toContain('Texte modifié')
    expect(mutate).toHaveBeenCalledTimes(1)
    expect(mutate.mock.calls[0]![0]).toEqual([expect.objectContaining({ kind: 'replace-scene', sceneKey: 'scene-page-a' })])
    expect(opened.cache.get(opened.secondPageId)?.source).toBe(secondSource)
    // The shown page holds no Question and no Summary: there is no state to send back, so no refresh.
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('refreshes the presentation when the replaced shown page holds a Question whose answer it restores', async () => {
    const opened = await openPlayer({ question: true })
    player = opened.player
    const dispatch = vi.spyOn(opened.api, 'dispatch')
    const edited = applyDocumentCommand(opened.model, {
      type: 'bdc.section.update',
      bdcId: 'bdc-section-1',
      title: 'Titre modifié',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Texte modifié' }] }] },
      markup: '<p>Texte modifié</p>',
    })

    expect(await opened.update(edited)).toBe(true)
    expect(dispatch).toHaveBeenCalledTimes(1)
  })

  it('leaves the presentation alone when the edited page is not shown and the runtime data is unchanged', async () => {
    const opened = await openPlayer()
    player = opened.player
    const updateContext = vi.spyOn(opened.api, 'updateContext')
    const dispatch = vi.spyOn(opened.api, 'dispatch')
    const secondBdcId = opened.model.pages.find((page) => page.id === opened.secondPageId)!.bdcIds[0]!
    const edited = applyDocumentCommand(opened.model, {
      type: 'bdc.section.update',
      bdcId: secondBdcId,
      title: '',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Autre page' }] }] },
      markup: '<p>Autre page</p>',
    })

    expect(await opened.update(edited)).toBe(true)
    expect(updateContext).not.toHaveBeenCalled()
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('updates a page title in place without replacing any scene', async () => {
    const opened = await openPlayer()
    player = opened.player
    const mutate = vi.spyOn(opened.api, 'mutate')
    const updateContext = vi.spyOn(opened.api, 'updateContext')
    const dispatch = vi.spyOn(opened.api, 'dispatch')
    const menuButton = opened.stage.querySelector<HTMLButtonElement>('[data-page-id="page-a"]')!
    const menuLabel = menuButton.firstChild
    const title = opened.stage.querySelector<HTMLElement>('.elce-player-title')!
    const renamed = applyDocumentCommand(opened.model, { type: 'page.rename', pageId: 'page-a', name: 'Titre renommé' })

    const applied = await opened.update(renamed)

    expect(applied).toBe(true)
    expect(mutate).not.toHaveBeenCalled()
    expect(menuButton.textContent).toBe('Titre renommé')
    expect(menuButton.firstChild).toBe(menuLabel)
    expect(title.textContent).toBe('Titre renommé')
    expect(opened.stage.querySelector('.elce-player-title')).toBe(title)
    expect(dispatch.mock.calls.map(([event]) => event.name)).toContain(ELCE_EVENTS.PRESENTATION_REFRESH)
    const patch = updateContext.mock.calls[0]![0] as Record<string, { pageNames: Record<string, string> }>
    expect(patch[ELCE_RUNTIME_DATA_CONTEXT_KEY]!.pageNames['page-a']).toBe('Titre renommé')
  })

  it('updates a chapter title in place without replacing any scene', async () => {
    const opened = await openPlayer({ showAtRoot: true })
    player = opened.player
    const mutate = vi.spyOn(opened.api, 'mutate')
    const heading = opened.stage.querySelector<HTMLElement>('.elce-player-menu__group-title')!
    const rootHeading = opened.stage.querySelector<HTMLElement>('.elce-summary__chapter-title')!
    const chapterId = opened.model.chapters[0]!.id
    const renamed = applyDocumentCommand(opened.model, { type: 'chapter.rename', chapterId, name: 'Chapitre renommé' })

    expect(await opened.update(renamed)).toBe(true)
    expect(mutate).not.toHaveBeenCalled()
    expect(opened.stage.querySelector('.elce-player-menu__group-title')).toBe(heading)
    expect(heading.textContent).toBe('Chapitre renommé')
    expect(opened.stage.querySelector('.elce-summary__chapter-title')).toBe(rootHeading)
    expect(rootHeading.textContent).toContain('Chapitre renommé')
  })

  it('updates a root Summary page label in place without replacing any scene', async () => {
    const opened = await openPlayer({ showAtRoot: true })
    player = opened.player
    const mutate = vi.spyOn(opened.api, 'mutate')
    const rootLink = opened.stage.querySelector<HTMLAnchorElement>('.elce-summary__entry-link[data-page-id="page-a"]')!
    const renamed = applyDocumentCommand(opened.model, { type: 'page.rename', pageId: 'page-a', name: 'Titre du Sommaire' })

    expect(await opened.update(renamed)).toBe(true)
    expect(mutate).not.toHaveBeenCalled()
    expect(opened.stage.querySelector('.elce-summary__entry-link[data-page-id="page-a"]')).toBe(rootLink)
    expect(rootLink.textContent).toBe('Titre du Sommaire')
  })

  it('declines a change of the document unit and leaves the running player untouched', async () => {
    const opened = await openPlayer()
    player = opened.player
    const mutate = vi.spyOn(opened.api, 'mutate')
    const updateContext = vi.spyOn(opened.api, 'updateContext')

    expect(await opened.update(new LearningDocument({ ...opened.model.data, name: 'Autre document' }))).toBe(false)
    expect(mutate).not.toHaveBeenCalled()
    expect(updateContext).not.toHaveBeenCalled()
  })

  it('adds the scene and the view of a new page and routes its predecessor to it', async () => {
    const opened = await openPlayer({ free: true })
    player = opened.player
    const command = createDefaultPageCommand(unitReaderOf(opened.model), { kind: PAGE_LOCATION.SCENARIO }, 'Page C')
    const added = applyDocumentCommand(opened.model, command)
    const mutate = vi.spyOn(opened.api, 'mutate')

    expect(await opened.update(added)).toBe(true)
    const kinds = (mutate.mock.calls[0]![0] as readonly { kind: string }[]).map((mutation) => mutation.kind)
    expect(kinds).toEqual(expect.arrayContaining(['add-scene', 'add-view', 'update-view', 'replace-scene']))
    expect(kinds.indexOf('add-scene')).toBeLessThan(kinds.indexOf('add-view'))
    expect(opened.stage.querySelectorAll('.elce-player-menu__page-button')).toHaveLength(3)
    expect(opened.stage.textContent).toContain('Page C')
    expect(await opened.player.showPage(command.pageId)).toBe(true)
    expect(opened.player.getCurrentPageId()).toBe(command.pageId)
  })

  it('removes the view and the scene of a page that leaves the scenario', async () => {
    const opened = await openPlayer()
    player = opened.player
    const removed = applyDocumentCommand(opened.model, { type: 'page.delete', pageId: opened.secondPageId })
    const mutate = vi.spyOn(opened.api, 'mutate')

    expect(await opened.update(removed)).toBe(true)
    const kinds = (mutate.mock.calls[0]![0] as readonly { kind: string }[]).map((mutation) => mutation.kind)
    expect(kinds).toEqual(expect.arrayContaining(['remove-view', 'remove-scene']))
    expect(kinds.indexOf('remove-view')).toBeLessThan(kinds.indexOf('remove-scene'))
    expect(opened.stage.querySelectorAll('.elce-player-menu__page-button')).toHaveLength(1)
  })

  it('moves the reader to the nearest remaining page when the page being shown is removed', async () => {
    const opened = await openPlayer({ free: true })
    player = opened.player
    expect(await player.showPage(opened.secondPageId)).toBe(true)
    const removed = applyDocumentCommand(opened.model, { type: 'page.delete', pageId: opened.secondPageId })

    expect(await opened.update(removed)).toBe(true)

    expect(player.getCurrentPageId()).toBe('page-a')
    expect(opened.stage.querySelectorAll('.elce-player-menu__page-button')).toHaveLength(1)
  })

  it('declines the removal of the page being shown when no remaining page can be shown', async () => {
    const opened = await openPlayer()
    player = opened.player
    const removed = applyDocumentCommand(opened.model, { type: 'page.delete', pageId: 'page-a' })
    vi.spyOn(player, 'showPage').mockResolvedValue(false)
    const mutate = vi.spyOn(opened.api, 'mutate')

    expect(await opened.update(removed)).toBe(false)
    expect(mutate).not.toHaveBeenCalled()
  })

  it('shows a page of the scenario without reporting it as a reader navigation, and refuses a page outside it', async () => {
    const onPageChange = vi.fn()
    const opened = await openPlayer({ free: true, onPageChange })
    player = opened.player
    onPageChange.mockClear()

    expect(await player.showPage(opened.secondPageId)).toBe(true)
    expect(player.getCurrentPageId()).toBe(opened.secondPageId)
    expect(onPageChange).not.toHaveBeenCalled()
    expect(await player.showPage('page-outside')).toBe(false)
    expect(player.getCurrentPageId()).toBe(opened.secondPageId)
  })

  it('moves a page into a chapter by removing its entry and adding its view in the chapter', async () => {
    const opened = await openPlayer()
    player = opened.player
    const chapterId = opened.model.chapters[0]!.id
    const moved = applyDocumentCommand(opened.model, {
      type: 'page.move',
      pageId: opened.secondPageId,
      placement: { kind: PAGE_LOCATION.CHAPTER, chapterId },
    })
    const mutate = vi.spyOn(opened.api, 'mutate')

    expect(await opened.update(moved)).toBe(true)
    const operations = mutate.mock.calls[0]![0] as readonly { kind: string; id?: string; target?: { path: string } }[]
    expect(operations.some((operation) => operation.kind === 'remove-view' && operation.target?.path.endsWith(`page-${opened.secondPageId}`))).toBe(true)
    expect(operations.some((operation) => operation.kind === 'add-view' && operation.id === opened.secondPageId)).toBe(true)
    expect(opened.stage.querySelectorAll('.elce-player-menu__page-button')).toHaveLength(2)
  })
})
