export type StateListener<State extends object> = (state: State, previous: State) => void
export type StateSelector<State extends object, Selected> = (state: State) => Selected
export type StateEquality<Selected> = (left: Selected, right: Selected) => boolean

/** Holds immutable UI state and notifies all or selected subscribers after changes. */
export class Store<State extends object> {
  /** Current immutable snapshot published to subscribers. */
  private state: State
  /** Listeners in registration order. */
  private readonly listeners = new Set<StateListener<State>>()

  /** Starts the store with the caller's initial snapshot. */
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
    const subscription = new SelectedStateSubscription(this.state, selector, listener, equality)
    return this.subscribe(subscription.publish)
  }
}

/** Remembers the last value delivered to one subscription. */
class SelectedStateSubscription<State extends object, Selected> {
  /** Projection from the last notification, or from the initial snapshot. */
  private selected: Selected

  /** Selects the projection this subscription observes. */
  private readonly selector: StateSelector<State, Selected>
  /** Receives notifications when the projection changes. */
  private readonly listener: (selected: Selected, previous: Selected) => void
  /** Determines whether two projections are equivalent. */
  private readonly equality: StateEquality<Selected>

  /** Captures the initial projection and the caller's notification policy. */
  public constructor(
    initialState: State,
    selector: StateSelector<State, Selected>,
    listener: (selected: Selected, previous: Selected) => void,
    equality: StateEquality<Selected>,
  ) {
    this.selector = selector
    this.listener = listener
    this.equality = equality
    this.selected = this.selector(initialState)
  }

  /** Updates the subscriber's projection before delivering a changed value. */
  public readonly publish = (state: State): void => {
    const next = this.selector(state)
    if (this.equality(this.selected, next)) return
    const previous = this.selected
    this.selected = next
    this.listener(next, previous)
  }
}
