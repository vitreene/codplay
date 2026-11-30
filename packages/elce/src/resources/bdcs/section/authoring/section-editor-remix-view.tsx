import { Bold, Italic, Underline, Subscript, Superscript, Pilcrow, Ellipsis, AlignLeft, AlignCenter, AlignRight, AlignJustify, Heading1, Heading2, Heading3, List, ImagePlus, PanelLeft, PanelRight, Settings2 } from 'lucide-static'
import { on, ref, type RemixNode } from 'remix/component'

import { ANCHOR } from '../../../anchoring/anchor-config'
import { SECTION_EDITOR_HEADING_TOOLBAR_LEVELS } from '../section-config'
import { SECTION_BDC_TYPE } from '../section-config'
import { CARD_BDC_TYPE, CARD_PRESET_ID } from '../../card/card-config'
import { STATISTICAL_GRAPH_BDC_TYPE } from '../../statistical-graph/statistical-graph-config'
import type { CardLayoutId } from '../../card/card-config'
import { cardLayoutAcceptsMedia } from '../../card/authoring/card-editor-rules'
import {
  CARD_ANCHOR_SIDE,
  CARD_ANCHOR_WIDTH,
  DEFAULT_CARD_ANCHOR_PLACEMENT,
  cardAnchorSideFrom,
  cardAnchorWidthFrom,
} from '../../../anchoring/card-placement/card-anchor-placement'
import type { CardAnchorPlacement, CardAnchorSide, CardAnchorWidth } from '../../../anchoring/card-placement/card-anchor-placement'
import type { ResourceBdc, ResourceDocumentData } from '../../../document/resource-document-types'
import type { ContentPage, PageId } from '../../../../core/document/content-document-types'
import type { RichTextNode } from '../domain/section-types'
import type { ElceAnchorCardPreview } from '../../../anchoring/domain/anchor-types'
import type { ElceSectionChange } from '../../../anchoring/domain/anchor-types'
import type { ElceCatalogDropTarget, ElceCatalogReference } from '../../../../core/catalog/catalog-types'
import type { AppearanceTarget } from '../../../../domain/appearance/appearance-target-types'
import { mediaTypeFromMimeType } from '../../../../domain/media/media-resource-service'
import { MEDIA_TYPE } from '../../../../core/media/media-config'
import type { MediaType } from '../../../../core/media/media-config'
import type { ElceCardPresetBuilder } from '../../../../core/presets/card-preset-builder'
import type { ElceCardEditorActions } from '../../card/authoring/card-facade-types'
import type { StatisticalGraphEditorActions } from '../../statistical-graph/authoring/statistical-graph-facade-types'
import type { RemixRenderHandle } from '../../../../app/remix/remix-render-handle'
import type { ResourceTextFieldFeature } from '../../../../core/authoring/resource-text-field-feature'
import { renderLucideIcon } from '../../../../core/authoring/lucide-static-icon'
import { RemixCardEditorFields } from '../../card/authoring/remix-card-editor-fields'
import { SectionTiptapAdapter } from './section-editor-tiptap-adapter'
import { EMPTY_SECTION_TOOLBAR_STATE } from './section-editor-tiptap'
import type { SectionToolbarState } from './section-editor-tiptap'
import type { SectionEditorSession } from './section-editor-session'
import type { SectionSelection } from './section-selection-types'
import type { SectionTextFeature } from './section-editor-tiptap-adapter'
import { renderRemixStatisticalGraphEditor } from '../../statistical-graph/authoring/remix-statistical-graph-editor'
import { anchorNameFor } from '../../../anchoring/domain/anchor-position'
import { renderAppearanceTrigger } from '../../../../core/authoring/appearance-trigger'
import { authoredTextToPlainText } from '../../../../core/document/rich-text-utils'
import { DOT_LEADER_STYLE_SHEET } from '../dot-leader/dot-leader-style'

export type SectionEditorMediaById = Readonly<Record<string, Readonly<{ name: string; type: MediaType; source: string | null }>>>

