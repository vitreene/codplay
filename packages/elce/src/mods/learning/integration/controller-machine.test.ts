import { createActor } from 'xstate'
import type { Actor } from 'xstate'
import { describe, expect, it, vi } from 'vitest'
import { applyDocumentCommand, assertDocumentInvariants, createSummaryBdcCommand } from '../../../domain/commands/document-commands'
import { learningDocumentService } from '../document/learning-document-service'
import { BDC_TYPE, DEFAULT_PRESET_ID, PAGE_TYPE } from '../learning-definition'
import { CATALOG_TAB } from '../authoring/learning-authoring-config'
import { PAGE_LOCATION } from '../organization/learning-page-placement'
import { CATALOG_REFERENCE } from '../../../core/catalog/catalog-config'
import { BDC_LOCATION } from '../../../core/document/content-location'
import type { LearningDocumentStore as ElceDocumentStore } from '../persistence/learning-document-store'
import type { MediaBlob } from '../../../core/persistence/indexed-db/document-store-types'
import { ElceAnchorDropService } from '../../../resources/anchoring/domain/anchor-drop-service'
import { ElceMediaResourceService } from '../../../domain/media/media-resource-service'
import type { ElceSectionChange } from '../../../resources/anchoring/domain/anchor-types'
import { learningControllerMachine as controllerMachine } from '../authoring/learning-controller-machine'
import { LearningDocument } from '../document/learning-document'
import { LearningUnitCodec } from '../units/learning-unit-codec'
import { DOCUMENT_UNIT_KEY } from '../units/learning-unit-types'

class PendingMediaStore implements ElceDocumentStore {
  public readonly pending: Array<{ media: MediaBlob; resolve: () => void }> = []
  public readonly media = new Map<string, Blob>()

  public async loadDocument(): Promise<null> {
    return null
  }

  public async saveDocument(): Promise<void> {
    return undefined
  }

  public async appendBatches(): Promise<void> { }

  public async compact(): Promise<void> { }

  public async saveDocumentAndDeleteMedia(): Promise<void> {
    return undefined
  }

  public async deleteDocument(): Promise<void> {
    return undefined
  }

  public async deleteMedia(mediaIds: readonly string[]): Promise<void> {
    for (const mediaId of mediaIds) this.media.delete(mediaId)
  }

  public async loadSyncState(documentId: string) {
    return { documentId, remoteRevision: null, uploadedMediaIds: [], status: 'pending' as const }
  }

