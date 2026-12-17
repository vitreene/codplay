import type { PageId } from '../document/content-document-types'

export const POPUP_PREVIEW_SESSION_PARAM = 'elce-preview-session'
export const POPUP_PREVIEW_PROJECT_PARAM = 'elce-preview-project'
export const POPUP_PREVIEW_PAGE_PARAM = 'elce-preview-page'
export const POPUP_PREVIEW_MOD_PARAM = 'mod'

export type PopupPreviewRequest = Readonly<{
  type: 'ready' | 'synchronize'
  sessionId: string
  requestId: number
}>

export type PopupPreviewResponse<DocumentPayload = unknown> =
  | Readonly<{
      type: 'theme-stylesheet'
      sessionId: string
      cssText: string
    }>
  | Readonly<{
      type: 'editor-changed'
      sessionId: string
    }>
  | Readonly<{
      type: 'snapshot'
      sessionId: string
      requestId: number
      document: DocumentPayload
      selectedPageId: PageId | null
      stylesheet?: string
    }>

/** Encodes snapshots at the owner boundary and decodes them in the receiving mod. */
export interface PopupPreviewDocumentCodec<Document, DocumentPayload = unknown> {
  encode(document: Document): DocumentPayload
  decode(payload: unknown): Document
}

/** Recognizes a request sent by a preview reader in the current browser origin. */
export function isPopupPreviewRequest(value: unknown): value is PopupPreviewRequest {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<PopupPreviewRequest>
  return (candidate.type === 'ready' || candidate.type === 'synchronize')
    && typeof candidate.sessionId === 'string'
    && Number.isSafeInteger(candidate.requestId)
}

/** Recognizes a response sent by the editor to its preview reader. */
export function isPopupPreviewResponse(value: unknown): value is PopupPreviewResponse<unknown> {
  if (typeof value !== 'object' || value === null) return false
  const candidate = value as Partial<PopupPreviewResponse<unknown>>
  if (candidate.type === 'theme-stylesheet') {
    return typeof candidate.sessionId === 'string' && typeof candidate.cssText === 'string'
  }
  if (candidate.type === 'editor-changed') return typeof candidate.sessionId === 'string'
  return candidate.type === 'snapshot'
    && typeof candidate.sessionId === 'string'
    && Number.isSafeInteger(candidate.requestId)
    && (candidate.stylesheet === undefined || typeof candidate.stylesheet === 'string')
    && 'document' in candidate
}
