import { mediaFormatOf } from './media-config'
import type { MediaSize } from './media-catalogue'

/** Reads the pixel size of an image or a video with the browser's own decoder; null for a sound or an unreadable file. */
export function readMediaSize(file: File): Promise<MediaSize | null> {
  const kind = mediaFormatOf(file.name)?.kind
  if (kind !== 'image' && kind !== 'video') return Promise.resolve(null)
  const url = URL.createObjectURL(file)
  return new Promise((resolve) => {
    const done = (width: number, height: number): void => {
      URL.revokeObjectURL(url)
      resolve(width > 0 && height > 0 ? { width, height } : null)
    }
    if (kind === 'image') {
      const image = new Image()
      image.onload = () => done(image.naturalWidth, image.naturalHeight)
      image.onerror = () => done(0, 0)
      image.src = url
      return
    }
    const video = document.createElement('video')
    video.preload = 'metadata'
    video.onloadedmetadata = () => done(video.videoWidth, video.videoHeight)
    video.onerror = () => done(0, 0)
    video.src = url
  })
}
