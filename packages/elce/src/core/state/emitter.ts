/** Sends one-time notifications to current listeners without storing event state. */
export class Emitter<Event> {
  /** Callbacks currently registered to receive emitted events. */
  private readonly listeners = new Set<(event: Event) => void>()

  /** Publishes one event to every listener currently subscribed. */
  public emit(event: Event): void {
    for (const listener of this.listeners) listener(event)
  }

  /** Subscribes to future events until the returned cleanup runs. */
  public subscribe(listener: (event: Event) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
}
