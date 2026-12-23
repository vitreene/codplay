// @vitest-environment jsdom
import type { Editor } from '@tiptap/core'
import { createActor } from 'xstate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { render } from 'remix/component/test'
import { BDC_TYPE, PAGE_TYPE } from '../learning-definition'
import { PAGE_LOCATION } from '../organization/learning-page-placement'
import { MEDIA_TYPE } from '../../../core/media/media-config'
import { ElceEditorSettingsResolver } from '../../../domain/editor-settings/editor-settings-resolver'
import { LearningEditorContextProvider } from '../composition/learning-editor-context'
import { controllerMachine } from '../../../app/controller/controller-machine'
import type { ElceDocumentStore, MediaBlob } from '../../../infrastructure/indexed-db/document-store-types'
import { LearningEditorFacade } from '../authoring/learning-editor-facade'
import type { ProfileProperty } from '../profile/domain/learning-profile-types'
import { renderProfileTokenInsertion } from '../profile/authoring/profile-token-insertion'
import { LearningPageEditor } from '../authoring/learning-page-editor'
import { buildFluxScene } from '../../../resources/pages/flux/flux-scene-builder'
import { createLearningSceneBuilders } from '../reading/learning-scene-builders'
import { anchorNameFor } from '../../../resources/anchoring/domain/anchor-position'
import { applyDocumentCommand } from '../../../domain/commands/document-commands'
import { learningDocumentService } from '../document/learning-document-service'
import { learningPreviewService } from '../preview/learning-preview-service'
import { INITIAL_PROJECT_TEST_STATE } from '../reading/learning-test-state-types'
import type { SightyRuntimeApi } from '@codplay/sighty'

const editorSettingsResolver = new ElceEditorSettingsResolver()

class PendingMediaStore implements ElceDocumentStore {
  public readonly pending: Array<{ media: MediaBlob; resolve: () => void }> = []
  public readonly media = new Map<string, Blob>()

  public async loadDocument(): Promise<null> {
    return null
  }

  public async saveDocument(): Promise<void> { }

  public async appendBatches(): Promise<void> { }

  public async compact(): Promise<void> { }

  public async saveDocumentAndDeleteMedia(): Promise<void> { }

  public async deleteDocument(): Promise<void> { }

  public async deleteMedia(): Promise<void> { }

  public async loadSyncState(documentId: string) {
    return { documentId, remoteRevision: null, uploadedMediaIds: [], status: 'pending' as const }
  }

  public async saveSyncState(): Promise<void> { }

  public saveMedia(media: MediaBlob): Promise<void> {
    return new Promise((resolve) => this.pending.push({
      media,
      resolve: () => {
        this.media.set(media.id, media.blob)
        resolve()
      },
    }))
  }

  public async loadMedia(mediaId: string): Promise<Blob | null> {
    return this.media.get(mediaId) ?? null
  }
}