export interface SectionEditorData {
  readonly document: ResourceDocumentData
  readonly selectedPageId: PageId | null
  readonly historySelection: SectionSelection | null
  readonly mediaSources: Readonly<Record<string, string>>
  readonly mediaById: SectionEditorMediaById
}

export interface SectionEditorActions {
  readonly createCardEditorActions: () => ElceCardEditorActions
  readonly createStatisticalGraphEditorActions: (
    bdcId: string,
    content: NonNullable<ResourceBdc['statisticalGraph']>,
  ) => StatisticalGraphEditorActions
  readonly deleteSection: (bdcId: string) => void
  readonly createSectionImageCardTarget: (pageId: PageId) => Omit<import('../../../anchoring/domain/anchor-types').ElceAnchorDropTarget, 'media'>
  readonly createSectionFileDropTarget: (
    file: File,
    pageId: PageId,
  ) => import('../../../anchoring/domain/anchor-types').ElceAnchorDropTarget | null
  readonly createSectionCatalogDropTarget: (
    document: ResourceDocumentData,
    reference: ElceCatalogReference,
    pageId: PageId | null,
    sectionBdcId: string,
  ) => ElceCatalogDropTarget | null
  readonly submitSectionChange: (
    bdcId: string,
    change: ElceSectionChange,
    selection?: import('../../../anchoring/authoring/anchor-drop-facade').SectionChangeSelection,
  ) => void
}

export interface RemixSectionEditorBindings {
  readonly session: SectionEditorSession
  readonly selectedAnchorBdcId: string | null
  readonly onEditAnchorBdc: (bdcId: string) => void
  readonly onCloseAnchorBdc: () => void
  readonly onOpenAppearanceTarget: (target: AppearanceTarget, triggerId: string) => void
  readonly textFeature?: SectionTextFeature
  readonly textFieldFeature: ResourceTextFieldFeature
  readonly textFieldAttributes?: Readonly<Record<string, string>>
  readonly presetBuilder: ElceCardPresetBuilder
  readonly appearanceForBdc: (bdcId: string) => Readonly<{ className: string; styleSheet: string }>
  readonly handle: RemixRenderHandle
  readonly current: { data: SectionEditorData }
}

