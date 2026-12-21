export type StateListener<State extends object> = (state: State, previous: State) => void
export type StateSelector<State extends object, Selected> = (state: State) => Selected
export type StateEquality<Selected> = (left: Selected, right: Selected) => boolean

/** Holds immutable UI state and notifies all or selected subscribers after changes. */
export class Store<State extends object> {
  private state: State
  private readonly listeners = new Set<StateListener<State>>()

  public constructor(initialState: State) {
    this.state = initialState
  }

  /** Returns the current state object. */
  public getState(): State {
    return this.state
  }

  /** Merges a state patch and publishes only when one of its values changes. */
  public setState(patch: Partial<State> | ((state: State) => Partial<State>)): void {
    const previous = this.state
    const values = typeof patch === 'function' ? patch(previous) : patch
    if (Object.keys(values).every((key) => Object.is(previous[key as keyof State], values[key as keyof State]))) return
    const next = { ...previous, ...values }
    this.state = next
    for (const listener of this.listeners) listener(next, previous)
  }

  /** Subscribes to every changed state object until the returned cleanup runs. */
  public subscribe(listener: StateListener<State>): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** Subscribes only when the selected value changes according to its equality function. */
  public subscribeTo<Selected>(
    selector: StateSelector<State, Selected>,
    listener: (selected: Selected, previous: Selected) => void,
    equality: StateEquality<Selected> = Object.is,
  ): () => void {
    let selected = selector(this.state)
    return this.subscribe((state) => {
      const next = selector(state)
      if (equality(selected, next)) return
      const previous = selected
      selected = next
      listener(next, previous)
    })
  }
}
