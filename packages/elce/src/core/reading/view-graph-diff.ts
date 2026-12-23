import type { SightyGraphView, SightyViewGraph, SightyViewMutation } from '@codplay/sighty'

/** Compares two authored values by their serialized form; actions and scopes hold only data and keys. */
function sameValue(first: unknown, second: unknown): boolean {
  return JSON.stringify(first) === JSON.stringify(second)
}

/**
 * Turns the difference between two view graphs into the view mutations that move a running
 * Sighty scenario from the first to the second, so a gesture touches only the views it changes.
 * It states only differences a mutation can express: a changed graph scope (start, access
 * conditions, default route), a changed scene or slot set of a view, a removed view field or a
 * list graph make it answer `undefined`, and the caller rebuilds the whole scenario.
 */
export class ViewGraphDiff<SceneKey extends string, SlotName extends string> {
  /** The mutations found so far, in an order where every parent exists before its children. */
  private readonly mutations: SightyViewMutation<SceneKey, SlotName>[] = []

  /** Returns the mutations from `previous` to `next`, or `undefined` when some difference cannot be expressed. */
  public static between<SceneKey extends string, SlotName extends string>(
    previous: SightyViewGraph<SceneKey, SlotName>,
    next: SightyViewGraph<SceneKey, SlotName>,
  ): readonly SightyViewMutation<SceneKey, SlotName>[] | undefined {
    const diff = new ViewGraphDiff<SceneKey, SlotName>()
    return diff.diffGraph(previous, next, undefined, undefined) ? diff.mutations : undefined
  }

  /** Compares the views of two graphs that belong to the same slot (or `views`) of the same parent view. */
  private diffGraph(
    previous: SightyViewGraph<SceneKey, SlotName>,
    next: SightyViewGraph<SceneKey, SlotName>,
    parentPath: string | undefined,
    slot: SlotName | undefined,
  ): boolean {
    if (Array.isArray(previous) || Array.isArray(next)) return false
    const { views: previousViews, ...previousScope } = previous as Exclude<SightyViewGraph<SceneKey, SlotName>, readonly unknown[]>
    const { views: nextViews, ...nextScope } = next as Exclude<SightyViewGraph<SceneKey, SlotName>, readonly unknown[]>
    if (!sameValue(previousScope, nextScope)) return false
    const viewPath = (id: string): string => [parentPath, slot, id].filter((part) => part !== undefined).join('/')
    for (const id of Object.keys(previousViews)) {
      if (!(id in nextViews)) this.mutations.push({ kind: 'remove-view', target: { path: viewPath(id) } })
    }
    for (const [id, view] of Object.entries(nextViews)) {
      if (id in previousViews) continue
      if (parentPath === undefined) return false
      this.mutations.push({ kind: 'add-view', parent: { path: parentPath }, id, view, ...(slot === undefined ? {} : { slot }) })
    }
    return Object.entries(nextViews).every(([id, view]) => !(id in previousViews) || this.diffView(previousViews[id]!, view, viewPath(id)))
  }

  /** Compares two versions of one view: its nested graphs first, then its own fields. */
  private diffView(previous: SightyGraphView<SceneKey, SlotName>, next: SightyGraphView<SceneKey, SlotName>, path: string): boolean {
    const { view: previousContent, ...previousFields } = previous
    const { view: nextContent, ...nextFields } = next
    if (previousContent.scene !== nextContent.scene) return false
    const previousSlots: Partial<Record<SlotName, SightyViewGraph<SceneKey, SlotName>>> = previousContent.slots ?? {}
    const nextSlots: Partial<Record<SlotName, SightyViewGraph<SceneKey, SlotName>>> = nextContent.slots ?? {}
    const slotNames = Object.keys(nextSlots) as SlotName[]
    if (slotNames.length !== Object.keys(previousSlots).length || slotNames.some((name) => !(name in previousSlots))) return false
    for (const name of slotNames) {
      const previousGraph = previousSlots[name]
      const nextGraph = nextSlots[name]
      if (previousGraph === undefined || nextGraph === undefined || !this.diffGraph(previousGraph, nextGraph, path, name)) return false
    }
    if ((previousContent.views === undefined) !== (nextContent.views === undefined)) return false
    if (previousContent.views !== undefined && nextContent.views !== undefined
      && !this.diffGraph(previousContent.views, nextContent.views, path, undefined)) return false
    if (Object.keys(previousFields).some((key) => !(key in nextFields))) return false
    const changedFields = Object.fromEntries(
      Object.entries(nextFields).filter(([key, value]) => !sameValue(previousFields[key as keyof typeof previousFields], value)),
    )
    if (Object.keys(changedFields).length > 0) this.mutations.push({ kind: 'update-view', target: { path }, patch: changedFields })
    return true
  }
}