/** Renders one production Section with the shared Tiptap and anchor adapters. */
export function renderRemixSectionEditor(
  bdc: ResourceBdc,
  page: ContentPage,
  data: SectionEditorData,
  actions: SectionEditorActions,
  state: RemixSectionEditorBindings,
): RemixNode {
  const section = bdc.section
  if (bdc.type !== SECTION_BDC_TYPE || section === null) return null
  const anchorIllustrations = data.document.bdcs.filter((candidate) => candidate.parentBdcId === bdc.id
    && (candidate.type === CARD_BDC_TYPE || candidate.type === STATISTICAL_GRAPH_BDC_TYPE))
  const editingAnchorBdc = anchorIllustrations.find((illustration) => illustration.id === state.selectedAnchorBdcId)
  const editingAnchor = editingAnchorBdc === undefined
    ? null
    : findAnchorData(section.content.content, editingAnchorBdc.id)
  const listBdcContents = new Map(data.document.bdcs.flatMap((candidate) =>
    candidate.type === 'list' && candidate.list != null && candidate.parentBdcId === bdc.id
      ? [[candidate.id, candidate.list] as const]
      : []))
  const cardActions = actions.createCardEditorActions()
  const toolbarState = state.session.toolbarStates.get(bdc.id) ?? EMPTY_SECTION_TOOLBAR_STATE
  const handle = state.handle
  const current = state.current

  return <section
    key={bdc.id}
    id={`elce-section-editor-${bdc.id}`}
    className="elce-section-editor"
  >
    <style id={`elce-section-dot-leader-style-${bdc.id}`}>{DOT_LEADER_STYLE_SHEET}</style>
    <div
      id={`elce-section-sticky-header-${bdc.id}`}
      className="elce-section-sticky-header"
    >
      <div
        id={`elce-section-heading-${bdc.id}`}
        className="elce-section-heading"
      >
        {state.textFieldFeature.render({
          id: `elce-section-title-${bdc.id}`,
          className: 'elce-section-title-input',
          ariaLabel: 'Titre de section',
          placeholder: 'Titre',
          value: section.title,
          onChange: (title) => state.session.adapters.get(bdc.id)?.updateTitle(title),
        })}
        <div
          id={`elce-section-header-actions-${bdc.id}`}
          className="elce-bdc-header-actions"
        >
          {renderAppearanceTrigger({
            id: `elce-section-style-${bdc.id}`,
            target: { kind: 'bdc', bdcId: bdc.id },
            label: `Ouvrir le style de la section ${authoredTextToPlainText(section.title).trim() || ''}`,
            onOpen: state.onOpenAppearanceTarget,
          })}
        </div>
      </div>
    {renderSectionEditorToolbar(bdc.id, toolbarState, state.session.adapters, handle, state.textFeature, page.id)}
    </div>
    <div
      key={bdc.id}
      id={`elce-remix-section-editor-host-${bdc.id}`}
      className="elce-section-editor-host"
      data-rmx-preserve-dom={true}
      mix={ref((host, signal) => {
        const adapter = new SectionTiptapAdapter(host as HTMLElement, {
          bdcId: bdc.id,
          section,
          editingAnchorCardId: state.selectedAnchorBdcId,
          textFeature: state.textFeature,
          listBdcContents,
          anchorOptions: {
            presetBuilder: state.presetBuilder,
            toPlainText: state.textFieldFeature.toPlainText,
            createImageCardTarget: () => actions.createSectionImageCardTarget(current.data.selectedPageId ?? page.id),
            createFileDropTarget: (file) => actions.createSectionFileDropTarget(file, current.data.selectedPageId ?? page.id),
            onCardMediaFileDrop: (targetBdcId, file) => cardActions.importMediaFile(targetBdcId, file),
            createCatalogDropTarget: (reference) => actions.createSectionCatalogDropTarget(
              current.data.document,
              reference,
              current.data.selectedPageId ?? page.id,
              bdc.id,
            ),
            resolveCard: (anchorBdcId) => resolveAnchorCard(current.data, anchorBdcId, state.appearanceForBdc),
            onEditCard: (anchorBdcId) => {
              state.session.adapters.get(bdc.id)?.setEditingAnchorCard(anchorBdcId)
              state.onEditAnchorBdc(anchorBdcId)
            },
          },
          onChange: (change, selection) => {
            actions.submitSectionChange(bdc.id, change, selection)
            if (change.kind !== 'card-create') return
            state.session.adapters.get(bdc.id)?.setEditingAnchorCard(change.target.bdcId)
            state.onEditAnchorBdc(change.target.bdcId)
          },
          onToolbarState: (next) => {
            const previous = state.session.toolbarStates.get(bdc.id) ?? EMPTY_SECTION_TOOLBAR_STATE
            if (sameToolbarState(previous, next)) return
            state.session.toolbarStates.set(bdc.id, next)
            if (!handle.signal.aborted) void handle.update()
          },
        })
        state.session.register(bdc.id, adapter)
        if (current.data.historySelection?.sectionBdcId === bdc.id) {
          adapter.restoreSelection(current.data.historySelection)
        }
        signal.addEventListener('abort', () => {
          state.session.unregister(bdc.id, adapter)
        }, { once: true })
      })}
    />
    {editingAnchorBdc === undefined
      ? null
      : renderAnchorCardEditor(
        editingAnchorBdc,
        data,
        cardActions,
        () => {
          state.session.adapters.get(bdc.id)?.setEditingAnchorCard(null)
          state.onCloseAnchorBdc()
        },
        actions,
        editingAnchor,
        (width, side) => state.session.adapters.get(bdc.id)?.updateAnchorPlacement(editingAnchorBdc.id, width, side),
        (anchorBdcId, blockSize) => state.session.adapters.get(bdc.id)?.setEditingAnchorCard(anchorBdcId, blockSize),
        state.onOpenAppearanceTarget,
        state.textFieldAttributes,
      )}
  </section>
}

