import type { StrapExecutionInput, StrapReturnValue } from 'codplay/runtime/player'
import {
  carouselViewCollapsedEvent,
  carouselViewExpandedEvent,
  carouselViewportCurrentEvent,
  CAROUSEL_SWIPE_THRESHOLD_PX,
  isViewportTransitionPending,
  readViewportExpansionConfiguration,
  startViewportTransition,
} from './viewport-expansion'

export const ELCE_CAROUSEL_RUNTIME_KEY = 'elceCarouselRuntime'

type CarouselRuntimeConfiguration = Readonly<{
  prefix: string
  storyId: string
  cardIds: readonly string[]
  expandableViewIds: readonly string[]
  selectionEvent: string
  commandEvent: string
  timerEvent: string
  automatic: boolean
  repeatCount: number
  trackId: string
  trackActivateEvent: string
  trackDeactivateEvent: string
  views: readonly Readonly<{
    bdcId: string
    persoId: string
    durationMs: number
    media: boolean
    reveals: readonly Readonly<{ name: string; startAt: number }>[]
  }>[]
}>

type CarouselSessionState = Readonly<{
  activeIndex: number
  automatic: boolean
  paused: boolean
  mediaPaused: boolean
  mediaEnded: boolean
  deadlineMs: number | null
  remainingMs: number | null
  viewStartedAtMs: number
  generation: number
  repetition: number
}>

