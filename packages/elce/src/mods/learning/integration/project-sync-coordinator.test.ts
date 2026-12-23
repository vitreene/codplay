import { unitStoreOf } from './fixtures/learning-unit-test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { applyDocumentCommand } from '../../../domain/commands/document-commands'
import { learningDocumentService } from '../document/learning-document-service'
import type { LearningDocument } from '../document/learning-document'
import type { LearningDocumentStore as ElceDocumentStore } from '../persistence/learning-document-store'
import type { DocumentSyncState, MediaBlob } from '../../../core/persistence/indexed-db/document-store-types'
import { LearningProjectApiClient } from '../persistence/learning-project-api-client'
import { ProjectHttpTransport } from '../../../core/persistence/project-api/project-http-transport'
import { createActor } from 'xstate'
import { markedPending } from '../../../core/persistence/local-cache/sync-marking'
import type { ChangeBatch } from '../../../core/units/unit-types'
import { learningControllerMachine as controllerMachine } from '../authoring/learning-controller-machine'
import { attachLearningDocumentPersistence as attachDocumentPersistence } from '../persistence/learning-document-persistence'
import { LearningProjectSyncCoordinator as ProjectSyncCoordinator } from '../persistence/learning-project-sync-coordinator'
import { applyBatchesToDocument } from './fixtures/learning-unit-test-utils'

class MemoryDocumentStore implements ElceDocumentStore {
  public readonly media = new Map<string, Blob>()
  public document: LearningDocument | null = null
  public syncState: DocumentSyncState | null = null

  public async loadDocument(): Promise<LearningDocument | null> {
    return this.document
  }

  public async saveDocument(document: LearningDocument): Promise<void> {
    await this.mark(document, null)
  }

  public async appendBatches(documentId: string, currentMediaIds: readonly string[], batches: readonly ChangeBatch[], removedMediaIds: readonly string[] = []): Promise<void> {
    const current = this.document
    if (current === null || current.id !== documentId) throw new Error('Document de test absent du cache.')
    const document = applyBatchesToDocument(current, batches)
    await this.mark(document, batches.flatMap((batch) => batch.changes.map((change) => change.key)), currentMediaIds)
    for (const mediaId of removedMediaIds) this.media.delete(mediaId)
  }

  /** Leaves the checkpoint a local write leaves in the real store. */
  private async mark(document: LearningDocument, changedKeys: readonly string[] | null, currentMediaIds: readonly string[] = document.medias.map((media) => media.id)): Promise<void> {
    this.document = document
    const stored = this.syncState?.documentId === document.id ? this.syncState : undefined
    this.syncState = markedPending(stored, document.id, new Set(currentMediaIds), changedKeys)
  }

  public async compact(): Promise<void> { }

  public async saveDocumentAndDeleteMedia(document: LearningDocument, mediaIds: readonly string[]): Promise<void> {
    await this.saveDocument(document)
    for (const mediaId of mediaIds) this.media.delete(mediaId)
  }

  public async deleteDocument(documentId: string): Promise<void> {
    if (this.document?.id === documentId) this.document = null
    this.syncState = null
  }

  public async deleteMedia(mediaIds: readonly string[]): Promise<void> {
    for (const mediaId of mediaIds) this.media.delete(mediaId)
  }

  public async loadSyncState(documentId: string): Promise<DocumentSyncState> {
    return this.syncState?.documentId === documentId
      ? this.syncState
      : { documentId, remoteRevision: null, uploadedMediaIds: [], status: 'pending' }
  }

  public async saveSyncState(syncState: DocumentSyncState): Promise<void> {
    this.syncState = syncState
  }

  public async saveMedia(media: MediaBlob): Promise<void> {
    this.media.set(media.id, media.blob)
  }

  public async loadMedia(mediaId: string): Promise<Blob | null> {
    return this.media.get(mediaId) ?? null
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Elcé project synchronization', () => {
  it('sends the latest locally saved revision immediately when a window blurs', async () => {
    const document = applyDocumentCommand(learningDocumentService.createInitialDocument(), { type: 'document.rename', name: 'Sauvegarde au blur' })
    const store = new MemoryDocumentStore()
    await store.saveDocument(document)
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json(
      { project: { id: document.id, name: document.data.name, revision: 0 } },
      { status: 201, headers: { ETag: '"0"' } },
    ))
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    actor.send({ type: 'document.replace', document })
    const coordinator = new ProjectSyncCoordinator(actor, store, await grantedApi(request, document.id))

    coordinator.schedule(unitStoreOf(document))
    await coordinator.flushNow()

    expect(request).toHaveBeenCalledOnce()
    expect(store.syncState).toMatchObject({ remoteRevision: 0, status: 'synced' })

    coordinator.destroy()
    actor.stop()
  })

