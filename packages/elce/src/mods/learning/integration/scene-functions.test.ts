import type { StrapExecutionInput } from 'codplay/runtime/player'
import { createPlannedStrapHelpers, TRACK_EVENT_DEACTIVATE } from 'codplay/runtime/player'
import { describe, expect, it } from 'vitest'
import { ELCE_EVENTS } from '../reading/learning-reading-events'
import type { ProfileProperty } from '../profile/domain/learning-profile-types'
import {
  ELCE_CAROUSEL_RUNTIME_KEY,
  selectCarouselCardStrap,
} from '../../../builders/scene-functions/carousel'
import {
  changeProfileValueStrap,
  ELCE_PROFILE_FORM_RUNTIME_KEY,
  submitProfileStrap,
} from '../../../builders/scene-functions/profile-form'
import {
  ELCE_QUESTION_RUNTIME_KEY,
  resetQuestionStrap,
  selectQuestionAnswerStrap,
  validateQuestionAnswerStrap,
} from '../../../resources/bdcs/question/reading/question-runtime'
import {
  ELCE_VIEWPORT_EXPANSION_RUNTIME_KEY,
  initializeViewportGestureCapture,
  trackViewportGesture,
  VIEWPORT_TRANSITION_PENDING_KEY,
  viewportExpansionStrap,
} from '../../../builders/scene-functions/viewport-expansion'

