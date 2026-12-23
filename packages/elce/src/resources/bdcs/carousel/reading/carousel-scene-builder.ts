import { AutoCapsule, CAPSULE_TYPE, EVENT_ACTION } from '@codplay/capsule-automation'
import { CapsuleDistribution, CapsulePreset } from '@codplay/capsule-automation'
import type { AuthorRecord, AuthorStrapCollection, PersoDoc, SceneListenRule, StoryDoc } from 'codplay/scene/types'
import { TRACK_EVENT_ACTIVATE, TRACK_EVENT_DEACTIVATE } from 'codplay/runtime/player'
import {
  MEDIA_ENDED_EVENT,
  MEDIA_ERROR_EVENT,
  MEDIA_PLAY_ERROR_EVENT,
} from 'codplay/runtime/components/media'
import { CARD_BDC_TYPE, CARD_PRESET_ID } from '../../card/card-config'
import { CAROUSEL_PRESET_ID } from '../carousel-config'
import { CAROUSEL_TRANSITION } from '../../../revelation/revelation-config'
import { STATISTICAL_GRAPH_BDC_TYPE } from '../../statistical-graph/statistical-graph-config'
import {
  CAROUSEL_CONFIG,
  CAROUSEL_IMAGE_POSITION,
  CAROUSEL_PLAYBACK_MODE,
} from '../carousel-config'
import type { CarouselBdcEntry } from '../domain/carousel-types'
import type { ResourceBdc } from '../../../document/resource-document-types'
import { ElceCardPresetBuilder } from '../../../../core/presets/card-preset-builder'
import { ElceCardBdcSceneBuilder } from '../../card/reading/card-bdc-scene-builder'
import type { CardBdcSceneBuildInput } from '../../card/reading/card-bdc-scene-builder'
import { ElceStatisticalGraphSceneBuilder } from '../../statistical-graph/reading/statistical-graph-scene-builder'
import { createPageBottomMarkerPerso } from '../../../pages/page-completion/page-bottom-marker'
import { createResolvedRevelationAction } from '../../../revelation/revelation-action'
import type { CarouselSceneBuild, CarouselSceneBuildInput } from './carousel-scene-builder-types'
import {
  addViewportExpansionToStory,
  isViewportExpansionPerso,
  type ViewportExpansionCarouselView,
} from '../../../viewport-expansion/viewport-expansion-builder'
import { ELCE_CAROUSEL_RUNTIME_KEY, selectCarouselCardStrap } from '../../../../builders/scene-functions/carousel'
import {
  ELCE_CAROUSEL_AUTO_START_EVENT,
  ELCE_CAROUSEL_MEDIA_ACTION,
  ELCE_CAROUSEL_MEDIA_ENDED_EVENT,
  ELCE_CAROUSEL_MEDIA_ERROR_EVENT,
  ELCE_CAROUSEL_TIMER_EVENT,
  ELCE_TEMP_SCORM_CAROUSEL_VIDEO_PRIME_CLASS,
} from './carousel-runtime-types'
import { initializeViewportGestureCapture, trackViewportGesture } from '../../../../builders/scene-functions/viewport-expansion'
import { appendClassToMarkupElement, sceneClassRule, sceneStyleClassName } from '../../../../builders/scene-style/scene-style-classes'
import { appearanceClassNameForBdc } from '../../../../builders/scene-style/appearance-class-names'
import type { ResourceInlineTextSceneFeature } from '../../../document/resource-inline-text-feature'
import { ListReferenceService } from '../../../list/domain/list-reference-service'
import { resolveCarouselViewStarts } from '../domain/carousel-service'

const statisticalGraphSceneBuilder = new ElceStatisticalGraphSceneBuilder()
const listReferenceService: ListReferenceService = new ListReferenceService()
const CAROUSEL_FADE_DURATION_MS = 800

