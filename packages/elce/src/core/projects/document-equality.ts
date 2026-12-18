import type { ProjectDocumentServices } from './project-document-services'

/** Writes a JSON value with the keys of every object in alphabetical order, so two equal values give one text. */
function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, member: unknown) => {
    if (typeof member !== 'object' || member === null || Array.isArray(member)) return member
    return Object.fromEntries(Object.entries(member).sort(([first], [second]) => (first < second ? -1 : first > second ? 1 : 0)))
  })
}

/**
 * Tells whether two documents hold the same content. The order of the keys does
 * not count: a document read from the server and one assembled from the local
 * units are the same document even when they list their fields differently.
 */
export function sameDocument<TDocument>(services: ProjectDocumentServices<TDocument>, first: TDocument, second: TDocument): boolean {
  return canonicalJson(services.serialize(first)) === canonicalJson(services.serialize(second))
}
