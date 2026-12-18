import { describe, expect, it } from 'vitest'
import { orphanedMediaIds } from '../../../core/persistence/indexed-db/document-store'

describe('orphaned local media cleanup', () => {
  it('keeps media referenced by any cached project document', () => {
    const referenced = ['shared', 'first-only', 'shared', 'second-only']

    expect(orphanedMediaIds(referenced, ['shared', 'first-only', 'second-only', 'redo-only']))
      .toEqual(['redo-only'])
  })

  it('removes every media blob when no local document references it', () => {
    expect(orphanedMediaIds([], ['redo-only', 'abandoned-import'])).toEqual(['redo-only', 'abandoned-import'])
  })
})