type CarouselViewBuild = Readonly<{
  readonly markup: string
  readonly rootClassName: string
  readonly contentPersos: readonly PersoDoc<string>[]
  readonly mediaPersos: readonly PersoDoc<string>[]
  /** Initial story state for the view's live content straps. */
  readonly state: AuthorRecord
  readonly straps: AuthorStrapCollection
  readonly listen: readonly SceneListenRule[]
  readonly revealEventimes: readonly Readonly<{ name: string; startAt: number }>[]
  readonly styleSheet: string
}>

type ScheduledView = Readonly<{
  readonly entry: CarouselBdcEntry
  readonly bdc: ResourceBdc
  readonly startMs: number
  readonly endMs: number
}>

/** Builds a Carousel scene whose ordered children use the existing Capsule sequence. */
export class ElceCarouselSceneBuilder {
  private readonly presetBuilder: ElceCardPresetBuilder
  private readonly cardBdcSceneBuilder: ElceCardBdcSceneBuilder
  private readonly inlineTextSceneFeature: ResourceInlineTextSceneFeature | undefined

  /** Creates a Carousel builder sharing the selected preset and Card builders. */
  public constructor(
    presetBuilder: ElceCardPresetBuilder,
    cardBdcSceneBuilder: ElceCardBdcSceneBuilder,
    inlineTextSceneFeature?: ResourceInlineTextSceneFeature,
  ) {
    this.presetBuilder = presetBuilder
    this.cardBdcSceneBuilder = cardBdcSceneBuilder
    this.inlineTextSceneFeature = inlineTextSceneFeature
  }

