import { afterEach, describe, expect, it } from 'vitest'
import type { SqliteDatabase } from 'remix/data-table/sqlite'
import { applyDocumentCommand } from '../../../integration/fixtures/learning-command-fixture'
import { createLearningApiRouter } from '../../../composition/server/learning-api-router'
import { buildRelationalFixture } from '../../../integration/fixtures/relational-document-fixture'
import { LearningUnitCodec } from '../../../units/learning-unit-codec'
import type { LearningDocument } from '../../../document/learning-document'
import { openProjectDatabase } from './project-database'
import { LearningSqliteProjectPersistence } from './learning-sqlite-project-persistence'

describe('PATCH of a project document by unit', () => {
  let database: SqliteDatabase | undefined

  afterEach(async () => {
    await database?.close()
    database = undefined
  })

  /** Creates the relational fixture as a project and holds its edit grant. */
  async function openProject() {
    database = await openProjectDatabase(':memory:')
    const router = createLearningApiRouter(new LearningSqliteProjectPersistence(database))
    const original = buildRelationalFixture(applyDocumentCommand)
    expect((await router.fetch(jsonRequest('POST', '/api/projects', original.toJSON()))).status).toBe(201)
    const access = await router.fetch(jsonRequest('POST', `/api/projects/${original.id}/edit-access`, { pageId: 'test-page' }))
    const { grantId } = await access.json() as { grantId: string }
    return { router, original, grant: { 'X-Elce-Page-Id': 'test-page', 'X-Elce-Edit-Grant': grantId } }
  }

  /** Reads the stored document of a project as the API serves it. */
  async function readDocument(router: ReturnType<typeof createLearningApiRouter>, projectId: string) {
    const read = await router.fetch(new Request(`http://elce.test/api/projects/${projectId}`))
    return { etag: read.headers.get('ETag'), document: (await read.json() as { document: unknown }).document }
  }

  /** Keeps from the units of a document the ones that differ from another document. */
  function changedUnits(before: LearningDocument, after: LearningDocument) {
    const previous = new Map(LearningUnitCodec.createStore(before).units.snapshot())
    return LearningUnitCodec.createStore(after).units.snapshot()
      .filter(([key, value]) => JSON.stringify(previous.get(key)) !== JSON.stringify(value))
      .map(([key, value]) => ({ key, value }))
  }

  it('stores the same document as a full replacement while sending only the changed unit', async () => {
    const { router, original, grant } = await openProject()
    const renamed = applyDocumentCommand(original, { type: 'page.rename', pageId: 'page-quiz', name: 'Page renommée' })
    const units = changedUnits(original, renamed)
    expect(units.map(({ key }) => key)).toEqual(['page:page-quiz'])

    const response = await router.fetch(jsonRequest('PATCH', `/api/projects/${original.id}/document`, { units }, { 'If-Match': '"0"', ...grant }))

    expect(response.status).toBe(200)
    expect(response.headers.get('ETag')).toBe('"1"')
    const patched = await readDocument(router, original.id)
    const replaced = await router.fetch(jsonRequest('PUT', `/api/projects/${original.id}/document`, renamed.toJSON(), { 'If-Match': '"1"', ...grant }))
    expect(replaced.status).toBe(200)
    expect(patched.document).toEqual((await readDocument(router, original.id)).document)
  })

  it('reads the requested units with the revision they were read at', async () => {
    const { router, original } = await openProject()
    const quiz = LearningUnitCodec.createStore(original).units.read('page:page-quiz')

    const response = await router.fetch(new Request(`http://elce.test/api/projects/${original.id}/units?keys=page:page-quiz,page:absent`))

    expect(response.status).toBe(200)
    expect(response.headers.get('ETag')).toBe('"0"')
    expect((await response.json() as { units: unknown }).units).toEqual({ 'page:page-quiz': quiz })
    expect((await router.fetch(new Request(`http://elce.test/api/projects/${original.id}/units`))).status).toBe(400)
    expect((await router.fetch(new Request('http://elce.test/api/projects/absent/units?keys=page:page-quiz'))).status).toBe(404)
  })

  /** Opens the relational fixture as a project and records the table each written statement touches. */
  async function openWatchedProject() {
    database = await openProjectDatabase(':memory:')
    const written: string[] = []
    const writtenValues: unknown[][] = []
    const watched = new Proxy(database, {
      get: (target, property, receiver) => property === 'transaction'
        ? (work: (transaction: SqliteDatabase) => Promise<unknown>) => target.transaction((transaction) => work(new Proxy(transaction, {
          get: (inner, innerProperty) => innerProperty === 'exec'
            ? (statement: { text: string; values: unknown[] }) => {
              const write = /^\s*(?:INSERT(?: OR \w+)? INTO|UPDATE|DELETE FROM)\s+"?(\w+)"?/i.exec(statement.text)
              if (write !== null) {
                written.push(write[1]!)
                writtenValues.push(statement.values)
              }
              return inner.exec(statement as never)
            }
            : Reflect.get(inner, innerProperty),
        })))
        : Reflect.get(target, property, receiver),
    })
    const router = createLearningApiRouter(new LearningSqliteProjectPersistence(watched))
    const original = buildRelationalFixture(applyDocumentCommand)
    await router.fetch(jsonRequest('POST', '/api/projects', original.toJSON()))
    const access = await router.fetch(jsonRequest('POST', `/api/projects/${original.id}/edit-access`, { pageId: 'test-page' }))
    const grant = { 'X-Elce-Page-Id': 'test-page', 'X-Elce-Edit-Grant': (await access.json() as { grantId: string }).grantId }
    written.length = 0
    writtenValues.length = 0
    return { router, original, grant, written, writtenValues }
  }

  it('writes only the rows of the page it names, and the project revision', async () => {
    const { router, original, grant, written } = await openWatchedProject()
    const renamed = applyDocumentCommand(original, { type: 'page.rename', pageId: 'page-quiz', name: 'Page renommée' })

    await router.fetch(jsonRequest('PATCH', `/api/projects/${original.id}/document`, { units: changedUnits(original, renamed) }, { 'If-Match': '"0"', ...grant }))

    expect(new Set(written)).toEqual(new Set(['pages', 'content_block_placements', 'projects']))
    expect(written.filter((table) => table === 'projects')).toHaveLength(1)
  })

  it('writes only the rows of the Section it names, and the project revision', async () => {
    const { router, original, grant, written, writtenValues } = await openWatchedProject()
    const typed = applyDocumentCommand(original, {
      type: 'bdc.section.update',
      bdcId: 'bdc-section-1',
      title: 'Titre modifié',
      content: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Bonjour' }] }] },
      markup: '<p>Bonjour</p>',
    })
    const units = changedUnits(original, typed)
    expect(units.map(({ key }) => key)).toEqual(['bdc:bdc-section-1'])

    const response = await router.fetch(jsonRequest('PATCH', `/api/projects/${original.id}/document`, { units }, { 'If-Match': '"0"', ...grant }))

    expect(response.status).toBe(200)
    const ofOtherUnits = written.filter((table, index) => table !== 'projects' && !writtenValues[index]!.includes('bdc-section-1'))
    expect(ofOtherUnits).toEqual([])
    expect(written).toContain('sections')
    expect(written.filter((table) => table === 'projects')).toHaveLength(1)
  })

  it('publishes the revision with the keys of the written units', async () => {
    const { router, original, grant } = await openProject()
    const renamed = applyDocumentCommand(original, { type: 'page.rename', pageId: 'page-quiz', name: 'Page renommée' })
    const stream = await router.fetch(new Request(`http://elce.test/api/projects/${original.id}/events`))
    const reader = stream.body!.getReader()
    const decoder = new TextDecoder()
    try {
      expect(decoder.decode((await reader.read()).value)).toBe(': connected\n\n')

      await router.fetch(jsonRequest('PATCH', `/api/projects/${original.id}/document`, { units: changedUnits(original, renamed) }, { 'If-Match': '"0"', ...grant }))

      expect(decoder.decode((await reader.read()).value)).toBe('event: units\ndata: {"revision":1,"keys":["page:page-quiz"]}\n\n')
    } finally {
      await reader.cancel()
    }
  })

  it('removes a unit written as removed', async () => {
    const { router, original, grant } = await openProject()
    const before = (await readDocument(router, original.id)).document
    const without = applyDocumentCommand(original, { type: 'media.add', media: { id: 'media-extra', name: 'a.webp', mimeType: 'image/webp', size: 3, caption: '' } })
    const added = await router.fetch(jsonRequest('PATCH', `/api/projects/${original.id}/document`, {
      units: [...changedUnits(original, without), ],
    }, { 'If-Match': '"0"', ...grant }))
    expect(added.status).toBe(200)

    const removed = await router.fetch(jsonRequest('PATCH', `/api/projects/${original.id}/document`, {
      units: [{ key: 'media:media-extra', removed: true }, ...changedUnits(without, original).filter(({ key }) => key === 'catalog')],
    }, { 'If-Match': '"1"', ...grant }))

    expect(removed.status).toBe(200)
    expect((await readDocument(router, original.id)).document).toEqual(before)
  })

  it('rejects a stale revision, a lost grant and a malformed patch without writing', async () => {
    const { router, original, grant } = await openProject()
    const renamed = applyDocumentCommand(original, { type: 'page.rename', pageId: 'page-quiz', name: 'Page renommée' })
    const units = changedUnits(original, renamed)
    const before = (await readDocument(router, original.id)).document
    const path = `/api/projects/${original.id}/document`

    expect((await router.fetch(jsonRequest('PATCH', path, { units }, { 'If-Match': '"7"', ...grant }))).status).toBe(412)
    expect((await router.fetch(jsonRequest('PATCH', path, { units }, { 'If-Match': '"0"', 'X-Elce-Page-Id': 'test-page', 'X-Elce-Edit-Grant': 'other' }))).status).toBe(409)
    expect((await router.fetch(jsonRequest('PATCH', path, { units }, grant))).status).toBe(428)
    expect((await router.fetch(jsonRequest('PATCH', path, { units: [] }, { 'If-Match': '"0"', ...grant }))).status).toBe(400)
    expect((await router.fetch(jsonRequest('PATCH', path, { units: [{ key: 'page:bad:id', value: {} }] }, { 'If-Match': '"0"', ...grant }))).status).toBe(400)
    expect((await router.fetch(jsonRequest('PATCH', path, { units: [{ key: 'page:page-quiz', value: { id: 'other' } }] }, { 'If-Match': '"0"', ...grant }))).status).toBe(400)
    expect((await router.fetch(jsonRequest('PATCH', `/api/projects/absent/document`, { units }, { 'If-Match': '"0"', ...grant }))).status).toBe(404)

    const quiz = LearningUnitCodec.createStore(original).units.read('page:page-quiz') as { bdcIds: string[] }
    const refused = await router.fetch(jsonRequest('PATCH', path, {
      units: [{ key: 'page:page-quiz', value: { ...quiz, bdcIds: ['bdc-absent'] } }],
    }, { 'If-Match': '"0"', ...grant }))
    expect(refused.status).toBe(400)

    const after = await readDocument(router, original.id)
    expect(after.etag).toBe('"0"')
    expect(after.document).toEqual(before)
  })
})

/** Creates an HTTP request carrying a JSON API body. */
function jsonRequest(method: string, path: string, body: unknown, headers: HeadersInit = {}): Request {
  return new Request(`http://elce.test${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}
