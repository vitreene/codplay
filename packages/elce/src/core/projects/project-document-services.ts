import type { MediaMetadata } from '../document/content-document-types'

export interface ProjectDocumentServices<TDocument> {
  id(document: TDocument): string
  name(document: TDocument): string
  media(document: TDocument): readonly MediaMetadata[]
  serialize(document: TDocument): unknown
  /**
   * Tells whether the mod's server persistence writes a document by unit, so the
   * synchronization sends a patch of the pending units instead of the whole document.
   * temp: Quiz Hunt does not write by unit yet; the flag is removed with step 6 of the
   * granular recording plan.
   */
  readonly patchesByUnit?: boolean
}

export interface ProjectSessionDocumentServices<TDocument> extends ProjectDocumentServices<TDocument> {
  createProjectDocument(projects: readonly Readonly<{ name: string }>[], name?: string): TDocument
  withProjectIdentity(document: TDocument, id: string, name: string): TDocument
  isUnsupportedFormatError(error: unknown): boolean
}
