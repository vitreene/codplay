import { describe, expect, it } from 'vitest'
import { markedPending } from './sync-marking'

const none = new Set<string>()

describe('markedPending', () => {
  it('starts listing the pending units once the server confirmed the document', () => {
    const synced = { documentId: 'd', remoteRevision: 4, uploadedMediaIds: [], status: 'synced' as const }
    expect(markedPending(synced, 'd', none, ['page:1', 'document']).pendingUnitKeys).toEqual(['page:1', 'document'])
  })

  it('adds the units of each gesture to the ones already pending, once each', () => {
    const pending = { documentId: 'd', remoteRevision: 4, uploadedMediaIds: [], status: 'pending' as const, pendingUnitKeys: ['page:1'] }
    expect(markedPending(pending, 'd', none, ['page:1', 'page:2']).pendingUnitKeys).toEqual(['page:1', 'page:2'])
  })

  it('leaves the pending units unknown when they were not known before', () => {
    const unknown = { documentId: 'd', remoteRevision: null, uploadedMediaIds: [], status: 'pending' as const }
    expect(markedPending(unknown, 'd', none, ['page:1']).pendingUnitKeys).toBeUndefined()
    expect(markedPending(undefined, 'd', none, ['page:1']).pendingUnitKeys).toBeUndefined()
  })

  it('forgets the pending units after a whole replacement, which the server must take whole', () => {
    const pending = { documentId: 'd', remoteRevision: 4, uploadedMediaIds: [], status: 'pending' as const, pendingUnitKeys: ['page:1'] }
    expect(markedPending(pending, 'd', none, null).pendingUnitKeys).toBeUndefined()
  })

  it('keeps a conflict and the server revision, and drops uploaded media the document no longer holds', () => {
    const conflict = { documentId: 'd', remoteRevision: 7, uploadedMediaIds: ['a', 'b'], status: 'conflict' as const }
    expect(markedPending(conflict, 'd', new Set(['a']), ['page:1'])).toMatchObject({ remoteRevision: 7, uploadedMediaIds: ['a'], status: 'conflict' })
  })
})