  /** Projects Carousel settings and illustrative BDCs into a CodPlay story. */
  public build(input: CarouselSceneBuildInput): CarouselSceneBuild {
    const { pageId, bdcId } = input
    const content = input.content
    const displayMode = input.displayMode ?? 'content'
    const navigation = input.navigation ?? 'points'
    const pageCompletion = input.pageCompletion ?? 'last-card'
    if (navigation === 'none' && displayMode !== 'scene') {
      throw new Error('La navigation Carousel ne peut être retirée que dans une scène pleine page.')
    }
    if (pageCompletion === 'external' && displayMode !== 'scene') {
      throw new Error('La fin externe de page Carousel exige une scène pleine page.')
    }
    const prefix = `${pageId}:${bdcId}`
    const rootId = `${pageId}-${bdcId}`
    const capsulePartId = `${prefix}:carousel:capsule`
    const navigationPartId = `${prefix}:carousel:navigation`
    const selectionEvent = `${prefix}:select-card`
    const diapoRootId = displayMode === 'scene' ? input.completionEventRootId ?? rootId : undefined
    const schedule = resolveCardSchedule({ ...input, content })
    const parentIntroRef = input.revelationSettings.defaults.intro
    const parentOutroRef = input.revelationSettings.defaults.outro
    const capsule = new AutoCapsule({
      capsule: {
        id: `${rootId}-capsule`,
        type: CAPSULE_TYPE.carousel,
        className: [
          'elce-carousel-capsule',
          ...(displayMode === 'scene' ? ['elce-carousel-capsule--scene'] : []),
          ...(content.playbackMode === CAROUSEL_PLAYBACK_MODE.AUTOMATIC
            ? [ELCE_TEMP_SCORM_CAROUSEL_VIDEO_PRIME_CLASS]
            : []),
        ].join(' '),
        grid: { className: 'elce-carousel-capsule__grid' },
        defaults: {
          introTransitionRef: parentIntroRef,
          outroTransitionRef: parentOutroRef,
          generateDefaultOutro: input.revelationSettings.generateDefaultOutro,
        },
      },
      children: schedule.map((entry, index) => {
        const revelation = input.revelationSettings.entries[entry.bdc.id]
        if (revelation === undefined) throw new Error(`Les réglages résolus de révélation de ${entry.bdc.id} sont absents.`)
        return {
          id: entry.bdc.id,
          order: index,
          timeRange: { startMs: entry.startMs, endMs: entry.endMs },
          className: 'elce-carousel-view',
          events: {
            intro: {
              name: `${prefix}:card:${entry.bdc.id}:intro`,
              action: EVENT_ACTION.intro,
              ref: revelation.intro,
              ...(revelation.intro === CAROUSEL_TRANSITION.FADE
                ? { durationMs: CAROUSEL_FADE_DURATION_MS }
                : {}),
            },
            outro: {
              name: `${prefix}:card:${entry.bdc.id}:outro`,
              action: EVENT_ACTION.outro,
              ref: revelation.outro,
              ...(revelation.outro === CAROUSEL_TRANSITION.FADE
                ? { durationMs: CAROUSEL_FADE_DURATION_MS }
                : {}),
            },
          },
        }
      }),
    })
    const capsuleResult = capsule.resolve()
    const capsulePresentationClass = sceneStyleClassName('carousel-capsule', rootId)
    const capsuleClassName = `${capsuleResult.capsule.className} ${capsulePresentationClass}`
    const firstCardBdcId = content.cards[0]?.bdcId ?? null
    const viewBuilds = new Map(schedule.map((entry) => {
      const firstCard = entry.bdc.id === firstCardBdcId
      const entryEventName = content.playbackMode === CAROUSEL_PLAYBACK_MODE.AUTOMATIC
        ? `${prefix}:card:${entry.bdc.id}:intro`
        : `${prefix}:card:${entry.bdc.id}:selected`
      const exitEventName = content.playbackMode === CAROUSEL_PLAYBACK_MODE.AUTOMATIC
        ? `${prefix}:card:${entry.bdc.id}:outro`
        : `${prefix}:card:${entry.bdc.id}:unselected`
      const entryTriggerMode = content.playbackMode === CAROUSEL_PLAYBACK_MODE.AUTOMATIC
        ? 'compiled-eventime'
        : 'live'
      return [
        entry.bdc.id,
        buildView(
          input,
          entry.bdc,
          displayMode === 'scene',
          this.cardBdcSceneBuilder,
          this.inlineTextSceneFeature,
          entryEventName,
          exitEventName,
          firstCard,
          entryTriggerMode,
        ),
      ] as const
    }))
    const lastCardBdcId = capsuleResult.children.at(-1)?.id
    const cardMountTarget = diapoRootId ?? capsulePartId
    const mediaStoryId = input.storyId ?? [pageId, bdcId].join('-')
    const commandEvent = prefix + ':command'
    const mediaPersos = schedule.flatMap(({ bdc: viewBdc }) => {
      const build = viewBuilds.get(viewBdc.id)
      return build?.mediaPersos.map((perso) => configureCarouselMediaPerso(
        perso,
        viewBdc.id,
        prefix,
        mediaStoryId,
        commandEvent,
      )) ?? []
    })
    const contentPersos = [...viewBuilds.values()].flatMap((build) => build.contentPersos.map((perso) =>
      addCarouselSwipeCapture(perso, selectionEvent),
    ))
    const expandableViews: readonly ViewportExpansionCarouselView[] = schedule.flatMap((entry) => {
      const viewBuild = viewBuilds.get(entry.bdc.id)
      return viewBuild?.mediaPersos
        .filter(isViewportExpansionPerso)
        .map((perso) => ({ bdcId: entry.bdc.id, persoId: perso.id })) ?? []
    })
    const cardPersos = capsuleResult.children.flatMap((child) => {
      const entry = schedule.find((candidate) => candidate.bdc.id === child.id)
      const viewBuild = viewBuilds.get(child.id)
      if (entry === undefined || viewBuild === undefined) throw new Error(`La vue Carousel ${child.id} est introuvable.`)
      return [
        ...createCarouselCardPersos(prefix, cardMountTarget, child, entry.bdc, viewBuild, firstCardBdcId, displayMode === 'scene', selectionEvent),
        ...(diapoRootId !== undefined && child.id === lastCardBdcId && pageCompletion === 'last-card'
          ? [createCarouselCompletionMarker(
            input.pageId,
            input.bdcId,
            child.id,
            diapoRootId,
            input.playerSettings.progression.pageCompletionObservation,
          )]
          : []),
      ]
    })
    const storyId = input.storyId ?? `${pageId}-${bdcId}`
    const viewStraps = Object.assign({}, ...Array.from(viewBuilds.values(), (view) => view.straps))
    const viewListen = Array.from(viewBuilds.values()).flatMap((view) => view.listen)
    const navigationPersos = navigation === 'none' ? [] : content.cards.map((entry, index) => {
      const child = capsuleResult.children.find((candidate) => candidate.id === entry.bdcId)
      const bdc = input.cards.find((candidate) => candidate.id === entry.bdcId)
      if (child === undefined || bdc === undefined) throw new Error(`La vue Carousel ${entry.bdcId} n’a pas de placement résolu.`)
      return createCarouselNavigationPerso(prefix, navigationPartId, child, bdc, index, firstCardBdcId, selectionEvent)
    })
    const card = displayMode === 'scene'
      ? undefined
      : this.presetBuilder.build(
        CAROUSEL_PRESET_ID,
        rootId,
        `${pageId}:${bdcId}:carousel`,
        {
          frame: createCapsuleMarkup(rootId, capsulePartId, capsuleClassName, parentIntroRef, parentOutroRef),
          navigation: '',
        },
      )
    const markup = card === undefined
      ? ''
      : appendClassToMarkupElement(
        card.markup,
        rootId,
        appearanceClassNameForBdc(bdcId, input.appearanceClassNamesByTarget),
      )
    const story: StoryDoc<string> = {
      id: storyId,
      state: {
        ...Object.assign({}, ...Array.from(viewBuilds.values(), (view) => view.state)),
        activeCardBdcId: firstCardBdcId,
        manualCarouselSelection: false,
        carouselSession: {
          automatic: false,
          paused: false,
          mediaPaused: false,
          mediaEnded: false,
          deadlineMs: null,
          remainingMs: null,
          viewStartedAtMs: 0,
          generation: 0,
          repetition: 0,
        },
        [ELCE_CAROUSEL_RUNTIME_KEY]: {
          prefix,
          storyId,
          cardIds: content.cards.map((entry) => entry.bdcId),
          expandableViewIds: expandableViews.map((view) => view.bdcId),
          selectionEvent,
          commandEvent,
          timerEvent: ELCE_CAROUSEL_TIMER_EVENT,
          automatic: content.playbackMode === CAROUSEL_PLAYBACK_MODE.AUTOMATIC,
          repeatCount: content.repeatCount ?? CAROUSEL_CONFIG.defaultRepeatCount,
          trackId: storyId,
          trackActivateEvent: TRACK_EVENT_ACTIVATE,
          trackDeactivateEvent: TRACK_EVENT_DEACTIVATE,
          views: schedule.map((entry) => ({
            bdcId: entry.bdc.id,
            persoId: expandableViews.find((view) => view.bdcId === entry.bdc.id)?.persoId ?? '',
            durationMs: entry.endMs - entry.startMs,
            media: viewBuilds.get(entry.bdc.id)?.mediaPersos.some((perso) => perso.type === 'media') ?? false,
            reveals: viewBuilds.get(entry.bdc.id)?.revealEventimes ?? [],
          })),
        },
      },
      persos: [
        ...(diapoRootId === undefined ? [] : [createDiapoCarouselRoot(
          diapoRootId,
          capsuleClassName,
          parentIntroRef,
          parentOutroRef,
          appearanceClassNameForBdc(bdcId, input.appearanceClassNamesByTarget),
          navigation,
        )]),
        ...(diapoRootId === undefined || navigation === 'none'
          ? []
          : [createDiapoNavigationHost(diapoRootId, rootId, navigationPartId)]),
        ...cardPersos,
        ...mediaPersos,
        ...contentPersos,
        ...navigationPersos,
      ],
      eventimes: content.playbackMode === CAROUSEL_PLAYBACK_MODE.AUTOMATIC
        ? [{
            name: ELCE_CAROUSEL_AUTO_START_EVENT,
            startAt: 0,
            visibility: 'public',
            data: { storyId, commandEvent },
          }]
        : [],
      straps: { [selectionEvent]: selectCarouselCardStrap, [commandEvent]: selectCarouselCardStrap, ...viewStraps },
      listen: [
        { on: selectionEvent, straps: [selectionEvent] },
        { on: commandEvent, straps: [commandEvent] },
        ...viewListen,
      ],
    }
    const expandedStory = addViewportExpansionToStory(story, input.playerSettings.interactions.viewportExpansion, {
      selectionEvent,
      commandEvent,
      views: expandableViews,
      automatic: content.playbackMode === CAROUSEL_PLAYBACK_MODE.AUTOMATIC,
      trackId: storyId,
    })
    return {
      markup,
      story: expandedStory,
      styleSheet: [
        capsuleResult.styleSheet,
        sceneClassRule(capsulePresentationClass, displayMode === 'scene'
          ? { height: '100%' }
          : { aspectRatio: `${content.aspectRatio.width} / ${content.aspectRatio.height}` }),
        ...Array.from(viewBuilds.values(), (view) => view.styleSheet),
      ]
        .filter((styleSheet) => styleSheet.length > 0)
        .join('\n'),
    }
  }
}

