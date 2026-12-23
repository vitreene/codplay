import type { RemixNode } from 'remix/component'
import { BDC_TYPE, LEARNING_PROFILE_TEXT_FIELD_ATTRIBUTES } from './learning-authoring-config'
import type { PageEditorRenderState } from './learning-page-editor-types'
import type { LearningBdc, LearningPage } from '../document/learning-document-types'
import type { LearningEditorFacade } from './learning-editor-facade'
import type { LearningPageEditorViewModel } from './learning-authoring-service'
import { renderRemixSectionEditor } from '../../../resources/bdcs/section/authoring/section-editor-remix-view'
import type { LearningTextFieldFeature } from '../inline-text/learning-inline-text-field'
import { renderQuestionEditor } from '../../../resources/bdcs/question/authoring/question-editor.tsx'
import { renderRemixEvaluationResultEditor } from './learning-evaluation-result-editor'
import { renderRemixCardEditor } from '../../../resources/bdcs/card/authoring/remix-card-editor'
import { RemixAvatarEditor } from '../../../resources/bdcs/avatar/authoring/remix-avatar-editor'
import { RemixCarouselEditor } from '../../../resources/bdcs/carousel/authoring/remix-carousel-editor'
import { renderRemixStatisticalGraphEditor } from '../../../resources/bdcs/statistical-graph/authoring/remix-statistical-graph-editor'
import { renderAppearanceTrigger } from '../../../core/authoring/appearance-trigger'
import { renderSummaryBdcEditor } from '../../../resources/bdcs/summary/authoring/summary-bdc-editor'

