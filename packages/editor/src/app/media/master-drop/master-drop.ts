import type { Actor } from 'xstate'
import type { controllerMachine } from '../../controller/controller-machine'
import type { EditorActionsFacade } from '../../facades/editor-actions-facade'
import { LAYOUT_STORY_ID } from '../../../story-model/constants'
import type { MediaCatalogue } from '../media-catalogue'
import { mediaFormatOf, SOUND_DRAG_TYPE } from '../media-config'
import type { StoredMedia } from '../media-types'

/** Shown when what is dropped on the master track is not a sound. */
const SOUND_ONLY_MESSAGE = 'Seul un son se pose sur la piste master.'
/** Shown when several files are dropped, which the master track takes one at a time for now. */
const SEVERAL_FILES_MESSAGE = 'Déposer un seul fichier à la fois sur la piste master.'

type MasterDropOptions = Readonly<{
  controller: Actor<typeof controllerMachine>
  actions: EditorActionsFacade
  catalogue: MediaCatalogue
}>

/** What the timeline asks of the app to let a sound be dropped on its master track. */
export type MasterDrop = Readonly<{
  /** True while the layout is edited: the master track is part of what the timeline shows, even empty. */
  available: () => boolean
  /** Tells whether a drag carries a sound of the bin or files, and the master track can receive it now. */
  accepts: (transfer: DataTransfer) => boolean
  /** Finds or imports the dropped sound, then lays it on the master track. */
  drop: (transfer: DataTransfer) => void
}>

/**
 * The drop of a sound on the master track: one dragged from the media bin, or one file from the
 * desktop, which the catalogue imports and analyzes first. The sound is then laid by the facade,
 * which gives the scene its duration.
 */
export function createMasterDrop({ controller, actions, catalogue }: MasterDropOptions): MasterDrop {
  const available = (): boolean => {
    const { scene, editedStoryId } = controller.getSnapshot().context
    return scene !== null && (editedStoryId === null || editedStoryId === LAYOUT_STORY_ID)
  }

  /** True while the master track can receive a sound: the layout is edited, nothing plays, the track is empty. */
  const enabled = (): boolean => {
    const snapshot = controller.getSnapshot()
    return available() && snapshot.context.sceneSwitch === null && !snapshot.matches('playing')
      && snapshot.context.scene!.masterTrack === undefined
  }

  const accepts = (transfer: DataTransfer): boolean => {
    const types = Array.from(transfer.types)
    return enabled() && (types.includes(SOUND_DRAG_TYPE) || types.includes('Files'))
  }

  const drop = (transfer: DataTransfer): void => {
    void layDropped(transfer, controller.getSnapshot().context.scene!.id)
  }

  /** Finds or imports the dropped sound, waits for its analysis, then lays it unless the scene changed meanwhile. */
  async function layDropped(transfer: DataTransfer, sceneId: string): Promise<void> {
    const files = Array.from(transfer.files)
    const media = files.length === 0 ? knownMedia(transfer.getData(SOUND_DRAG_TYPE)) : await importedMedia(files, sceneId)
    if (media === undefined) return
    const analysis = await catalogue.getAnalysis(media.id)
    if (analysis === null) {
      // An import reports its own failed analysis; a sound of the bin that was never analyzed has not said so yet.
      if (files.length === 0) catalogue.addError({ name: media.name, message: `Son sans analyse : ${media.name}` })
      return
    }
    // The import and the analysis take time: the author may have started playing or changed scene meanwhile.
    if (!enabled() || controller.getSnapshot().context.scene?.id !== sceneId) return
    actions.placeMaster(media, Math.round(analysis.waveform.durationSec * 1000))
  }

  /** The sound of the bin the drag carries; nothing when the bin does not know it. */
  function knownMedia(mediaId: string): StoredMedia | undefined {
    return catalogue.getState().media.find((candidate) => candidate.id === mediaId && candidate.kind === 'audio')
  }

  /** The sound a dropped file becomes once imported; a file that is not a sound is refused before any import. */
  async function importedMedia(files: readonly File[], sceneId: string): Promise<StoredMedia | undefined> {
    const [file] = files
    if (files.length > 1) catalogue.addError({ name: '', message: SEVERAL_FILES_MESSAGE })
    else if (mediaFormatOf(file!.name)?.kind !== 'audio') catalogue.addError({ name: file!.name, message: SOUND_ONLY_MESSAGE })
    else return (await catalogue.importFiles(sceneId, files))[0]
    return undefined
  }

  return { available, accepts, drop }
}