  public async saveSyncState(): Promise<void> {
    return undefined
  }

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

describe('Elcé controller', () => {
  it('does not assemble a 1500-page document after a command, Undo, Redo, or unit patch', async () => {
    const initial = learningDocumentService.createInitialDocument()
    const document = new LearningDocument({
      ...initial.data,
      chapters: [],
      pages: Array.from({ length: 1500 }, (_, index) => ({
        id: `page-${index + 1}`,
        name: `Page ${index + 1}`,
        type: PAGE_TYPE.FLUX,
        chapterId: null,
        bdcIds: [],
      })),
      scenarioEntries: [],
      catalogPageIds: [],
      catalogBdcIds: [],
      bdcs: [],
    })
    const project = { id: document.id, name: document.data.name, revision: 0 }
    const actor = createActor(controllerMachine, { input: { projectSession: {
      rememberedProjectId: () => null,
      perform: async () => ({ projects: [project], activeProject: project, document, status: 'opening' as const, editAccess: 'waiting' as const }),
      startLock: () => {},
      dispose: async () => {},
    } } })
    actor.start()
    actor.send({ type: 'project.operation', operation: { kind: 'bootstrap', rememberedProjectId: null } })
    await flush()
    const readDocument = vi.spyOn(LearningUnitCodec.prototype, 'read')

    try {
      actor.send({ type: 'editor.access.activate' })
      const selectedPageId = actor.getSnapshot().context.selection.selectedPageId
      actor.send({ type: 'document.apply', command: { type: 'document.rename', name: 'Édition' } })
      expect(actor.getSnapshot().context.units.units.read(DOCUMENT_UNIT_KEY)).toMatchObject({ name: 'Édition' })

      actor.send({ type: 'history.undo' })
      expect(actor.getSnapshot().context.units.units.read(DOCUMENT_UNIT_KEY)).toMatchObject({ name: document.data.name })
      actor.send({ type: 'history.redo' })
      expect(actor.getSnapshot().context.units.units.read(DOCUMENT_UNIT_KEY)).toMatchObject({ name: 'Édition' })

      const documentUnit = actor.getSnapshot().context.units.units.read(DOCUMENT_UNIT_KEY)
      if (documentUnit === undefined) throw new Error('Unité document absente.')
      actor.send({
        type: 'document.units.apply',
        projectId: document.id,
        patch: { units: [{ key: DOCUMENT_UNIT_KEY, value: { ...documentUnit, name: 'Patch distant' } }] },
      })

      expect(actor.getSnapshot().context.units.units.read(DOCUMENT_UNIT_KEY)).toMatchObject({ name: 'Patch distant' })
      expect(actor.getSnapshot().context.selection.selectedPageId).toBe(selectedPageId)
      expect(readDocument).not.toHaveBeenCalled()
    } finally {
      readDocument.mockRestore()
      actor.stop()
    }
  })

  it('clears only transient access errors when a new access attempt starts', () => {
    const actor = createActor(controllerMachine, { input: {} })
    actor.start()

    actor.send({ type: 'project.access.error', message: 'Communication échouée.' })
    expect(actor.getSnapshot().context.projectErrorSource).toBe('access')
    actor.send({ type: 'editor.access.suspend' })
    expect(actor.getSnapshot().context.projectError).toBeNull()
    expect(actor.getSnapshot().context.projectStatus).toBe('list')

    actor.send({ type: 'project.sync.warning', message: 'La synchronisation a échoué.' })
    actor.send({ type: 'editor.access.suspend' })
    expect(actor.getSnapshot().context.projectError).toBe('La synchronisation a échoué.')
    expect(actor.getSnapshot().context.projectErrorSource).toBe('sync')
    actor.stop()
  })

  it('cancels an in-progress import without consuming an earlier Undo gesture', async () => {
    const store = new PendingMediaStore()
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    const service = new ElceAnchorDropService()
    const file = new File(['pending image'], 'pending.png', { type: 'image/png' })
    const target = service.createFileDropTarget(file, 'page-a')
    if (target === null) throw new Error('Le fichier de test doit être accepté.')
    startActiveActor(actor)
    actor.send({ type: 'page.create', placement: { kind: PAGE_LOCATION.SCENARIO } })
    actor.send({ type: 'section.change', sectionBdcId: 'bdc-section-1', change: fileDrop(file, target, '') })
    await flush()
    expect(actor.getSnapshot().value).toBe('processingDocumentChange')

    actor.send({ type: 'import.cancel' })
    expect(actor.getSnapshot().value).toBe('ready')
    store.pending[0]?.resolve()
    await flush()

    expect(actor.getSnapshot().context.units.view().medias).toHaveLength(0)
    expect(store.media.size).toBe(0)
    actor.send({ type: 'history.undo' })
    expect(actor.getSnapshot().context.units.view().pages).toHaveLength(1)
    actor.stop()
  })

  it('removes a provisional file when local storage rejects it', async () => {
    class QuotaMediaStore extends PendingMediaStore {
      public override async saveMedia(media: MediaBlob): Promise<void> {
        this.media.set(media.id, media.blob)
        throw new DOMException('Quota exceeded', 'QuotaExceededError')
      }
    }
    const store = new QuotaMediaStore()
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    const file = new File(['quota image'], 'quota.png', { type: 'image/png' })
    const target = new ElceAnchorDropService().createFileDropTarget(file, 'page-a')
    if (target === null) throw new Error('Le fichier de test doit être accepté.')
    startActiveActor(actor)

    actor.send({ type: 'section.change', sectionBdcId: 'bdc-section-1', change: fileDrop(file, target, '') })
    await flush()

    expect(actor.getSnapshot().context.units.view().medias).toHaveLength(0)
    expect(actor.getSnapshot().context.history.past).toHaveLength(0)
    expect(store.media.size).toBe(0)
    actor.stop()
  })

  it('keeps Summary BDC creation and deletion in the existing Undo/Redo history', async () => {
    const actor = createActor(controllerMachine, { input: {} })
    startActiveActor(actor)
    actor.send({ type: 'document.apply', command: createSummaryBdcCommand('bdc-summary', 'page-a', 1) })
    await flush()
    expect(actor.getSnapshot().context.units.view().bdcs.some((bdc) => bdc.id === 'bdc-summary')).toBe(true)

    actor.send({ type: 'history.undo' })
    expect(actor.getSnapshot().context.units.view().bdcs.some((bdc) => bdc.id === 'bdc-summary')).toBe(false)
    actor.send({ type: 'history.redo' })
    expect(actor.getSnapshot().context.units.view().bdcs.some((bdc) => bdc.id === 'bdc-summary')).toBe(true)

    actor.send({ type: 'document.apply', command: { type: 'bdc.summary.delete', bdcId: 'bdc-summary' } })
    await flush()
    expect(actor.getSnapshot().context.units.view().pages[0]?.bdcIds).toEqual(['bdc-section-1'])
    actor.send({ type: 'history.undo' })
    expect(actor.getSnapshot().context.units.view().pages[0]?.bdcIds).toEqual(['bdc-section-1', 'bdc-summary'])
    assertDocumentInvariants(actor.getSnapshot().context.units.view())
    actor.stop()
  })

  it('folds a server duplicate merge into the imported gesture instead of replaying its duplicate id', async () => {
    const store = new PendingMediaStore()
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    const file = new File(['same bytes'], 'duplicate.png', { type: 'image/png' })
    const imported = new ElceMediaResourceService().createImport(file)
    if (imported === null) throw new Error('Le fichier de test doit être accepté.')
    startActiveActor(actor)
    actor.send({ type: 'document.apply', command: {
      type: 'media.add',
      media: { id: 'media-canonical', name: 'canonical.png', mimeType: 'image/png', size: file.size, caption: '' },
    } })
    actor.send({ type: 'document.apply', command: {
      type: 'bdc.create', bdcId: 'bdc-question-merge', bdcType: BDC_TYPE.QUESTION,
      presetId: DEFAULT_PRESET_ID.QUESTION,
      placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-a' },
    } })
    actor.send({ type: 'question.media.file.import', bdcId: 'bdc-question-merge', ...imported })
    await flush()
    store.pending[0]?.resolve()
    await flush()
    actor.send({ type: 'document.apply', command: {
      type: 'media.merge', canonicalMediaId: 'media-canonical', duplicateMediaIds: [imported.media.id],
    }, recordHistory: false })

    expect(actor.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === 'bdc-question-merge')?.question?.mediaId).toBe('media-canonical')
    actor.send({ type: 'history.undo' })
    actor.send({ type: 'history.redo' })
    expect(actor.getSnapshot().context.units.view().medias.map((media) => media.id)).toEqual(['media-canonical'])
    expect(actor.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === 'bdc-question-merge')?.question?.mediaId).toBe('media-canonical')
    assertDocumentInvariants(actor.getSnapshot().context.units.view())
    actor.stop()
  })

