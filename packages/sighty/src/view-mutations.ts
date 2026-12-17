import type { CodPlayEventime } from 'codplay'
import {
  findGraphViewByPath,
  getDirectGraphEntries,
  getGraphEntries,
} from './view-graph'
import { isAuthoredViewMap } from './navigation/graph-entries'
import type {
  SightyScenarioMutation,
  SightyViewMutation,
  SightyGraphView,
  SightyViewMap,
  SightyViewListEntry,
  SightyViewReference,
  SightyViewGraph,
} from './types'

/** Tells whether a mutation acts on the view graph, as opposed to the scene catalog. */
export function isViewMutation<SceneKey extends string, SlotName extends string>(
  mutation: SightyScenarioMutation<SceneKey, SlotName>,
): mutation is SightyViewMutation<SceneKey, SlotName> {
  return !mutation.kind.endsWith('-scene')
}

/**
 * Applies the view operations of an ordered list of author-facing mutations to
 * one structural copy of the view graph. The graph is copied once for the whole
 * list, and each operation sees the result of the previous ones. Scene
 * operations are applied to the catalog by their own module and are skipped here.
 */
export function applyViewMutations<SceneKey extends string, SlotName extends string>(
  graph: SightyViewGraph<SceneKey, SlotName>,
  mutations: readonly SightyScenarioMutation<SceneKey, SlotName>[],
): SightyViewGraph<SceneKey, SlotName> {
  const next = cloneGraph(graph)
  for (const mutation of mutations) {
    if (isViewMutation(mutation)) applyViewMutation(next, mutation)
  }
  return next
}

/** Applies one author-facing mutation in place to a graph that is already a private copy. */
function applyViewMutation<SceneKey extends string, SlotName extends string>(
  next: SightyViewGraph<SceneKey, SlotName>,
  mutation: SightyViewMutation<SceneKey, SlotName>,
): void {
  if (mutation.kind === 'add-view') {
    const parent = resolveMutationEntry(next, mutation.parent)
    if (parent === undefined) throw new Error('La vue parent de la mutation Sighty est introuvable ou ambiguë.')
    const childGraph = mutation.slot === undefined
      ? parent.view.view.views
      : parent.view.view.slots?.[mutation.slot]
    const addedView = { id: mutation.id, ...cloneView(mutation.view) }
    if (childGraph === undefined) {
      const created: SightyViewGraph<SceneKey, SlotName> = [addedView]
      replaceEntryViewGraph(next, parent.path, created, mutation.slot)
    } else if (isAuthoredViewMap(childGraph)) {
      if (childGraph.views[mutation.id] !== undefined) {
        throw new Error(`La vue Sighty « ${mutation.id} » existe déjà dans son graphe.`)
      }
      const updated = {
        ...childGraph,
        views: { ...childGraph.views, [mutation.id]: cloneView(mutation.view) },
      }
      replaceEntryViewGraph(next, parent.path, updated, mutation.slot)
    } else {
      if (childGraph.some((entry) => entry.id === mutation.id)) {
        throw new Error(`La vue Sighty « ${mutation.id} » existe déjà dans sa liste.`)
      }
      replaceEntryViewGraph(
        next,
        parent.path,
        [...(childGraph as readonly SightyViewListEntry<SceneKey, SlotName>[]), addedView],
        mutation.slot,
      )
    }
    return
  }

  const target = resolveMutationEntry(next, mutation.target)
  if (target === undefined) throw new Error('La vue ciblée par la mutation Sighty est introuvable ou ambiguë.')
  if (mutation.kind === 'remove-view') {
    removeEntry(next, target.path)
    return
  }
  if (mutation.kind === 'hide-view' || mutation.kind === 'show-view') {
    replaceEntry(next, target.path, { ...target.view, hidden: mutation.kind === 'hide-view' })
    return
  }
  if (mutation.kind === 'update-view') {
    replaceEntry(next, target.path, {
      ...target.view,
      ...mutation.patch,
      ...(mutation.patch.entry === undefined ? {} : { entry: cloneEntry(mutation.patch.entry) }),
    })
  }
}

