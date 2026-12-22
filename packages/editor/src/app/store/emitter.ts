/**
 * One event channel: who listens, and the announcement of what happened. For what is said once, not
 * for a state that is kept and read (that is `Store`).
 */
export class Emitter<Args extends unknown[] = []> {
  private readonly listeners = new Set<(...args: Args) => void>()

  /** Listens to every announcement; returns what stops it. */
  on(listener: (...args: Args) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Tells every listener, those that stop listening meanwhile included until their turn is over. */
  emit(...args: Args): void {
    for (const listener of [...this.listeners]) listener(...args)
  }

  /** Forgets every listener. */
  clear(): void {
    this.listeners.clear()
  }
}
