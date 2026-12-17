/** Runtime event names shared by the Carousel story and its reader host. */
export const ELCE_CAROUSEL_AUTO_START_EVENT = 'elce:carousel:auto-start'
export const ELCE_CAROUSEL_TIMER_EVENT = 'elce:carousel:auto-timer'
export const ELCE_CAROUSEL_MEDIA_ENDED_EVENT = 'elce:carousel:media-ended'
export const ELCE_CAROUSEL_MEDIA_ERROR_EVENT = 'elce:carousel:media-error'

/** TEMP SCORM POC marker; remove when CodPlay owns gesture-triggered media priming. */
export const ELCE_TEMP_SCORM_CAROUSEL_VIDEO_PRIME_CLASS = 'elce-carousel-capsule--temp-scorm-video-prime'

/** Internal media operations requested by Carousel state transitions. */
export const ELCE_CAROUSEL_MEDIA_ACTION = {
  START: 'elce:carousel:media-start',
  PAUSE: 'elce:carousel:media-pause',
  RESUME: 'elce:carousel:media-resume',
  STOP: 'elce:carousel:media-stop',
} as const