/** Resolves Carousel entry durations into the ranges consumed by CapsuleDistribution. */
function resolveCardSchedule(input: CarouselSceneBuildInput): readonly ScheduledView[] {
  const cardById = new Map(input.cards.map((bdc) => [bdc.id, bdc]))
  const starts = resolveCarouselViewStarts(input.content)
  const authoredBounds = input.content.cards.map((entry, index) => {
    const bdc = cardById.get(entry.bdcId)
    if (bdc === undefined || (bdc.type !== 'card' && bdc.type !== 'statistical-graph')) {
      throw new Error(`Le BDC ${entry.bdcId} du Carousel est introuvable ou non illustratif.`)
    }
    const durationMs = entry.durationMs ?? input.content.defaultViewDurationMs
    const startMs = starts[index]!
    const endMs = startMs + durationMs
    return { entry, bdc, startMs, endMs }
  })
  const clipDurationMs = authoredBounds.at(-1)?.endMs ?? 0
  const distribution = CapsuleDistribution.compute({
    clipDurationMs,
    mode: CapsulePreset.resolve({ capsuleType: CAPSULE_TYPE.carousel }).mode,
    children: authoredBounds.map(({ entry, startMs, endMs: cardEndMs }) => ({
      trackId: entry.bdcId,
      lockedIntroMs: startMs,
      lockedOutroMs: cardEndMs,
    })),
  })
  const distributedById = new Map(distribution.children.map((child) => [child.trackId, child]))
  return authoredBounds.map(({ entry, bdc }) => {
    const range = distributedById.get(entry.bdcId)
    if (range === undefined) throw new Error(`CapsuleDistribution n’a pas résolu la carte ${entry.bdcId}.`)
    return { entry, bdc, startMs: range.introMs, endMs: range.outroMs }
  })
}

