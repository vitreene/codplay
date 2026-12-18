import type { SightySceneSourceValue } from '@codplay/sighty'
import { BDC_TYPE, PAGE_TYPE } from '../learning-definition'
import { CHAPTER_TYPE } from '../organization/learning-organization-config'
import { buildFluxScene } from '../../../resources/pages/flux/flux-scene-builder'
import type { FluxSceneBuildOptions } from '../../../resources/pages/flux/flux-scene-builder-types'
import { buildDiapoScene } from '../../../resources/pages/diapo/diapo-scene-builder'
import { resetQuestionScene } from './learning-scenario-actions'
import type { LearningDocument } from '../document/learning-document'
import { pageAppearanceClassNames } from '../../../builders/scene-style/appearance-class-names'
import { mediaTypeFromMimeType } from '../../../domain/media/media-resource-service'
import type { PageSceneCache } from '../../../core/reading/page-scene-cache'
import { ElceEditorSettingsResolver } from '../../../domain/editor-settings/editor-settings-resolver'
import { bdcMediaIds } from './learning-scene-dependency-index'
import { createLearningSceneBuilders } from './learning-scene-builders'
import { createLearningAdditionalBdcBuilder } from '../evaluation/reading/learning-additional-bdc-builder'
import type { LearningPlayerOptions } from './learning-player-types'
import { withPageMediaStop } from '../../../core/reading/media-playback/page-media-playback'

const editorSettingsResolver = new ElceEditorSettingsResolver()

/** Builds the scene catalogue for pages that belong to the player scenario. */
export class LearningPageSceneCatalog {
  /** Builds the scene of every scenario page and drops cache entries of pages that left the scenario. */
  public build(
    document: LearningDocument,
    mediaSources: LearningPlayerOptions['mediaSources'],
    cache?: PageSceneCache,
  ): Readonly<{ scenes: Readonly<Record<string, SightySceneSourceValue>> }> {
    const pageIds = document.scenarioPageIds
    const activePageIds = new Set(pageIds)
    for (const cachedPageId of cache?.keys() ?? []) {
      if (!activePageIds.has(cachedPageId)) cache?.delete(cachedPageId)
    }
    return { scenes: this.buildPages(document, pageIds, mediaSources, cache).scenes }
  }

  /** Builds only the scenes of the given pages, keyed `scene-<pageId>`; other pages are not read. */
  public buildPages(
    document: LearningDocument,
    pageIds: readonly string[],
    mediaSources: LearningPlayerOptions['mediaSources'],
    cache?: PageSceneCache,
  ): Readonly<{ scenes: Readonly<Record<string, SightySceneSourceValue>> }> {
    const sceneBuilders = createLearningSceneBuilders(document.bdcs)
    const scenes = Object.fromEntries(pageIds.map((pageId) => [
      `scene-${pageId}`,
      this.buildPageSource(document, pageId, mediaSources, sceneBuilders, cache),
    ]))
    return { scenes }
  }

