/**
 * A small observable state holder: the state, the way it changes, and who follows it. One class for
 * every part of the editor that keeps a state several others read or follow, instead of a listener
 * set and a notify loop written again each time.
 */
export class Store<State extends object> {
  private state: State
  private readonly listeners = new Set<(state: State, previous: State) => void>()

  constructor(initial: State) {
    this.state = initial
  }

  /** The current state; it is replaced, never mutated, so a value read from it stays valid. */
  getState(): State {
    return this.state
  }

  /**
   * Merges a change into the state, given as a partial state or as a function of the current one, and
   * notifies the followers once. Nothing happens, and nobody is notified, when no key of the change
   * differs from the current state.
   */
  setState(change: Partial<State> | ((state: State) => Partial<State>)): void {
    const previous = this.state
    const partial = typeof change === 'function' ? change(previous) : change
    const changed = (Object.keys(partial) as Array<keyof State>).some((key) => !Object.is(previous[key], partial[key]))
    if (!changed) return
    this.state = { ...previous, ...partial }
    for (const listener of [...this.listeners]) listener(this.state, previous)
  }

  /** Follows every change of the state; returns what stops it. */
  subscribe(listener: (state: State, previous: State) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Follows one part of the state: the listener runs only when the selected value changes. Returns what stops it. */
  subscribeTo<Selected>(select: (state: State) => Selected, listener: (selected: Selected, previous: Selected) => void): () => void {
    return this.subscribe((state, previous) => {
      const selected = select(state)
      const before = select(previous)
      if (!Object.is(selected, before)) listener(selected, before)
    })
  }
}
