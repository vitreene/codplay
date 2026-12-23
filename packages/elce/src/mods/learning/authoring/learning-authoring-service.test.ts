import { createActor } from 'xstate'
import { describe, expect, it, vi } from 'vitest'
import { BDC_TYPE, DEFAULT_PRESET_ID } from '../learning-definition'
import { CATALOG_REFERENCE } from '../../../core/catalog/catalog-config'
import { BDC_LOCATION } from '../../../core/document/content-location'
import { learningControllerMachine as controllerMachine } from './learning-controller-machine'
import { learningDocumentCommandService } from '../commands/learning-command-composition'
import { LearningAuthoringService } from './learning-authoring-service'

describe('editor view model selector', () => {
  it('selects Scenario rows from their owning units without reading BDC units or assembling the document', () => {
    const authoring = new LearningAuthoringService(learningDocumentCommandService)
    const actor = createActor(controllerMachine, { input: {} })
    actor.start()
    actor.send({ type: 'editor.access.activate' })
    const snapshot = actor.getSnapshot()
    const expectedDocument = snapshot.context.units.view()
    const read = vi.spyOn(snapshot.context.units.units, 'read')
    const assemble = vi.spyOn(snapshot.context.units, 'view')

    const view = authoring.selectScenarioViewModel(snapshot)

    expect(view.documentName).toBe(expectedDocument.data.name)
    expect(view.scenarioPageIds).toEqual(['page-a'])
    expect(view.pageById.get('page-a')?.name).toEqual(expectedDocument.pages[0]?.name)
    expect(view.scenarioTree.scenarioEntries).toEqual(expectedDocument.data.scenarioEntries)
    expect(read.mock.calls.some(([key]) => key.startsWith('bdc:'))).toBe(false)
    expect(assemble).not.toHaveBeenCalled()

    actor.stop()
  })

  it('selects the page editor from selected units without reading the assembled document or unrelated BDCs', () => {
    const authoring = new LearningAuthoringService(learningDocumentCommandService)
    const actor = createActor(controllerMachine, { input: {} })
    actor.start()
    actor.send({ type: 'editor.access.activate' })
    actor.send({
      type: 'document.apply',
      command: {
        type: 'bdc.create',
        bdcId: 'bdc-catalog-only',
        bdcType: BDC_TYPE.CARD,
        presetId: DEFAULT_PRESET_ID.PHOTO,
        placement: { kind: BDC_LOCATION.CATALOG },
      },
    })
    const snapshot = actor.getSnapshot()
    const read = vi.spyOn(snapshot.context.units.units, 'read')
    const assemble = vi.spyOn(snapshot.context.units, 'view')
    const guardedSnapshot = new Proxy(snapshot, {
      get: (target, property, receiver) => {
        if (property !== 'context') return Reflect.get(target, property, receiver)
        return new Proxy(target.context, {
          get: (context, contextProperty, contextReceiver) => {
            if (contextProperty === 'document') throw new Error('The page selector must not read the assembled document.')
            return Reflect.get(context, contextProperty, contextReceiver)
          },
        })
      },
    })

    const view = authoring.selectPageEditorViewModel(guardedSnapshot)

    expect(view.selectedPage?.id).toBe('page-a')
    expect(view.selectedPageBdcs.map((bdc) => bdc.id)).toEqual(['bdc-section-1'])
    expect(view.bdcById.get('bdc-section-1')?.section).not.toBeNull()
    expect(view.unitKeys).toContain('bdc:bdc-section-1')
    expect(view.unitKeys).not.toContain('bdc:bdc-catalog-only')
    expect(read.mock.calls.some(([key]) => key === 'bdc:bdc-catalog-only')).toBe(false)
    expect(assemble).not.toHaveBeenCalled()

    actor.stop()
  })

  it('selects catalogue, appearance and profile panels from exact unit values', () => {
    const authoring = new LearningAuthoringService(learningDocumentCommandService)
    const actor = createActor(controllerMachine, { input: {} })
    actor.start()
    actor.send({ type: 'editor.access.activate' })
    actor.send({
      type: 'document.apply',
      command: {
        type: 'media.add',
        media: { id: 'media-photo', name: 'photo.jpg', mimeType: 'image/jpeg', size: 12, caption: '' },
      },
    })
    actor.send({
      type: 'document.apply',
      command: {
        type: 'bdc.create',
        bdcId: 'bdc-photo',
        bdcType: BDC_TYPE.CARD,
        presetId: DEFAULT_PRESET_ID.PHOTO,
        placement: { kind: BDC_LOCATION.CATALOG },
      },
    })
    actor.send({
      type: 'document.apply',
      command: { type: 'bdc.card.media.set', bdcId: 'bdc-photo', mediaId: 'media-photo' },
    })
    const snapshot = actor.getSnapshot()
    const read = vi.spyOn(snapshot.context.units.units, 'read')
    const assemble = vi.spyOn(snapshot.context.units, 'view')
    const guardedSnapshot = new Proxy(snapshot, {
      get: (target, property, receiver) => {
        if (property !== 'context') return Reflect.get(target, property, receiver)
        return new Proxy(target.context, {
          get: (context, contextProperty, contextReceiver) => {
            if (contextProperty === 'document') throw new Error('Panel selectors must not read the assembled document.')
            return Reflect.get(context, contextProperty, contextReceiver)
          },
        })
      },
    })
    const catalogView = authoring.selectCatalogViewModel(guardedSnapshot)

    expect(catalogView.catalogContents.bdcs).toEqual([{
      key: `${CATALOG_REFERENCE.BDC}:bdc-photo`,
      name: 'photo.jpg',
      bdcType: BDC_TYPE.CARD,
      reference: { kind: CATALOG_REFERENCE.BDC, bdcId: 'bdc-photo' },
    }])
    expect(catalogView.catalogContents.media.map((entry) => entry.reference)).toEqual([
      { kind: CATALOG_REFERENCE.MEDIA, mediaId: 'media-photo' },
    ])
    expect(catalogView.selectedPageBdcIds).toEqual(['bdc-section-1'])
    expect(catalogView.unitKeys).toContain('bdc:bdc-photo')
    expect(catalogView.unitKeys).not.toContain('bdc:bdc-section-1')

    const appearanceView = authoring.selectAppearanceViewModel(guardedSnapshot, { kind: 'bdc', bdcId: 'bdc-section-1' })
    expect(appearanceView.targetBdc?.id).toBe('bdc-section-1')
    expect(appearanceView.unitKeys).toContain('bdc:bdc-section-1')
    expect(appearanceView.unitKeys).not.toContain('bdc:bdc-photo')

    const summaryView = authoring.selectSummaryProfileViewModel(guardedSnapshot)
    expect(summaryView.scenarioPages.map((page) => page.id)).toEqual(['page-a'])
    expect(summaryView.unitKeys).toContain('bdc:bdc-section-1')
    expect(summaryView.unitKeys).toContain('media:media-photo')
    expect(assemble).not.toHaveBeenCalled()
    expect(read.mock.calls.some(([key]) => key === 'bdc:bdc-photo')).toBe(true)

    actor.stop()
  })
})