  it('finishes an upload duplicate merge while author commands are suspended', async () => {
    let document = learningDocumentService.createInitialDocument()
    document = applyDocumentCommand(document, {
      type: 'media.add', media: { id: 'media-canonical', name: 'one.png', mimeType: 'image/png', size: 3, caption: '' },
    })
    document = applyDocumentCommand(document, {
      type: 'media.add', media: { id: 'media-duplicate', name: 'two.png', mimeType: 'image/png', size: 3, caption: '' },
    })
    const project = { id: document.id, name: document.data.name, revision: 0 }
    const actor = createActor(controllerMachine, { input: { projectSession: {
      rememberedProjectId: () => null,
      perform: async () => ({ projects: [project], activeProject: project, document, status: 'opening' as const, editAccess: 'waiting' as const }),
      startLock: () => {},
      dispose: async () => {},
    } } })
    actor.start()
    actor.send({ type: 'project.operation', operation: { kind: 'bootstrap', rememberedProjectId: null } })
    await flush()
    actor.send({ type: 'editor.access.activate' })
    actor.send({ type: 'editor.access.suspend' })
    actor.send({ type: 'document.apply', command: { type: 'document.rename', name: 'Refusé' } })
    actor.send({ type: 'document.sync.merge', projectId: document.id, canonicalMediaId: 'media-canonical', duplicateMediaId: 'media-duplicate' })

    expect(actor.getSnapshot().context.units.view().data.name).toBe(document.data.name)
    expect(actor.getSnapshot().context.units.view().medias.map((media) => media.id)).toEqual(['media-canonical'])
    expect(actor.getSnapshot().context.history.past).toHaveLength(0)
    actor.stop()
  })

  it('undoes text, page creation, and text in author order across the asynchronous Section queue', async () => {
    const actor = createActor(controllerMachine, { input: {} })
    startActiveActor(actor)

    actor.send({
      type: 'section.change', sectionBdcId: 'bdc-section-1',
      change: { kind: 'content', title: '', markup: '<p>Premier</p>', content: {
        type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Premier' }] }],
      } },
    })
    actor.send({ type: 'page.create', placement: { kind: PAGE_LOCATION.SCENARIO } })
    actor.send({
      type: 'section.change', sectionBdcId: 'bdc-section-1',
      change: { kind: 'content', title: '', markup: '<p>Second</p>', content: {
        type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Second' }] }],
      } },
    })
    actor.send({ type: 'history.undo' })
    await flush()

    expect(actor.getSnapshot().context.units.view().pages).toHaveLength(2)
    expect(actor.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === 'bdc-section-1')?.section?.markup).toBe('<p>Premier</p>')
    actor.send({ type: 'history.undo' })
    expect(actor.getSnapshot().context.units.view().pages).toHaveLength(1)
    expect(actor.getSnapshot().context.selection.selectedPageId).toBe('page-a')
    actor.send({ type: 'history.undo' })
    expect(actor.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === 'bdc-section-1')?.section?.markup).not.toContain('Premier')

