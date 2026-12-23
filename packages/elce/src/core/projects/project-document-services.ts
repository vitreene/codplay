import type { MediaMetadata } from '../document/content-document-types'
import type { UnitReader } from '../units/unit-types'

export interface ProjectDocumentServices<TDocument> {
  id(document: TDocument): string
  idFromUnits(units: UnitReader): string
  name(document: TDocument): string
  nameFromUnits(units: UnitReader): string
  media(document: TDocument): readonly MediaMetadata[]
  mediaFromUnits(units: UnitReader): readonly MediaMetadata[]
  serialize(document: TDocument): unknown
}

export interface ProjectSessionDocumentServices<TDocument> extends ProjectDocumentServices<TDocument> {
  createProjectDocument(projects: readonly Readonly<{ name: string }>[], name?: string): TDocument
  withProjectIdentity(document: TDocument, id: string, name: string): TDocument
  isUnsupportedFormatError(error: unknown): boolean
}