describe('Elcé grouped scene callbacks', () => {
  it('selects, validates, and resets a Question using only state and event inputs', () => {
    const questionState = {
      selectedAnswerIds: ['answer-correct'],
      submitted: false,
      [ELCE_QUESTION_RUNTIME_KEY]: {
        pageId: 'page-fixture',
        bdcId: 'question-fixture',
        prefix: 'page-fixture:question-fixture',
        questionType: 'multiple-choice',
        title: 'Question fixture',
        prompt: 'Choisissez une réponse.',
        answerIds: ['answer-correct', 'answer-other'],
        answerLabels: ['Correcte', 'Autre'],
        correctAnswerIds: ['answer-correct'],
        selection: 'multiple',
        completionEventName: ELCE_EVENTS.PAGE_FINISHED,
        completionEventData: { pageId: 'page-fixture' },
      },
    }

    expect(selectQuestionAnswerStrap(makeInput('select', 'select', { answerId: 'answer-other' }, questionState))).toMatchObject({
      update: { selectedAnswerIds: ['answer-correct', 'answer-other'] },
      events: [
        { name: 'page-fixture:question-fixture:selection:available' },
        { name: 'page-fixture:question-fixture:answer:answer-correct:selected' },
        { name: 'page-fixture:question-fixture:answer:answer-other:selected' },
      ],
    })
    const validated = validateQuestionAnswerStrap(makeInput('validate', 'validate', undefined, questionState))
    expect(validated?.update).toEqual({ selectedAnswerIds: ['answer-correct'], submitted: true })
    expect(validated?.events).toEqual(expect.arrayContaining([
      {
        name: ELCE_EVENTS.QUESTION_ANSWERED,
        data: expect.objectContaining({ description: 'Question fixture Choisissez une réponse.' }),
        visibility: 'public',
      },
      { name: ELCE_EVENTS.PAGE_FINISHED, data: { pageId: 'page-fixture' }, visibility: 'public' },
    ]))
    expect(resetQuestionStrap(makeInput('reset', ELCE_EVENTS.QUESTION_RESET, undefined, questionState))).toMatchObject({
      update: { selectedAnswerIds: [], submitted: false },
      events: expect.arrayContaining([{ name: 'page-fixture:question-fixture:feedback', data: { content: '', attr: { hidden: true } } }]),
    })
  })

  it('updates and validates profile values from compiled form parameters', () => {
    const properties: readonly ProfileProperty[] = [{
      id: 'profile-fixture',
      name: 'audience',
      label: 'Public',
      type: 'text',
      required: true,
      choices: [],
    }]
    const state = {
      values: {},
      [ELCE_PROFILE_FORM_RUNTIME_KEY]: {
        prefix: 'fixture:profile',
        properties,
        fieldPropertyIds: ['profile-fixture'],
      },
    }

    const changed = changeProfileValueStrap(makeInput('change', 'change', {
      propertyId: 'profile-fixture',
      value: 'reader',
    }, state))
    expect(changed).toMatchObject({
      update: { values: { 'profile-fixture': 'reader' } },
      events: [{ name: ELCE_EVENTS.PROFILE_CHANGED, data: { profileValues: { 'profile-fixture': 'reader' } }, visibility: 'public' }],
    })
    expect(submitProfileStrap(makeInput('submit', 'submit', undefined, {
      ...state,
      values: { 'profile-fixture': 'reader' },
    }))).toMatchObject({
      events: expect.arrayContaining([
        { name: ELCE_EVENTS.PROFILE_SUBMIT, data: { profileValues: { 'profile-fixture': 'reader' } }, visibility: 'public' },
      ]),
    })
    expect(submitProfileStrap(makeInput('submit', 'submit', undefined, state))).toMatchObject({
      events: [{ name: ELCE_EVENTS.PROFILE_ERROR, visibility: 'story' }],
    })
  })

  it('selects a Carousel view and deactivates its automatic track through passed parameters', () => {
    expect(selectCarouselCardStrap(makeInput('select', 'page:carousel:select-card', { cardBdcId: 'card-b' }, {
      activeCardBdcId: 'card-a',
      manualCarouselSelection: false,
      carouselSession: { automatic: true, paused: false, deadlineMs: 2000, remainingMs: null, generation: 1, repetition: 0 },
      [ELCE_CAROUSEL_RUNTIME_KEY]: {
        prefix: 'page:carousel',
        storyId: 'page-carousel',
        cardIds: ['card-a', 'card-b'],
        expandableViewIds: ['card-a', 'card-b'],
        selectionEvent: 'page:carousel:select-card',
        commandEvent: 'page:carousel:command',
        timerEvent: 'elce:carousel:auto-timer',
        automatic: true,
        repeatCount: 0,
        trackId: 'page-carousel',
        trackActivateEvent: 'track:activate',
        trackDeactivateEvent: TRACK_EVENT_DEACTIVATE,
        views: [
          { bdcId: 'card-a', persoId: '', durationMs: 1000, media: false, reveals: [] },
          { bdcId: 'card-b', persoId: '', durationMs: 1000, media: false, reveals: [] },
        ],
      },
    }))).toMatchObject([{
      update: {
        activeCardBdcId: 'card-b',
        manualCarouselSelection: true,
        carouselSession: { automatic: false, generation: 2 },
      },
      events: expect.arrayContaining([
        { name: 'page:carousel:card:card-a:unselected' },
        { name: 'page:carousel:card:card-b:selected' },
        { name: TRACK_EVENT_DEACTIVATE, data: { trackIds: ['page-carousel'] }, visibility: 'scene' },
      ]),
    }])
  })

  it('pauses fixed view time, resumes the remainder, and ignores an expired timer', () => {
    const carouselState = {
      activeCardBdcId: 'card-a',
      carouselSession: {
        activeIndex: 0,
        automatic: true,
        paused: false,
        deadlineMs: 1000,
        remainingMs: null,
        generation: 2,
        repetition: 0,
      },
      [ELCE_CAROUSEL_RUNTIME_KEY]: {
        prefix: 'page:carousel',
        storyId: 'page-carousel',
        cardIds: ['card-a', 'card-b'],
        expandableViewIds: ['card-a', 'card-b'],
        selectionEvent: 'page:carousel:select-card',
        commandEvent: 'page:carousel:command',
        timerEvent: 'elce:carousel:auto-timer',
        automatic: true,
        repeatCount: 0,
        trackId: 'page-carousel',
        trackActivateEvent: 'track:activate',
        trackDeactivateEvent: TRACK_EVENT_DEACTIVATE,
        views: [
          { bdcId: 'card-a', persoId: '', durationMs: 1000, media: false, reveals: [] },
          { bdcId: 'card-b', persoId: '', durationMs: 500, media: false, reveals: [] },
        ],
      },
    }
    const paused = selectCarouselCardStrap(makeCarouselCommand('pause', 400, carouselState))
    expect(paused).toMatchObject([{
      update: { carouselSession: { paused: true, remainingMs: 600, generation: 3 } },
    }])
    expect(selectCarouselCardStrap(makeCarouselCommand('timer', 1000, carouselState))).toBeUndefined()
    const resumedState = {
      ...carouselState,
      carouselSession: { ...carouselState.carouselSession, paused: true, remainingMs: 600, deadlineMs: null, generation: 3 },
    }
    const resumed = selectCarouselCardStrap(makeCarouselCommand('play', 800, resumedState))
    expect(resumed).toMatchObject([
      { update: { carouselSession: { automatic: true, paused: false, generation: 4, deadlineMs: 1400 } } },
      [{ offsetMs: 600, step: { event: { name: 'elce:carousel:auto-timer', visibility: 'public' } } }],
    ])
  })

  it('accepts explicit playback and navigation commands without wrapping or persisting mode changes', () => {
    const carouselState = {
      activeCardBdcId: 'card-a',
      manualCarouselSelection: false,
      carouselSession: { activeIndex: 0, automatic: false, paused: false, generation: 0, repetition: 0 },
      [ELCE_CAROUSEL_RUNTIME_KEY]: {
        prefix: 'page:carousel',
        storyId: 'page-carousel',
        cardIds: ['card-a', 'card-b'],
        expandableViewIds: ['card-a', 'card-b'],
        selectionEvent: 'page:carousel:select-card',
        commandEvent: 'page:carousel:command',
        timerEvent: 'elce:carousel:auto-timer',
        automatic: false,
        repeatCount: 0,
        trackId: 'page-carousel',
        trackActivateEvent: 'track:activate',
        trackDeactivateEvent: TRACK_EVENT_DEACTIVATE,
        views: [
          { bdcId: 'card-a', persoId: '', durationMs: 1000, media: false, reveals: [] },
          { bdcId: 'card-b', persoId: '', durationMs: 1000, media: false, reveals: [] },
        ],
      },
    }
    const played = selectCarouselCardStrap(makeCarouselCommand('play', 100, carouselState))
    expect(Array.isArray(played) ? played[0] : undefined).toMatchObject({
      update: {
        carouselSession: { automatic: true, paused: false, deadlineMs: 1100 },
        manualCarouselSelection: false,
      },
      events: expect.arrayContaining([{
        name: 'track:activate',
        data: { trackIds: ['page-carousel'] },
        visibility: 'scene',
      }]),
    })

    const navigated = selectCarouselCardStrap(makeCarouselCommand('next', 200, carouselState))
    expect(navigated).toMatchObject([{ update: { activeCardBdcId: 'card-b', manualCarouselSelection: true } }])
    const atEnd = {
      ...carouselState,
      activeCardBdcId: 'card-b',
      carouselSession: { ...carouselState.carouselSession, activeIndex: 1 },
    }
    expect(selectCarouselCardStrap(makeCarouselCommand('next', 300, atEnd))).toMatchObject([{
      update: { activeCardBdcId: 'card-b', carouselSession: { activeIndex: 1, automatic: false } },
    }])
    const previous = selectCarouselCardStrap(makeCarouselCommand('previous', 350, atEnd))
    expect(Array.isArray(previous) ? previous[0] : undefined).toMatchObject({ update: { activeCardBdcId: 'card-a' } })
    const first = selectCarouselCardStrap(makeCarouselCommand('first', 375, atEnd))
    expect(Array.isArray(first) ? first[0] : undefined).toMatchObject({ update: { activeCardBdcId: 'card-a' } })
    expect(selectCarouselCardStrap(makeCarouselCommand('goTo', 400, carouselState))).toBeUndefined()
    expect(selectCarouselCardStrap(makeInput('command', 'page:carousel:command', { command: 'goTo', viewId: 'card-b' }, carouselState)))
      .toMatchObject([{ update: { activeCardBdcId: 'card-b' } }])
    expect(carouselState[ELCE_CAROUSEL_RUNTIME_KEY].automatic).toBe(false)
  })

  it('ignores an earlier media end and waits one second before advancing the active video', () => {
    const carouselState = {
      activeCardBdcId: 'video-card',
      carouselSession: {
        activeIndex: 0,
        automatic: true,
        paused: false,
        mediaEnded: false,
        deadlineMs: null,
        remainingMs: null,
        viewStartedAtMs: 500,
        generation: 4,
        repetition: 1,
      },
      [ELCE_CAROUSEL_RUNTIME_KEY]: {
        prefix: 'page:carousel',
        storyId: 'page-carousel',
        cardIds: ['video-card', 'next-card'],
        expandableViewIds: ['video-card', 'next-card'],
        selectionEvent: 'page:carousel:select-card',
        commandEvent: 'page:carousel:command',
        timerEvent: 'elce:carousel:auto-timer',
        automatic: true,
        repeatCount: 2,
        trackId: 'page-carousel',
        trackActivateEvent: 'track:activate',
        trackDeactivateEvent: TRACK_EVENT_DEACTIVATE,
        views: [
          { bdcId: 'video-card', persoId: '', durationMs: 1000, media: true, reveals: [] },
          { bdcId: 'next-card', persoId: '', durationMs: 1000, media: false, reveals: [] },
        ],
      },
    }
    expect(selectCarouselCardStrap(makeInput('command', 'page:carousel:command', {
      command: 'ended', cardBdcId: 'video-card', sourceTimeMs: 400,
    }, carouselState))).toBeUndefined()
    const advanced = selectCarouselCardStrap(makeInput('command', 'page:carousel:command', {
      command: 'ended', cardBdcId: 'video-card', sourceTimeMs: 600,
    }, carouselState))
    expect(advanced).toMatchObject([
      { update: { carouselSession: { mediaEnded: true, deadlineMs: 1600, generation: 5 } } },
      [{ offsetMs: 1000, step: { event: { name: 'elce:carousel:auto-timer', visibility: 'public' } } }],
    ])
    const gapState = {
      ...carouselState,
      carouselSession: { ...carouselState.carouselSession, mediaEnded: true, deadlineMs: 1600, generation: 5 },
    }
    const timerAdvance = selectCarouselCardStrap(makeInput('command', 'page:carousel:command', {
      command: 'timer', cardBdcId: 'video-card', generation: 5, kind: 'advance', sourceTimeMs: 1600,
    }, gapState))
    expect(Array.isArray(timerAdvance) ? timerAdvance[0] : undefined).toMatchObject({
      update: { activeCardBdcId: 'next-card' },
    })

    const manuallyStartedState = {
      ...carouselState,
      manualCarouselSelection: false,
      carouselSession: { ...carouselState.carouselSession, automatic: false },
    }
    const manuallyStartedEnd = selectCarouselCardStrap(makeInput('command', 'page:carousel:command', {
      command: 'ended', cardBdcId: 'video-card', sourceTimeMs: 600,
    }, manuallyStartedState))
    expect(manuallyStartedEnd).toMatchObject([
      { update: { carouselSession: { mediaEnded: true, deadlineMs: 1600 } } },
      [{ offsetMs: 1000, step: { event: { name: 'elce:carousel:auto-timer', visibility: 'public' } } }],
    ])

    const manuallyNavigatedState = { ...manuallyStartedState, manualCarouselSelection: true }
    expect(selectCarouselCardStrap(makeInput('command', 'page:carousel:command', {
      command: 'ended', cardBdcId: 'video-card', sourceTimeMs: 600,
    }, manuallyNavigatedState))).toBeUndefined()
  })

  it('holds the final ended video without selecting or restarting it when repeats are exhausted', () => {
    const carouselState = {
      activeCardBdcId: 'last-video',
      carouselSession: {
        activeIndex: 1,
        automatic: true,
        paused: false,
        mediaPaused: false,
        mediaEnded: false,
        deadlineMs: null,
        remainingMs: null,
        viewStartedAtMs: 500,
        generation: 2,
        repetition: 0,
      },
      [ELCE_CAROUSEL_RUNTIME_KEY]: {
        prefix: 'page:carousel',
        storyId: 'page-carousel',
        cardIds: ['first-video', 'last-video'],
        expandableViewIds: ['first-video', 'last-video'],
        selectionEvent: 'page:carousel:select-card',
        commandEvent: 'page:carousel:command',
        timerEvent: 'elce:carousel:auto-timer',
        automatic: true,
        repeatCount: 0,
        trackId: 'page-carousel',
        trackActivateEvent: 'track:activate',
        trackDeactivateEvent: TRACK_EVENT_DEACTIVATE,
        views: [
          { bdcId: 'first-video', persoId: '', durationMs: 1000, media: true, reveals: [] },
          { bdcId: 'last-video', persoId: '', durationMs: 1000, media: true, reveals: [] },
        ],
      },
    }
    const finished = selectCarouselCardStrap(makeInput('command', 'page:carousel:command', {
      command: 'ended', cardBdcId: 'last-video', sourceTimeMs: 1200,
    }, carouselState))
    expect(finished).toMatchObject([{
      update: {
        carouselSession: { automatic: false, mediaEnded: true, generation: 3 },
      },
      events: [{
        name: TRACK_EVENT_DEACTIVATE,
        data: { trackIds: ['page-carousel'] },
        visibility: 'scene',
      }],
    }])
    expect(JSON.stringify(finished)).not.toMatch(/last-video:(?:selected|unselected|stop)/)
    expect(JSON.stringify(finished)).not.toMatch(/first-video:selected/)
  })

  it('pauses and resumes the remainder of a video gap without replaying the ended video', () => {
    const carouselState = {
      activeCardBdcId: 'video-card',
      carouselSession: {
        activeIndex: 0,
        automatic: true,
        paused: false,
        mediaPaused: false,
        mediaEnded: true,
        deadlineMs: 1600,
        remainingMs: null,
        viewStartedAtMs: 500,
        generation: 5,
        repetition: 0,
      },
      [ELCE_CAROUSEL_RUNTIME_KEY]: {
        prefix: 'page:carousel',
        storyId: 'page-carousel',
        cardIds: ['video-card', 'next-card'],
        expandableViewIds: ['video-card', 'next-card'],
        selectionEvent: 'page:carousel:select-card',
        commandEvent: 'page:carousel:command',
        timerEvent: 'elce:carousel:auto-timer',
        automatic: true,
        repeatCount: 0,
        trackId: 'page-carousel',
        trackActivateEvent: 'track:activate',
        trackDeactivateEvent: TRACK_EVENT_DEACTIVATE,
        views: [
          { bdcId: 'video-card', persoId: '', durationMs: 1000, media: true, reveals: [] },
          { bdcId: 'next-card', persoId: '', durationMs: 1000, media: false, reveals: [] },
        ],
      },
    }
    const paused = selectCarouselCardStrap(makeCarouselCommand('pause', 900, carouselState))
    expect(Array.isArray(paused) ? paused[0] : undefined).toMatchObject({
      update: { carouselSession: { paused: true, mediaPaused: false, remainingMs: 700, generation: 6 } },
      events: [],
    })
    const pausedState = {
      ...carouselState,
      carouselSession: { ...carouselState.carouselSession, paused: true, deadlineMs: null, remainingMs: 700, generation: 6 },
    }
    const resumed = selectCarouselCardStrap(makeCarouselCommand('play', 1000, pausedState))
    expect(resumed).toMatchObject([
      {
        update: { carouselSession: { automatic: true, mediaEnded: true, deadlineMs: 1700 } },
        events: [{
          name: 'track:activate',
          data: { trackIds: ['page-carousel'] },
          visibility: 'scene',
        }],
      },
      [{ offsetMs: 700, step: { event: { name: 'elce:carousel:auto-timer', visibility: 'public' } } }],
    ])
  })

  it('opens viewport content and accumulates pointer movement with top-level capture callbacks', () => {
    const config = {
      storyId: 'story-fixture',
      hostId: 'story-fixture-viewport-expansion-host',
      contentIds: ['image-fixture'],
      views: [{ bdcId: 'card-fixture', persoId: 'image-fixture' }],
      carousel: {
        selectionEvent: 'story-fixture:carousel:select',
        commandEvent: 'story-fixture:carousel:command',
        automatic: false,
        trackId: 'story-fixture',
        trackActivateEvent: 'track:activate',
        trackDeactivateEvent: 'track:deactivate',
      },
      gestureEndEvent: 'story-fixture:viewport-expansion:gesture-ended',
      keyboardToggleEvent: 'story-fixture:viewport-expansion:keyboard-toggle',
      escapeEvent: 'story-fixture:viewport-expansion:escape',
      openHostEvent: 'story-fixture:viewport-expansion:open-host',
      closeHostEvent: 'story-fixture:viewport-expansion:close-host',
      finishCloseHostEvent: 'story-fixture:viewport-expansion:finish-close-host',
      focusReadyEvent: 'story-fixture:viewport-expansion:focus-ready',
      transitionMs: 320,
    }
    const result = viewportExpansionStrap(makeInput(
      'viewport',
      config.gestureEndEvent,
      { sourceId: 'image-fixture', captureState: { deltaX: 1, deltaY: 0 } },
      { [ELCE_VIEWPORT_EXPANSION_RUNTIME_KEY]: config },
    ))

    expect(initializeViewportGestureCapture()).toEqual({ deltaX: 0, deltaY: 0 })
    expect(trackViewportGesture({ sample: { movementX: -10, movementY: 2 }, captureState: { deltaX: 4, deltaY: 1 } }))
      .toEqual({ captureState: { deltaX: -6, deltaY: 3 } })
    expect(result).toMatchObject([
      {
        update: {
          expandedContentId: 'image-fixture',
          closingContentId: null,
          activeCardBdcId: 'card-fixture',
          [VIEWPORT_TRANSITION_PENDING_KEY]: true,
        },
        events: expect.arrayContaining([
          { name: 'story-fixture:viewport:content:image-fixture:open', visibility: 'story' },
          { name: 'story-fixture:viewport-expansion:open-host', visibility: 'story' },
          { name: 'elce:viewport-expansion:request-scroll-lock', visibility: 'scene' },
          { name: 'story-fixture:viewport:carousel:card-fixture:current', visibility: 'story' },
        ]),
      },
      [{ offsetMs: 320, step: { update: { [VIEWPORT_TRANSITION_PENDING_KEY]: false } } }],
    ])
  })

  it('ignores every enlargement input while the enlargement transition runs', () => {
    const config = makeViewportConfiguration()
    const opening = {
      [ELCE_VIEWPORT_EXPANSION_RUNTIME_KEY]: config,
      expandedContentId: 'image-fixture',
      [VIEWPORT_TRANSITION_PENDING_KEY]: true,
    }
    const tap = { sourceId: 'image-fixture', captureState: { deltaX: 0, deltaY: 0 } }
    const swipe = { sourceId: 'image-fixture', captureState: { deltaX: -60, deltaY: 0 } }

    expect(viewportExpansionStrap(makeInput('viewport', config.gestureEndEvent, tap, opening))).toBeUndefined()
    expect(viewportExpansionStrap(makeInput('viewport', config.gestureEndEvent, swipe, opening))).toBeUndefined()
    expect(viewportExpansionStrap(makeInput('viewport', config.escapeEvent, undefined, opening))).toBeUndefined()
    expect(viewportExpansionStrap(makeInput('viewport', config.keyboardToggleEvent, { contentPersoId: 'image-fixture' }, opening)))
      .toBeUndefined()
    const opened = { ...opening, [VIEWPORT_TRANSITION_PENDING_KEY]: false }
    expect(viewportExpansionStrap(makeInput('viewport', config.escapeEvent, undefined, opened))).toMatchObject([
      {
        update: { expandedContentId: null, closingContentId: 'image-fixture', [VIEWPORT_TRANSITION_PENDING_KEY]: true },
        events: expect.arrayContaining([{ name: 'story-fixture:viewport:content:image-fixture:close', visibility: 'story' }]),
      },
      [{ offsetMs: 320, step: { update: { [VIEWPORT_TRANSITION_PENDING_KEY]: false } } }],
    ])
  })

  it('changes an enlarged Carousel view only after the enlargement transition', () => {
    const carouselState = {
      activeCardBdcId: 'card-a',
      carouselSession: { activeIndex: 0, automatic: false, paused: false, generation: 0, repetition: 0 },
      expandedContentId: 'image-a',
      [ELCE_VIEWPORT_EXPANSION_RUNTIME_KEY]: makeViewportConfiguration(),
      [ELCE_CAROUSEL_RUNTIME_KEY]: {
        prefix: 'page:carousel',
        storyId: 'story-fixture',
        cardIds: ['card-a', 'card-b'],
        expandableViewIds: ['card-a', 'card-b'],
        selectionEvent: 'page:carousel:select-card',
        commandEvent: 'page:carousel:command',
        timerEvent: 'elce:carousel:auto-timer',
        automatic: false,
        repeatCount: 0,
        trackId: 'page-carousel',
        trackActivateEvent: 'track:activate',
        trackDeactivateEvent: TRACK_EVENT_DEACTIVATE,
        views: [
          { bdcId: 'card-a', persoId: 'image-a', durationMs: 1000, media: false, reveals: [] },
          { bdcId: 'card-b', persoId: 'image-b', durationMs: 1000, media: false, reveals: [] },
        ],
      },
    }

    expect(selectCarouselCardStrap(makeCarouselCommand('next', 100, { ...carouselState, [VIEWPORT_TRANSITION_PENDING_KEY]: true })))
      .toBeUndefined()
    expect(selectCarouselCardStrap(makeCarouselCommand('next', 500, carouselState))).toMatchObject([[
      {
        update: { activeCardBdcId: 'card-b', expandedContentId: 'image-b', [VIEWPORT_TRANSITION_PENDING_KEY]: true },
        events: expect.arrayContaining([
          { name: 'story-fixture:viewport:carousel:card-a:collapsed' },
          { name: 'story-fixture:viewport:carousel:card-b:expanded' },
        ]),
      },
      [{ offsetMs: 320, step: { update: { [VIEWPORT_TRANSITION_PENDING_KEY]: false } } }],
    ]])
  })
})

