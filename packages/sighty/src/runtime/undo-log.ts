/** One step that undoes a change, possibly after an asynchronous action. */
type Undo = () => void | Promise<void>

/**
 * Remembers what one attempt introduced so that a failed attempt can undo
 * exactly that, instead of every table being copied before every request.
 *
 * Two kinds of steps are recorded while an attempt is open:
 * - an _undo_ puts back what a change replaced; undos run in reverse order if
 *   the attempt fails and are dropped if it succeeds;
 * - a _commit effect_ is a change that cannot be taken back (releasing a
 *   resource address, destroying a replaced occurrence); it is held until the
 *   attempt succeeds and dropped if it fails, so a failed attempt never loses
 *   something it could not give back.
 *
 * While no attempt is open, recording an undo does nothing and a commit effect
 * runs at once: code outside a mutation behaves as if there were no log.
 */
export class RuntimeUndoLog {
  /** Undo steps of the open attempt, oldest first; undefined while no attempt is open. */
  private undos: Undo[] | undefined
  /** Effects held until the open attempt succeeds, oldest first. */
  private effects: (() => void)[] = []

  /** Tells whether an attempt is open. */
  get isOpen(): boolean {
    return this.undos !== undefined
  }

  /** Opens an attempt; two attempts never overlap because operations are serialized. */
  begin(): void {
    if (this.undos !== undefined) throw new Error('Une tentative Sighty est déjà ouverte.')
    this.undos = []
    this.effects = []
  }

  /** Records the step that undoes a change just made; ignored while no attempt is open. */
  record(undo: Undo): void {
    this.undos?.push(undo)
  }

  /** Holds an irreversible effect until the attempt succeeds, or runs it now when none is open. */
  onCommit(effect: () => void): void {
    if (this.undos === undefined) {
      effect()
      return
    }
    this.effects.push(effect)
  }

  /** Closes the attempt as successful: runs the held effects and forgets the undos. */
  commit(): void {
    const effects = this.effects
    this.undos = undefined
    this.effects = []
    for (const effect of effects) effect()
  }

  /** Closes the attempt without undoing or committing anything, when the runtime was destroyed meanwhile. */
  abandon(): void {
    this.undos = undefined
    this.effects = []
  }

  /**
   * Closes the attempt as failed: runs the undos from the latest to the
   * oldest and forgets the held effects. A failing undo does not stop the
   * others; the first error is thrown once all have run.
   */
  async rollback(): Promise<void> {
    const undos = this.undos ?? []
    this.undos = undefined
    this.effects = []
    let failure: unknown
    for (const undo of undos.reverse()) {
      try {
        await undo()
      } catch (error: unknown) {
        failure ??= error
      }
    }
    if (failure !== undefined) throw failure
  }
}
