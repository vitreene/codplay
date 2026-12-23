import { describe, expect, it } from 'vitest'
import { QuizHuntDocumentService } from '../document/quiz-hunt-document-service'
import { readQuizHuntDocument, writeQuizHuntDocument } from './quiz-hunt-document-codec'

describe('Quiz Hunt document codec', () => {
  it('exposes the shared IndexedDB indexes alongside its versioned document', () => {
    const document = new QuizHuntDocumentService().createInitialDocument('quiz-hunt-cache', 'Cache')
    const serialized = writeQuizHuntDocument(document)

    expect(serialized.id).toBe(document.id)
    expect(serialized.medias).toEqual(document.medias.map(({ id }) => ({ id })))
    expect(serialized.version).toBe(1)
    expect(readQuizHuntDocument(serialized)).toEqual(document)
  })

  it('defaults the extra trigger for documents saved before the setting existed', () => {
    const document = new QuizHuntDocumentService().createInitialDocument('quiz-hunt-old-cache', 'Old cache')
    const serialized = JSON.parse(JSON.stringify(writeQuizHuntDocument(document))) as {
      document: { settings: Record<string, unknown> }
    }
    Reflect.deleteProperty(serialized.document.settings, 'extraTriggerPageId')

    expect(readQuizHuntDocument(serialized).settings.extraTriggerPageId).toBeNull()
  })

  it('rejects ids that cannot form unit keys when reading a document', () => {
    const document = new QuizHuntDocumentService().createInitialDocument('quiz-hunt-invalid-id', 'Invalid ID')
    const serialized = JSON.parse(JSON.stringify(writeQuizHuntDocument(document))) as {
      document: { pages: Array<{ id: string }> }
    }
    serialized.document.pages[0]!.id = 'page:invalid'

    expect(() => readQuizHuntDocument(serialized)).toThrow(/Identifiant invalide pour une page/)
  })
})