/** Processes one Carousel command and returns its state and scheduled events. */
export function selectCarouselCardStrap(input: StrapExecutionInput): StrapReturnValue {
  const configuration = readCarouselConfiguration(input.state)
  if (configuration === undefined) return undefined

  const state = readSessionState(input.state, configuration)
  const data = input.event.data
  const sourceTimeMs = typeof data?.sourceTimeMs === 'number' && Number.isFinite(data.sourceTimeMs)
    ? data.sourceTimeMs
    : undefined
  const nowMs = sourceTimeMs ?? input.event.applyAtMs ?? 0
  const dispatchTimeMs = input.event.applyAtMs ?? nowMs
  const captureState = data?.captureState as Readonly<Record<string, unknown>> | undefined
  const deltaX = readFiniteNumberFromCapture(captureState?.deltaX)
  const deltaY = readFiniteNumberFromCapture(captureState?.deltaY)
  const swipeDirection = Math.abs(deltaX) >= CAROUSEL_SWIPE_THRESHOLD_PX && Math.abs(deltaX) > Math.abs(deltaY)
    ? deltaX < 0 ? 'next' : 'previous'
    : undefined
  const command = input.event.name === configuration.selectionEvent
    ? typeof data?.cardBdcId === 'string'
      ? 'goTo'
      : data?.direction === 'next' || data?.direction === 'previous' ? data.direction : swipeDirection
    : data?.command
  const currentView = configuration.views[state.activeIndex]
  if (currentView === undefined) return undefined

  if (command === 'timer') {
    if (!state.automatic || state.paused
      || data?.generation !== state.generation
      || data?.cardBdcId !== currentView.bdcId) return undefined
    if (data.kind === 'reveal' && typeof data.revealEventName === 'string') {
      return [{ events: [{ name: data.revealEventName }] }]
    }
    return advanceCarousel(input, configuration, state, nowMs)
  }
  if (command === 'ended') {
    if ((!state.automatic && (!configuration.automatic || input.state.manualCarouselSelection === true)) || state.paused
      || data?.cardBdcId !== currentView.bdcId
      || !currentView.media
      || state.mediaEnded
      || nowMs < state.viewStartedAtMs) return undefined
    const isFinalView = state.activeIndex === configuration.views.length - 1
      && state.repetition >= configuration.repeatCount
    if (isFinalView) return finishCarousel(configuration, state, true)
    const generation = state.generation + 1
    const dispatchDelayMs = Math.max(0, dispatchTimeMs - nowMs)
    return [
      {
        update: {
          carouselSession: {
            ...state,
            mediaEnded: true,
            deadlineMs: nowMs + CAROUSEL_VIDEO_GAP_MS,
            remainingMs: null,
            generation,
          },
        },
      },
      ...scheduleCarouselViewEvents(
        input,
        configuration,
        currentView,
        generation,
        Math.max(0, nowMs - state.viewStartedAtMs),
        CAROUSEL_VIDEO_GAP_MS,
        dispatchDelayMs,
      ),
    ]
  }
  if (command === 'media-error') return undefined

  if (command === 'pause') {
    if ((!state.automatic && !configuration.automatic) || state.paused) return undefined
    const remainingMs = state.deadlineMs === null
      ? currentView.media ? null : currentView.durationMs
      : Math.max(0, state.deadlineMs - nowMs)
    return [{
      update: {
        carouselSession: {
          ...state,
          automatic: true,
          paused: true,
          mediaPaused: state.automatic && currentView.media && !state.mediaEnded,
          deadlineMs: null,
          remainingMs,
          generation: state.generation + 1,
        },
      },
      events: state.automatic && currentView.media && !state.mediaEnded
        ? [mediaControlEvent(configuration, currentView.bdcId, 'PAUSE')]
        : [],
    }]
  }

  if (command === 'auto-start'
    && (state.automatic || state.paused || input.state.manualCarouselSelection === true)) return undefined

  if (command === 'play' || command === 'auto-start') {
    if (state.automatic && !state.paused) return undefined
    const resuming = command === 'play' && state.paused
    const restartingEndedView = command === 'play' && state.mediaEnded && !state.paused
    const mediaEnded = state.mediaEnded && !restartingEndedView
    const remainingMs = state.remainingMs
    const generation = state.generation + 1
    const durationMs = remainingMs ?? currentView.durationMs
    const nextState: CarouselSessionState = {
      ...state,
      automatic: true,
      paused: false,
      mediaPaused: false,
      mediaEnded,
      remainingMs: null,
      viewStartedAtMs: mediaEnded ? state.viewStartedAtMs : nowMs,
      deadlineMs: currentView.media && !mediaEnded ? null : nowMs + durationMs,
      generation,
    }
    return [
      {
        update: { carouselSession: nextState, manualCarouselSelection: false },
        events: [
        {
          name: configuration.trackActivateEvent,
          data: { trackIds: [configuration.trackId] },
          visibility: 'scene',
        },
        ...(resuming && state.mediaPaused && currentView.media
          ? [mediaControlEvent(configuration, currentView.bdcId, 'RESUME')]
          : currentView.media && !mediaEnded
            ? [mediaControlEvent(configuration, currentView.bdcId, 'START')]
            : []),
        ],
      },
      ...scheduleCarouselViewEvents(
        input,
        configuration,
        currentView,
        generation,
        mediaEnded
          ? Math.max(0, nowMs - state.viewStartedAtMs)
          : remainingMs === null ? 0 : currentView.durationMs - remainingMs,
        currentView.media && !mediaEnded ? null : durationMs,
        Math.max(0, dispatchTimeMs - nowMs),
      ),
    ]
  }

  const nextIndex = resolveCommandIndex(
    command,
    data,
    configuration,
    state.activeIndex,
    input.event.name === configuration.selectionEvent,
  )
  if (nextIndex === undefined) return undefined
  const nextView = configuration.views[nextIndex]
  if (nextView === undefined) return undefined
  const expandedContentId = typeof input.state.expandedContentId === 'string' ? input.state.expandedContentId : undefined
  if (expandedContentId !== undefined && !configuration.views.some((view) => view.persoId === expandedContentId)) return undefined
  // An enlarged view only changes once its enlargement transition has ended.
  if (expandedContentId !== undefined && isViewportTransitionPending(input.state)) return undefined
  const previousView = expandedContentId === undefined
    ? undefined
    : configuration.views.find((view) => view.persoId === expandedContentId)
  const expandedEvents = expandedContentId === undefined
    ? []
    : [
        ...(previousView === undefined || previousView.bdcId === nextView.bdcId
          ? []
          : [{ name: carouselViewCollapsedEvent(configuration.storyId, previousView.bdcId) }]),
        ...(previousView?.bdcId === nextView.bdcId
          ? []
          : [{ name: carouselViewExpandedEvent(configuration.storyId, nextView.bdcId) }]),
        { name: carouselViewportCurrentEvent(configuration.storyId, nextView.bdcId) },
      ]
  const events = [
    ...configuration.cardIds.map((bdcId) => ({
      name: `${configuration.prefix}:card:${bdcId}:${bdcId === nextView.bdcId ? 'selected' : 'unselected'}`,
    })),
    ...expandedEvents,
    ...(currentView.media ? [mediaControlEvent(configuration, currentView.bdcId, 'STOP')] : []),
    ...(state.automatic
      ? [{
          name: configuration.trackDeactivateEvent,
          data: { trackIds: [configuration.trackId] },
          visibility: 'scene' as const,
        }]
      : []),
  ]
  const selection = {
    update: {
      activeCardBdcId: nextView.bdcId,
      manualCarouselSelection: true,
      ...(expandedContentId === undefined ? {} : { expandedContentId: nextView.persoId }),
      carouselSession: {
        ...state,
        activeIndex: nextIndex,
        automatic: false,
        paused: false,
        mediaPaused: false,
        mediaEnded: false,
        deadlineMs: null,
        remainingMs: null,
        viewStartedAtMs: nowMs,
        generation: state.generation + 1,
      },
    },
    events,
  }
  // Changing the enlarged view moves the previous and next views: it starts an enlargement transition.
  const movesEnlargedView = expandedContentId !== undefined && previousView?.bdcId !== nextView.bdcId
  const viewportConfiguration = movesEnlargedView ? readViewportExpansionConfiguration(input.state) : undefined
  return [viewportConfiguration === undefined ? selection : startViewportTransition(input, viewportConfiguration, selection)]
}

