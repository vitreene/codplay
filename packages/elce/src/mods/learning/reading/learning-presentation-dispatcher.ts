/** Context key under which the player lends its presentation dispatcher to the scenario actions. */
export const ELCE_PRESENTATION_DISPATCHER_CONTEXT_KEY = 'elcePresentationDispatcher'

/** The state every entry of a scope shows until it is sent another one. */
export type PresentationBaseline = 'authored' | 'locked'

/**
 * Remembers the presentation state each scene occurrence already shows, so a
 * refresh sends only the entries whose state changed.
 *
 * Every event sent to a CodPlay scene is kept in the scene's event log and
 * re-materializes the whole scene: sending one event per menu entry costs
 * entries × persos, and the log grows at each refresh. A refresh that sends
 * only what changed costs the number of changes instead of the document size.
 * A scope (one story of one occurrence) can be put in a common baseline by one
 * broadcast event; an entry never sent then shows the baseline.
 *
 * The memory is valid while the occurrence keeps its event log: it lives as long
 * as the player and the owner forgets a scene key whenever that scene is replaced.
 */
export class LearningPresentationDispatcher {
  /** Last event sent per entry group, by scene key then by scope and group. */
  private readonly sent = new Map<string, Map<string, string>>()
  /** Last visible title per entry, retained when a broadcast replaces access states. */
  private readonly titles = new Map<string, Map<string, string>>()
  /** Baseline each scope was last put in, by scene key then by scope. */
  private readonly baselines = new Map<string, Map<string, PresentationBaseline>>()

  /** Puts a scope in a baseline with one broadcast, unless it already is in it; its entries are then unknown. */
  public async setBaseline(
    sceneKey: string,
    scope: string,
    baseline: PresentationBaseline,
    broadcast: () => Promise<void>,
  ): Promise<void> {
    const baselines = this.baselines.get(sceneKey) ?? new Map<string, PresentationBaseline>()
    if ((baselines.get(scope) ?? 'authored') === baseline) return
    await broadcast()
    baselines.set(scope, baseline)
    this.baselines.set(sceneKey, baselines)
    const states = this.sent.get(sceneKey)
    if (states === undefined) return
    const scopePrefix = `${scope}|`
    for (const group of [...states.keys()]) {
      if (group.startsWith(scopePrefix) && !group.startsWith(`${scopePrefix}chapter-title:`)) states.delete(group)
    }
  }

  /** Reads the baseline a scope shows. */
  public baselineOf(sceneKey: string, scope: string): PresentationBaseline {
    return this.baselines.get(sceneKey)?.get(scope) ?? 'authored'
  }

  /**
   * Sends one entry state unless the occurrence already shows it.
   * `isBaselineState` tells that the state equals the scope's baseline,
   * which an entry never sent already shows.
   */
  public async sendIfChanged(
    sceneKey: string,
    scope: string,
    entry: string,
    eventime: Readonly<{ name: string; data?: unknown }>,
    isBaselineState: boolean,
    send: () => Promise<void>,
  ): Promise<void> {
    const group = `${scope}|${entry}`
    const serialized = JSON.stringify(eventime)
    const states = this.sent.get(sceneKey) ?? new Map<string, string>()
    const titles = this.titles.get(sceneKey) ?? new Map<string, string>()
    const title = titleOf(eventime.data)
    const titleChanged = title !== undefined && titles.has(group) && titles.get(group) !== title
    const previous = states.get(group)
    if (previous === serialized) return
    if (previous === undefined && isBaselineState && !titleChanged) {
      states.set(group, serialized)
      this.sent.set(sceneKey, states)
      if (title !== undefined) {
        titles.set(group, title)
        this.titles.set(sceneKey, titles)
      }
      return
    }
    await send()
    states.set(group, serialized)
    this.sent.set(sceneKey, states)
    if (title !== undefined) {
      titles.set(group, title)
      this.titles.set(sceneKey, titles)
    }
  }

  /** Forgets what a scene shows: its occurrences were replaced and show the authored state again. */
  public forget(sceneKey: string): void {
    this.sent.delete(sceneKey)
    this.titles.delete(sceneKey)
    this.baselines.delete(sceneKey)
  }
}

/** Reads the optional plain title carried by one existing presentation event. */
function titleOf(data: unknown): string | undefined {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return undefined
  if (!('content' in data) || typeof data.content !== 'string') return undefined
  return data.content
}