/** Renders the Section toolbar with Remix event mixins and Lucide assets. */
export function renderSectionEditorToolbar(
  bdcId: string,
  state: SectionToolbarState,
  adapters: Map<string, SectionTiptapAdapter>,
  handle: RemixRenderHandle,
  textFeature?: SectionTextFeature,
  pageId?: PageId,
): RemixNode {
  const buttons = [
    { suffix: 'bold', label: 'Gras', icon: Bold, active: state.bold, run: (editor: SectionTiptapAdapter['editor']) => editor.chain().toggleBold().run() },
    { suffix: 'italic', label: 'Italique', icon: Italic, active: state.italic, run: (editor: SectionTiptapAdapter['editor']) => editor.chain().toggleItalic().run() },
    { suffix: 'underline', label: 'Souligné', icon: Underline, active: state.underline, run: (editor: SectionTiptapAdapter['editor']) => editor.chain().toggleUnderline().run() },
    { suffix: 'subscript', label: 'Indice', icon: Subscript, active: state.subscript, run: (editor: SectionTiptapAdapter['editor']) => editor.chain().toggleSubscript().run() },
    { suffix: 'superscript', label: 'Exposant', icon: Superscript, active: state.superscript, run: (editor: SectionTiptapAdapter['editor']) => editor.chain().toggleSuperscript().run() },
    ...SECTION_EDITOR_HEADING_TOOLBAR_LEVELS.map((level) => ({
      suffix: `heading-${level}`,
      label: `Titre H${level}`,
      icon: [Heading1, Heading2, Heading3][level - 1]!,
      active: state.headingLevel === level,
      run: (editor: SectionTiptapAdapter['editor']) => editor.chain().toggleHeading({ level }).run(),
    })),
    { suffix: 'paragraph', label: 'Paragraphe', icon: Pilcrow, active: state.paragraph, run: (editor: SectionTiptapAdapter['editor']) => editor.chain().setParagraph().run() },
    { suffix: 'dot-leader', label: 'Points de suite', icon: Ellipsis, active: state.dotLeader, run: (editor: SectionTiptapAdapter['editor']) => editor.chain().toggleDotLeader().run() },
    ...(textFeature?.onInsertListBdc === undefined ? [] : [{
      suffix: 'insert-list',
      label: 'Insérer une liste à points',
      icon: List,
      active: false,
      run: () => adapters.get(bdcId)?.insertListBdc(),
    }]),
    ...(pageId === undefined ? [] : [{
      suffix: 'insert-image-card',
      label: 'Insérer une carte image',
      icon: ImagePlus,
      active: false,
      run: () => adapters.get(bdcId)?.insertImageCard(),
    }]),
    { suffix: 'align-left', label: 'Aligner à gauche', icon: AlignLeft, active: state.textAlign === 'left', run: (editor: SectionTiptapAdapter['editor']) => editor.chain().setTextAlign('left').run() },
    { suffix: 'align-center', label: 'Centrer', icon: AlignCenter, active: state.textAlign === 'center', run: (editor: SectionTiptapAdapter['editor']) => editor.chain().setTextAlign('center').run() },
    { suffix: 'align-right', label: 'Aligner à droite', icon: AlignRight, active: state.textAlign === 'right', run: (editor: SectionTiptapAdapter['editor']) => editor.chain().setTextAlign('right').run() },
    { suffix: 'align-justify', label: 'Justifier', icon: AlignJustify, active: state.textAlign === 'justify', run: (editor: SectionTiptapAdapter['editor']) => editor.chain().setTextAlign('justify').run() },
  ]

  return <div
    id={`elce-section-toolbar-${bdcId}`}
    className="elce-section-toolbar"
    role="toolbar"
    aria-label="Mise en forme"
    mix={on<HTMLDivElement, 'mousedown'>('mousedown', (event) => event.preventDefault())}
  >
    {buttons.map(({ suffix, label, icon, active, run }) => <button
      key={suffix}
      id={`elce-section-${suffix}-${bdcId}`}
      type="button"
      aria-label={label}
      aria-pressed={active}
      data-active={active}
      title={label}
      mix={on<HTMLButtonElement, 'click'>('click', () => {
        const editor = adapters.get(bdcId)?.editor
        if (editor === undefined) return
        run(editor)
        editor.commands.focus(undefined, { scrollIntoView: false })
        if (!handle.signal.aborted) void handle.update()
      })}
    >
      {renderLucideIcon(icon, `elce-section-${suffix}-icon-${bdcId}`)}
    </button>)}
  </div>
}

