/** Events a browser accepts as the user gesture that lets audio start. */
const GESTURE_EVENTS = ['click', 'keydown', 'touchend'] as const

/** The single audio context of the page, created by the first sound that needs it. */
let sharedContext: AudioContext | undefined

/**
 * Returns the page's audio context, creating it on first use. A scene without
 * sound never calls this, so it never creates one; no player closes it.
 */
export function getAudioContext(): AudioContext {
  if (sharedContext === undefined) {
    sharedContext = new AudioContext()
    resumeOnUserGesture(sharedContext)
  }
  return sharedContext
}

/** Replaces the page's audio context, for a host that owns one and for tests. */
export function useAudioContext(context: AudioContext): void {
  sharedContext = context
}

/**
 * A browser starts a context created outside a gesture suspended. The first user
 * gesture on the page resumes it, wherever it lands, so a sound that starts later
 * than the gesture that played the scene still finds the context running.
 */
function resumeOnUserGesture(context: AudioContext): void {
  if (context.state === 'running') return
  const resume = (): void => { void context.resume() }
  const release = (): void => {
    if (context.state !== 'running') return
    for (const type of GESTURE_EVENTS) document.removeEventListener(type, resume, true)
    context.removeEventListener('statechange', release)
  }
  for (const type of GESTURE_EVENTS) document.addEventListener(type, resume, true)
  context.addEventListener('statechange', release)
}