  it('does not queue a duplicate retry when blur arrives during a failed network write', async () => {
    const document = applyDocumentCommand(learningDocumentService.createInitialDocument(), { type: 'document.rename', name: 'Sauvegarde hors ligne' })
    const store = new MemoryDocumentStore()
    await store.saveDocument(document)
    let rejectRequest: (error: unknown) => void = () => {}
    const pendingRequest = new Promise<Response>((_resolve, reject) => { rejectRequest = reject })
    const request = vi.fn<typeof fetch>().mockReturnValue(pendingRequest)
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    actor.send({ type: 'document.replace', document })
    const coordinator = new ProjectSyncCoordinator(actor, store, await grantedApi(request, document.id))
    const reportError = vi.spyOn(console, 'error').mockImplementation(() => {})

    coordinator.schedule(unitStoreOf(document))
    const blurFlush = coordinator.flushNow()
    await vi.waitFor(() => expect(request).toHaveBeenCalledOnce())
    const overlappingBlurFlush = coordinator.flushNow()
    rejectRequest(new TypeError('Network unavailable'))

    await Promise.all([blurFlush, overlappingBlurFlush])
    expect(request).toHaveBeenCalledOnce()
    expect(store.syncState).toMatchObject({ status: 'pending' })
    reportError.mockRestore()
    coordinator.destroy()
    actor.stop()
  })

  it('creates the server document before uploading and then serves the image from its URL', async () => {
    const media = { id: 'media-photo', name: 'photo.webp', mimeType: 'image/webp', size: 3, caption: '' }
    const document = applyDocumentCommand(learningDocumentService.createInitialDocument(), { type: 'media.add', media })
    const store = new MemoryDocumentStore()
    store.document = document
    store.media.set(media.id, new Blob(['img'], { type: media.mimeType }))
    const request = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = new URL(input.toString())
      switch (init?.method) {
        case 'POST':
          return Response.json({ project: { id: document.id, name: document.data.name, revision: 0 } }, {
            status: 201,
            headers: { ETag: '"0"' },
          })
        case 'PUT':
          return Response.json({ media: { id: media.id, url: `/api/projects/${document.id}/media/${media.id}` } }, { status: 201 })
        default:
          throw new Error(`Requête inattendue : ${url.pathname}`)
      }
    })
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    const coordinator = new ProjectSyncCoordinator(actor, store, await grantedApi(request, document.id))

    coordinator.schedule(unitStoreOf(document))
    await waitForSync()

    expect(request.mock.calls.map(([, init]) => init?.method)).toEqual(['POST', 'PUT'])
    expect(store.media.has(media.id)).toBe(false)
    expect(store.syncState).toMatchObject({
      remoteRevision: 0,
      uploadedMediaIds: [media.id],
      status: 'synced',
    })
    expect(actor.getSnapshot().context.mediaSources[media.id]).toBe(
      `http://127.0.0.1:5181/api/projects/${document.id}/media/${media.id}`,
    )

