import type { SightyRuntimeApi } from '@codplay/sighty'
import type { CodPlayInstance } from 'codplay'
import {
  ELCE_CAROUSEL_AUTO_START_EVENT,
  ELCE_CAROUSEL_TIMER_EVENT,
  ELCE_CAROUSEL_MEDIA_ERROR_EVENT,
  ELCE_CAROUSEL_MEDIA_ENDED_EVENT,
} from './carousel-runtime-types'

/** Bridges public Carousel clock events back into their owning CodPlay story. */
export function bindCarouselRuntimeEvents<SceneKey extends string, SlotName extends string>(
  runtime: Pick<SightyRuntimeApi<SceneKey, SlotName>, 'events'> & Readonly<{
    getInstance(sceneKey: SceneKey): Readonly<{
      events: Pick<CodPlayInstance['events'], 'emit'>
    }> | undefined
  }>,
  root: HTMLElement,
  onError: (error: unknown) => void,
  onMediaError: (sourceSceneKey: SceneKey, cardBdcId: string) => void,
): () => void {
  return runtime.events.onEvent((event) => {
    if (event.name === ELCE_CAROUSEL_MEDIA_ERROR_EVENT) {
      const cardBdcId = event.data?.cardBdcId
      if (event.sourceSceneKey !== undefined && typeof cardBdcId === 'string') {
        onMediaError(event.sourceSceneKey, cardBdcId)
      }
      return
    }
    if (event.name !== ELCE_CAROUSEL_AUTO_START_EVENT
      && event.name !== ELCE_CAROUSEL_TIMER_EVENT
      && event.name !== ELCE_CAROUSEL_MEDIA_ENDED_EVENT) return
    const storyId = event.data?.storyId
    const commandEvent = event.data?.commandEvent
    const cardBdcId = event.data?.cardBdcId
    const sourceSceneKey = event.sourceSceneKey
    if (typeof storyId !== 'string' || typeof commandEvent !== 'string' || sourceSceneKey === undefined) return
    const instance = runtime.getInstance(sourceSceneKey)
    if (instance === undefined) return
    const command = event.name === ELCE_CAROUSEL_AUTO_START_EVENT
      ? 'auto-start'
      : event.name === ELCE_CAROUSEL_TIMER_EVENT ? 'timer' : 'ended'
    /** Relays the accepted Carousel command to the owning story. */
    const relayToStory = (): void => {
      void instance.events.emit(
        {
          name: commandEvent,
          data: { ...event.data, command, ...(event.timeMs === undefined ? {} : { sourceTimeMs: event.timeMs }) },
          visibility: 'story',
        },
        { scope: 'story', storyId },
      ).catch(onError)
    }
    const fullscreenElement = root.ownerDocument.fullscreenElement
    const browserWindow = root.ownerDocument.defaultView
    const fullscreenView = browserWindow !== null
      && event.name === ELCE_CAROUSEL_MEDIA_ENDED_EVENT
      && typeof cardBdcId === 'string'
      && fullscreenElement instanceof browserWindow.HTMLVideoElement
      && root.contains(fullscreenElement)
      ? fullscreenElement.closest<HTMLElement>('.elce-carousel-view')
      : null
    if (typeof cardBdcId === 'string' && fullscreenView?.id.endsWith(`-card-${cardBdcId}`)) {
      void root.ownerDocument.exitFullscreen().catch(onError).then(relayToStory)
      return
    }
    relayToStory()
  })
}