/** Renders the existing shared Card fields for an edited anchor. */
function renderAnchorCardEditor(
  card: ResourceBdc,
  data: SectionEditorData,
  cardActions: ElceCardEditorActions,
  close: () => void,
  editorActions: SectionEditorActions,
  anchor: Readonly<{ partId: string; placement: CardAnchorPlacement }> | null,
  onPlacementChange: (width: CardAnchorWidth, side: CardAnchorSide) => void,
  onEditorBlockSizeChange: (bdcId: string, blockSize: number) => void,
  onOpenAppearanceTarget: (target: AppearanceTarget, triggerId: string) => void,
  textFieldAttributes?: Readonly<Record<string, string>>,
): RemixNode {
  const positionStyle = anchor === null ? undefined : {
    position: 'absolute' as const,
    positionAnchor: anchorNameFor(`${anchor.partId}-editor-frame`),
    insetInlineStart: 'anchor(left)',
    insetBlockStart: 'anchor(top)',
    marginBlockStart: 0,
    zIndex: 4,
  }
  const cardPositionStyle = positionStyle === undefined ? undefined : {
    ...positionStyle,
    insetInlineStart: '0',
    insetInlineEnd: '0',
  }
  if (card.type === STATISTICAL_GRAPH_BDC_TYPE && card.statisticalGraph != null) {
    return <section
      id={`elce-anchor-card-editor-${card.id}`}
      className="elce-anchor-card-editor"
      data-anchor-part-id={anchor?.partId}
      style={positionStyle}
      aria-label="Modifier le graphe ancré"
    >
      <header
        id={`elce-anchor-card-editor-header-${card.id}`}
        className="elce-anchor-card-editor__header"
      >
        <button
          id={`elce-anchor-card-editor-close-${card.id}`}
          className="elce-bdc-icon-button elce-anchor-card-editor__view-mode"
          type="button"
          aria-label="Passer en mode vue"
          title="Mode vue"
          mix={on<HTMLButtonElement, 'click'>('click', close)}
        >
          {renderLucideIcon(Settings2, `elce-anchor-card-editor-close-icon-${card.id}`)}
        </button>
        <h3
          id={`elce-anchor-card-editor-title-${card.id}`}
        >
          Graphe
        </h3>
        {renderAppearanceTrigger({
          id: `elce-anchor-graph-style-${card.id}`,
          target: { kind: 'bdc', bdcId: card.id },
          label: 'Ouvrir le style du graphe',
          onOpen: onOpenAppearanceTarget,
          className: 'elce-appearance-trigger elce-anchor-appearance-trigger',
        })}
      </header>
      {renderRemixStatisticalGraphEditor(
        card,
        editorActions.createStatisticalGraphEditorActions(card.id, card.statisticalGraph),
        undefined,
        undefined,
        undefined,
        textFieldAttributes,
      )}
    </section>
  }
  const canConfigureMediaPlacement = card.card !== null && card.card !== undefined && (
    cardLayoutAcceptsMedia(card.presetId as CardLayoutId, MEDIA_TYPE.IMAGE)
    || cardLayoutAcceptsMedia(card.presetId as CardLayoutId, MEDIA_TYPE.VIDEO)
  )
  return <section
    id={`elce-anchor-card-editor-${card.id}`}
    className="elce-anchor-card-editor"
    data-anchor-kind="card"
    data-anchor-part-id={anchor?.partId}
    style={cardPositionStyle}
    mix={anchor === null ? undefined : ref((element, signal) => {
      if (!(element instanceof HTMLElement)) return
      const observer = new ResizeObserver(() => onEditorBlockSizeChange(card.id, element.getBoundingClientRect().height))
      observer.observe(element)
      signal.addEventListener('abort', () => observer.disconnect(), { once: true })
    })}
    aria-label="Modifier la carte ancrée"
  >
    <header
      id={`elce-anchor-card-editor-header-${card.id}`}
      className="elce-anchor-card-editor__header"
    >
      <button
        id={`elce-anchor-card-editor-close-${card.id}`}
        className="elce-bdc-icon-button elce-anchor-card-editor__view-mode"
        type="button"
        aria-label="Passer en mode vue"
        title="Mode vue"
        mix={on<HTMLButtonElement, 'click'>('click', close)}
      >
        {renderLucideIcon(Settings2, `elce-anchor-card-editor-close-icon-${card.id}`)}
      </button>
      <h3
        id={`elce-anchor-card-editor-title-${card.id}`}
      >
        Carte
      </h3>
      {renderAppearanceTrigger({
        id: `elce-anchor-card-style-${card.id}`,
        target: { kind: 'bdc', bdcId: card.id },
        label: `Ouvrir le style de la carte ${card.card == null ? '' : authoredTextToPlainText(card.card.title).trim()}`,
        onOpen: onOpenAppearanceTarget,
        className: 'elce-appearance-trigger elce-anchor-appearance-trigger',
      })}
    </header>
    <RemixCardEditorFields
      bdc={card}
      mediaById={data.mediaById}
      actions={cardActions}
      textFieldAttributes={textFieldAttributes}
      idPrefix="elce-anchor-card"
      imageAspectRatio={null}
      presentationSettingsBelowToolbar={anchor !== null && canConfigureMediaPlacement}
      belowToolbarContent={anchor === null || !canConfigureMediaPlacement
        ? null
        : renderAnchorCardPlacement(card.id, anchor.placement, onPlacementChange)}
    />
  </section>
}