/** Resolves a mutation reference without exposing an internal address publicly. */
function resolveMutationEntry<SceneKey extends string, SlotName extends string>(
  graph: SightyViewGraph<SceneKey, SlotName>,
  reference: SightyViewReference,
): { path: string; view: SightyGraphView<SceneKey, SlotName> } | undefined {
  if ('path' in reference) return findGraphViewByPath(graph, reference.path)
  const matches = getGraphEntries(graph).filter((entry) => entry.key === reference.label)
  return matches.length === 1 ? matches[0] : undefined
}

/** Clones graph containers while retaining executable author functions by reference. */
function cloneGraph<SceneKey extends string, SlotName extends string>(
  graph: SightyViewGraph<SceneKey, SlotName>,
): SightyViewGraph<SceneKey, SlotName> {
  if (!isAuthoredViewMap(graph)) {
    return graph.map((entry) => ({ ...cloneView(entry), id: entry.id }))
  }
  return {
    ...graph,
    views: Object.fromEntries(
      Object.entries((graph as SightyViewMap<SceneKey, SlotName>).views)
        .map(([key, view]) => [key, cloneView(view as SightyGraphView<SceneKey, SlotName>)]),
    ),
  } as SightyViewGraph<SceneKey, SlotName>
}

/** Clones one view and all child graph containers without executing it. */
function cloneView<SceneKey extends string, SlotName extends string>(
  view: SightyGraphView<SceneKey, SlotName>,
): SightyGraphView<SceneKey, SlotName> {
  return {
    ...view,
    ...(view.entry === undefined ? {} : { entry: cloneEntry(view.entry) }),
    ...(view.actions === undefined ? {} : { actions: { ...view.actions } }),
    ...(view.data === undefined ? {} : { data: { ...view.data } }),
    ...(view.coupling === undefined ? {} : {
      coupling: {
        ...view.coupling,
        commands: Object.fromEntries(
          Object.entries(view.coupling.commands).map(([eventName, command]) => [
            eventName,
            Array.isArray(command) ? [...command] : command,
          ]),
        ),
      },
    }),
    view: {
      ...view.view,
      ...(view.view.views === undefined ? {} : { views: cloneGraph(view.view.views) }),
      ...(view.view.slots === undefined ? {} : {
        slots: Object.fromEntries(
          Object.entries(view.view.slots)
            .map(([slot, child]) => [slot, cloneGraph(child as SightyViewGraph<SceneKey, SlotName>)]),
        ),
      }),
    },
  } as SightyGraphView<SceneKey, SlotName>
}

/** Copies entry declarations so mutations cannot share their event lists. */
function cloneEntry(
  entry: CodPlayEventime | readonly CodPlayEventime[],
): CodPlayEventime | readonly CodPlayEventime[] {
  if (Array.isArray(entry)) return entry.map(cloneEventime)
  return cloneEventime(entry as CodPlayEventime)
}

/** Copies one eventime and its nested declarations for a scenario snapshot. */
function cloneEventime(eventime: CodPlayEventime): CodPlayEventime {
  return {
    ...eventime,
    ...(eventime.data === undefined ? {} : { data: { ...eventime.data } }),
    ...(eventime.events === undefined ? {} : { events: eventime.events.map(cloneEventime) }),
  }
}

/** Replaces a view's direct child graph in a cloned graph tree. */
function replaceEntryViewGraph<SceneKey extends string, SlotName extends string>(
  graph: SightyViewGraph<SceneKey, SlotName>,
  path: string,
  childGraph: SightyViewGraph<SceneKey, SlotName>,
  slot: SlotName | undefined,
): void {
  const target = findGraphViewByPath(graph, path)
  if (target === undefined) throw new Error(`La vue parent Sighty « ${path} » est introuvable.`)
  const nextView = slot === undefined
    ? { ...target.view, view: { ...target.view.view, views: childGraph } }
    : {
        ...target.view,
        view: {
          ...target.view.view,
          slots: { ...(target.view.view.slots ?? {}), [slot]: childGraph },
        },
      }
  replaceEntry(graph, path, nextView as SightyGraphView<SceneKey, SlotName>)
}