describe('Remix production Section editor', () => {
  let originalScrollIntoView: PropertyDescriptor | undefined
  let originalRangeGetClientRects: PropertyDescriptor | undefined
  let originalRangeGetBoundingClientRect: PropertyDescriptor | undefined

  beforeEach(() => {
    originalRangeGetClientRects = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects')
    originalRangeGetBoundingClientRect = Object.getOwnPropertyDescriptor(Range.prototype, 'getBoundingClientRect')
    Object.defineProperty(Range.prototype, 'getClientRects', {
      configurable: true,
      value: () => [],
    })
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
      configurable: true,
      value: () => new DOMRect(),
    })
  })

  afterEach(() => {
    if (originalScrollIntoView === undefined) Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView')
    else Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', originalScrollIntoView)
    originalScrollIntoView = undefined
    if (originalRangeGetClientRects === undefined) Reflect.deleteProperty(Range.prototype, 'getClientRects')
    else Object.defineProperty(Range.prototype, 'getClientRects', originalRangeGetClientRects)
    if (originalRangeGetBoundingClientRect === undefined) Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect')
    else Object.defineProperty(Range.prototype, 'getBoundingClientRect', originalRangeGetBoundingClientRect)
    originalRangeGetClientRects = undefined
    originalRangeGetBoundingClientRect = undefined
    vi.restoreAllMocks()
  })

  it.for(['Avant après', ''])('creates a Photo in Section %j and imports into the same Card', async (text, { onTestFinished }) => {
    const store = new PendingMediaStore()
    const controller = createActor(controllerMachine, { input: { documentStore: store } })
    controller.start()
    controller.send({ type: 'editor.access.activate' })
    onTestFinished(() => { controller.stop() })
    const initial = applyDocumentCommand(learningDocumentService.createInitialDocument(), {
      type: 'bdc.section.update', bdcId: 'bdc-section-1', title: '',
      markup: `<p id="image-card-source">${text}</p>`,
      content: { type: 'doc', content: [{ type: 'paragraph', content: text ? [{ type: 'text', text }] : [] }] },
    })
    controller.send({ type: 'document.replace', document: initial })
    const actions = new LearningEditorFacade(controller)
    const rendered = render(<LearningEditorContextProvider controller={controller} actions={actions}>
      <LearningPageEditor onOpenAppearanceTarget={() => undefined} />
    </LearningEditorContextProvider>)
    onTestFinished(() => rendered.cleanup())
    const editor = getEditor(rendered.$('.ProseMirror'))
    const initialEditorContent = editor.getJSON()
    await rendered.act(() => editor.commands.setTextSelection(text ? 7 : 1))
    const button = rendered.$('#elce-section-insert-image-card-bdc-section-1')
    const createTarget = vi.spyOn(actions, 'createSectionImageCardTarget')
    expect(button?.getAttribute('aria-label')).toBe('Insérer une carte image')
    originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView')
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: () => undefined })
    await rendered.act(() => button?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    await flush()
    const created = controller.getSnapshot().context.units.view()
    expect(createTarget).toHaveBeenCalledWith('page-a')
    expect(editor.state.selection.from).toBe(text ? 7 : 1)
    expect(editor.state.selection.to).toBe(text ? 8 : 2)
    const card = created.bdcs.find((bdc) => bdc.type === BDC_TYPE.CARD)
    if (card === undefined) throw new Error('The toolbar must create a Photo Card.')
    expect(card).toMatchObject({ presetId: 'photo-basic', parentBdcId: 'bdc-section-1', pageId: null, card: { mediaId: null } })
    expect(created.medias).toHaveLength(0)
    expect(store.pending).toHaveLength(0)
    expect(editor.state.doc.textContent).toBe(text)
    expect(editor.getJSON().content?.[0]?.content).toMatchObject(text ? [
      { type: 'text', text: 'Avant ' }, { type: 'elceAnchor', attrs: { bdcId: card.id } }, { type: 'text', text: 'après' },
    ] : [{ type: 'elceAnchor', attrs: { bdcId: card.id } }])
    expect(rendered.$(`#${card.id}-anchor-edit`)).not.toBeNull()
    expect(rendered.$(`#elce-anchor-card-editor-${card.id}`)).not.toBeNull()
    expect(rendered.$('input[type="file"]')).not.toBeNull()
    await rendered.act(() => rendered.$(`#elce-anchor-card-editor-close-${card.id}`)?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    await flush()
    expect(rendered.$(`#elce-anchor-card-editor-${card.id}`)).toBeNull()
    expect(controller.getSnapshot().context.units.view()).toEqual(created)
    await rendered.act(() => rendered.$('#elce-section-insert-image-card-bdc-section-1')?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    await flush()
    expect(controller.getSnapshot().context.units.view().bdcs.filter((bdc) => bdc.type === BDC_TYPE.CARD)).toHaveLength(2)
    expect(editor.state.doc.textContent).toBe(text)
    expect(editor.state.selection.from).toBe(text ? 7 : 1)
    await rendered.act(() => controller.send({ type: 'history.undo' }))
    await flush()
    expect(controller.getSnapshot().context.units.view()).toEqual(created)
    await rendered.act(() => controller.send({ type: 'history.undo' }))
    await flush()
    expect(controller.getSnapshot().context.units.view().bdcs.some((bdc) => bdc.id === card.id)).toBe(false)
    expect(editor.state.doc.textContent).toBe(text)
    expect(editor.getJSON()).toEqual(initialEditorContent)
    await rendered.act(() => controller.send({ type: 'history.redo' }))
    await flush()
    expect(controller.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === card.id)).toEqual(card)
    expect(editor.getJSON()).toEqual(created.bdcs.find((bdc) => bdc.id === 'bdc-section-1')?.section?.content)
    const decoded = learningDocumentService.readDocument(JSON.parse(JSON.stringify(learningDocumentService.writeDocument(created))))
    expect(decoded.bdcs.find((bdc) => bdc.id === card.id)).toEqual(card)
    const stage = document.createElement('div')
    document.body.append(stage)
    onTestFinished(() => stage.remove())
    const player = learningPreviewService.createPlayer(stage, {
      documentModel: decoded, selectedPageId: 'page-a', mediaSources: {},
      testState: { ...INITIAL_PROJECT_TEST_STATE, profileEnabled: false },
    })
    if (player === null) throw new Error('The empty Photo must use the real Flux player.')
    onTestFinished(() => player.destroy())
    await player.initialize()
    expect(stage.textContent?.replace(/\s+/g, '')).toContain(text.replace(/\s+/g, ''))
    player.destroy()
    await rendered.act(() => rendered.$(`#${card.id}-anchor-edit`)?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    await flush()
    expect(rendered.$('input[type="file"]')).not.toBeNull()
    await rendered.act(() => actions.createCardEditorActions().importMediaFile(card.id, new File(['photo bytes'], 'photo.png', { type: 'image/png' })))
    await flush()
    expect(store.pending).toHaveLength(1)
    store.pending[0]!.resolve()
    await flush()
    const imported = controller.getSnapshot().context.units.view()
    expect(imported.bdcs.filter((bdc) => bdc.type === BDC_TYPE.CARD)).toHaveLength(1)
    expect(imported.bdcs.find((bdc) => bdc.id === card.id)?.card?.mediaId).toBe(store.pending[0]!.media.id)
    await rendered.act(() => controller.send({ type: 'history.undo' }))
    await flush()
    expect(controller.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === card.id)?.card?.mediaId).toBeNull()
    await rendered.act(() => controller.send({ type: 'history.redo' }))
    await flush()
    expect(controller.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === card.id)?.card?.mediaId).toBe(store.pending[0]!.media.id)
  })

  it('persists the leader toolbar command, restores it with Undo/Redo and mounts its markup in the real player', async ({ onTestFinished }) => {
    const controller = createActor(controllerMachine, { input: { documentStore: new PendingMediaStore() } })
    controller.start()
    controller.send({ type: 'editor.access.activate' })
    onTestFinished(() => { controller.stop() })
    const initial = applyDocumentCommand(learningDocumentService.createInitialDocument(), {
      type: 'bdc.section.update',
      bdcId: 'bdc-section-1',
      title: '',
      markup: '<p id="dot-leader-source"><strong>Libellé</strong><em>38 €</em></p>',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [
        { type: 'text', text: 'Libellé', marks: [{ type: 'bold' }] },
        { type: 'text', text: '38 €', marks: [{ type: 'italic' }] },
      ] }] },
    })
    controller.send({ type: 'document.replace', document: initial })
    const actions = new LearningEditorFacade(controller)

    /** Mounts the production page editor from the same controller snapshot. */
    function renderEditor() {
      return render(<LearningEditorContextProvider controller={controller} actions={actions}>
        <LearningPageEditor onOpenAppearanceTarget={() => undefined} />
      </LearningEditorContextProvider>)
    }

    const rendered = renderEditor()
    onTestFinished(() => rendered.cleanup())
    const editor = getEditor(rendered.$('.ProseMirror'))
    await rendered.act(() => editor.commands.setTextSelection(8))
    const button = rendered.$('#elce-section-dot-leader-bdc-section-1')
    expect(button?.getAttribute('aria-label')).toBe('Points de suite')
    expect(button?.querySelector('.lucide-ellipsis')).not.toBeNull()
    await rendered.act(() => button?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
    await flush()

    const section = controller.getSnapshot().context.units.view().bdcs[0]?.section
    if (section === undefined || section === null) throw new Error('The leader test must retain its Section.')
    expect(section.content.content[0]?.type).toBe('dotLeaderParagraph')
    expect(section.markup).toContain('<strong>Libellé</strong>')
    expect(section.markup).toContain('<em>38 €</em>')
    expect(section.markup).toContain('elce-dot-leader-rule')
    expect(rendered.$('#elce-section-dot-leader-bdc-section-1')?.getAttribute('aria-pressed')).toBe('true')
    expect(rendered.$('#elce-section-dot-leader-style-bdc-section-1')?.textContent).toContain('align-items: baseline;')
    expect(getEditor(rendered.$('.ProseMirror'))).toBe(editor)

    await rendered.act(() => controller.send({ type: 'history.undo' }))
    await flush()
    expect(controller.getSnapshot().context.units.view().bdcs[0]?.section?.content.content[0]?.type).toBe('paragraph')
    expect(editor.state.doc.firstChild?.type.name).toBe('paragraph')
    expect(rendered.$('#elce-section-dot-leader-bdc-section-1')?.getAttribute('aria-pressed')).toBe('false')
    await rendered.act(() => controller.send({ type: 'history.redo' }))
    await flush()
    expect(controller.getSnapshot().context.units.view().bdcs[0]?.section).toEqual(section)
    expect(editor.state.doc.firstChild?.type.name).toBe('dotLeaderParagraph')

    const saved = learningDocumentService.writeDocument(controller.getSnapshot().context.units.view())
    const decoded = learningDocumentService.readDocument(JSON.parse(JSON.stringify(saved)))
    expect(decoded.bdcs[0]?.section).toEqual(section)
    rendered.cleanup()
    expect(editor.isDestroyed).toBe(true)
    const reopened = renderEditor()
    onTestFinished(() => reopened.cleanup())
    const reopenedEditor = getEditor(reopened.$('.ProseMirror'))
    expect(reopenedEditor.getJSON()).toEqual(section.content)
    expect(reopenedEditor.getHTML()).toBe(section.markup)
    reopened.cleanup()

    const stage = document.createElement('div')
    document.body.append(stage)
    onTestFinished(() => stage.remove())
    const player = learningPreviewService.createPlayer(stage, {
      documentModel: decoded,
      selectedPageId: 'page-a',
      mediaSources: {},
      testState: { ...INITIAL_PROJECT_TEST_STATE, profileEnabled: false },
    })
    if (player === null) throw new Error('The leader test must create the real Flux player.')
    onTestFinished(() => player.destroy())
    await player.initialize()
    expect(stage.querySelector('.elce-dot-leader-paragraph')?.textContent).toBe('Libellé38 €')
    expect(stage.querySelector('.elce-dot-leader-rule')?.getAttribute('aria-hidden')).toBe('true')
    expect(stage.querySelector('strong')?.textContent).toBe('Libellé')
    expect(Array.from(document.querySelectorAll('style')).some((style) => style.textContent?.includes('border-block-end: 1px dotted currentColor'))).toBe(true)

    const runtime = (player as unknown as { runtime: { api: SightyRuntimeApi } }).runtime.api
    const instance = runtime.getInstance('scene-page-a')
    if (instance === undefined) throw new Error('The leader test must mount the real CodPlay page instance.')
    await instance.telco.pause()
    await instance.telco.seek(0)
    await instance.telco.play()
    expect(stage.querySelector('.elce-dot-leader-paragraph')?.textContent).toBe('Libellé38 €')
    expect(stage.querySelectorAll('.elce-dot-leader-rule')).toHaveLength(1)
  })

  it('keeps Tiptap mounted while Remix commands edit the Section and import an anchored image through XState', async () => {
    let replacementImageLoaded = false
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true)
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockImplementation(() => replacementImageLoaded ? 2 : 900)
    vi.spyOn(HTMLImageElement.prototype, 'naturalHeight', 'get').mockImplementation(() => replacementImageLoaded ? 2 : 593)

    const store = new PendingMediaStore()
    const controller = createActor(controllerMachine, { input: { documentStore: store } })
    controller.start()
    controller.send({ type: 'editor.access.activate' })
    const actions = new LearningEditorFacade(controller)
    const page = controller.getSnapshot().context.units.view().pages[0]
    if (page === undefined) throw new Error('La page initiale de la fixture est absente.')
    const submitSectionChange = vi.spyOn(actions, 'submitSectionChange')
    const profileProperty: ProfileProperty = {
      id: 'profile-audience',
      name: 'audience',
      label: 'Public',
      type: 'text',
      required: false,
      choices: [],
    }
    actions.updateProfileDefinition({
      ...controller.getSnapshot().context.units.view().data.profile,
      properties: [profileProperty],
    })
    actions.createPage({ kind: PAGE_LOCATION.SCENARIO }, PAGE_TYPE.FLUX)
    const pageB = controller.getSnapshot().context.units.view().pages.find((candidate) => candidate.id !== page.id)
    if (pageB === undefined) throw new Error('La seconde page du scénario doit être créée.')
    actions.createStandaloneCard(page.id)
    actions.selectPage(page.id)
    const card = controller.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.type === BDC_TYPE.CARD)
    if (card === undefined) throw new Error('La Carte de test doit être créée.')
    const scenarioPages = controller.getSnapshot().context.units.view().scenarioPageIds.flatMap((pageId) => {
      const scenarioPage = controller.getSnapshot().context.units.view().pages.find((candidate) => candidate.id === pageId)
      return scenarioPage === undefined ? [] : [scenarioPage]
    })
    const subscribeSpy = vi.spyOn(controller, 'subscribe')
    const rendered = render(<div id="elce-section-test-host">
      {renderProfileTokenInsertion('elce-profile-test-tools', [profileProperty], 'elce-editor-content-bdc-section-1', scenarioPages)}
      {renderProfileTokenInsertion('elce-card-date-tools', [profileProperty], `elce-card-message-${card.id}`, scenarioPages)}
      <LearningEditorContextProvider
        controller={controller}
        actions={actions}
      >
        <LearningPageEditor onOpenAppearanceTarget={() => undefined} />
      </LearningEditorContextProvider>
    </div>)

    const editor = getEditor(rendered.$('.ProseMirror'))
    const editorDom = editor.view.dom
    expect(rendered.$('#elce-section-toolbar-bdc-section-1')).not.toBeNull()
    expect(rendered.$('#elce-section-profile-label-bdc-section-1-profile-audience')).toBeNull()

    await rendered.act(() => {
      editor.commands.insertContent('<h3><em>Texte édité</em></h3>')
    })

    const title = rendered.$('#elce-section-title-bdc-section-1') as HTMLInputElement
    await rendered.act(() => {
      title.value = 'Titre édité'
      title.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await flush()

    expect(submitSectionChange).toHaveBeenCalledWith(
      'bdc-section-1',
      expect.objectContaining({ kind: 'content', title: 'Titre édité' }),
      undefined,
    )
    expect(controller.getSnapshot().context.units.view().bdcs[0]?.section?.title).toBe('Titre édité')
    expect(getEditor(rendered.$('.ProseMirror'))).toBe(editor)
    expect(editor.view.dom).toBe(editorDom)
    const pageLinkInsert = vi.fn()
    editorDom.addEventListener('elce:profile-token-insert', (event) => pageLinkInsert((event as CustomEvent).detail))

    await rendered.act(() => {
      editor.commands.setTextSelection({ from: 1, to: 13 })
    })
    expect(rendered.$('#elce-section-heading-3-bdc-section-1')?.getAttribute('aria-pressed')).toBe('true')
    expect(rendered.$('#elce-section-italic-bdc-section-1')?.getAttribute('aria-pressed')).toBe('true')

    await rendered.act(() => {
      const button = rendered.$('#elce-section-bold-bdc-section-1')
      button?.dispatchEvent(new Event('click', { bubbles: true }))
    })
    await flush()
    const editedTextMarks = controller.getSnapshot().context.units.view().bdcs[0]?.section?.content.content?.[0]?.content?.[0]?.marks?.map(({ type }) => type)
    expect(editedTextMarks).toEqual(expect.arrayContaining(['italic', 'bold']))

    await rendered.act(() => {
      const end = editor.state.doc.content.size - 1
      editor.commands.focus()
      editor.commands.setTextSelection(end)
      const insert = rendered.$('#elce-profile-test-tools-profile-profile-audience')
      insert?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
      insert?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()
    const sectionAfterProfileLabel = controller.getSnapshot().context.units.view().bdcs[0]?.section
    expect(JSON.stringify(sectionAfterProfileLabel?.content)).toContain('"profilePropertyId":"profile-audience"')
    expect(sectionAfterProfileLabel?.markup).toContain('data-elce-profile-property="profile-audience"')

    const pagePresentation = rendered.$('#elce-profile-test-tools-page-presentation') as HTMLSelectElement
    pagePresentation.value = 'button'
    const pageTarget = rendered.$('#elce-profile-test-tools-page-target') as HTMLSelectElement
    pageTarget.value = pageB.id
    pageTarget.dispatchEvent(new Event('change', { bubbles: true }))
    const pageLinkButton = rendered.$('#elce-profile-test-tools-page-insert') as HTMLButtonElement
    expect(pageLinkButton).not.toBeNull()
    expect(pageLinkButton.disabled).toBe(false)
    await rendered.act(() => {
      const end = editor.state.doc.content.size - 1
      editor.commands.focus()
      editor.commands.setTextSelection(end)
      pageLinkButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(pageLinkInsert).toHaveBeenCalledWith(expect.objectContaining({ kind: 'page-link', pageId: pageB.id, presentation: 'button' }))
    await flush()
    const sectionAfterPageLink = controller.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === 'bdc-section-1')?.section
    expect(JSON.stringify(sectionAfterPageLink?.content)).toContain(`"pageId":"${pageB.id}"`)
    expect(JSON.stringify(sectionAfterPageLink?.content)).toContain('"presentation":"button"')
    expect(sectionAfterPageLink?.markup).toContain(`data-elce-page-id="${pageB.id}"`)
    expect(sectionAfterPageLink?.markup).toContain('data-elce-page-presentation="button"')

    const cardMessageField = rendered.$(`#elce-card-message-${card.id}`) as HTMLTextAreaElement
    await rendered.act(() => {
      cardMessageField.focus()
      cardMessageField.setSelectionRange(cardMessageField.value.length, cardMessageField.value.length)
      rendered.$('#elce-card-date-tools-date-today-0')?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await flush()
    const cardMessage = controller.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === card.id)?.card?.message
    expect(cardMessage).toMatchObject({
      type: 'doc',
      content: [{ type: 'paragraph', content: [{ type: 'localDateLabel', attrs: { kind: 'today', offsetDays: 0 } }] }],
    })

    const posAtCoords = vi.spyOn(editor.view, 'posAtCoords').mockReturnValue({ pos: 1, inside: -1 })
    const file = new File(['image bytes'], 'photo.png', { type: 'image/png' })
    await rendered.act(() => {
      const event = dispatchDragEvent('drop', editor.view.dom, createMockDataTransfer([file]).dataTransfer)
      expect(event.defaultPrevented).toBe(true)
    })
    expect(posAtCoords).toHaveBeenCalled()
    await flush()
    expect(store.pending).toHaveLength(1)

    const pendingMedia = store.pending[0]
    if (pendingMedia === undefined) throw new Error('Le dépôt doit demander la persistance du fichier média.')
    const setContent = vi.spyOn(editor.commands, 'setContent')
    pendingMedia.resolve()
    await flush()

    const document = controller.getSnapshot().context.units.view()
    const anchorCard = document.bdcs.find((bdc) => bdc.type === BDC_TYPE.CARD && bdc.card?.mediaId === pendingMedia.media.id)
    if (anchorCard === undefined) throw new Error('Le média importé doit être associé à sa Carte unique.')
    expect(editor.getJSON()).toEqual(document.bdcs[0]?.section?.content)
    expect(document.bdcs.some((bdc) => bdc.type === BDC_TYPE.CARD && bdc.card?.mediaId === pendingMedia.media.id)).toBe(true)
    expect(document.medias.map((media) => media.id)).toContain(pendingMedia.media.id)
    expect(document.bdcs[0]?.section?.markup).toContain('data-elce-anchor="true"')
    expect(document.bdcs[0]?.section?.content.content?.[0]?.content?.find((node) => node.type === 'elceAnchor')?.attrs?.paddingBottom)
      .toBe('65.88888889%')
    expect(document.bdcs[0]?.section?.markup).toContain('--elce-anchor-padding: 65.88888889%')
    const scene = buildFluxScene(document.pages[0]!, document.bdcs, {
      ...createLearningSceneBuilders(),
      mediaSources: { [pendingMedia.media.id]: 'blob:image-1' },
      mediaTypes: { [pendingMedia.media.id]: MEDIA_TYPE.IMAGE },
      editorSettings: editorSettingsResolver.resolvePage(
        document.pages[0]!,
        document.bdcs,
        document.data.revelationDefaults,
      ),
    })
    // An anchored Card is reserved by the published slot class, not by a layout flow reservation.
    const articleInitial = scene.sceneDoc.stories['page-a-page']?.persos.find((perso) => perso.id === 'page-a-article')?.initial
    const slotClassName = String(articleInitial?.['markup']).match(/elce-flow-slot-[a-z0-9]+/)?.[0]
    expect(articleInitial).toMatchObject({ flowReservations: [] })
    expect(scene.styleSheets.join('\n')).toMatch(new RegExp(`\\.${slotClassName} \\{[^}]*aspect-ratio: 1\\.51770658;`))
    expect(editor.view.dom.querySelector('.elce-anchor-media-preview')?.getAttribute('src')).toMatch(/^blob:/)
    expect(getEditor(rendered.$('.ProseMirror'))).toBe(editor)
    expect(editor.view.dom).toBe(editorDom)
    expect(setContent).not.toHaveBeenCalled()

    const replacementFile = new File(['replacement image bytes'], 'replacement.png', { type: 'image/png' })
    const imageTarget = editor.view.dom.querySelector('.elce-anchor-bdc img.elce-anchor-media-preview')
    if (imageTarget === null) throw new Error('La Carte ancrée doit afficher une image qui accepte le dépôt de remplacement.')
    const sectionContentBeforeReplacement = document.bdcs.find((bdc) => bdc.id === 'bdc-section-1')?.section?.content
    const previousMediaId = anchorCard.card?.mediaId
    if (previousMediaId === null || previousMediaId === undefined) throw new Error('La Carte ancrée doit déjà référencer son image.')
    posAtCoords.mockClear()
    posAtCoords.mockReturnValue(null)
    replacementImageLoaded = true
    await rendered.act(() => {
      const event = dispatchDragEvent('drop', imageTarget, createMockDataTransfer([replacementFile]).dataTransfer)
      expect(event.defaultPrevented).toBe(true)
    })
    expect(posAtCoords).not.toHaveBeenCalled()
    await flush()
    const replacementPending = store.pending[1]
    if (replacementPending === undefined) throw new Error('Le dépôt sur l’image doit importer le remplacement par le service Card existant.')
    replacementPending.resolve()
    await flush()

    const replacementDocument = controller.getSnapshot().context.units.view()
    const replacedCard = replacementDocument.bdcs.find((bdc) => bdc.id === anchorCard.id)
    expect(replacedCard?.card?.mediaId).toBe(replacementPending.media.id)
    expect(replacementDocument.bdcs.find((bdc) => bdc.id === 'bdc-section-1')?.section?.content.content?.[0]?.content
      ?.find((node) => node.type === 'elceAnchor')?.attrs?.paddingBottom).toBe('100%')
    expect(replacementDocument.medias.map((media) => media.id)).toContain(previousMediaId)
    expect(replacementDocument.medias.map((media) => media.id)).toContain(replacementPending.media.id)

    replacementImageLoaded = false
    await rendered.act(() => controller.send({ type: 'history.undo' }))
    await flush()
    expect(controller.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === anchorCard.id)?.card?.mediaId)
      .toBe(previousMediaId)
    expect(controller.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === 'bdc-section-1')?.section?.content)
      .toEqual(sectionContentBeforeReplacement)

    replacementImageLoaded = true
    await rendered.act(() => controller.send({ type: 'history.redo' }))
    await flush()
    expect(controller.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === anchorCard.id)?.card?.mediaId)
      .toBe(replacementPending.media.id)
    const sectionAfterRedo = controller.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === 'bdc-section-1')?.section
    expect(sectionAfterRedo?.content.content?.[0]?.content?.find((node) => node.type === 'elceAnchor')?.attrs?.paddingBottom)
      .toBe('100%')

    const anchorHandle = editor.view.dom.querySelector('.elce-anchor-handle')
    if (anchorHandle === null) throw new Error('Le dépôt doit produire une prise d’ancre déplaçable.')
    const transfer = createMockDataTransfer()
    dispatchDragEvent('dragstart', anchorHandle, transfer.dataTransfer)
    transfer.dataTransfer.dropEffect = 'move'
    posAtCoords.mockReturnValue({ pos: editor.state.doc.content.size - 1, inside: -1 })
    const drop = dispatchDragEvent('drop', editor.view.dom, transfer.dataTransfer)
    expect(drop.defaultPrevented).toBe(true)
    await flush()
    const movedInlineContent = controller.getSnapshot().context.units.view().bdcs[0]?.section?.content.content?.[0]?.content
    expect(movedInlineContent?.at(-1)?.type).toBe('elceAnchor')
    expect(controller.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === anchorCard.id)?.card?.mediaId)
      .toBe(replacementPending.media.id)

    const editButton = editor.view.dom.querySelector<HTMLButtonElement>(`#${anchorCard.id}-anchor-edit`)
    if (editButton === null) throw new Error('The anchor must expose its existing Card edit button.')
    expect(editButton.parentElement?.id).toBe(`${anchorCard.id}-anchor-edit-position`)
    const scrollIntoView = vi.fn()
    originalScrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView')
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView })
    await rendered.act(() => editButton.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })))
    await flush()
    const anchorEditor = rendered.$(`#elce-anchor-card-editor-${anchorCard.id}`)
    expect(anchorEditor).not.toBeNull()
    expect(anchorEditor?.getAttribute('data-anchor-part-id')).toBe(`page-a:${anchorCard.id}:anchor`)
    expect((anchorEditor as HTMLElement).style.position).toBe('absolute')
    expect((anchorEditor as HTMLElement).style.positionAnchor).toBe(anchorNameFor(`page-a:${anchorCard.id}:anchor-editor-frame`))
    expect((anchorEditor as HTMLElement).style.insetInlineStart).toBe('0px')
    expect((anchorEditor as HTMLElement).style.insetBlockStart).toBe('anchor(top)')
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
    expect((scrollIntoView.mock.contexts[0] as HTMLElement).id).toBe(`elce-anchor-card-editor-${anchorCard.id}`)
    expect((rendered.$(`#elce-anchor-card-card-layout-${anchorCard.id}`) as HTMLSelectElement).value).toBe('photo-basic')
    expect(rendered.$(`#elce-anchor-card-image-fit-option-${anchorCard.id}-cover`)?.getAttribute('aria-pressed')).toBe('true')
    expect(rendered.$(`#elce-anchor-card-editor-close-icon-${anchorCard.id}`)?.classList.contains('lucide-settings-2')).toBe(true)
    expect(rendered.$(`#elce-anchor-card-media-clear-icon-${anchorCard.id}`)?.classList.contains('lucide-trash')).toBe(true)

    const subscription = subscribeSpy.mock.results[2]?.value
    expect(subscription).toBeDefined()
    if (subscription === undefined) throw new Error('La page Remix doit s’abonner à l’acteur.')
    const unsubscribeSpy = vi.spyOn(subscription, 'unsubscribe')
    rendered.cleanup()
    expect(unsubscribeSpy).toHaveBeenCalledOnce()
    controller.stop()
  })
})

