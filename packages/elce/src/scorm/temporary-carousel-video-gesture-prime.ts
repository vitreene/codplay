import { ELCE_TEMP_SCORM_CAROUSEL_VIDEO_PRIME_CLASS } from '../resources/bdcs/carousel/reading/carousel-runtime-types'

/**
 * Installs the temporary SCORM POC bridge that primes automatic Carousel videos during user activation.
 *
 * TEMP: This intentionally calls native video methods outside CodPlay. Do not copy it as an
 * integration pattern. Remove it when gesture-triggered media priming is supported by CodPlay.
 */
export function bindTemporaryCarouselVideoGesturePrime(root: HTMLElement): () => void {
  const browserWindow = root.ownerDocument.defaultView
  if (browserWindow === null) return () => undefined

  const primedCarousels = new WeakSet<Element>()
  const handleVideoPlay = (event: Event): void => {
    if (!(event.target instanceof browserWindow.HTMLVideoElement)) return
    if (browserWindow.navigator.userActivation?.isActive !== true) return

    const activeVideo = event.target
    const carousel = activeVideo.closest(`.${ELCE_TEMP_SCORM_CAROUSEL_VIDEO_PRIME_CLASS}`)
    const activeView = activeVideo.closest('.elce-carousel-view--visible')
    if (carousel === null || activeView === null || primedCarousels.has(carousel)) return

    const videos = Array.from(carousel.querySelectorAll('video'))
    if (videos.length === 0) return

    primedCarousels.add(carousel)
    videos.forEach((video) => {
      void video.play().catch((error: unknown) => {
        if (error instanceof browserWindow.DOMException && error.name === 'AbortError') return
        console.warn('[TEMP SCORM POC] Amorçage vidéo du Carousel refusé.', error)
      })
      if (video !== activeVideo && video.closest('.elce-carousel-view--hidden') !== null) video.pause()
    })
  }

  // Native video controls do not bubble click events; the capture-phase play event does.
  root.addEventListener('play', handleVideoPlay, true)
  return () => root.removeEventListener('play', handleVideoPlay, true)
}
