/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render } from 'remix/component/test'
import { jsx } from 'remix/component/jsx-runtime'
import { MediaBin } from '../../../src/app/media/media-bin'
import { MediaCatalogue } from '../../../src/app/media/media-catalogue'
import { MEDIA_DRAG_TYPE, SOUND_DRAG_TYPE } from '../../../src/app/media/media-config'
import type { StoredMedia } from '../../../src/app/media/media-types'

/** One catalogue entry; `scenes` own it. */
function media(id: string, name: string, kind: StoredMedia['kind'], sceneIds: string[]): StoredMedia {
  return { id, name, kind, mimeType: `${kind}/x`, size: 10, width: 160, height: 90, url: `/api/media/${id}.${name.split('.').pop()}`, sceneIds }
}

const KNOWN = [
  media('m-a', 'a.png', 'image', ['scene-a']),
  media('m-b', 'b.mp4', 'video', ['scene-a']),
  media('m-c', 'c.png', 'image', ['scene-b']),
  media('m-d', 'd.mp3', 'audio', ['scene-a']),
]

describe('media bin', () => {
  let view: ReturnType<typeof render> | undefined
  let catalogue: MediaCatalogue
  /** Imports reaching the fake server: the scene and the name of each file. */
  let imports: Array<{ sceneId: string; name: string }>

  /** Mounts the bin on the catalogue for a scene, as the menu does; the bin redraws itself at each change. */
  function mount(sceneId: string | null) {
    view?.cleanup()
    view = render(jsx(MediaBin, { catalogue, sceneId }))
    view.root.flush()
  }
  const text = (selector: string) => view!.container.querySelector(selector)?.textContent ?? null
  const rowNames = () => [...view!.container.querySelectorAll('.editor-media-item__name')].map((node) => node.textContent)
  const click = (selector: string) => {
    view!.container.querySelector<HTMLElement>(selector)!.click()
    view!.root.flush()
  }

  beforeEach(async () => {
    imports = []
    catalogue = new MediaCatalogue({
      fetch: async (input, init) => {
        const url = new URL(input, 'http://editor.test')
        if (init?.method !== 'POST') return Response.json({ media: KNOWN })
        const sceneId = url.pathname.split('/')[3]!
        const name = url.searchParams.get('name')!
        imports.push({ sceneId, name })
        return Response.json({ media: media(`m-new-${imports.length}`, name, 'image', [sceneId]), created: true }, { status: 201 })
      },
      readSize: async () => ({ width: 160, height: 90 }),
      ensureSceneSaved: async () => undefined,
    })
    await catalogue.open()
  })

  afterEach(() => view?.cleanup())

  it('lists every media by kind, whatever the scene, without the Scène / Tous choice for now', () => {
    mount('scene-a')
    expect([...view!.container.querySelectorAll('.editor-media-group .ui-section-title')].map((node) => node.textContent)).toEqual(['Images', 'Vidéos', 'Sons'])
    expect(rowNames()).toEqual(['a.png', 'c.png', 'b.mp4', 'd.mp3'])
    expect(view!.container.querySelector('#editor-media-scope')).toBeNull()
    mount('scene-b')
    expect(rowNames()).toEqual(['a.png', 'c.png', 'b.mp4', 'd.mp3'])
  })

  it('offers an image and a video to be dragged onto the scene, and a sound onto the master track', () => {
    mount('scene-a')
    const row = (id: string) => view!.container.querySelector<HTMLElement>(`#editor-media-item-${id}`)!
    expect([row('m-a'), row('m-b'), row('m-d')].map((node) => node.draggable)).toEqual([true, true, true])
    const carry = (id: string) => {
      const carried: Record<string, string> = {}
      const drag = new Event('dragstart', { bubbles: true })
      Object.defineProperty(drag, 'dataTransfer', { value: { setData: (type: string, value: string) => { carried[type] = value }, effectAllowed: '' } })
      row(id).dispatchEvent(drag)
      return carried
    }
    // A sound carries its own drag type, so the scene never highlights as a target for it.
    expect(carry('m-b')).toEqual({ [MEDIA_DRAG_TYPE]: 'm-b' })
    expect(carry('m-d')).toEqual({ [SOUND_DRAG_TYPE]: 'm-d' })
    expect(view!.container.querySelector('#editor-media-item-m-a img')?.getAttribute('src')).toBe('/api/media/m-a.png')
    expect(view!.container.querySelector('#editor-media-item-m-b video')).not.toBeNull()
  })

  it('imports the files chosen in the field, and the files dropped on it, into the scene', async () => {
    mount('scene-a')
    const field = view!.container.querySelector<HTMLInputElement>('#editor-media-import-file')!
    expect(field.multiple).toBe(true)
    expect(field.accept).toContain('.png')
    Object.defineProperty(field, 'files', { value: [new File(['x'], 'chosen.png'), new File(['y'], 'second.png')] })
    field.dispatchEvent(new Event('change', { bubbles: true }))
    await expect.poll(() => imports.length).toBe(2)

    const drop = new Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(drop, 'dataTransfer', { value: { types: ['Files'], files: [new File(['z'], 'dropped.png')] } })
    view!.container.querySelector('#editor-media-import-drop')!.dispatchEvent(drop)
    await expect.poll(() => imports.length).toBe(3)
    expect(imports).toEqual([
      { sceneId: 'scene-a', name: 'chosen.png' }, { sceneId: 'scene-a', name: 'second.png' }, { sceneId: 'scene-a', name: 'dropped.png' },
    ])
    view.root.flush()
    expect(rowNames()).toEqual(expect.arrayContaining(['chosen.png', 'second.png', 'dropped.png']))
    expect(drop.defaultPrevented).toBe(true)
  })

  it('does not import without a scene', () => {
    mount(null)
    expect(view!.container.querySelector<HTMLInputElement>('#editor-media-import-file')!.disabled).toBe(true)
  })

  it('says what is being imported, what failed, which file is missing, and lets the errors be closed', async () => {
    mount('scene-a')
    catalogue.setMissing([KNOWN[0]!.url])
    view.root.flush()
    expect(view!.container.querySelector('#editor-media-item-m-a')!.classList.contains('editor-media-item--missing')).toBe(true)
    expect(text('#editor-media-item-m-a .editor-media-item__state')).toBe('Fichier absent')
    expect(view!.container.querySelector('#editor-media-item-m-b .editor-media-item__state')).toBeNull()

    await catalogue.importFiles('scene-a', [new File(['x'], 'clip.mov')])
    view.root.flush()
    expect(text('#editor-media-errors')).toContain('Format non accepté : clip.mov')
    click('#editor-media-errors-close')
    expect(view!.container.querySelector('#editor-media-errors')).toBeNull()
  })

  it('shows a file being imported in its own box, until it is stored', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => { release = resolve })
    catalogue = new MediaCatalogue({
      fetch: async (input, init) => {
        const url = new URL(input, 'http://editor.test')
        if (init?.method !== 'POST') return Response.json({ media: KNOWN })
        await gate
        return Response.json({ media: media('m-new', url.searchParams.get('name')!, 'image', ['scene-a']), created: true }, { status: 201 })
      },
      readSize: async () => ({ width: 160, height: 90 }),
      ensureSceneSaved: async () => undefined,
    })
    await catalogue.open()
    mount('scene-a')
    const done = catalogue.importFiles('scene-a', [new File(['x'], 'new.png', { type: 'image/png' })])
    // The file is registered once the scene is saved: a few turns of the event loop.
    for (let turn = 0; turn < 5; turn += 1) await new Promise<void>((resolve) => setTimeout(resolve, 0))
    view!.root.flush()
    expect(text('#editor-media-pending-0 .editor-media-pending__name')).toBe('Import de new.png')
    release()
    await done
    view!.root.flush()
    expect(view!.container.querySelector('#editor-media-pending-0')).toBeNull()
    expect(rowNames()).toContain('new.png')
  })

  it('says why the catalogue could not be loaded', async () => {
    catalogue = new MediaCatalogue({ fetch: async () => Response.json({ error: 'boom' }, { status: 500 }), readSize: async () => null, ensureSceneSaved: async () => undefined })
    await catalogue.open()
    mount('scene-a')
    expect(text('#editor-media-load-error')).toBe('Catalogue des médias indisponible (boom)')
  })

  it('draws the import button, a count per kind and the size of an image', async () => {
    catalogue = new MediaCatalogue({
      fetch: async () => Response.json({ media: [{ ...media('m-one', 'one.png', 'image', ['scene-a']), width: 4032, height: 3024 }, { ...media('m-two', 'two.svg', 'image', ['scene-a']), mimeType: 'image/svg+xml' }] }),
      readSize: async () => null,
      ensureSceneSaved: async () => undefined,
    })
    await catalogue.open()
    mount('scene-a')
    expect(text('#editor-media-import-label')).toBe('Importer des médias')
    expect(view!.container.querySelector('#editor-media-import-drop .editor-media-import__icon svg')).not.toBeNull()
    expect(text('#editor-media-group-image-title')).toBe('Images')
    expect(text('#editor-media-group-image-count')).toBe('2')
    expect(text('#editor-media-meta-m-one')).toBe('4032 × 3024')
    expect(text('#editor-media-meta-m-two')).toBe('SVG')
  })
})