    actor.send({ type: 'history.redo' })
    actor.send({ type: 'history.redo' })
    actor.send({ type: 'history.redo' })
    expect(actor.getSnapshot().context.units.view().bdcs.find((bdc) => bdc.id === 'bdc-section-1')?.section?.markup).toBe('<p>Second</p>')
    assertDocumentInvariants(actor.getSnapshot().context.units.view())
    actor.stop()
  })

  it('keeps document commands suspended until a project lock activates them', () => {
    const actor = createActor(controllerMachine, { input: {} })

    actor.start()

    expect(actor.getSnapshot().value).toBe('suspended')
    expect(actor.getSnapshot().context.units.view().id).toBe('elce-document')
    expect(actor.getSnapshot().context.units.view().pages).toHaveLength(1)
    expect(actor.getSnapshot().context.composition.catalogTab).toBe(CATALOG_TAB.AVAILABLE_BDCS)

    actor.send({ type: 'page.create', placement: { kind: PAGE_LOCATION.SCENARIO } })
    expect(actor.getSnapshot().context.units.view().pages).toHaveLength(1)

    actor.send({ type: 'editor.access.activate' })
    expect(actor.getSnapshot().value).toBe('ready')
    expect(actor.getSnapshot().context.editAccess).toBe('active')
    actor.send({ type: 'page.create', placement: { kind: PAGE_LOCATION.SCENARIO } })

    expect(actor.getSnapshot().context.units.view().pages).toHaveLength(2)
    expect(actor.getSnapshot().context.units.view().pages[1]).toMatchObject({ name: 'Page B', chapterId: null })
    expect(actor.getSnapshot().context.units.view().scenarioPageIds).toEqual([
      'page-a',
      actor.getSnapshot().context.units.view().pages[1]?.id,
    ])
    expect(actor.getSnapshot().context.selection.selectedPageId).toBe(actor.getSnapshot().context.units.view().pages[1]?.id)

    actor.send({ type: 'page.create', placement: { kind: PAGE_LOCATION.CHAPTER, chapterId: 'chapter-1' }, name: 'Page nommée' })

    expect(actor.getSnapshot().context.units.view().pages[2]).toMatchObject({ name: 'Page nommée', chapterId: 'chapter-1' })
    expect(actor.getSnapshot().context.units.view().chapters[0]?.pageIds).toEqual(['page-a', actor.getSnapshot().context.units.view().pages[2]?.id])
    expect(actor.getSnapshot().context.units.view().scenarioPageIds).toEqual([
      'page-a',
      actor.getSnapshot().context.units.view().pages[2]?.id,
      actor.getSnapshot().context.units.view().pages[1]?.id,
    ])
    assertDocumentInvariants(actor.getSnapshot().context.units.view())

    actor.stop()
  })

  it('owns chapter selection and clears it when a page is selected', () => {
    const actor = createActor(controllerMachine, { input: {} })
    startActiveActor(actor)
    actor.send({ type: 'chapter.select', chapterId: 'chapter-1' })

    expect(actor.getSnapshot().context.selection.selectedChapterId).toBe('chapter-1')

    actor.send({ type: 'page.select', pageId: 'page-a' })
    expect(actor.getSnapshot().context.selection.selectedChapterId).toBeNull()
    expect(actor.getSnapshot().context.selection.selectedPageId).toBe('page-a')

    actor.stop()
  })

  it('owns the catalog tab and permanent catalog-bdc deletion through XState', () => {
    const actor = createActor(controllerMachine, { input: {} })
    startActiveActor(actor)
    actor.send({ type: 'catalog.tab.select', tabId: CATALOG_TAB.MEDIA })
    actor.send({
      type: 'document.apply',
      command: {
        type: 'media.add',
        media: { id: 'media-image-1',  name: 'image.png', mimeType: 'image/png', size: 10, caption: '' },
      },
    })
    actor.send({
      type: 'document.apply',
      command: {
        type: 'bdc.create',
        bdcId: 'bdc-catalog-image-1',
        bdcType: BDC_TYPE.CARD,
        presetId: 'photo-basic',
        placement: { kind: BDC_LOCATION.CATALOG },
      },
    })
    actor.send({ type: 'document.apply', command: { type: 'bdc.card.media.set', bdcId: 'bdc-catalog-image-1', mediaId: 'media-image-1' } })
    actor.send({ type: 'document.apply', command: { type: 'bdc.delete', bdcId: 'bdc-catalog-image-1' } })

    expect(actor.getSnapshot().context.composition.catalogTab).toBe(CATALOG_TAB.MEDIA)
    expect(actor.getSnapshot().context.units.view().data.catalogBdcIds).toEqual([])
    expect(actor.getSnapshot().context.units.view().bdcs.map((bdc) => bdc.id)).toEqual(['bdc-section-1'])
    expect(actor.getSnapshot().context.units.view().medias.map((media) => media.id)).toEqual(['media-image-1'])
    assertDocumentInvariants(actor.getSnapshot().context.units.view())
    actor.stop()
  })

  it('serializes anchor drops in the XState command path', async () => {
    const store = new PendingMediaStore()
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    const service = new ElceAnchorDropService()
    const firstFile = new File(['one'], 'one.png', { type: 'image/png' })
    const secondFile = new File(['two'], 'two.png', { type: 'image/png' })
    const firstTarget = service.createFileDropTarget(firstFile, 'page-a')
    const secondTarget = service.createFileDropTarget(secondFile, 'page-a')
    if (firstTarget === null || secondTarget === null) throw new Error('Les cibles de test doivent être acceptées.')
    startActiveActor(actor)

    actor.send({ type: 'section.change', sectionBdcId: 'bdc-section-1', change: fileDrop(firstFile, firstTarget, 'one') })
    actor.send({ type: 'section.change', sectionBdcId: 'bdc-section-1', change: fileDrop(secondFile, secondTarget, 'two', { target: firstTarget, text: 'one' }) })
    await flush()

    expect(store.pending.map(({ media }) => media.id)).toEqual([firstTarget.media.id])
    expect(actor.getSnapshot().context.units.view().bdcs).toHaveLength(1)

    store.pending[0]?.resolve()
    await flush()
    expect(store.pending.map(({ media }) => media.id)).toEqual([firstTarget.media.id, secondTarget.media.id])
    expect(actor.getSnapshot().context.units.view().bdcs).toHaveLength(2)

    store.pending[1]?.resolve()
    await flush()
    expect(actor.getSnapshot().context.units.view().bdcs).toHaveLength(3)
    expect(actor.getSnapshot().context.units.view().pages[0]?.bdcIds).toEqual([
      'bdc-section-1',
    ])
    expect(actor.getSnapshot().context.units.view().bdcs[0]?.section?.markup).toContain('data-elce-anchor="true"')
    expect(actor.getSnapshot().context.units.view().medias.map((media) => media.name)).toEqual(['one.png', 'two.png'])
    assertDocumentInvariants(actor.getSnapshot().context.units.view())
    actor.stop()
  })

  it('finishes an accepted file import before suspending and rejects later document commands', async () => {
    const store = new PendingMediaStore()
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    const service = new ElceAnchorDropService()
    const file = new File(['image bytes'], 'image.png', { type: 'image/png' })
    const target = service.createFileDropTarget(file, 'page-a')
    if (target === null) throw new Error('La cible de test doit être acceptée.')
    startActiveActor(actor)

    actor.send({ type: 'section.change', sectionBdcId: 'bdc-section-1', change: fileDrop(file, target, '') })
    await flush()
    expect(actor.getSnapshot().value).toBe('processingDocumentChange')

    actor.send({ type: 'editor.access.suspend' })
    actor.send({ type: 'page.create', placement: { kind: PAGE_LOCATION.SCENARIO } })
    expect(actor.getSnapshot().context.editAccess).toBe('waiting')
    expect(actor.getSnapshot().context.units.view().pages).toHaveLength(1)

    store.pending[0]?.resolve()
    await flush()

    expect(actor.getSnapshot().value).toBe('suspended')
    expect(actor.getSnapshot().context.units.view().pages).toHaveLength(1)
    expect(actor.getSnapshot().context.units.view().bdcs).toHaveLength(2)
    expect(actor.getSnapshot().context.units.view().medias.map((media) => media.id)).toEqual([target.media.id])
    actor.stop()
  })

  it('deduplicates identical file drops while creating a fresh unique bdc for each placement', async () => {
    const store = new PendingMediaStore()
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    const service = new ElceAnchorDropService()
    const firstFile = new File(['same image bytes'], 'first-name.png', { type: 'image/png' })
    const secondFile = new File(['same image bytes'], 'renamed-copy.png', { type: 'image/png' })
    const firstTarget = service.createFileDropTarget(firstFile, 'page-a')
    const secondTarget = service.createFileDropTarget(secondFile, 'page-a')
    if (firstTarget === null || secondTarget === null) throw new Error('Les fichiers de test doivent être acceptés.')
    startActiveActor(actor)

    actor.send({ type: 'section.change', sectionBdcId: 'bdc-section-1', change: fileDrop(firstFile, firstTarget, 'premier') })
    await flush()
    store.pending[0]?.resolve()
    await flush()

    actor.send({
      type: 'section.change',
      sectionBdcId: 'bdc-section-1',
      change: fileDrop(secondFile, secondTarget, 'second', { target: firstTarget, text: 'premier' }),
    })
    await flush()

    const document = actor.getSnapshot().context.units.view()
    const imageBdcs = document.bdcs.filter((bdc) => bdc.type === BDC_TYPE.CARD)
    expect(store.pending).toHaveLength(1)
    expect(store.media.size).toBe(1)
    expect(document.medias).toHaveLength(1)
    expect(document.medias[0]?.name).toBe('first-name.png')
    expect(imageBdcs).toHaveLength(2)
    expect(imageBdcs[0]?.id).not.toBe(imageBdcs[1]?.id)
    expect(imageBdcs.map((bdc) => bdc.card?.mediaId)).toEqual([document.medias[0]?.id, document.medias[0]?.id])
    expect(actor.getSnapshot().context.mediaSources[document.medias[0]!.id]).toMatch(/^blob:/)
    assertDocumentInvariants(document)
    actor.stop()
  })

  it('deletes an anchored bdc when the editor removes it through an ordinary text update', async () => {
    const actor = createActor(controllerMachine, { input: {} })
    startActiveActor(actor)
    actor.send({
      type: 'document.apply',
      command: {
        type: 'bdc.anchor.create',
        sectionBdcId: 'bdc-section-1',
        pageId: 'page-a',
        bdcId: 'bdc-image-1',
        presetId: 'photo-basic',
        media: { id: 'media-image-1',  name: 'image.png', mimeType: 'image/png', size: 10, caption: '' },
        partId: 'page-a:bdc-image-1:anchor',
        markup: '<p>Avant <span data-bdc-id="bdc-image-1"></span> après</p>',
        content: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [
            { type: 'text', text: 'Avant ' },
            { type: 'elceAnchor', attrs: { bdcId: 'bdc-image-1', partId: 'page-a:bdc-image-1:anchor' } },
            { type: 'text', text: ' après' },
          ] }],
        },
      },
    })

    actor.send({
      type: 'section.change',
      sectionBdcId: 'bdc-section-1',
      change: {
        kind: 'content',
        title: '',
        markup: '<p>Avant après</p>',
        content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Avant après' }] }] },
      },
    })
    await flush()

    expect(actor.getSnapshot().context.units.view().pages[0]?.bdcIds).toEqual(['bdc-section-1'])
    expect(actor.getSnapshot().context.units.view().data.catalogBdcIds).toEqual([])
    expect(actor.getSnapshot().context.units.view().bdcs.map((bdc) => bdc.id)).toEqual(['bdc-section-1'])
    expect(actor.getSnapshot().context.units.view().medias.map((media) => media.id)).toEqual(['media-image-1'])
    assertDocumentInvariants(actor.getSnapshot().context.units.view())
    actor.stop()
  })

  it('creates unique bdcs for reused media through XState without copying the media', async () => {
    const store = new PendingMediaStore()
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    const service = new ElceAnchorDropService()
    startActiveActor(actor)
    actor.send({
      type: 'document.apply',
      command: {
        type: 'media.add',
        media: { id: 'media-image-1',  name: 'image.png', mimeType: 'image/png', size: 10, caption: '' },
      },
    })
    actor.send({
      type: 'document.apply',
      command: {
        type: 'bdc.create',
        bdcId: 'bdc-catalog-image-1',
        bdcType: BDC_TYPE.CARD,
        presetId: 'photo-basic',
        placement: { kind: BDC_LOCATION.CATALOG },
      },
    })
    actor.send({ type: 'document.apply', command: { type: 'bdc.card.media.set', bdcId: 'bdc-catalog-image-1', mediaId: 'media-image-1' } })

    const mediaTarget = service.createCatalogDropTarget(
      actor.getSnapshot().context.units.view().data,
      { kind: CATALOG_REFERENCE.MEDIA, mediaId: 'media-image-1' },
      'page-a',
      'bdc-section-1',
    )
    if (mediaTarget === null) throw new Error('Le média existant doit être réutilisable.')
    actor.send({ type: 'section.change', sectionBdcId: 'bdc-section-1', change: catalogDrop(mediaTarget, 'Image réutilisée') })
    await flush()

    const secondMediaTarget = service.createCatalogDropTarget(
      actor.getSnapshot().context.units.view().data,
      { kind: CATALOG_REFERENCE.MEDIA, mediaId: 'media-image-1' },
      'page-a',
      'bdc-section-1',
    )
    if (secondMediaTarget === null) throw new Error('Le même média doit pouvoir créer une deuxième instance de bdc.')
    actor.send({
      type: 'section.change',
      sectionBdcId: 'bdc-section-1',
      change: catalogDrop(secondMediaTarget, 'Deuxième usage', { target: mediaTarget, text: 'Image réutilisée' }),
    })
    await flush()

    const document = actor.getSnapshot().context.units.view()
    expect(secondMediaTarget.bdcId).not.toBe(mediaTarget.bdcId)
    expect(document.pages[0]?.bdcIds).toEqual(['bdc-section-1'])
    expect(document.bdcs.filter((bdc) => bdc.type === BDC_TYPE.CARD && bdc.pageId === null && bdc.parentBdcId === 'bdc-section-1').map((bdc) => bdc.card?.mediaId))
      .toEqual(['media-image-1', 'media-image-1'])
    expect(document.data.catalogBdcIds).toEqual(['bdc-catalog-image-1'])
    expect(actor.getSnapshot().context.units.view().medias.map((media) => media.id)).toEqual(['media-image-1'])
    expect(store.pending).toHaveLength(0)
    assertDocumentInvariants(document)
    actor.stop()
  })

  it('imports a Question illustration through the serialized XState command path', async () => {
    const store = new PendingMediaStore()
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    const mediaImport = new ElceMediaResourceService().createImport(new File(['picture'], 'picture.png', { type: 'image/png' }))
    if (mediaImport === null) throw new Error('Le service média doit accepter le fichier image de test.')
    startActiveActor(actor)
    actor.send({
      type: 'document.apply',
      command: {
        type: 'bdc.create',
        bdcId: 'bdc-question-1',
        bdcType: BDC_TYPE.QUESTION,
        presetId: DEFAULT_PRESET_ID.QUESTION,
        placement: { kind: BDC_LOCATION.PAGE, pageId: 'page-a' },
      },
    })

    actor.send({
      type: 'question.media.file.import',
      bdcId: 'bdc-question-1',
      file: mediaImport.file,
      media: mediaImport.media,
    })
    await flush()

    expect(store.pending.map(({ media }) => media.id)).toEqual([mediaImport.media.id])
    expect(actor.getSnapshot().context.units.view().medias).toEqual([])
    store.pending[0]?.resolve()
    await flush()

    const document = actor.getSnapshot().context.units.view()
    expect(document.medias).toEqual([mediaImport.media])
    expect(document.bdcs.find((bdc) => bdc.id === 'bdc-question-1')?.question?.mediaId).toBe(mediaImport.media.id)
    expect(document.data.catalogBdcIds).toEqual([])
    expect(actor.getSnapshot().context.mediaSources[mediaImport.media.id]).toMatch(/^blob:/)

    actor.send({ type: 'page.create', placement: { kind: PAGE_LOCATION.SCENARIO } })
    const secondPage = actor.getSnapshot().context.units.view().pages[1]
    if (secondPage === undefined) throw new Error('La page de test doit être créée.')
    actor.send({
      type: 'document.apply',
      command: {
        type: 'bdc.create',
        bdcId: 'bdc-question-2',
        bdcType: BDC_TYPE.QUESTION,
        presetId: DEFAULT_PRESET_ID.QUESTION,
        placement: { kind: BDC_LOCATION.PAGE, pageId: secondPage.id },
      },
    })
    const duplicateImport = new ElceMediaResourceService().createImport(new File(['picture'], 'another-name.png', { type: 'image/png' }))
    if (duplicateImport === null) throw new Error('Le fichier image identique doit être accepté.')
    actor.send({
      type: 'question.media.file.import',
      bdcId: 'bdc-question-2',
      file: duplicateImport.file,
      media: duplicateImport.media,
    })
    await flush()

    const afterDuplicateImport = actor.getSnapshot().context.units.view()
    expect(store.pending).toHaveLength(1)
    expect(store.media.size).toBe(1)
    expect(afterDuplicateImport.medias).toEqual([mediaImport.media])
    expect(afterDuplicateImport.bdcs.filter((bdc) => bdc.type === BDC_TYPE.QUESTION).map((bdc) => bdc.question?.mediaId))
      .toEqual([mediaImport.media.id, mediaImport.media.id])
    assertDocumentInvariants(document)
    assertDocumentInvariants(afterDuplicateImport)
    actor.stop()
  })

  it('imports a Sommaire background through the shared persisted-media pipeline', async () => {
    const store = new PendingMediaStore()
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    const service = new ElceMediaResourceService()
    const mediaImport = service.createImport(new File(['background image'], 'background.png', { type: 'image/png' }))
    if (mediaImport === null) throw new Error('Le service média doit accepter le fichier image de test.')
    startActiveActor(actor)

    actor.send({
      type: 'summary.media.file.import',
      file: mediaImport.file,
      media: mediaImport.media,
    })
    await flush()
    expect(store.pending.map(({ media }) => media.id)).toEqual([mediaImport.media.id])
    expect(actor.getSnapshot().context.units.view().medias).toHaveLength(0)
    store.pending[0]?.resolve()
    await flush()

    const document = actor.getSnapshot().context.units.view()
    expect(document.medias).toEqual([mediaImport.media])
    expect(document.data.summary.backgroundMediaId).toBe(mediaImport.media.id)
    expect(actor.getSnapshot().context.mediaSources[mediaImport.media.id]).toMatch(/^blob:/)
    assertDocumentInvariants(document)

    const duplicateImport = service.createImport(new File(['background image'], 'autre-nom.png', { type: 'image/png' }))
    if (duplicateImport === null) throw new Error('Le fichier image identique doit être accepté.')
    actor.send({
      type: 'summary.media.file.import',
      file: duplicateImport.file,
      media: duplicateImport.media,
    })
    await flush()
    expect(store.pending).toHaveLength(1)
    expect(actor.getSnapshot().context.units.view().medias).toEqual([mediaImport.media])
    expect(actor.getSnapshot().context.units.view().data.summary.backgroundMediaId).toBe(mediaImport.media.id)
    actor.stop()
  })

  it('attaches an available catalog bdc through the XState anchor command path', async () => {
    const actor = createActor(controllerMachine, { input: {} })
    const service = new ElceAnchorDropService()
    startActiveActor(actor)
    actor.send({
      type: 'document.apply',
      command: {
        type: 'media.add',
        media: { id: 'media-image-1',  name: 'photo.png', mimeType: 'image/png', size: 10, caption: '' },
      },
    })
    actor.send({
      type: 'document.apply',
      command: {
        type: 'bdc.create',
        bdcId: 'bdc-image-1',
        bdcType: BDC_TYPE.CARD,
        presetId: 'photo-basic',
        placement: { kind: BDC_LOCATION.CATALOG },
      },
    })
    actor.send({ type: 'document.apply', command: { type: 'bdc.card.media.set', bdcId: 'bdc-image-1', mediaId: 'media-image-1' } })

    const target = service.createCatalogDropTarget(
      actor.getSnapshot().context.units.view().data,
      { kind: CATALOG_REFERENCE.BDC, bdcId: 'bdc-image-1' },
      'page-a',
      'bdc-section-1',
    )
    if (target === null) throw new Error('Le BDC disponible doit pouvoir être déposé dans la Section.')
    actor.send({ type: 'section.change', sectionBdcId: 'bdc-section-1', change: catalogDrop(target, 'Image existante') })
    await flush()

    const document = actor.getSnapshot().context.units.view()
    expect(document.pages[0]?.bdcIds).toEqual(['bdc-section-1'])
    expect(document.data.catalogBdcIds).toEqual([])
    expect(document.bdcs.find((bdc) => bdc.id === 'bdc-image-1')).toMatchObject({
      pageId: null,
      parentBdcId: 'bdc-section-1',
      card: { mediaId: 'media-image-1' },
    })
    expect(document.medias.map((media) => media.id)).toEqual(['media-image-1'])
    expect(service.createCatalogDropTarget(
      document.data,
      { kind: CATALOG_REFERENCE.BDC, bdcId: 'bdc-image-1' },
      'page-a',
      'bdc-section-1',
    )).toBeNull()
    assertDocumentInvariants(document)
    actor.stop()
  })

  it('returns an anchored bdc to the available catalog through XState', async () => {
    const actor = createActor(controllerMachine, { input: {} })
    startActiveActor(actor)
    actor.send({
      type: 'document.apply',
      command: {
        type: 'bdc.anchor.create',
        sectionBdcId: 'bdc-section-1',
        pageId: 'page-a',
        bdcId: 'bdc-image-1',
        presetId: 'photo-basic',
        media: { id: 'media-image-1',  name: 'photo.png', mimeType: 'image/png', size: 10, caption: '' },
        partId: 'page-a:bdc-image-1:anchor',
        markup: '<p>Avant <span data-bdc-id="bdc-image-1"></span> après</p>',
        content: {
          type: 'doc',
          content: [{ type: 'paragraph', content: [
            { type: 'text', text: 'Avant ' },
            { type: 'elceAnchor', attrs: { bdcId: 'bdc-image-1', partId: 'page-a:bdc-image-1:anchor' } },
            { type: 'text', text: ' après' },
          ] }],
        },
      },
    })
    actor.send({
      type: 'section.change',
      sectionBdcId: 'bdc-section-1',
      change: {
        kind: 'anchor-return',
        anchorBdcId: 'bdc-image-1',
        title: '',
        markup: '<p>Avant après</p>',
        content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Avant après' }] }] },
      },
    })
    await flush()

    const document = actor.getSnapshot().context.units.view()
    expect(document.pages[0]?.bdcIds).toEqual(['bdc-section-1'])
    expect(document.data.catalogBdcIds).toEqual(['bdc-image-1'])
    expect(document.bdcs.find((bdc) => bdc.id === 'bdc-image-1')).toMatchObject({
      pageId: null,
      parentBdcId: null,
      card: { mediaId: 'media-image-1' },
    })
    expect(document.medias.map((media) => media.id)).toEqual(['media-image-1'])
    assertDocumentInvariants(document)
    actor.stop()
  })
})