/** Builds the viewport enlargement runtime configuration of one fixture story. */
function makeViewportConfiguration() {
  return {
    storyId: 'story-fixture',
    hostId: 'story-fixture-viewport-expansion-host',
    contentIds: ['image-fixture', 'image-a', 'image-b'],
    views: [{ bdcId: 'card-a', persoId: 'image-a' }, { bdcId: 'card-b', persoId: 'image-b' }],
    gestureEndEvent: 'story-fixture:viewport-expansion:gesture-ended',
    keyboardToggleEvent: 'story-fixture:viewport-expansion:keyboard-toggle',
    escapeEvent: 'story-fixture:viewport-expansion:escape',
    openHostEvent: 'story-fixture:viewport-expansion:open-host',
    closeHostEvent: 'story-fixture:viewport-expansion:close-host',
    finishCloseHostEvent: 'story-fixture:viewport-expansion:finish-close-host',
    focusReadyEvent: 'story-fixture:viewport-expansion:focus-ready',
    transitionMs: 320,
  }
}

/** Builds the immutable runtime values supplied to one grouped scene callback. */
function makeInput(
  strapName: string,
  eventName: string,
  eventData: Readonly<Record<string, unknown>> | undefined,
  state: Readonly<Record<string, unknown>>,
): StrapExecutionInput {
  return {
    strapName,
    event: { name: eventName, ...(eventData === undefined ? {} : { data: eventData }) },
    state,
    meta: {},
    context: { planned: createPlannedStrapHelpers() },
  } as unknown as StrapExecutionInput
}

/** Builds one Carousel command input with the actual planned event helpers. */
function makeCarouselCommand(
  command: string,
  applyAtMs: number,
  state: Readonly<Record<string, unknown>>,
): StrapExecutionInput {
  return {
    strapName: 'carousel',
    event: { name: 'page:carousel:command', data: { command }, applyAtMs },
    state,
    meta: {},
    context: { planned: createPlannedStrapHelpers() },
  } as unknown as StrapExecutionInput
}
