import type { Actor } from 'xstate'
import { invertMatrix } from 'ace'
import { documentItemId } from './presentation-reading'
import type { EditorPlayerPresentationFrame } from '../commands/editor-player-command-facade'
import type { EditorCoordinationBridge } from './editor-coordination-bridge'
import type { controllerMachine } from '../controller/controller-machine'
import type { EditorActionsFacade } from '../facades/editor-actions-facade'
import { editedSceneOf } from '../controller/edited-scene'
import { pointerSelectionSuspended } from '../controller/scene-tools'

type SceneSelectionCoordination = Pick<EditorCoordinationBridge, 'getSceneHost' | 'presentation'>

/** Resolves a rendered player item to its stable document identity. */
function resolveClickedItemId(target: Element, sceneItemIds: ReadonlySet<string>): string | null {
  const runtimeId = target.closest('[data-item-id]')?.getAttribute('data-item-id')
  if (runtimeId === undefined || runtimeId === null || runtimeId === '') return null
  const itemId = documentItemId(runtimeId) ?? runtimeId
  return sceneItemIds.has(itemId) ? itemId : null
}

/** What an element shows of itself: its opacity times those of its ancestors, up to the scene region. */
function effectiveOpacity(element: Element, region: Element): number {
  let opacity = 1
  for (let current: Element | null = element; current !== null; current = current.parentElement) {
    const value = getComputedStyle(current).opacity
    opacity *= value === '' ? 1 : Number(value)
    if (current === region) break
  }
  return opacity
}

/**
 * The items among `itemIds` that the author sees at the point, from the top of the stack down. An element that is
 * not shown (not entered yet, or gone) or that belongs to another story does not take the click that is meant for
 * what lies under it.
 */
function shownItemIdsAt(region: Element, itemIds: ReadonlySet<string>, clientX: number, clientY: number): string[] {
  if (typeof document.elementsFromPoint !== 'function') return []
  const shown = document.elementsFromPoint(clientX, clientY).flatMap((element) => {
    const runtimeId = element.getAttribute('data-item-id')
    if (!region.contains(element) || runtimeId === null || runtimeId === '') return []
    const itemId = documentItemId(runtimeId) ?? runtimeId
    return itemIds.has(itemId) && effectiveOpacity(element, region) > 0 ? [itemId] : []
  })
  return [...new Set(shown)]
}

/**
 * The item that follows the selected one in the stack under the pointer (the one that precedes it when going
 * backward), wrapping around. Without a selected item of the stack, the cycle starts at its top (its bottom
 * backward).
 */
function cycledItemId(stack: readonly string[], selectedId: string | null, backward: boolean): string | null {
  if (stack.length === 0) return null
  const index = selectedId === null ? -1 : stack.indexOf(selectedId)
  if (index === -1) return (backward ? stack.at(-1) : stack[0]) ?? null
  return stack[(index + (backward ? stack.length - 1 : 1)) % stack.length] ?? null
}

/** Resolves the unique item under the pointer from its current player pose when its DOM frame is inert. */
function resolvePresentedItemId(
  sceneRoot: HTMLElement,
  sceneItemIds: ReadonlySet<string>,
  clientX: number,
  clientY: number,
  presentation: EditorPlayerPresentationFrame | null,
): string | null {
  if (presentation === null) return null
  const bounds = sceneRoot.getBoundingClientRect()
  const width = sceneRoot.clientWidth
  const height = sceneRoot.clientHeight
  if (bounds.width <= 0 || bounds.height <= 0 || width <= 0 || height <= 0) return null

  const point = {
    x: (clientX - bounds.left) * width / bounds.width,
    y: (clientY - bounds.top) * height / bounds.height,
  }
  const hits = presentation.items.flatMap(({ itemId: runtimeId, pose }) => {
    const itemId = documentItemId(runtimeId)
    if (itemId === null || !sceneItemIds.has(itemId) || pose.localWidth <= 0 || pose.localHeight <= 0) return []
    const inverse = invertMatrix({ ...pose.matrix, e: pose.origin.x, f: pose.origin.y })
    if (inverse === null) return []
    const localX = inverse.a * point.x + inverse.c * point.y + inverse.e
    const localY = inverse.b * point.x + inverse.d * point.y + inverse.f
    return localX >= 0 && localX <= pose.localWidth && localY >= 0 && localY <= pose.localHeight
      ? [itemId]
      : []
  })
  return hits.length === 1 ? hits[0] ?? null : null
}

/** Creates the app's sole scene-pointer selection route for structural and move-presented items. */
export function createSceneSelectionHandler(
  controller: Actor<typeof controllerMachine>,
  actions: EditorActionsFacade,
  coordination: SceneSelectionCoordination,
): (event: PointerEvent) => void {
  return (event) => {
    const target = event.target
    if (!event.isPrimary || event.button !== 0 || !(target instanceof Element)
      || target.closest('#editor-scene-region') === null) return
    const snapshot = controller.getSnapshot()
    const context = snapshot.context
    if (pointerSelectionSuspended(snapshot)) return
    const inFrame = target.closest('[data-selection-frame], [data-selection-frame-creation]') !== null
    const itemTarget = target.closest('[data-item-id]')
    const onOverlay = itemTarget === null && target.closest('[data-editor-overlay]') !== null
    const scene = editedSceneOf(context)
    const region = target.closest('#editor-scene-region')!

    // Alt-click cycles through the items stacked under the pointer, the story blocks included: the block that
    // fills the scene never takes a plain click (it would answer every click in the empty), it is reached here.
    // Alt+Shift goes the other way. On the frame, only its body cycles: its handles keep their own Alt-click.
    if (event.altKey && (target.hasAttribute('data-selection-frame') || (!inFrame && !onOverlay))) {
      event.preventDefault()
      event.stopPropagation()
      if (scene === null) return
      const stack = shownItemIdsAt(region, new Set(scene.items.map((item) => item.id)), event.clientX, event.clientY)
      const selected = context.selection.itemIds.length === 1 ? context.selection.itemIds[0] ?? null : null
      const next = cycledItemId(stack, selected, event.shiftKey)
      if (next !== null) actions.selectItem([next])
      return
    }
    if (inFrame || onOverlay) return

    // A story block fills the whole space of its container: if its box took a plain click, it would answer
    // every click in the empty. It is selected by Alt-click, and from the timeline.
    const itemIds = new Set(scene?.items.filter((item) => item.type !== 'story').map((item) => item.id) ?? [])
    const clickedId = itemTarget === null ? null : resolveClickedItemId(itemTarget, itemIds)
    // The topmost element is taken only if it is shown: an item hidden at this time keeps its place in the stack.
    const shownClickedId = clickedId !== null && itemTarget !== null && effectiveOpacity(itemTarget, region) > 0 ? clickedId : null
    const itemId = scene === null ? null
      : shownClickedId
        ?? shownItemIdsAt(region, itemIds, event.clientX, event.clientY)[0]
        ?? (() => {
          const sceneRoot = coordination.getSceneHost()
          return sceneRoot === null ? null : resolvePresentedItemId(
            sceneRoot,
            itemIds,
            event.clientX,
            event.clientY,
            coordination.presentation.get(),
          )
        })()
        ?? clickedId
    if (itemId !== null) {
      // The item selection owns this hit even when the visible zone grid is above the player item.
      // Prevent the same press from also starting a zone trace on the grid background.
      event.stopPropagation()
      actions.selectItem([itemId])
      return
    }
    if (context.selection.itemIds.length > 0) actions.clearSelection()
  }
}