/** Builds one supported illustration view using its existing BDC scene builder. */
function buildView(
  input: CarouselSceneBuildInput,
  bdc: ResourceBdc,
  photoMediaRoot: boolean,
  cardBdcSceneBuilder: ElceCardBdcSceneBuilder,
  inlineTextSceneFeature: ResourceInlineTextSceneFeature | undefined,
  entryEventName: string | undefined,
  exitEventName: string | undefined,
  initiallyVisible: boolean,
  entryTriggerMode: NonNullable<CardBdcSceneBuildInput['entryTriggerMode']>,
): CarouselViewBuild {
  switch (bdc.type) {
    case CARD_BDC_TYPE: {
      const hasEmbeddedList = listReferenceService.referencesIn([bdc]).length > 0
      return cardBdcSceneBuilder.build({
        pageId: input.pageId,
        containerBdcId: input.bdcId,
        bdc,
        mediaSources: input.mediaSources,
        mediaTypes: input.mediaTypes,
        photoMediaRoot,
        ...(bdc.presetId === CARD_PRESET_ID.LIST || hasEmbeddedList ? { entryEventName, entryTriggerMode, exitEventName, initiallyVisible } : {}),
        appearanceClassNamesByTarget: input.appearanceClassNamesByTarget,
      })
    }
    case STATISTICAL_GRAPH_BDC_TYPE:
      return {
        ...statisticalGraphSceneBuilder.build(
          bdc,
          `${input.pageId}-${input.bdcId}-graph-${bdc.id}`,
          `${input.pageId}:${input.bdcId}:card:${bdc.id}`,
          appearanceClassNameForBdc(bdc.id, input.appearanceClassNamesByTarget),
          inlineTextSceneFeature,
        ),
        state: {},
        straps: {},
        listen: [],
        revealEventimes: [],
      }
    default:
      throw new Error(`Le BDC ${bdc.id} n’est pas une illustration prise en charge par Carousel.`)
  }
}