function fileDrop(
  file: File,
  target: NonNullable<ReturnType<ElceAnchorDropService['createFileDropTarget']>>,
  text: string,
  previous?: Readonly<{ target: NonNullable<ReturnType<ElceAnchorDropService['createFileDropTarget']>>; text: string }>,
): ElceSectionChange {
  const previousNodes = previous === undefined
    ? []
    : [
        { type: 'text', text: previous.text },
        { type: 'elceAnchor', attrs: { bdcId: previous.target.bdcId, partId: previous.target.partId } },
      ]
  const previousMarkup = previous === undefined
    ? ''
    : `${previous.text}<span data-elce-anchor="true" data-bdc-id="${previous.target.bdcId}"></span>`
  return {
    kind: 'file-drop',
    file,
    target,
    title: '',
    content: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [
        ...previousNodes,
        { type: 'text', text },
        { type: 'elceAnchor', attrs: { bdcId: target.bdcId, partId: target.partId } },
      ] }],
    },
    markup: `<p>${previousMarkup}${text}<span data-elce-anchor="true" data-bdc-id="${target.bdcId}"></span></p>`,
  }
}

/** Starts a controller actor with the edit access granted by the test fixture. */
function startActiveActor(actor: Actor<typeof controllerMachine>): void {
  actor.start()
  actor.send({ type: 'editor.access.activate' })
}

