/** @vitest-environment jsdom */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { PopupPreviewHost } from './popup-preview-host'
import { POPUP_PREVIEW_SESSION_PARAM } from './popup-preview-messages'
import type { ChangeBatch } from '../units/unit-types'

describe('popup preview host', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('uses the opening snapshot for ready and asks the owner for current synchronization data', () => {
    const postMessage = vi.fn()
    const popup = { postMessage, focus: vi.fn() } as unknown as Window
    const open = vi.spyOn(window, 'open').mockReturnValue(popup)
    let document = { pages: [{ id: 'page-a' }] }
    const readDocument = vi.fn(() => document)
    let currentSnapshot = {
      projectId: 'project-a',
      documentIdentity: document,
      documentRevision: 0,
      readDocument,
      selectedPageId: 'page-a',
    }
    const readSnapshot = vi.fn(() => currentSnapshot)
    const host = new PopupPreviewHost(readSnapshot, {
      encode: (document) => document,
      decode: (payload) => payload as typeof document,
    })

    try {
      expect(host.open()).toBe(true)
      const openedUrl = new URL(open.mock.calls[0]![0]!)
      const sessionId = openedUrl.searchParams.get(POPUP_PREVIEW_SESSION_PARAM)!
      const sendRequest = (type: 'ready' | 'synchronize', requestId: number) => {
        window.dispatchEvent(new MessageEvent('message', {
          data: { type, sessionId, requestId },
          origin: window.location.origin,
          source: popup,
        }))
      }

      document = { pages: [{ id: 'page-a' }, { id: 'page-b' }] }
      currentSnapshot = {
        projectId: 'project-a',
        documentIdentity: document,
        documentRevision: 1,
        readDocument,
        selectedPageId: 'page-b',
      }
      sendRequest('ready', 0)
      expect(postMessage.mock.calls[0]?.[0]).toMatchObject({
        type: 'snapshot',
        selectedPageId: 'page-a',
        document: { pages: [{ id: 'page-a' }] },
      })

      sendRequest('synchronize', 1)
      expect(postMessage.mock.calls[1]?.[0]).toMatchObject({ type: 'editor-changed' })
      expect(postMessage.mock.calls[2]?.[0]).toMatchObject({
        type: 'snapshot',
        selectedPageId: 'page-b',
        document: { pages: [{ id: 'page-a' }, { id: 'page-b' }] },
      })
      expect(readSnapshot).toHaveBeenCalledTimes(3)
    } finally {
      host.destroy()
    }
  })

  /** Opens a host whose owner reports its gestures as batches, and connects its reader. */
  function openWithChanges() {
    const postMessage = vi.fn()
    const popup = { postMessage, focus: vi.fn() } as unknown as Window
    const open = vi.spyOn(window, 'open').mockReturnValue(popup)
    const documentIdentity = {}
    let document = { version: 0 }
    let current = { projectId: 'project-a', documentIdentity, documentRevision: 0, readDocument: () => document, selectedPageId: 'page-a' }
    let notify: () => void = () => undefined
    let report: (batch: ChangeBatch | null) => void = () => undefined
    const host = new PopupPreviewHost(
      () => current,
      { encode: (value) => value, decode: (payload) => payload as typeof document },
      (listener) => {
        notify = listener
        return () => undefined
      },
      { subscribe: (listener) => { report = listener; return () => undefined } },
    )
    expect(host.open()).toBe(true)
    const sessionId = new URL(open.mock.calls[0]![0]!).searchParams.get(POPUP_PREVIEW_SESSION_PARAM)!
    const sendRequest = (type: 'ready' | 'synchronize', requestId: number) => {
      window.dispatchEvent(new MessageEvent('message', { data: { type, sessionId, requestId }, origin: window.location.origin, source: popup }))
    }
    sendRequest('ready', 0)
    postMessage.mockClear()
    return {
      host, postMessage, sendRequest,
      /** Commits a gesture: the owner reports its batch, changes its document, then notifies. */
      gesture(batch: ChangeBatch | null, next: Partial<typeof current>) {
        report(batch)
        document = { version: document.version + 1 }
        current = { ...current, documentRevision: document.version, ...next }
        notify()
      },
      /** Moves only the owner's selection: its document is the same value. */
      select(selectedPageId: string) {
        current = { ...current, selectedPageId }
        notify()
      },
    }
  }

  const batch: ChangeBatch = { changes: [{ key: 'bdc:b1', before: { text: 'a' }, after: { text: 'b' } }] }

  it('sends the patch of a gesture, in order, instead of asking the reader to synchronize', () => {
    const { host, postMessage, gesture } = openWithChanges()

    try {
      gesture(batch, {})
      gesture(batch, {})
      expect(postMessage.mock.calls.map(([message]) => message)).toEqual([
        { type: 'units', sessionId: expect.any(String), sequence: 1, patch: { units: [{ key: 'bdc:b1', value: { text: 'b' } }] } },
        { type: 'units', sessionId: expect.any(String), sequence: 2, patch: { units: [{ key: 'bdc:b1', value: { text: 'b' } }] } },
      ])
    } finally {
      host.destroy()
    }
  })

  it('asks the reader to synchronize when a change cannot be told as a patch', () => {
    const { host, postMessage, gesture } = openWithChanges()

    try {
      gesture(null, {})
      gesture(batch, {})
      expect(postMessage.mock.calls.map(([message]) => message.type)).toEqual(['editor-changed', 'units'])
    } finally {
      host.destroy()
    }
  })

  it('tells the reader the selected page, after the patch that created it, without a snapshot', () => {
    const { host, postMessage, gesture, select } = openWithChanges()

    try {
      gesture(batch, { selectedPageId: 'page-b' })
      select('page-c')
      expect(postMessage.mock.calls.map(([message]) => message)).toEqual([
        expect.objectContaining({ type: 'units', sequence: 1 }),
        { type: 'selection', sessionId: expect.any(String), selectedPageId: 'page-b' },
        { type: 'selection', sessionId: expect.any(String), selectedPageId: 'page-c' },
      ])
    } finally {
      host.destroy()
    }
  })

  it('tells a snapshot which patches its document already includes', () => {
    const { host, postMessage, gesture, sendRequest } = openWithChanges()

    try {
      gesture(batch, {})
      sendRequest('synchronize', 1)
      expect(postMessage.mock.calls.at(-1)?.[0]).toMatchObject({ type: 'snapshot', sequence: 1 })
    } finally {
      host.destroy()
    }
  })
})

