/** Serializes confirmed reads and retains the most recent revision requested during a read. */
export class ProjectRevisionFollower {
  /** Stops the read loop when its owning project is released. */
  private active = true
  /** Whether a confirmed read loop is already running. */
  private reading = false
  /** A revision to confirm, or null when the reader must reconcile without a known revision. */
  private pendingRevision: number | null | undefined

  /** Returns whether the reader now holds an edit grant. */
  private readonly hasGrant: () => boolean
  /** Returns the last complete document revision loaded into the cache. */
  private readonly cachedRevision: () => number | null
  /** Reads the current confirmed server revision. */
  private readonly refresh: () => Promise<unknown>

  /** Receives the access policy, last cached revision, and confirmed read of the active reader. */
  public constructor(
    hasGrant: () => boolean,
    cachedRevision: () => number | null,
    refresh: () => Promise<unknown>,
  ) {
    this.hasGrant = hasGrant
    this.cachedRevision = cachedRevision
    this.refresh = refresh
  }

  /** Reconciles changes published while the page was hidden. */
  public readonly onVisibilityChange = (): void => {
    void this.read(null)
  }

  /** Coalesces notifications before starting or reusing the current read loop. */
  public async read(revision: number | null): Promise<void> {
    if (!this.active || this.hasGrant()) return
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
    this.pendingRevision = revision === null || this.pendingRevision === null
      ? null : Math.max(this.pendingRevision ?? revision, revision)
    if (this.reading) return
    this.reading = true
    while (this.active && !this.hasGrant() && this.pendingRevision !== undefined) {
      const requestedRevision = this.pendingRevision
      this.pendingRevision = undefined
      const cachedRevision = this.cachedRevision()
      if (requestedRevision !== null && cachedRevision !== null && requestedRevision <= cachedRevision) continue
      await this.refresh().catch((error: unknown) => {
        if (this.active) console.warn('La lecture du projet Elcé a échoué.', error)
      })
    }
    this.reading = false
  }

  /** Stops processing notifications after the coordinator removes its listeners. */
  public stop(): void {
    this.active = false
  }
}
