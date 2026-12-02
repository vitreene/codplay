/** @vitest-environment jsdom */

import { describe, expect, it, vi } from 'vitest'
import { ELCE_TEMP_SCORM_CAROUSEL_VIDEO_PRIME_CLASS } from '../resources/bdcs/carousel/reading/carousel-runtime-types'
import { bindTemporaryCarouselVideoGesturePrime } from './temporary-carousel-video-gesture-prime'

describe('temporary SCORM Carousel video gesture bridge', () => {
  it('primes automatic Carousel videos from a user-activated play event', () => {
    Object.defineProperty(window.navigator, 'userActivation', { configurable: true, value: { isActive: false } })

    const root = document.createElement('main')
    root.id = 'scorm-root'
    const carousel = document.createElement('section')
    carousel.id = 'automatic-carousel'
    carousel.className = ELCE_TEMP_SCORM_CAROUSEL_VIDEO_PRIME_CLASS
    const activeView = document.createElement('article')
    activeView.id = 'active-view'
    activeView.className = 'elce-carousel-view--visible'
    const hiddenView = document.createElement('article')
    hiddenView.id = 'hidden-view'
    hiddenView.className = 'elce-carousel-view--hidden'
    const activeVideo = document.createElement('video')
    activeVideo.id = 'active-video'
    const hiddenVideo = document.createElement('video')
    hiddenVideo.id = 'hidden-video'
    activeView.append(activeVideo)
    hiddenView.append(hiddenVideo)
    carousel.append(activeView, hiddenView)
    root.append(carousel)
    document.body.append(root)

    const activePlay = vi.spyOn(activeVideo, 'play').mockImplementation(() => Promise.resolve())
    const hiddenPlay = vi.spyOn(hiddenVideo, 'play').mockImplementation(() => Promise.resolve())
    const activePause = vi.spyOn(activeVideo, 'pause').mockImplementation(() => undefined)
    const hiddenPause = vi.spyOn(hiddenVideo, 'pause').mockImplementation(() => undefined)
    const removeBridge = bindTemporaryCarouselVideoGesturePrime(root)

    activeVideo.dispatchEvent(new Event('play'))
    expect(activePlay).not.toHaveBeenCalled()
    expect(hiddenPlay).not.toHaveBeenCalled()

    Object.defineProperty(window.navigator, 'userActivation', { configurable: true, value: { isActive: true } })
    activeVideo.dispatchEvent(new Event('play'))

    expect(activePlay).toHaveBeenCalledOnce()
    expect(hiddenPlay).toHaveBeenCalledOnce()
    expect(activePause).not.toHaveBeenCalled()
    expect(hiddenPause).toHaveBeenCalledOnce()

    activeVideo.dispatchEvent(new Event('play'))
    expect(hiddenPlay).toHaveBeenCalledOnce()

    removeBridge()
    document.body.replaceChildren()
  })

  it('ignores the AbortError caused by immediately pausing a hidden primed video', async () => {
    Object.defineProperty(window.navigator, 'userActivation', { configurable: true, value: { isActive: true } })

    const root = document.createElement('main')
    const carousel = document.createElement('section')
    carousel.className = ELCE_TEMP_SCORM_CAROUSEL_VIDEO_PRIME_CLASS
    const activeView = document.createElement('article')
    activeView.className = 'elce-carousel-view--visible'
    const hiddenView = document.createElement('article')
    hiddenView.className = 'elce-carousel-view--hidden'
    const activeVideo = document.createElement('video')
    const hiddenVideo = document.createElement('video')
    activeView.append(activeVideo)
    hiddenView.append(hiddenVideo)
    carousel.append(activeView, hiddenView)
    root.append(carousel)
    document.body.append(root)

    vi.spyOn(activeVideo, 'play').mockResolvedValue(undefined)
    vi.spyOn(hiddenVideo, 'play').mockRejectedValue(new DOMException('Interrupted by pause', 'AbortError'))
    vi.spyOn(hiddenVideo, 'pause').mockImplementation(() => undefined)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const removeBridge = bindTemporaryCarouselVideoGesturePrime(root)

    activeVideo.dispatchEvent(new Event('play'))
    await Promise.resolve()

    expect(warn).not.toHaveBeenCalled()
    removeBridge()
    document.body.replaceChildren()
    vi.restoreAllMocks()
  })

  it('reports play rejections other than the expected abort from pause', async () => {
    Object.defineProperty(window.navigator, 'userActivation', { configurable: true, value: { isActive: true } })

    const root = document.createElement('main')
    const carousel = document.createElement('section')
    carousel.className = ELCE_TEMP_SCORM_CAROUSEL_VIDEO_PRIME_CLASS
    const activeView = document.createElement('article')
    activeView.className = 'elce-carousel-view--visible'
    const activeVideo = document.createElement('video')
    activeView.append(activeVideo)
    carousel.append(activeView)
    root.append(carousel)
    document.body.append(root)

    vi.spyOn(activeVideo, 'play').mockRejectedValue(new DOMException('Playback denied', 'NotAllowedError'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const removeBridge = bindTemporaryCarouselVideoGesturePrime(root)

    activeVideo.dispatchEvent(new Event('play'))
    await Promise.resolve()

    expect(warn).toHaveBeenCalledOnce()
    removeBridge()
    document.body.replaceChildren()
    vi.restoreAllMocks()
  })
})