/** Observes the final visible Diapo Carousel Card through the shared Page event. */
function createCarouselCompletionMarker(
  pageId: string,
  carouselBdcId: string,
  cardBdcId: string,
  rootId: string,
  settings: CarouselSceneBuildInput['playerSettings']['progression']['pageCompletionObservation'],
): PersoDoc<string> {
  return createPageBottomMarkerPerso({
    pageId,
    markerId: `${pageId}:${carouselBdcId}-completion-marker`,
    rootId,
    targetPartId: `${pageId}:${carouselBdcId}:card:${cardBdcId}:root`,
    settings,
    className: 'elce-page-bottom-marker elce-carousel-completion-marker',
  })
}

/** Combines the Diapo Carousel root, capsule grid and completion scrollport. */
function createDiapoCarouselRoot(
  rootId: string,
  capsuleClassName: string,
  introTransitionRef: string,
  outroTransitionRef: string,
  appearanceClassName: string,
  navigation: 'points' | 'none',
): PersoDoc<string> {
  return {
    id: rootId,
    type: 'scroll-container',
    initial: {
      tag: 'section',
      attr: {
        id: rootId,
        'aria-label': 'Contenu du Carousel',
        'data-intro-transition': introTransitionRef,
        'data-outro-transition': outroTransitionRef,
      },
      className: [
        'elce-card--carousel',
        'elce-diapo-content',
        'elce-diapo-carousel-root',
        ...(navigation === 'none' ? ['elce-diapo-carousel-root--no-navigation'] : []),
        appearanceClassName,
        ...capsuleClassName.split(/\s+/),
      ].join(' '),
      move: '@root',
    },
  }
}

/** Creates the Diapo navigation region as a direct grid row of the Carousel root. */
function createDiapoNavigationHost(containerRootId: string, navigationId: string, navigationPartId: string): PersoDoc<string> {
  return {
    id: `${navigationId}-navigation-host`,
    type: 'layout',
    initial: {
      move: { target: containerRootId },
      className: 'elce-carousel__navigation',
      markup: `<nav id="${navigationId}-navigation" aria-label="Vues du carousel"><!-- data-part="${navigationPartId}" --></nav>`,
    },
  }
}

/** Creates the fixed AutoCapsule host with its generated layout classes. */
function createCapsuleMarkup(
  rootId: string,
  capsulePartId: string,
  capsuleClassName: string,
  introTransitionRef: string,
  outroTransitionRef: string,
): string {
  return `<div id="${rootId}-capsule" class="${capsuleClassName}" data-intro-transition="${introTransitionRef}" data-outro-transition="${outroTransitionRef}"><!-- data-part="${capsulePartId}" --></div>`
}

