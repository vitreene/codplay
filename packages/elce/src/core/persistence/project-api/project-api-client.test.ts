import { describe, expect, it, vi } from 'vitest'
import { ProjectApiClient } from './project-api-client'
import { ProjectHttpTransport } from './project-http-transport'

interface FixtureDocument {
  readonly id: string
  readonly title: string
}

interface FixtureDocumentData {
  readonly projectKey: string
  readonly heading: string
}

const codec = {
  readDocument: (value: FixtureDocumentData): FixtureDocument => ({ id: value.projectKey, title: value.heading }),
  writeDocument: (document: FixtureDocument): FixtureDocumentData => ({ projectKey: document.id, heading: document.title }),
  documentId: (document: FixtureDocument): string => document.id,
}

describe('generic project API client', () => {
  it('reads and writes an injected document format without importing a mod', async () => {
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json(
        { project: { id: 'lesson-one', name: 'Lesson One', revision: 1 }, document: { projectKey: 'lesson-one', heading: 'Original' } },
        { headers: { ETag: '"1"' } },
      ))
      .mockResolvedValueOnce(Response.json(
        { project: { id: 'lesson-two', name: 'Lesson Two', revision: 0 } },
        { status: 201, headers: { ETag: '"0"' } },
      ))
    const transport = new ProjectHttpTransport('http://elce.test', request)
    const api = new ProjectApiClient<FixtureDocument, FixtureDocumentData>(codec, transport)

    await expect(api.readProject('lesson-one')).resolves.toEqual({
      document: { id: 'lesson-one', title: 'Original' },
      revision: 1,
    })
    await expect(api.createProject({ id: 'lesson-two', title: 'Created' })).resolves.toBe(0)
    expect(request.mock.calls[1]?.[1]).toMatchObject({
      method: 'POST',
      body: JSON.stringify({ projectKey: 'lesson-two', heading: 'Created' }),
    })
  })

  it('bypasses the browser cache when downloading source media for an independent copy', async () => {
    const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(new Uint8Array([1, 2, 3])))
    const api = new ProjectApiClient<FixtureDocument, FixtureDocumentData>(
      codec,
      new ProjectHttpTransport('http://elce.test', request),
    )

    await expect(api.downloadMedia('lesson-source', 'media-source')).resolves.toMatchObject({ size: 3 })
    expect(request).toHaveBeenCalledWith(
      new URL('http://elce.test/api/projects/lesson-source/media/media-source'),
      { cache: 'no-store' },
    )
  })

  it('reports the revision of a revision event and of a published patch', () => {
    const sources: FakeEventSource[] = []
    class FakeEventSource extends EventTarget {
      public static readonly CLOSED = 2
      public readyState = 1
      public onopen: (() => void) | null = null
      public onmessage: ((event: MessageEvent<string>) => void) | null = null
      public onerror: (() => void) | null = null
      public readonly url: string
      public constructor(url: string) {
        super()
        this.url = url
        sources.push(this)
      }
      public close(): void { this.readyState = FakeEventSource.CLOSED }
    }
    vi.stubGlobal('window', { EventSource: FakeEventSource })
    const api = new ProjectApiClient<FixtureDocument, FixtureDocumentData>(codec, new ProjectHttpTransport('http://elce.test', vi.fn<typeof fetch>()))
    const revisions: (number | null)[] = []

    const close = api.watchProjectRevisions('lesson-one', (revision) => revisions.push(revision))
    sources[0]!.onmessage?.(new MessageEvent('message', { data: '4' }))
    sources[0]!.dispatchEvent(new MessageEvent('units', { data: JSON.stringify({ revision: 5, keys: ['page:page-1'] }) }))
    sources[0]!.dispatchEvent(new MessageEvent('units', { data: JSON.stringify({ keys: [] }) }))

    expect(revisions).toEqual([4, 5])
    close?.()
    vi.unstubAllGlobals()
  })
})