/** Reads the core Editor instance Tiptap attaches to its ProseMirror DOM. */
function getEditor(element: Element | null): Editor {
  const editor = (element as (Element & { editor?: Editor }) | null)?.editor
  if (editor === undefined) throw new Error('The Remix Section must mount a core Tiptap Editor.')
  return editor
}

/** Allows XState actor effects and media persistence promises to settle. */
async function flush(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) await new Promise<void>((resolve) => setTimeout(resolve, 0))
}

/** Creates the writable transfer ProseMirror needs for native anchor dragging. */
function createMockDataTransfer(files: File[] = []) {
  const values = new Map<string, string>()
  const types: string[] = []
  const dataTransfer = {
    effectAllowed: 'uninitialized' as DataTransfer['effectAllowed'],
    dropEffect: 'none' as DataTransfer['dropEffect'],
    files,
    types,
    clearData: () => {
      values.clear()
      types.length = 0
    },
    setData: (type: string, value: string) => {
      values.set(type, value)
      if (!types.includes(type)) types.push(type)
    },
    getData: (type: string) => values.get(type) ?? '',
  } as unknown as DataTransfer
  return { dataTransfer }
}

/** Dispatches a native-shaped drag event through ProseMirror's DOM listeners. */
function dispatchDragEvent(type: string, target: Element, dataTransfer: DataTransfer): Event {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperties(event, {
    dataTransfer: { value: dataTransfer },
    clientX: { value: 10 },
    clientY: { value: 10 },
  })
  target.dispatchEvent(event)
  return event
}