function catalogDrop(
  target: NonNullable<ReturnType<ElceAnchorDropService['createCatalogDropTarget']>>,
  text: string,
  previous?: Readonly<{
    target: NonNullable<ReturnType<ElceAnchorDropService['createCatalogDropTarget']>>
    text: string
  }>,
): ElceSectionChange {
  const previousContent = previous === undefined
    ? []
    : [
        { type: 'text', text: `${previous.text} ` },
        { type: 'elceAnchor', attrs: { bdcId: previous.target.bdcId, partId: previous.target.partId } },
        { type: 'text', text: ' ' },
      ]
  const previousMarkup = previous === undefined
    ? ''
    : `${previous.text} <span id="${previous.target.partId}" data-bdc-id="${previous.target.bdcId}"></span> `
  return {
    kind: 'catalog-drop',
    target,
    title: '',
    content: {
      type: 'doc',
      content: [{ type: 'paragraph', content: [
        ...previousContent,
        { type: 'text', text: `${text} ` },
        { type: 'elceAnchor', attrs: { bdcId: target.bdcId, partId: target.partId } },
      ] }],
    },
    markup: `<p id="section-text-1">${previousMarkup}${text} <span id="${target.partId}" data-bdc-id="${target.bdcId}"></span></p>`,
  }
}

async function flush(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) {
    await new Promise<void>((resolve) => setTimeout(resolve, 0))
  }
}