/** Moves to the next view or the next configured finite repetition. */
function advanceCarousel(
  input: StrapExecutionInput,
  configuration: CarouselRuntimeConfiguration,
  state: CarouselSessionState,
  nowMs: number,
): StrapReturnValue {
  const currentView = configuration.views[state.activeIndex]
  if (currentView === undefined) return undefined
  const isLastView = state.activeIndex === configuration.views.length - 1
  const canRepeat = isLastView && state.repetition < configuration.repeatCount
  const nextIndex = isLastView ? canRepeat ? 0 : state.activeIndex : state.activeIndex + 1
  const nextView = configuration.views[nextIndex]
  if (nextView === undefined) return undefined
  const generation = state.generation + 1
  const repetition = canRepeat ? state.repetition + 1 : state.repetition
  const shouldContinue = !isLastView || canRepeat
  if (!shouldContinue) return finishCarousel(configuration, state, state.mediaEnded)
  return [
    {
      update: {
        activeCardBdcId: nextView.bdcId,
        manualCarouselSelection: false,
        carouselSession: {
          ...state,
          activeIndex: nextIndex,
          automatic: shouldContinue,
          paused: false,
          mediaPaused: false,
          mediaEnded: false,
          deadlineMs: shouldContinue && !nextView.media ? nowMs + nextView.durationMs : null,
          remainingMs: null,
          viewStartedAtMs: nowMs,
          generation,
          repetition,
        },
      },
      events: [
      ...configuration.cardIds.map((bdcId) => ({
        name: `${configuration.prefix}:card:${bdcId}:${bdcId === nextView.bdcId ? 'selected' : 'unselected'}`,
      })),
      ...(currentView.media ? [mediaControlEvent(configuration, currentView.bdcId, 'STOP')] : []),
      ...(shouldContinue && nextView.media ? [mediaControlEvent(configuration, nextView.bdcId, 'START')] : []),
      ],
    },
    ...(shouldContinue ? scheduleCarouselViewEvents(
      input,
      configuration,
      nextView,
      generation,
      0,
      nextView.media ? null : nextView.durationMs,
      Math.max(0, (input.event.applyAtMs ?? nowMs) - nowMs),
    ) : []),
  ]
}

/** Ends automatic playback while leaving the active view and native video untouched. */
function finishCarousel(
  configuration: CarouselRuntimeConfiguration,
  state: CarouselSessionState,
  mediaEnded: boolean,
): StrapReturnValue {
  return [{
    update: {
      manualCarouselSelection: false,
      carouselSession: {
        ...state,
        automatic: false,
        paused: false,
        mediaPaused: false,
        mediaEnded,
        deadlineMs: null,
        remainingMs: null,
        generation: state.generation + 1,
      },
    },
    events: [{
      name: configuration.trackDeactivateEvent,
      data: { trackIds: [configuration.trackId] },
      visibility: 'scene',
    }],
  }]
}

/** Resolves supported user navigation commands against the active view. */
function resolveCommandIndex(
  command: unknown,
  data: Readonly<Record<string, unknown>> | undefined,
  configuration: CarouselRuntimeConfiguration,
  activeIndex: number,
  selectionNavigation: boolean,
): number | undefined {
  if (command === 'goTo') {
    const viewId = data?.viewId ?? data?.cardBdcId
    return typeof viewId === 'string' ? configuration.views.findIndex((view) => view.bdcId === viewId) : undefined
  }
  if (command === 'first') return 0
  if (command === 'next' || command === 'previous') {
    const navigableViews = selectionNavigation
      ? configuration.views.filter((view) => configuration.expandableViewIds.includes(view.bdcId))
      : configuration.views
    const currentIndex = navigableViews.findIndex((view) => view.bdcId === configuration.views[activeIndex]?.bdcId)
    const nextView = navigableViews[currentIndex + (command === 'next' ? 1 : -1)]
    return nextView === undefined
      ? activeIndex
      : configuration.views.findIndex((view) => view.bdcId === nextView.bdcId)
  }
  return undefined
}