/** Renders placement controls as properties of the selected anchored Card. */
function renderAnchorCardPlacement(
  bdcId: string,
  placement: CardAnchorPlacement,
  onChange: (width: CardAnchorWidth, side: CardAnchorSide) => void,
): RemixNode {
  const id = `elce-anchor-card-placement-${bdcId}`
  const widthOptions = [
    { value: CARD_ANCHOR_WIDTH.FULL, label: 'Pleine largeur' },
    { value: CARD_ANCHOR_WIDTH.HALF, label: 'Moitié' },
    { value: CARD_ANCHOR_WIDTH.THIRD, label: 'Tiers' },
    { value: CARD_ANCHOR_WIDTH.QUARTER, label: 'Quart' },
  ] as const
  const widthStep = widthOptions.findIndex(({ value }) => value === placement.width)
  return <div
    id={id}
    className="elce-anchor-card-placement"
    aria-label="Placement de la carte"
  >
    <label
      id={`${id}-width-field`}
      className="elce-anchor-card-placement__field elce-anchor-card-placement__width-field"
    >
      <span id={`${id}-width-label`}>Taille</span>
      <div
        id={`${id}-width-control`}
        className="elce-anchor-card-placement__width-control"
      >
        <input
          id={`${id}-width`}
          type="range"
          min="0"
          max={widthOptions.length - 1}
          step="1"
          value={widthStep}
          aria-label="Taille"
          aria-valuetext={widthOptions[widthStep]?.label}
          mix={on<HTMLInputElement, 'input'>('input', (event) => onChange(
            widthOptions[event.currentTarget.valueAsNumber]?.value ?? CARD_ANCHOR_WIDTH.FULL,
            placement.side,
          ))}
        />
        <div
          id={`${id}-width-steps`}
          className="elce-anchor-card-placement__width-steps"
          aria-hidden="true"
        >
          {widthOptions.map(({ value, label }) => <span
            id={`${id}-width-step-${value}`}
            key={value}
          >
            {label}
          </span>)}
        </div>
      </div>
    </label>
    <div
      id={`${id}-side-field`}
      className="elce-anchor-card-placement__field elce-anchor-card-placement__side-field"
    >
      <span id={`${id}-side-label`}>Position</span>
      <div
        id={`${id}-side`}
        className="elce-anchor-card-placement__side-options"
        role="group"
        aria-labelledby={`${id}-side-label`}
      >
        {[CARD_ANCHOR_SIDE.LEFT, CARD_ANCHOR_SIDE.RIGHT].map((value) => <button
          id={`${id}-side-option-${value}`}
          key={value}
          className="elce-bdc-icon-button elce-anchor-card-placement__side-option"
          type="button"
          aria-label={`Placer à ${value === CARD_ANCHOR_SIDE.LEFT ? 'gauche' : 'droite'}`}
          title={value === CARD_ANCHOR_SIDE.LEFT ? 'Gauche' : 'Droite'}
          aria-pressed={value === placement.side}
          disabled={placement.width === CARD_ANCHOR_WIDTH.FULL}
          mix={on<HTMLButtonElement, 'click'>('click', () => onChange(placement.width, value))}
        >
          {renderLucideIcon(
            value === CARD_ANCHOR_SIDE.LEFT ? PanelLeft : PanelRight,
            `${id}-side-icon-${value}`,
          )}
        </button>)}
      </div>
    </div>
  </div>
}

