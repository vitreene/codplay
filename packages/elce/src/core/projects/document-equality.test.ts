import { describe, expect, it } from 'vitest'
import { sameDocument } from './document-equality'
import type { ProjectDocumentServices } from './project-document-services'

type Notes = Readonly<Record<string, unknown>>

const services: ProjectDocumentServices<Notes> = {
  id: () => 'notes',
  name: () => 'Notes',
  media: () => [],
  idFromUnits: () => 'notes',
  nameFromUnits: () => 'Notes',
  mediaFromUnits: () => [],
  serialize: (document) => document,
}

describe('sameDocument', () => {
  it('ignores the order of the keys at every depth', () => {
    const first = { title: 'A', chapters: [{ id: 'c1', name: 'Un', entries: [] }], summary: { on: true, label: 'S' } }
    const second = { summary: { label: 'S', on: true }, chapters: [{ entries: [], name: 'Un', id: 'c1' }], title: 'A' }

    expect(sameDocument(services, first, second)).toBe(true)
  })

  it('tells documents apart by a value, by the order of a list and by a missing field', () => {
    const base = { pages: ['a', 'b'], title: 'A' }

    expect(sameDocument(services, base, { ...base, title: 'B' })).toBe(false)
    expect(sameDocument(services, base, { ...base, pages: ['b', 'a'] })).toBe(false)
    expect(sameDocument(services, base, { pages: ['a', 'b'] })).toBe(false)
  })
})
