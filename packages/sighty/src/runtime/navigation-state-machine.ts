import type { ActiveComposition } from '../navigation/types'

/** Names the internal phases that govern composition-changing admissions. */
export type RuntimeNavigationPhase = 'ready' | 'changing'

/** Names the life-cycle phases of one runtime. */
export type RuntimeLifecyclePhase = 'created' | 'initialized' | 'destroyed'

/** Identifies one reserved composition-changing admission. */
export type RuntimeTransitionLease = Readonly<{
  id: number
}>

/**
 * Owns the state of one runtime: the phases, in two independent regions (its
 * life cycle and the admission of composition-changing intents), and its data,
 * the active composition and the context. No other class assigns any of it; each asks for the transition
 * it needs.
 */
export class RuntimeNavigationStateMachine<SceneKey extends string, SlotName extends string> {
  /** Life-cycle region: `destroyed` is final. */
  private lifecycle: RuntimeLifecyclePhase = 'created'
  /** Admission region: whether a composition-changing intent holds the reservation. */
  private phase: RuntimeNavigationPhase = 'ready'
  /** Identifier of the next reservation. */
  private nextLeaseId = 1
  /** Reservation currently held, if any. */
  private activeLease: RuntimeTransitionLease | undefined
  /** Active composition: the current navigation state. */
  private activeComposition: ActiveComposition<SceneKey, SlotName>
  /** Context the host supplied at construction, restored by a reset. */
  private readonly initialContext: Readonly<Record<string, unknown>>
  /** Context read by guards and actions. */
  private currentContext: Readonly<Record<string, unknown>>

  /** Creates the machine of one runtime with its empty composition and its initial context. */
  constructor(
    composition: ActiveComposition<SceneKey, SlotName>,
    context: Readonly<Record<string, unknown>>,
  ) {
    this.activeComposition = composition
    this.initialContext = { ...context }
    this.currentContext = { ...context }
  }

  /** Reports whether the runtime was initialized and is not destroyed. */
  get initialized(): boolean {
    return this.lifecycle === 'initialized'
  }

  /** Reports whether the runtime was destroyed. */
  get destroyed(): boolean {
    return this.lifecycle === 'destroyed'
  }

  /** Returns the active composition. It is replaced as a whole, never edited in place. */
  get composition(): ActiveComposition<SceneKey, SlotName> {
    return this.activeComposition
  }

  /** Returns the context read by guards and actions. */
  get context(): Readonly<Record<string, unknown>> {
    return this.currentContext
  }

  /** Moves a created runtime to the initialized phase; a destroyed runtime stays destroyed. */
  markInitialized(): void {
    if (this.lifecycle === 'created') this.lifecycle = 'initialized'
  }

  /** Moves an initialized runtime back to the created phase after a failure; a destroyed runtime stays destroyed. */
  markCreated(): void {
    if (this.lifecycle === 'initialized') this.lifecycle = 'created'
  }

  /** Moves the runtime to the destroyed phase, from which no command leaves. */
  destroy(): void {
    this.lifecycle = 'destroyed'
  }

  /** Reserves the changing phase for one transition intent, if it is available. */
  acquireTransition(): RuntimeTransitionLease | undefined {
    if (this.phase !== 'ready') return undefined
    const lease = { id: this.nextLeaseId }
    this.nextLeaseId += 1
    this.phase = 'changing'
    this.activeLease = lease
    return lease
  }

  /** Releases a transition reservation only when it belongs to the current intent. */
  releaseTransition(lease: RuntimeTransitionLease): void {
    if (this.activeLease?.id !== lease.id) return
    this.activeLease = undefined
    this.phase = 'ready'
  }

  /** Publishes one composition; its revision never decreases. */
  commitComposition(next: ActiveComposition<SceneKey, SlotName>): void {
    if (next.revision < this.activeComposition.revision) {
      throw new Error(
        `La révision de la composition Sighty ne peut pas décroître : de ${this.activeComposition.revision} à ${next.revision}.`,
      )
    }
    this.activeComposition = next
  }

  /** Publishes an empty composition of the next revision. */
  clearComposition(layoutPath: string): void {
    this.activeComposition = {
      revision: this.activeComposition.revision + 1,
      layoutPath,
      selections: new Map(),
    }
  }

  /** Puts back an earlier composition, whatever its revision: the undo of a failed change. */
  restoreComposition(previous: ActiveComposition<SceneKey, SlotName>): void {
    this.activeComposition = previous
  }

  /** Merges a host update into the context. */
  patchContext(patch: Readonly<Record<string, unknown>>): void {
    this.currentContext = { ...this.currentContext, ...patch }
  }

  /** Puts the context back to the value the host supplied at construction. */
  resetContext(): void {
    this.currentContext = { ...this.initialContext }
  }

  /** Puts back an earlier context: the undo of a failed change. */
  restoreContext(previous: Readonly<Record<string, unknown>>): void {
    this.currentContext = previous
  }
}