/** Creates a Card layout root with its Capsule transition actions. */
function createCarouselCardPersos(
  prefix: string,
  capsulePartId: string,
  child: ReturnType<AutoCapsule['resolve']>['children'][number],
  bdc: ResourceBdc,
  cardBuild: CarouselViewBuild,
  firstCardBdcId: string | null,
  photoMediaRoot: boolean,
  selectionEvent: string,
): readonly PersoDoc<string>[] {
  const selectedEvent = `${prefix}:card:${bdc.id}:selected`
  const unselectedEvent = `${prefix}:card:${bdc.id}:unselected`
  const introEvent = child.events.intro
  const outroEvent = child.events.outro
  const actions: Record<string, unknown> = {
    [selectedEvent]: {
      className: { add: 'elce-carousel-view--visible', remove: 'elce-carousel-view--hidden' },
      attr: { 'aria-hidden': 'false', inert: false },
          ...(introEvent === undefined ? {} : createResolvedRevelationAction(introEvent)),
    },
    [unselectedEvent]: {
      className: { add: 'elce-carousel-view--hidden', remove: 'elce-carousel-view--visible' },
      attr: { 'aria-hidden': 'true', inert: true },
          ...(outroEvent === undefined ? {} : createResolvedRevelationAction(outroEvent)),
    },
  }
  for (const event of Object.values(child.events)) {
    switch (event.action) {
      case EVENT_ACTION.intro:
        actions[event.name] = {
          className: { add: 'elce-carousel-view--visible', remove: 'elce-carousel-view--hidden' },
          attr: { 'aria-hidden': 'false', inert: false },
          ...createResolvedRevelationAction(event),
        }
        break
      case EVENT_ACTION.outro:
        actions[event.name] = {
          className: { add: 'elce-carousel-view--hidden', remove: 'elce-carousel-view--visible' },
          attr: { 'aria-hidden': 'true', inert: true },
          ...createResolvedRevelationAction(event),
        }
        break
      default:
        throw new Error(`Action de transition Carousel non prise en charge : ${event.action}`)
    }
  }
  const className = [
    child.className,
    cardBuild.rootClassName,
    photoMediaRoot && bdc.presetId === CARD_PRESET_ID.PHOTO ? 'elce-carousel-photo__media' : null,
    firstCardBdcId === bdc.id ? 'elce-carousel-view--visible' : 'elce-carousel-view--hidden',
    bdc.presetId === CARD_PRESET_ID.TEXT_IMAGE && bdc.card?.imagePosition === CAROUSEL_IMAGE_POSITION.RIGHT
      ? 'elce-carousel-view--image-right'
      : null,
  ].filter(Boolean).join(' ')
  const cardRoot: PersoDoc<string> = {
    id: `${prefix}-card-${bdc.id}`,
    type: 'layout',
    initial: {
      move: { target: capsulePartId },
      className,
      attr: { 'aria-hidden': firstCardBdcId !== bdc.id, inert: firstCardBdcId !== bdc.id },
      style: {
        opacity: firstCardBdcId === bdc.id ? 1 : 0,
        x: 0,
        y: 0,
        scale: 1,
      },
      markup: cardBuild.markup,
    },
    emit: createCarouselSwipeCapture(`${prefix}:card:${bdc.id}`, selectionEvent),
    actions,
  }
  return [cardRoot]
}

/** Connects one native Card video to its Carousel transport and completion events. */
function configureCarouselMediaPerso(
  perso: PersoDoc<string>,
  cardBdcId: string,
  prefix: string,
  storyId: string,
  commandEvent: string,
): PersoDoc<string> {
  if (perso.type !== 'media') return perso
  const mediaActions = Object.fromEntries(
    Object.keys(ELCE_CAROUSEL_MEDIA_ACTION).map((action) => [
      prefix + ':media:' + cardBdcId + ':' + action.toLowerCase(),
      { broadcast: { type: action } },
    ]),
  )
  const eventData = { storyId, commandEvent, cardBdcId }
  const publicEvent = (name: string) => ({
    event: { name, data: eventData, visibility: 'public' as const },
  })
  return {
    ...perso,
    actions: { ...perso.actions, ...mediaActions },
    emit: {
      ...perso.emit,
      [MEDIA_ENDED_EVENT]: publicEvent(ELCE_CAROUSEL_MEDIA_ENDED_EVENT),
      [MEDIA_ERROR_EVENT]: publicEvent(ELCE_CAROUSEL_MEDIA_ERROR_EVENT),
      [MEDIA_PLAY_ERROR_EVENT]: publicEvent(ELCE_CAROUSEL_MEDIA_ERROR_EVENT),
    },
  }
}