    coordinator.destroy()
    actor.stop()
  })

  it('transfers video bytes while retaining their Blob in the active-document cache', async () => {
    const media = { id: 'media-video', name: 'sample-video.mp4', mimeType: 'video/mp4', size: 3, caption: '' }
    const document = applyDocumentCommand(learningDocumentService.createInitialDocument(), { type: 'media.add', media })
    const videoBlob = new Blob(['vid'], { type: media.mimeType })
    const store = new MemoryDocumentStore()
    store.document = document
    store.media.set(media.id, videoBlob)
    const request = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const url = new URL(input.toString())
      switch (init?.method) {
        case 'POST':
          return Response.json({ project: { id: document.id, name: document.data.name, revision: 0 } }, {
            status: 201,
            headers: { ETag: '"0"' },
          })
        case 'PUT':
          return Response.json({ media: { id: media.id, url: `/api/projects/${document.id}/media/${media.id}` } }, { status: 201 })
        default:
          throw new Error(`Requête inattendue : ${url.pathname}`)
      }
    })
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    actor.send({ type: 'media.source.register', mediaId: media.id, source: 'blob:video-local' })
    const coordinator = new ProjectSyncCoordinator(actor, store, await grantedApi(request, document.id))

    coordinator.schedule(unitStoreOf(document))
    await waitForSync()

    expect(request.mock.calls.map(([, init]) => init?.method)).toEqual(['POST', 'PUT'])
    expect(store.media.get(media.id)).toBe(videoBlob)
    expect(store.syncState).toMatchObject({ uploadedMediaIds: [media.id], status: 'synced' })
    expect(actor.getSnapshot().context.mediaSources[media.id]).toBe('blob:video-local')

    coordinator.destroy()
    actor.stop()
  })

  it('recovers missing copy media from its recorded source project before upload', async () => {
    const media = { id: 'media-copy', name: 'photo.webp', mimeType: 'image/webp', size: 3, caption: '' }
    const document = applyDocumentCommand(learningDocumentService.createInitialDocument(), { type: 'media.add', media })
    const store = new MemoryDocumentStore()
    store.document = document
    await store.saveSyncState({
      documentId: document.id, remoteRevision: 0, uploadedMediaIds: [], status: 'pending',
      independentCopyOf: 'source-project', mediaSourceProjectIds: { [media.id]: 'source-project' },
    })
    const request = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const path = new URL(input.toString()).pathname
      if (path === `/api/projects/source-project/media/${media.id}`) return new Response(new Blob(['img'], { type: media.mimeType }))
      if (init?.method === 'PUT' && path.endsWith('/document')) {
        return Response.json({ project: { id: document.id, name: document.data.name, revision: 1 } }, { headers: { ETag: '"1"' } })
      }
      if (init?.method === 'PUT' && path.endsWith(`/media/${media.id}`)) {
        return Response.json({ media: { id: media.id, url: path } }, { status: 201 })
      }
      throw new Error(`Requête inattendue : ${path}`)
    })
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    actor.send({ type: 'document.replace', document })
    const coordinator = new ProjectSyncCoordinator(actor, store, await grantedApi(request, document.id))
    coordinator.schedule(actor.getSnapshot().context.units)
    await coordinator.waitUntilCurrentDocumentSynced()
    expect(request.mock.calls.map(([input, init]) => `${init?.method ?? 'GET'} ${new URL(input.toString()).pathname}`)).toEqual([
      `PUT /api/projects/${document.id}/document`,
      `GET /api/projects/source-project/media/${media.id}`,
      `PUT /api/projects/${document.id}/media/${media.id}`,
    ])
    expect(store.syncState).toMatchObject({ status: 'synced', uploadedMediaIds: [media.id] })
    coordinator.destroy()
    actor.stop()
  })

  it('keeps a reloaded rescue copy pending when its source media has disappeared', async () => {
    const media = { id: 'missing-source-media', name: 'photo.webp', mimeType: 'image/webp', size: 3, caption: '' }
    const document = applyDocumentCommand(learningDocumentService.createInitialDocument(), { type: 'media.add', media })
    const store = new MemoryDocumentStore()
    store.document = document
    await store.saveSyncState({
      documentId: document.id, remoteRevision: 0, uploadedMediaIds: [], status: 'pending',
      independentCopyOf: 'source-project', mediaSourceProjectIds: { [media.id]: 'source-project' },
    })
    const request = vi.fn<typeof fetch>().mockImplementation(async (input, init) => {
      const path = new URL(input.toString()).pathname
      if (init?.method === 'PUT' && path.endsWith('/document')) {
        return Response.json({ project: { id: document.id, name: document.data.name, revision: 1 } }, { headers: { ETag: '"1"' } })
      }
      if (path === `/api/projects/source-project/media/${media.id}`) {
        return Response.json({ error: 'media_not_found' }, { status: 404 })
      }
      throw new Error(`Requête inattendue : ${path}`)
    })
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    actor.send({ type: 'document.replace', document })
    const coordinator = new ProjectSyncCoordinator(actor, store, await grantedApi(request, document.id))
    const reportError = vi.spyOn(console, 'error').mockImplementation(() => {})

    coordinator.schedule(actor.getSnapshot().context.units)
    await expect(coordinator.waitUntilCurrentDocumentSynced()).rejects.toMatchObject({
      code: 'source_media_unavailable', mediaId: media.id,
    })
    expect(store.syncState).toMatchObject({ remoteRevision: 1, status: 'pending', uploadedMediaIds: [] })
    expect(request.mock.calls.some(([input, init]) => init?.method === 'PUT'
      && new URL(input.toString()).pathname.endsWith(`/media/${media.id}`))).toBe(false)

    reportError.mockRestore()
    coordinator.destroy()
    actor.stop()
  })

  it('completes a duplicate upload merge after author commands are suspended', async () => {
    const canonical = { id: 'media-canonical', name: 'one.webp', mimeType: 'image/webp', size: 3, caption: '' }
    const duplicate = { id: 'media-duplicate', name: 'two.webp', mimeType: 'image/webp', size: 3, caption: '' }
    let document = applyDocumentCommand(learningDocumentService.createInitialDocument(), { type: 'media.add', media: canonical })
    document = applyDocumentCommand(document, { type: 'media.add', media: duplicate })
    const store = new MemoryDocumentStore()
    store.document = document
    store.media.set(duplicate.id, new Blob(['img'], { type: duplicate.mimeType }))
    await store.saveSyncState({ documentId: document.id, remoteRevision: 0, uploadedMediaIds: [canonical.id], status: 'pending' })
    let resolveUpload!: (response: Response) => void
    const upload = new Promise<Response>((resolve) => { resolveUpload = resolve })
    let revision = 0
    const request = vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
      if ((init?.method === 'PUT' || init?.method === 'PATCH') && new URL(_input.toString()).pathname.endsWith('/document')) {
        revision += 1
        return Response.json({ project: { id: document.id, name: document.data.name, revision } }, { headers: { ETag: `"${revision}"` } })
      }
      if (init?.method === 'PUT') return upload
      throw new Error('Requête inattendue dans le test de fusion média.')
    })
    const project = { id: document.id, name: document.data.name, revision: 0 }
    const actor = createActor(controllerMachine, { input: { documentStore: store, projectSession: {
      rememberedProjectId: () => null,
      perform: async () => ({ projects: [project], activeProject: project, document, status: 'opening' as const, editAccess: 'waiting' as const }),
      startLock: () => {},
      dispose: async () => {},
    } } })
    actor.start()
    actor.send({ type: 'project.operation', operation: { kind: 'bootstrap', rememberedProjectId: null } })
    await vi.waitFor(() => expect(actor.getSnapshot().context.activeProject?.id).toBe(document.id))
    const coordinator = new ProjectSyncCoordinator(actor, store, await grantedApi(request, document.id))
    const persistence = await attachDocumentPersistence(actor, store, { onLocalSave: (next) => coordinator.schedule(next) })
    actor.send({ type: 'editor.access.activate' })
    coordinator.schedule(actor.getSnapshot().context.units)
    const completed = coordinator.waitUntilCurrentDocumentSynced(() => persistence.flushLocalChanges())
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2))
    actor.send({ type: 'editor.access.suspend' })
    resolveUpload(Response.json({ error: 'media_already_exists', mediaId: canonical.id }, { status: 409 }))
    await completed

    expect(actor.getSnapshot().context.units.view().medias.map((media) => media.id)).toEqual([canonical.id])
    expect(actor.getSnapshot().context.editAccess).toBe('waiting')
    expect(actor.getSnapshot().context.history.past).toHaveLength(0)
    expect(store.syncState).toMatchObject({ status: 'synced', remoteRevision: 2 })
    persistence.detach()
    coordinator.destroy()
    actor.stop()
  })

  it('sends only the pending units as a patch, and sends again a unit changed while the patch was in flight', async () => {
    const original = learningDocumentService.createInitialDocument()
    const store = new MemoryDocumentStore()
    await store.saveDocument(original)
    await store.saveSyncState({ documentId: original.id, remoteRevision: 3, uploadedMediaIds: [], status: 'synced', pendingUnitKeys: [] })
    let changeDuringSend: (() => void) | null = null
    const request = vi.fn<typeof fetch>().mockImplementation(async () => {
      const change = changeDuringSend
      changeDuringSend = null
      change?.()
      return Response.json({ project: { id: original.id, name: original.data.name, revision: request.mock.calls.length + 3 } }, {
        headers: { ETag: `"${request.mock.calls.length + 3}"` },
      })
    })
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    actor.send({ type: 'document.replace', document: original })
    const coordinator = new ProjectSyncCoordinator(actor, store, await grantedApi(request, original.id))
    const persistence = await attachDocumentPersistence(actor, store, { onLocalSave: (next) => coordinator.schedule(next) })
    actor.send({ type: 'editor.access.activate' })

    actor.send({ type: 'document.apply', command: { type: 'document.rename', name: 'Premier nom' } })
    await persistence.flushLocalChanges()
    expect(store.syncState?.pendingUnitKeys).toEqual(['document'])
    changeDuringSend = () => actor.send({ type: 'document.apply', command: { type: 'document.rename', name: 'Second nom' } })
    await coordinator.flushNow()
    await persistence.flushLocalChanges()
    await coordinator.flushNow()

    expect(request).toHaveBeenCalledTimes(2)
    const sent = request.mock.calls.map(([url, init]) => ({
      method: init?.method,
      path: new URL(url.toString()).pathname,
      ifMatch: (init?.headers as Record<string, string>)['If-Match'],
      body: JSON.parse(String(init?.body)) as unknown,
    }))
    expect(sent.map(({ method, path, ifMatch }) => ({ method, path, ifMatch }))).toEqual([
      { method: 'PATCH', path: `/api/projects/${original.id}/document`, ifMatch: '"3"' },
      { method: 'PATCH', path: `/api/projects/${original.id}/document`, ifMatch: '"4"' },
    ])
    expect(sent[0]!.body).toEqual({ units: [{ key: 'document', value: expect.objectContaining({ name: 'Premier nom' }) }] })
    expect(sent[1]!.body).toEqual({ units: [{ key: 'document', value: expect.objectContaining({ name: 'Second nom' }) }] })
    expect(store.syncState).toMatchObject({ remoteRevision: 5, status: 'synced', pendingUnitKeys: [] })

    persistence.detach()
    coordinator.destroy()
    actor.stop()
  })

  it('sends the whole document when the pending units are not known', async () => {
    const document = applyDocumentCommand(learningDocumentService.createInitialDocument(), { type: 'document.rename', name: 'Checkpoint ancien' })
    const store = new MemoryDocumentStore()
    await store.saveDocument(document)
    await store.saveSyncState({ documentId: document.id, remoteRevision: 1, uploadedMediaIds: [], status: 'pending' })
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json(
      { project: { id: document.id, name: document.data.name, revision: 2 } }, { headers: { ETag: '"2"' } },
    ))
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    actor.send({ type: 'document.replace', document })
    const coordinator = new ProjectSyncCoordinator(actor, store, await grantedApi(request, document.id))

    coordinator.schedule(unitStoreOf(document))
    await coordinator.flushNow()

    expect(request.mock.calls[0]?.[1]?.method).toBe('PUT')
    expect(store.syncState).toMatchObject({ remoteRevision: 2, status: 'synced', pendingUnitKeys: [] })

    coordinator.destroy()
    actor.stop()
  })

  it('publishes the current document after local flush when XState replaced its object', async () => {
    const original = learningDocumentService.createInitialDocument()
    const current = applyDocumentCommand(original, { type: 'document.rename', name: 'Version locale enregistrée' })
    const store = new MemoryDocumentStore()
    await store.saveDocument(current)
    await store.saveSyncState({
      documentId: current.id, remoteRevision: 0, uploadedMediaIds: [], status: 'pending',
    })
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json(
      { project: { id: current.id, name: current.data.name, revision: 1 } },
      { headers: { ETag: '"1"' } },
    ))
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    actor.send({ type: 'document.replace', document: original })
    const coordinator = new ProjectSyncCoordinator(actor, store, await grantedApi(request, current.id))

    coordinator.schedule(unitStoreOf(original))
    actor.send({ type: 'document.replace', document: current })
    await coordinator.waitUntilCurrentDocumentSynced(async () => { await store.saveDocument(current) })

    expect(request).toHaveBeenCalledOnce()
    expect(JSON.parse(String(request.mock.calls[0]?.[1]?.body))).toMatchObject({ name: current.data.name })
    expect(store.syncState).toMatchObject({ remoteRevision: 1, status: 'synced' })

    coordinator.destroy()
    actor.stop()
  })

  it('waits for the server document and media acknowledgements before allowing a project change', async () => {
    const media = { id: 'media-before-switch', name: 'photo.webp', mimeType: 'image/webp', size: 3, caption: '' }
    const document = applyDocumentCommand(learningDocumentService.createInitialDocument(), { type: 'media.add', media })
    const store = new MemoryDocumentStore()
    store.document = document
    store.media.set(media.id, new Blob(['img'], { type: media.mimeType }))
    await store.saveDocument(document)
    let finishUpload!: (response: Response) => void
    const uploadResponse = new Promise<Response>((resolve) => { finishUpload = resolve })
    const request = vi.fn<typeof fetch>().mockImplementation(async (_input, init) => {
      switch (init?.method) {
        case 'POST':
          return Response.json({ project: { id: document.id, name: document.data.name, revision: 0 } }, {
            status: 201,
            headers: { ETag: '"0"' },
          })
        case 'PUT':
          return uploadResponse
        default:
          throw new Error(`Méthode inattendue : ${init?.method}`)
      }
    })
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    actor.send({ type: 'document.replace', document })
    const coordinator = new ProjectSyncCoordinator(actor, store, await grantedApi(request, document.id))

    coordinator.schedule(actor.getSnapshot().context.units)
    let completed = false
    const waitForSync = coordinator.waitUntilCurrentDocumentSynced().then(() => { completed = true })
    await vi.waitFor(() => expect(request).toHaveBeenCalledTimes(2))

    expect(completed).toBe(false)
    finishUpload(Response.json({ media: { id: media.id, url: `/api/projects/${document.id}/media/${media.id}` } }, { status: 201 }))
    await waitForSync

    expect(completed).toBe(true)
    expect(store.syncState).toMatchObject({ status: 'synced', uploadedMediaIds: [media.id] })

    coordinator.destroy()
    actor.stop()
  })

  it('updates only the latest locally saved document against the confirmed ETag', async () => {
    const original = learningDocumentService.createInitialDocument()
    const renamed = applyDocumentCommand(original, { type: 'document.rename', name: 'Document actuel' })
    const store = new MemoryDocumentStore()
    await store.saveSyncState({
      documentId: original.id,
      remoteRevision: 2,
      uploadedMediaIds: [],
      status: 'synced',
    })
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json(
      { project: { id: renamed.id, name: renamed.data.name, revision: 3 } },
      { headers: { ETag: '"3"' } },
    ))
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    const coordinator = new ProjectSyncCoordinator(actor, store, await grantedApi(request, renamed.id))

    await store.saveDocument(renamed)
    coordinator.schedule(unitStoreOf(original))
    coordinator.schedule(unitStoreOf(renamed))
    await waitForSync()

    expect(request).toHaveBeenCalledTimes(1)
    expect(request.mock.calls[0]?.[1]).toMatchObject({ method: 'PUT', headers: { 'If-Match': '"2"' } })
    expect(JSON.parse(String(request.mock.calls[0]?.[1]?.body)).name).toBe('Document actuel')
    expect(store.syncState).toMatchObject({ remoteRevision: 3, status: 'synced' })

    coordinator.destroy()
    actor.stop()
  })

  it('keeps a local conflict when the server revision changed independently', async () => {
    const local = applyDocumentCommand(learningDocumentService.createInitialDocument(), { type: 'document.rename', name: 'Local' })
    const remote = applyDocumentCommand(learningDocumentService.createInitialDocument(), { type: 'document.rename', name: 'Serveur' })
    const store = new MemoryDocumentStore()
    await store.saveSyncState({ documentId: local.id, remoteRevision: 4, uploadedMediaIds: [], status: 'pending' })
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ error: 'revision_mismatch' }, { status: 412 }))
      .mockResolvedValueOnce(Response.json(
        { project: { id: remote.id, name: remote.data.name, revision: 5 }, document: remote.toJSON() },
        { headers: { ETag: '"5"' } },
      ))
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    actor.send({ type: 'document.replace', document: local })
    const coordinator = new ProjectSyncCoordinator(actor, store, await grantedApi(request, local.id))

    await store.saveDocument(local)
    await store.saveSyncState({ documentId: local.id, remoteRevision: 4, uploadedMediaIds: [], status: 'pending' })
    coordinator.schedule(actor.getSnapshot().context.units)
    await expect(coordinator.waitUntilCurrentDocumentSynced()).rejects.toThrow('conflit')

    expect(request.mock.calls.map(([, init]) => init?.method ?? 'GET')).toEqual(['PUT', 'GET'])
    expect(store.syncState).toMatchObject({ remoteRevision: 5, status: 'conflict' })
    expect(actor.getSnapshot().context.syncStatus).toBe('conflict')

    coordinator.destroy()
    actor.stop()
  })

  it('keeps local changes queued while this window has yielded its editor lock', async () => {
    const original = learningDocumentService.createInitialDocument()
    const local = applyDocumentCommand(original, { type: 'document.rename', name: 'Cache locale actuelle' })
    const store = new MemoryDocumentStore()
    const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json(
      { project: { id: local.id, name: local.data.name, revision: 0 } },
      { status: 201, headers: { ETag: '"0"' } },
    ))
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    const coordinator = new ProjectSyncCoordinator(actor, store, await grantedApi(request, local.id))

    await coordinator.suspend()
    coordinator.schedule(unitStoreOf(local))
    await waitForSync()
    expect(request).not.toHaveBeenCalled()

    coordinator.resume(unitStoreOf(local))
    await waitForSync()
    expect(request).toHaveBeenCalledOnce()
    expect(JSON.parse(String(request.mock.calls[0]?.[1]?.body))).toMatchObject({ name: 'Cache locale actuelle' })

    coordinator.destroy()
    actor.stop()
  })

  it('keeps a failed local sync pending and retries when the browser returns online', async () => {
    const document = learningDocumentService.createInitialDocument()
    const store = new MemoryDocumentStore()
    const onlineTarget = new EventTarget()
    vi.stubGlobal('window', onlineTarget)
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const request = vi.fn<typeof fetch>()
      .mockRejectedValueOnce(new TypeError('Network unavailable'))
      .mockResolvedValueOnce(Response.json(
        { project: { id: document.id, name: document.data.name, revision: 0 } },
        { status: 201, headers: { ETag: '"0"' } },
      ))
    const actor = createActor(controllerMachine, { input: { documentStore: store } })
    actor.start()
    actor.send({ type: 'document.replace', document })
    const coordinator = new ProjectSyncCoordinator(actor, store, await grantedApi(request, document.id))

    await store.saveDocument(document)
    coordinator.schedule(actor.getSnapshot().context.units)
    await expect(coordinator.waitUntilCurrentDocumentSynced()).rejects.toThrow('Network unavailable')
    expect(request).toHaveBeenCalledOnce()
    expect(actor.getSnapshot().context.syncStatus).toBe('pending')
    expect(store.syncState).toMatchObject({ documentId: document.id, status: 'pending' })

    onlineTarget.dispatchEvent(new Event('online'))
    await waitForSync()

    expect(request).toHaveBeenCalledTimes(2)
    expect(store.syncState).toMatchObject({ status: 'synced', remoteRevision: 0 })
    coordinator.destroy()
    actor.stop()
  })
})

/** Waits beyond the configured debounce so the queued network job can finish. */
async function waitForSync(): Promise<void> {
  await new Promise<void>((resolve) => setTimeout(resolve, 600))
}

/** Grants a fixture client without changing the request sequence under test. */
async function grantedApi(request: ReturnType<typeof vi.fn<typeof fetch>>, projectId: string): Promise<LearningProjectApiClient> {
  const routed = vi.fn<typeof fetch>((input, init) => {
    if (new URL(input.toString()).pathname.endsWith('/edit-access')) return Promise.resolve(Response.json({ grantId: 'test-grant' }))
    return request(input, init)
  })
  const api = new LearningProjectApiClient(new ProjectHttpTransport('http://127.0.0.1:5181', routed))
  await api.acquireEditAccess(projectId, 'test-page')
  return api
}