/** Renders one BDC with its native Remix editor and established action facade. */
export function renderLearningBdcEditor(
  bdc: LearningBdc,
  page: LearningPage,
  view: LearningPageEditorViewModel,
  actions: LearningEditorFacade,
  state: PageEditorRenderState,
  textFieldFeature: LearningTextFieldFeature,
): RemixNode {
  const listBdcs = [...view.bdcById.values()].filter((candidate) => candidate.type === BDC_TYPE.LIST)
  const listBdcContents = Object.fromEntries([...view.bdcById.values()].flatMap((candidate) =>
    candidate.type === BDC_TYPE.LIST && candidate.list != null && candidate.parentBdcId === bdc.id
      ? [[candidate.id, candidate.list] as const]
      : []))
  switch (bdc.type) {
    case BDC_TYPE.AVATAR:
      return bdc.avatar == null ? null : <RemixAvatarEditor
        bdcId={bdc.id} content={bdc.avatar}
        audioSource={bdc.avatar.take === null ? undefined : view.mediaSources[bdc.avatar.take.audioMediaId]}
        onInsert={(audio, timeline) => actions.importAvatarTake(bdc.id, audio, timeline)}
        onUpdate={(content) => actions.updateAvatar(bdc.id, content)}
        onOpenAppearanceTarget={state.onOpenAppearanceTarget}
      />
    case BDC_TYPE.SECTION:
      return renderRemixSectionEditor(bdc, page, state.editor.sectionData.data, actions, {
        session: state.editor.sectionSession,
        selectedAnchorBdcId: state.editingAnchorBdcId,
        onEditAnchorBdc: state.setEditingAnchorBdc,
        onCloseAnchorBdc: () => state.setEditingAnchorBdc(null),
        onOpenAppearanceTarget: state.onOpenAppearanceTarget,
        textFeature: state.editor.sectionTextFeature(bdc.id),
        textFieldFeature,
        textFieldAttributes: LEARNING_PROFILE_TEXT_FIELD_ATTRIBUTES,
        presetBuilder: state.editor.presetBuilder,
        appearanceForBdc: state.editor.appearanceForBdc,
        handle: state.handle,
        current: state.editor.sectionData,
      })
    case BDC_TYPE.QUESTION: {
      if (bdc.question === null) return null
      const mediaId = bdc.question.mediaId
      const media = mediaId === null
        ? null
        : view.mediaMetadataById.get(mediaId) ?? null
      return renderQuestionEditor({
        bdcId: bdc.id,
        question: bdc.question,
        media,
        mediaType: mediaId === null ? null : view.mediaById[mediaId]?.type ?? null,
        mediaSource: mediaId === null ? null : view.mediaSources[mediaId] ?? null,
        actions: actions.createQuestionEditorActions(bdc.id),
        canDelete: false,
        textFieldAttributes: LEARNING_PROFILE_TEXT_FIELD_ATTRIBUTES,
        textFieldFeature,
        onCatalogReference: (reference) => actions.attachQuestionMediaReference(bdc.id, reference),
        onOpenAppearanceTarget: state.onOpenAppearanceTarget,
      })
    }
    case BDC_TYPE.EVALUATION_RESULT: {
      if (bdc.evaluationResult === null || bdc.evaluationResult === undefined) return null
      const successCard = view.bdcById.get(bdc.evaluationResult.success.cardBdcId)
      const failureCard = view.bdcById.get(bdc.evaluationResult.failure.cardBdcId)
      if (successCard === undefined || failureCard === undefined) return null
      const cardEditorActions = actions.createCardEditorActions()
      return renderRemixEvaluationResultEditor(
        bdc.id,
        bdc.evaluationResult,
        { success: successCard, failure: failureCard },
        (evaluationResult) => actions.updateEvaluationResult(bdc.id, evaluationResult),
        (cardBdcId, field, value) => cardEditorActions.setCardText(cardBdcId, field, value),
        state.onOpenAppearanceTarget,
        textFieldFeature,
        view.documentUnit.summary.showAtRoot,
        actions.createEvaluationResultEditorActions(),
      )
    }
    case BDC_TYPE.SUMMARY:
      return renderSummaryBdcEditor({
        bdcId: bdc.id,
        displayMode: view.documentUnit.summary.displayMode,
        onDisplayModeChange: (displayMode) => actions.updateSummarySettings({
          ...view.documentUnit.summary,
          displayMode,
        }),
      })
    case BDC_TYPE.CAROUSEL: {
      if (bdc.carousel === null || bdc.carousel === undefined) return null
      const views = bdc.carousel.cards.flatMap((entry) => {
        const child = view.bdcById.get(entry.bdcId)
        return child === undefined ? [] : [child]
      })
      return <RemixCarouselEditor
        bdcId={bdc.id}
        content={bdc.carousel}
        avatar={view.selectedPageBdcs.find((candidate) => candidate.type === BDC_TYPE.AVATAR)}
        onAssociateWord={(cardBdcId, avatarBdcId, wordIndex, startAtMs) => actions.associateCarouselWord(bdc.id, cardBdcId, avatarBdcId, wordIndex, startAtMs)}
        onReturnBdcToCatalog={(childBdcId) => state.actions.returnBdcToCatalog(childBdcId)}
        bdcs={views}
        selectedCardBdcId={view.selectedCarouselCardBdcId}
        mediaById={view.mediaById}
        textFieldAttributes={LEARNING_PROFILE_TEXT_FIELD_ATTRIBUTES}
        textFieldFeature={textFieldFeature}
        listBdcs={listBdcs}
        onOpenAppearanceTarget={state.onOpenAppearanceTarget}
        createStatisticalGraphActions={(childBdcId, graph) => actions.createStatisticalGraphEditorActions(childBdcId, graph)}
        actions={actions.createCarouselEditorActions(
          bdc.id,
          bdc.carousel,
          views,
          view.documentUnit.revelationDefaults,
        )}
      />
    }
    case BDC_TYPE.CARD:
      return renderRemixCardEditor(
        bdc,
        view.mediaById,
        actions.createCardEditorActions(),
        undefined,
        state.onOpenAppearanceTarget,
        LEARNING_PROFILE_TEXT_FIELD_ATTRIBUTES,
        textFieldFeature,
        listBdcContents,
      )
    case BDC_TYPE.STATISTICAL_GRAPH:
      if (bdc.statisticalGraph == null) return null
      return renderRemixStatisticalGraphEditor(
        bdc,
        actions.createStatisticalGraphEditorActions(bdc.id, bdc.statisticalGraph),
        undefined,
        undefined,
        renderAppearanceTrigger({
          id: `elce-statistical-graph-style-${bdc.id}`,
          target: { kind: 'bdc', bdcId: bdc.id },
          label: 'Ouvrir le style du graphe',
          onOpen: state.onOpenAppearanceTarget,
        }),
        LEARNING_PROFILE_TEXT_FIELD_ATTRIBUTES,
        textFieldFeature,
      )
    default:
      return null
  }
}