/** Adds the existing pointer-capture route that turns a horizontal swipe into Carousel selection. */
function addCarouselSwipeCapture(perso: PersoDoc<string>, selectionEvent: string): PersoDoc<string> {
  const pointerdown = perso.emit?.pointerdown
  const swipeCapture = createCarouselSwipeCapture(perso.id, selectionEvent).pointerdown
  return {
    ...perso,
    emit: {
      ...perso.emit,
      pointerdown: [
        ...(pointerdown === undefined ? [] : Array.isArray(pointerdown) ? pointerdown : [pointerdown]),
        swipeCapture,
      ],
    },
  }
}

/** Builds one captured pointer gesture for a Carousel view root or text target. */
function createCarouselSwipeCapture(persoId: string, selectionEvent: string): NonNullable<PersoDoc<string>['emit']> {
  return {
    pointerdown: {
      event: { name: `${selectionEvent}:swipe-start:${persoId}`, visibility: 'story' },
      capture: {
        stateScope: 'story',
        trackOn: ['pointermove'],
        endOn: ['pointerup', 'pointercancel'],
        initCaptureState: initializeViewportGestureCapture,
        trackCommand: trackViewportGesture,
        endEmit: { name: selectionEvent, data: { sourcePersoId: persoId }, visibility: 'story' },
      },
    },
  }
}

/** Creates the CodPlay button that selects one Card BDC in either playback mode. */
function createCarouselNavigationPerso(
  prefix: string,
  navigationPartId: string,
  child: ReturnType<AutoCapsule['resolve']>['children'][number],
  bdc: ResourceBdc,
  index: number,
  firstCardBdcId: string | null,
  selectionEvent: string,
): PersoDoc<string> {
  const selectedEvent = `${prefix}:card:${bdc.id}:selected`
  const unselectedEvent = `${prefix}:card:${bdc.id}:unselected`
  const isFirstCard = firstCardBdcId === bdc.id
  const selectedAttributes = { type: 'button', 'aria-label': `Aller à la vue ${index + 1}`, 'aria-current': 'true' }
  const unselectedAttributes = { type: 'button', 'aria-label': `Aller à la vue ${index + 1}`, 'aria-current': 'false' }
  const actions: Record<string, unknown> = {
    [selectedEvent]: { className: { add: 'elce-carousel-dot--active', remove: 'elce-carousel-dot--inactive' }, attr: selectedAttributes },
    [unselectedEvent]: { className: { add: 'elce-carousel-dot--inactive', remove: 'elce-carousel-dot--active' }, attr: unselectedAttributes },
  }
  for (const event of Object.values(child.events)) {
    switch (event.action) {
      case EVENT_ACTION.intro:
        actions[event.name] = { className: { add: 'elce-carousel-dot--active', remove: 'elce-carousel-dot--inactive' }, attr: selectedAttributes }
        break
      case EVENT_ACTION.outro:
        actions[event.name] = { className: { add: 'elce-carousel-dot--inactive', remove: 'elce-carousel-dot--active' }, attr: unselectedAttributes }
        break
      default:
        throw new Error(`Action de navigation Carousel non prise en charge : ${event.action}`)
    }
  }
  return {
    id: `${prefix}-dot-${bdc.id}`,
    type: 'tag',
    initial: {
      tag: 'button',
      content: '•',
      className: isFirstCard ? 'elce-carousel-dot elce-carousel-dot--active' : 'elce-carousel-dot elce-carousel-dot--inactive',
      attr: isFirstCard ? selectedAttributes : unselectedAttributes,
      move: { target: navigationPartId },
    },
    emit: { click: { event: { name: selectionEvent, data: { cardBdcId: bdc.id }, visibility: 'story' } } },
    actions,
  }
}
