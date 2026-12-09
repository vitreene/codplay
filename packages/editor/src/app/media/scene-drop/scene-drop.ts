import type { Actor } from 'xstate'
import type { BridgeHandle } from '../../bridges/types'
import { creationDisabledReason } from '../../commands/item-creation/creation-availability'
import type { controllerMachine } from '../../controller/controller-machine'
import type { EditorActionsFacade } from '../../facades/editor-actions-facade'
import type { MediaCatalogue } from '../media-catalogue'
import { MEDIA_DRAG_TYPE } from '../media-config'
import type { StoredMedia } from '../media-types'
import { mediaDropPlacement } from './drop-placement'
import { editedSceneOf } from '../../controller/edited-scene'

/** Class of the scene frame while it accepts the media being dragged over it. */
export const SCENE_MEDIA_DROP_CLASS = 'editor-scene--media-drop'

/** Shown when several files are dropped on the scene, which places one media at a time for now. */
const SEVERAL_FILES_MESSAGE = 'Déposer un seul fichier à la fois sur la scène.'

type SceneDropOptions = Readonly<{
  /** The scene frame, the root frame the drop point is measured in. */
  host: HTMLElement
  controller: Actor<typeof controllerMachine>
  actions: EditorActionsFacade
  catalogue: MediaCatalogue
  /** Reads the author playhead, where the new item is born. */
  getAuthorTimeMs: () => number
}>

/**
 * Lets the author drop a media on the scene: one dragged from the media bin, or one file from the
 * desktop, which is imported first. The drop creates an item like any other creation: the facade
 * places it by the selection, and the drop point only places what the root places freely.
 */
export function createSceneDrop({ host, controller, actions, catalogue, getAuthorTimeMs }: SceneDropOptions): BridgeHandle {
  /** Tells whether a drag carries a media of the bin or files, and the scene can receive an item now. */
  const accepts = (transfer: DataTransfer | null): transfer is DataTransfer => {
    if (transfer === null) return false
    const types = Array.from(transfer.types)
    return (types.includes(MEDIA_DRAG_TYPE) || types.includes('Files')) && creationDisabledReason(controller.getSnapshot()) === null
  }

  const onDragOver = (event: DragEvent): void => {
    if (!accepts(event.dataTransfer)) return
    event.preventDefault()
    event.dataTransfer.dropEffect = 'copy'
    host.classList.add(SCENE_MEDIA_DROP_CLASS)
  }

  const onDragLeave = (event: DragEvent): void => {
    // Moving over a child of the frame also leaves the frame: the drag is still above it.
    if (event.relatedTarget instanceof Node && host.contains(event.relatedTarget)) return
    host.classList.remove(SCENE_MEDIA_DROP_CLASS)
  }

  const onDrop = (event: DragEvent): void => {
    host.classList.remove(SCENE_MEDIA_DROP_CLASS)
    const transfer = event.dataTransfer
    const frame = host.getBoundingClientRect()
    if (!accepts(transfer) || frame.width <= 0) return
    event.preventDefault()
    const point = { x: (event.clientX - frame.left) * 100 / frame.width, y: (event.clientY - frame.top) * 100 / frame.width }
    void placeDropped(transfer, point, frame.height * 100 / frame.width)
  }

  /** Finds or imports the dropped media, then creates its item. */
  async function placeDropped(transfer: DataTransfer, point: { x: number; y: number }, sceneHeightCqw: number): Promise<void> {
    const sceneId = editedSceneOf(controller.getSnapshot().context)!.id
    const media = await droppedMedia(transfer, sceneId)
    if (media === undefined || media.kind === 'audio') return
    // The import takes time: the author may have started playing or changed scene meanwhile.
    const { context } = controller.getSnapshot()
    const scene = editedSceneOf(context)
    if (creationDisabledReason(controller.getSnapshot()) !== null || scene?.id !== sceneId) return
    actions.createItem({
      type: media.kind,
      media,
      introTimeMs: getAuthorTimeMs(),
      ...mediaDropPlacement({ scene, selectedItemIds: context.selection.itemIds, media, point, sceneHeightCqw }),
    })
  }

  /** The media dragged from the bin, or the one a dropped file becomes once imported. */
  async function droppedMedia(transfer: DataTransfer, sceneId: string): Promise<StoredMedia | undefined> {
    const files = Array.from(transfer.files)
    if (files.length === 0) return catalogue.getState().media.find((candidate) => candidate.id === transfer.getData(MEDIA_DRAG_TYPE))
    if (files.length > 1) {
      catalogue.addError({ name: '', message: SEVERAL_FILES_MESSAGE })
      return undefined
    }
    return (await catalogue.importFiles(sceneId, files))[0]
  }

  host.addEventListener('dragover', onDragOver)
  host.addEventListener('dragleave', onDragLeave)
  host.addEventListener('drop', onDrop)
  return {
    destroy() {
      host.removeEventListener('dragover', onDragOver)
      host.removeEventListener('dragleave', onDragLeave)
      host.removeEventListener('drop', onDrop)
      host.classList.remove(SCENE_MEDIA_DROP_CLASS)
    },
  }
}