/** Creates the public command that controls one Carousel video component. */
function mediaControlEvent(
  configuration: CarouselRuntimeConfiguration,
  cardBdcId: string,
  type: 'START' | 'RESUME' | 'PAUSE' | 'STOP',
): Readonly<{ name: string; data: Readonly<{ type: string }> }> {
  return { name: `${configuration.prefix}:media:${cardBdcId}:${type.toLowerCase()}`, data: { type } }
}

const CAROUSEL_VIDEO_GAP_MS = 1000

/** Schedules the current view's fixed-duration exit and any timed inline reveals. */
function scheduleCarouselViewEvents(
  input: StrapExecutionInput,
  configuration: CarouselRuntimeConfiguration,
  view: CarouselRuntimeConfiguration['views'][number],
  generation: number,
  elapsedMs: number,
  remainingMs: number | null,
  dispatchDelayMs: number,
): readonly StrapReturnValue[] {
  const commonData = {
    storyId: configuration.storyId,
    commandEvent: configuration.commandEvent,
    cardBdcId: view.bdcId,
    generation,
  }
  return [
    ...(remainingMs === null ? [] : [input.context.planned.wait(Math.max(0, remainingMs - dispatchDelayMs), {
      event: {
        name: configuration.timerEvent,
        data: { ...commonData, kind: 'advance' },
        visibility: 'public',
      },
    })]),
    ...view.reveals
      .filter((reveal) => reveal.startAt > elapsedMs + dispatchDelayMs)
      .map((reveal) => input.context.planned.wait(reveal.startAt - elapsedMs - dispatchDelayMs, {
        event: {
          name: configuration.timerEvent,
          data: { ...commonData, kind: 'reveal', revealEventName: reveal.name },
          visibility: 'public',
        },
      })),
  ]
}

/** Reads the authored Carousel event names and finite view schedule from story state. */
function readCarouselConfiguration(state: Readonly<Record<string, unknown>>): CarouselRuntimeConfiguration | undefined {
  const value = state[ELCE_CAROUSEL_RUNTIME_KEY]
  if (!isRecord(value)
    || typeof value.prefix !== 'string'
    || typeof value.storyId !== 'string'
    || !isStringArray(value.cardIds)
    || !isStringArray(value.expandableViewIds)
    || typeof value.selectionEvent !== 'string'
    || typeof value.commandEvent !== 'string'
    || typeof value.timerEvent !== 'string'
    || typeof value.automatic !== 'boolean'
    || typeof value.repeatCount !== 'number'
    || !Number.isInteger(value.repeatCount)
    || typeof value.trackId !== 'string'
    || typeof value.trackActivateEvent !== 'string'
    || typeof value.trackDeactivateEvent !== 'string'
    || !Array.isArray(value.views)
    || value.views.some((view) => !isRecord(view)
      || typeof view.bdcId !== 'string'
      || typeof view.persoId !== 'string'
      || typeof view.durationMs !== 'number'
      || typeof view.media !== 'boolean'
      || !Array.isArray(view.reveals)
      || view.reveals.some((reveal) => !isRecord(reveal) || typeof reveal.name !== 'string' || typeof reveal.startAt !== 'number'))) {
    return undefined
  }
  return value as CarouselRuntimeConfiguration
}

/** Reads runtime session fields while preserving the authored initial mode. */
function readSessionState(state: Readonly<Record<string, unknown>>, configuration: CarouselRuntimeConfiguration): CarouselSessionState {
  const activeIndex = configuration.views.findIndex((view) => view.bdcId === state.activeCardBdcId)
  const session = isRecord(state.carouselSession) ? state.carouselSession : undefined
  return {
    activeIndex: activeIndex < 0 ? 0 : activeIndex,
    automatic: session?.automatic === true || (session === undefined && configuration.automatic),
    paused: session?.paused === true,
    mediaPaused: session?.mediaPaused === true,
    mediaEnded: session?.mediaEnded === true,
    deadlineMs: readNullableFiniteNumber(session?.deadlineMs),
    remainingMs: readNullableFiniteNumber(session?.remainingMs),
    viewStartedAtMs: readFiniteNumber(session?.viewStartedAtMs),
    generation: readFiniteNumber(session?.generation),
    repetition: readFiniteNumber(session?.repetition),
  }
}

/** Reads a finite number or keeps a nullable session field unset. */
function readNullableFiniteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

/** Reads a finite non-negative session counter. */
function readFiniteNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0
}

/** Checks a non-array object received from serialized scene state. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Checks a string list received from serialized scene state. */
function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
}

/** Reads a finite pointer displacement from a captured gesture. */
function readFiniteNumberFromCapture(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

export { readFiniteNumberFromCapture }
