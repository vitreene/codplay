import type { DocumentUnitStore } from '../units/document-unit-store'
import { unitIdOf, unitKindOf } from '../units/unit-key'
import type { ChangeBatch } from '../units/unit-types'
import type { PreviewChangeOutcome, PreviewFollowedChange } from './preview-session-machine'

/** Holds the units and revision of the last editor snapshot or patch accepted by the reader. */
export class PreviewUnitFollower<Document> {
  /** The document store created by the mod's codec. */
  private currentStore: DocumentUnitStore<Document> | null = null
  /** Last accepted rank, or null until the editor supplies a new snapshot. */
  private sequence: number | null = null
  /** Sources resolved for the installed media units. */
  private sources: Readonly<Record<string, string>> = {}

  /** Lets the mod resolve its dependent units before opening the player. */
  public get store(): DocumentUnitStore<Document> | null { return this.currentStore }

  /** Gives the reader the media sources installed at the last accepted rank. */
  public get mediaSources(): Readonly<Record<string, string>> { return this.sources }

  /** Installs the snapshot the reader opens on. */
  public reset(store: DocumentUnitStore<Document>, sources: Readonly<Record<string, string>>, sequence: number | null): void {
    this.currentStore = store
    this.sources = sources
    this.sequence = sequence
  }

  /** Applies a patch in order and commits it only when the running reader accepts it. */
  public async apply(
    message: Extract<PreviewFollowedChange, { type: 'units' }>,
    resolveMedia: (ids: readonly string[]) => Promise<Readonly<Record<string, string>>>,
    present: (batch: ChangeBatch, sources: Readonly<Record<string, string>>) => Promise<boolean>,
  ): Promise<PreviewChangeOutcome> {
    const { currentStore: store, sequence } = this
    if (store === null || sequence === null) return 'resync'
    if (message.sequence <= sequence) return 'ignored'
    if (message.sequence !== sequence + 1 || message.patch.units.some(({ key }) => key === 'document')) {
      this.sequence = null
      return 'resync'
    }

    const batch = store.applyPatch(message.patch)
    let accepted = false
    try {
      let sources = this.sources
      const media = batch.changes.filter(({ key }) => unitKindOf(key) === 'media')
      if (media.length > 0) {
        const ids = media.flatMap(({ key, after }) => after === undefined ? [] : [unitIdOf(key)!])
        const resolved = ids.length === 0 ? {} : await resolveMedia(ids)
        const updated = { ...sources, ...resolved }
        for (const { key, after } of media) {
          if (after === undefined) delete updated[unitIdOf(key)!]
        }
        sources = updated
      }
      if (!await present(batch, sources)) return 'resync'
      if (this.currentStore !== store) return 'ignored'
      this.sequence = message.sequence
      this.sources = sources
      accepted = true
      return 'applied'
    } finally {
      if (!accepted) {
        store.revert(batch)
        if (this.currentStore === store) this.sequence = null
      }
    }
  }
}
