import { describe, expect, it } from 'vitest'
import { learningDocumentService } from './learning-document-service'
import { assertDocumentIdentifiers } from './learning-document-identifiers'

describe('Learning document identifiers', () => {
  const valid = learningDocumentService.createInitialDocument().toJSON()

  it('accepts the ids of a freshly created document', () => {
    expect(() => assertDocumentIdentifiers(valid)).not.toThrow()
  })

  it('rejects a page id that would break a unit key or generated HTML', () => {
    const [page] = valid.pages
    for (const id of ['page:a', 'page"onload="x', 'page a', '', '-page']) {
      const data = { ...valid, pages: [{ ...page, id }] }
      expect(() => assertDocumentIdentifiers(data), id).toThrow(/Identifiant invalide pour une page/)
    }
  })

  it('rejects an invalid id when a document is read', () => {
    const [page] = valid.pages
    const data = { ...valid, pages: [{ ...page, id: 'page<script>' }] }
    expect(() => learningDocumentService.readDocument(data)).toThrow(/Identifiant invalide/)
  })
})