type MutationEntryLocation<SceneKey extends string, SlotName extends string> = Readonly<{
  graph: SightyViewGraph<SceneKey, SlotName>
  key: string
  view: SightyGraphView<SceneKey, SlotName>
}>

/** Locates one mutable entry by walking the declared slot and child graph boundaries. */
function locateMutationEntry<SceneKey extends string, SlotName extends string>(
  graph: SightyViewGraph<SceneKey, SlotName>,
  path: string,
): MutationEntryLocation<SceneKey, SlotName> | undefined {
  const segments = path.split('/').filter(Boolean)
  if (segments.length === 0) return undefined
  const key = segments.shift()!
  const direct = getDirectGraphEntries(graph).find((entry) => entry.key === key)
  if (direct === undefined) return undefined
  if (segments.length === 0) return { graph, key, view: direct.view }

  const childPath = segments.join('/')
  for (const [slotName, child] of Object.entries(direct.view.view.slots ?? {}) as [SlotName, SightyViewGraph<SceneKey, SlotName>][]) {
    if (childPath === slotName || childPath.startsWith(`${slotName}/`)) {
      return locateMutationEntry(child, childPath.slice(slotName.length + 1))
    }
  }
  if (direct.view.view.views !== undefined) {
    return locateMutationEntry(direct.view.view.views, childPath)
  }
  return undefined
}

/** Replaces one view in a mutable structural clone at its stable graph path. */
function replaceEntry<SceneKey extends string, SlotName extends string>(
  graph: SightyViewGraph<SceneKey, SlotName>,
  path: string,
  replacement: SightyGraphView<SceneKey, SlotName>,
): void {
  const segments = path.split('/').filter(Boolean)
  if (segments.length === 0) throw new Error('Une mutation ne peut pas remplacer la racine du graphe Sighty.')
  const location = locateMutationEntry(graph, path)
  if (location === undefined) throw new Error(`La vue Sighty « ${path} » est introuvable.`)
  if (Array.isArray(location.graph)) {
    const index = location.graph.findIndex((entry) => entry.id === location.key)
    if (index >= 0) {
      const current = location.graph[index]
      ;(location.graph as SightyGraphView<SceneKey, SlotName>[])[index] = {
        ...replacement,
        id: current.id,
      } as SightyGraphView<SceneKey, SlotName>
    }
    return
  }
  ;(location.graph as { views: Record<string, SightyGraphView<SceneKey, SlotName>> }).views[location.key] = replacement
}

/** Removes one view from a cloned graph and leaves its parent graph valid. */
function removeEntry<SceneKey extends string, SlotName extends string>(
  graph: SightyViewGraph<SceneKey, SlotName>,
  path: string,
): void {
  const segments = path.split('/').filter(Boolean)
  if (segments.length === 0) throw new Error('Une mutation ne peut pas supprimer la racine du graphe Sighty.')
  const location = locateMutationEntry(graph, path)
  if (location === undefined) throw new Error(`La vue Sighty « ${path} » est introuvable.`)
  if (Array.isArray(location.graph)) {
    const index = location.graph.findIndex((entry) => entry.id === location.key)
    if (index >= 0) (location.graph as SightyGraphView<SceneKey, SlotName>[]).splice(index, 1)
    return
  }
  const map = location.graph as { start: string; views: Record<string, SightyGraphView<SceneKey, SlotName>> }
  if (map.start === location.key) throw new Error(`La vue de départ Sighty « ${location.key} » ne peut pas être supprimée.`)
  delete map.views[location.key]
}