/** Finds the selected anchor's saved identity and placement in Section content. */
function findAnchorData(
  nodes: readonly RichTextNode[],
  bdcId: string,
): Readonly<{ partId: string; placement: CardAnchorPlacement }> | null {
  for (const node of nodes) {
    if (node.type === ANCHOR.NODE_NAME && node.attrs?.bdcId === bdcId && typeof node.attrs.partId === 'string') {
      return {
        partId: node.attrs.partId,
        placement: {
          width: cardAnchorWidthFrom(node.attrs.placementWidth ?? DEFAULT_CARD_ANCHOR_PLACEMENT.width),
          side: cardAnchorSideFrom(node.attrs.placementSide ?? DEFAULT_CARD_ANCHOR_PLACEMENT.side),
        },
      }
    }
    const nestedAnchor = node.content === undefined ? null : findAnchorData(node.content, bdcId)
    if (nestedAnchor !== null) return nestedAnchor
  }
  return null
}

/** Resolves the Card layout, text and available media from the current actor snapshot. */
function resolveAnchorCard(
  data: SectionEditorData,
  bdcId: string,
  appearanceForBdc: RemixSectionEditorBindings['appearanceForBdc'],
): ElceAnchorCardPreview | null {
  const card = data.document.bdcs.find((candidate) => candidate.id === bdcId)
  if (card?.type === STATISTICAL_GRAPH_BDC_TYPE && card.statisticalGraph != null) {
    return {
      kind: 'statistical-graph',
      content: card.statisticalGraph,
      layoutId: card.presetId as Extract<ElceAnchorCardPreview, { kind: 'statistical-graph' }>['layoutId'],
    }
  }
  if (card?.type !== CARD_BDC_TYPE || card.card == null) return null
  const mediaMetadata = card.card.mediaId === null
    ? undefined
    : data.document.medias.find((candidate) => candidate.id === card.card?.mediaId)
  const source = card.card.mediaId === null ? undefined : data.mediaSources[card.card.mediaId]
  const mediaType = mediaMetadata === undefined ? null : mediaTypeFromMimeType(mediaMetadata.mimeType)
  const usesImageTitle = card.presetId === CARD_PRESET_ID.IMAGE_TITLE
  const appearance = usesImageTitle ? appearanceForBdc(card.id) : undefined
  return {
    content: card.card,
    layoutId: card.presetId as CardLayoutId,
    media: mediaMetadata === undefined || source === undefined || mediaType === null || mediaType === 'audio'
      ? null
      : { source, type: mediaType },
    ...(usesImageTitle ? {
      appearanceClassName: appearance?.className,
      appearanceStyleSheet: appearance?.styleSheet,
    } : {}),
  }
}

/** Compares finite toolbar state without allocating a reactive store. */
function sameToolbarState(left: SectionToolbarState, right: SectionToolbarState): boolean {
  return left.bold === right.bold
    && left.italic === right.italic
    && left.underline === right.underline
    && left.subscript === right.subscript
    && left.superscript === right.superscript
    && left.headingLevel === right.headingLevel
    && left.paragraph === right.paragraph
    && left.dotLeader === right.dotLeader
    && left.textAlign === right.textAlign
}