  /** Builds one page scene source, or returns the cached one when its dependencies are unchanged. */
  private buildPageSource(
    document: LearningDocument,
    pageId: string,
    mediaSources: LearningPlayerOptions['mediaSources'],
    sceneBuilders: ReturnType<typeof createLearningSceneBuilders>,
    cache?: PageSceneCache,
  ): SightySceneSourceValue {
    const page = document.pages.find((candidate) => candidate.id === pageId)
    if (page === undefined) throw new Error(`Page absente du document : ${pageId}`)
    const pageBdcs = page.bdcIds.map((bdcId) => document.bdcs.find((bdc) => bdc.id === bdcId))
    const chapterType = page.chapterId === null
      ? undefined
      : document.chapters.find((chapter) => chapter.id === page.chapterId)?.type
    const sceneChapterType = chapterType === CHAPTER_TYPE.EVALUATION ? CHAPTER_TYPE.EVALUATION : undefined
    const pageBdcIds = new Set(pageBdcs.flatMap((bdc) => bdc === undefined ? [] : [bdc.id]))
    const childBdcs = document.bdcs.filter((bdc) => bdc.parentBdcId !== null && pageBdcIds.has(bdc.parentBdcId))
    const sceneBdcs = pageBdcs.flatMap((bdc) => bdc === undefined ? [] : [bdc]).concat(childBdcs)
    const hasSummaryBdc = sceneBdcs.some((bdc) => bdc.type === BDC_TYPE.SUMMARY)
    const mediaIds = new Set(sceneBdcs.flatMap(bdcMediaIds))
    const pageMediaSources = Object.fromEntries([...mediaIds].flatMap((mediaId) => {
      const source = mediaSources?.[mediaId]
      return source === undefined ? [] : [[mediaId, source]]
    }))
    const pageMediaTypes = Object.fromEntries([...mediaIds].flatMap((mediaId) => {
      const media = document.medias.find((candidate) => candidate.id === mediaId)
      if (media === undefined) return []
      const type = mediaTypeFromMimeType(media.mimeType)
      return type === null ? [] : [[mediaId, type]]
    }))
    const editorSettings = editorSettingsResolver.resolvePage(page, document.bdcs, document.data.revelationDefaults)
    const scenePage = {
      id: page.id,
      type: page.type,
      bdcIds: page.bdcIds,
      appearance: page.appearance,
      chapterType: sceneChapterType,
    }
    const signature = JSON.stringify([
      scenePage,
      sceneBdcs,
      document.data.appearance,
      hasSummaryBdc ? [
        page.chapterId,
        document.data.summary.displayMode,
        document.data.summary.showAtRoot,
        document.data.scenarioEntries,
        document.chapters,
        document.pages.map((candidate) => [candidate.id, candidate.name]),
      ] : null,
      pageMediaSources,
      pageMediaTypes,
      editorSettings,
    ])
    const cached = cache?.get(pageId)
    if (cached?.signature === signature) {
      return cached.source
    }
    const appearanceClassNamesByTarget = pageAppearanceClassNames(
      document.data,
      page,
      sceneBdcs,
      (bdc) => {
        if (bdc.type === BDC_TYPE.EVALUATION_RESULT) return 'card-text-short'
        return undefined
      },
    )
    const scene = buildPageScene(page, document.bdcs, {
      mediaSources: pageMediaSources,
      mediaTypes: pageMediaTypes,
      editorSettings,
      appearanceClassNamesByTarget,
      evaluationQuestionMode: sceneChapterType === CHAPTER_TYPE.EVALUATION,
      ...sceneBuilders,
      buildAdditionalBdc: createLearningAdditionalBdcBuilder(
        document,
        sceneBuilders.cardBdcSceneBuilder,
        appearanceClassNamesByTarget,
        sceneBuilders.inlineTextSceneFeature,
      ),
    })
    const questionReset = scene.questionReset
    const sceneDoc = withPageMediaStop(scene.sceneDoc)
    const styleSheets = [...scene.styleSheets]
    const styleSheet = styleSheets.length === 0 ? '' : [
      '@layer elce.base, elce.defaults, elce.admin, elce.author;',
      `@layer elce.base {\n${styleSheets.join('\n')}\n}`,
    ].join('\n')
    const source: SightySceneSourceValue = questionReset === undefined && styleSheet.length === 0 ? sceneDoc : {
      sceneDoc,
      ...(styleSheet.length === 0 ? {} : { styleSheet }),
      ...(questionReset === undefined ? {} : { onReset: resetQuestionScene }),
    }
    cache?.set(pageId, { signature, source, styleSheets })
    return source
  }
}

/** Dispatches each page type to the scene builder that owns its presentation. */
function buildPageScene(
  page: LearningDocument['pages'][number],
  bdcs: LearningDocument['bdcs'],
  options: FluxSceneBuildOptions,
) {
  switch (page.type) {
    case PAGE_TYPE.FLUX:
      return buildFluxScene(page, bdcs, options)
    case PAGE_TYPE.DIAPO:
      return buildDiapoScene(page, bdcs, options)
  }
}
