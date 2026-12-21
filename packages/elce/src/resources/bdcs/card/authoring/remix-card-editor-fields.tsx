import { ImagePlus, Maximize2, Minimize2, Trash2 } from 'lucide-static'
import { on, type Handle, type RemixNode } from 'remix/component'

import {
  CARD_BDC_TYPE,
  CARD_IMAGE_FIT,
  CARD_IMAGE_FIT_OPTIONS,
  CARD_LAYOUT_OPTIONS,
  CARD_LIST_LAYOUT_OPTION,
  CARD_PRESET_ID,
} from '../card-config'
import { CAROUSEL_CONFIG, CAROUSEL_IMAGE_POSITION_OPTIONS } from '../../carousel/carousel-config'
import { CAROUSEL_TRANSITION_OPTIONS, REVELATION_TRANSITION_PAIRS } from '../../../revelation/revelation-config'
import { CATALOG_REFERENCE } from '../../../../core/catalog/catalog-config'
import { MEDIA_FILE_ACCEPT, MEDIA_TYPE } from '../../../../core/media/media-config'
import type { CardLayoutId } from '../card-config'
import type { MediaType } from '../../../../core/media/media-config'
import type { CardContent, CardTextField } from '../domain/card-types'
import type { ResourceBdc } from '../../../document/resource-document-types'
import type { BdcId } from '../../../../core/document/content-document-types'
import type { ElceCardEditorActions } from './card-facade-types'
import type {
  ResourceTextFieldFeature,
  ResourceTextFieldOptions,
} from '../../../../core/authoring/resource-text-field-feature'
import { cardLayoutAcceptsFile, cardLayoutAcceptsMedia, cardToolbarClassName, parseCardMediaReference } from './card-editor-rules'
import { renderLucideIcon } from '../../../../core/authoring/lucide-static-icon'
import { countAuthoredTextCharacters } from '../../../../core/document/rich-text-utils'
import { renderListEditor } from '../../../list/authoring/list-editor'
import { createStableId } from '../../../../core/document/stable-id'
import type { ListContent } from '../../../list/domain/list-types'
type CardTextFieldActions = Pick<ElceCardEditorActions, 'setCardText'>
  & Partial<Pick<ElceCardEditorActions, 'insertListBdc' | 'updateListBdc' | 'listEditorActions' | 'createDefaultList'>>

export interface RemixShortTextCardFieldsOptions {
  readonly bdcId: BdcId
  readonly card: CardContent
  readonly idPrefix: string
  readonly textFieldAttributes?: Readonly<Record<string, string>>
  readonly textFieldFeature?: ResourceTextFieldFeature
  readonly listBdcContents?: Readonly<Record<string, ListContent>>
  readonly onChangeText: (
    field: Exclude<CardTextField, 'caption'>,
    value: CardContent[Exclude<CardTextField, 'caption'>],
  ) => void
  readonly renderMessageField?: (options: ResourceTextFieldOptions) => RemixNode
}

/** Renders the shared five text fields of a Short Text Card. */
export function renderRemixShortTextCardFields(options: RemixShortTextCardFieldsOptions): RemixNode {
  const actions: CardTextFieldActions = {
    setCardText: (_bdcId, field, value) => {
      if (field === 'caption') return
      options.onChangeText(field, value)
    },
  }
  return renderCardTextFields(
    options.bdcId,
    options.card,
    actions,
    options.idPrefix,
    options.textFieldAttributes,
    options.textFieldFeature,
    false,
    undefined,
    options.listBdcContents,
    false,
    options.renderMessageField,
  )
}

export interface RemixCardEditorFieldsProps {
  readonly bdc: ResourceBdc
  readonly mediaById: Readonly<Record<string, Readonly<{ name: string; type: MediaType; source: string | null }>>>
  readonly actions: ElceCardEditorActions
  readonly textFieldAttributes?: Readonly<Record<string, string>>
  readonly idPrefix: string
  readonly imageAspectRatio: Readonly<{ width: number; height: number }> | null
  readonly allowMultipleMediaFiles?: boolean
  readonly importMediaFiles?: (bdcId: BdcId, files: readonly File[]) => void
  readonly toolbarContent?: RemixNode
  readonly belowToolbarContent?: RemixNode
  readonly presentationSettingsBelowToolbar?: boolean
  readonly toolbarEnd?: RemixNode
  readonly textFieldFeature?: ResourceTextFieldFeature
  readonly listBdcContents?: Readonly<Record<string, ListContent>>
}

/** Renders the shared Card fields in the Remix runtime. */
export function RemixCardEditorFields(handle: Handle<RemixCardEditorFieldsProps>) {
  return () => {
    const { bdc, mediaById, actions, idPrefix, imageAspectRatio, allowMultipleMediaFiles, importMediaFiles, toolbarContent, belowToolbarContent, presentationSettingsBelowToolbar, toolbarEnd, textFieldAttributes, textFieldFeature, listBdcContents } = handle.props
    switch (bdc.type) {
      case CARD_BDC_TYPE:
        switch (bdc.card) {
          case null:
          case undefined:
            return null
          default:
            return renderCardFields(
              bdc.id,
              bdc.presetId,
              bdc.card,
              mediaById,
              actions,
              idPrefix,
              imageAspectRatio,
              allowMultipleMediaFiles === true,
              importMediaFiles,
              toolbarContent,
              belowToolbarContent,
              presentationSettingsBelowToolbar === true,
              toolbarEnd,
              textFieldAttributes,
              textFieldFeature,
              listBdcContents,
            )
        }
      default:
        return null
    }
  }
}

/** Builds toolbar and content for the current Card preset. */
function renderCardFields(
  bdcId: BdcId,
  presetId: string,
  card: CardContent,
  mediaById: RemixCardEditorFieldsProps['mediaById'],
  actions: ElceCardEditorActions,
  idPrefix: string,
  imageAspectRatio: RemixCardEditorFieldsProps['imageAspectRatio'],
  allowMultipleMediaFiles: boolean,
  importMediaFiles: RemixCardEditorFieldsProps['importMediaFiles'],
  toolbarContent: RemixCardEditorFieldsProps['toolbarContent'],
  belowToolbarContent: RemixCardEditorFieldsProps['belowToolbarContent'],
  presentationSettingsBelowToolbar: boolean,
  toolbarEnd: RemixCardEditorFieldsProps['toolbarEnd'],
  textFieldAttributes: RemixCardEditorFieldsProps['textFieldAttributes'],
  textFieldFeature: ResourceTextFieldFeature | undefined,
  listBdcContents?: RemixCardEditorFieldsProps['listBdcContents'],
): RemixNode {
  const presentationSettings = renderCardPresentationSettings(bdcId, presetId, card, mediaById, actions, idPrefix)
  return <div
    id={`${idPrefix}-card-fields-${bdcId}`}
  >
    <div
      id={`${idPrefix}-card-toolbar-${bdcId}`}
      className={cardToolbarClassName(presetId)}
    >
      {[
        renderCardLayoutSelect(bdcId, presetId, card, actions, idPrefix),
        renderCardTransitionSetting(bdcId, card, actions, idPrefix),
        toolbarContent,
        ...(presentationSettingsBelowToolbar ? [] : presentationSettings),
        toolbarEnd,
      ]}
    </div>
    {presentationSettingsBelowToolbar
      ? <div
        id={`${idPrefix}-card-media-settings-${bdcId}`}
        className="elce-anchor-card-media-settings"
      >
        {belowToolbarContent}
        {presentationSettings}
      </div>
      : belowToolbarContent}
    {renderCardContent(bdcId, presetId, card, mediaById, actions, idPrefix, imageAspectRatio, allowMultipleMediaFiles, importMediaFiles, textFieldAttributes, textFieldFeature, listBdcContents)}
  </div>
}

/** Renders the one Card-level control for the logical intro/outro pair. */
function renderCardTransitionSetting(
  bdcId: BdcId,
  card: CardContent,
  actions: ElceCardEditorActions,
  idPrefix: string,
): RemixNode {
  const inherits = card.revelation.intro === null && card.revelation.outro === null
  const preset = Object.entries(REVELATION_TRANSITION_PAIRS)
    .find(([, pair]) => pair.intro === card.revelation.intro && pair.outro === card.revelation.outro)?.[0]
  const custom = !inherits && preset === undefined
  return <label
    id={`${idPrefix}-card-transition-label-${bdcId}`}
    className="elce-carousel-editor__setting elce-carousel-editor__setting--card-transition"
  >
    <span id={`${idPrefix}-card-transition-caption-${bdcId}`}>
      Transition de la Carte
    </span>
    <select
      id={`${idPrefix}-card-transition-${bdcId}`}
      aria-label="Transition de la Carte"
      mix={on<HTMLSelectElement, 'change'>('change', (event) => {
        const value = event.currentTarget.value
        if (value === '') {
          actions.setRevelation(bdcId, { intro: null, outro: null })
          return
        }
        const pair = REVELATION_TRANSITION_PAIRS[value as keyof typeof REVELATION_TRANSITION_PAIRS]
        if (pair !== undefined) actions.setRevelation(bdcId, pair)
      })}
    >
      <option
        id={`${idPrefix}-card-transition-option-inherit-${bdcId}`}
        value=""
        selected={inherits}
      >
        Hériter des réglages
      </option>
      {custom
        ? <option
          id={`${idPrefix}-card-transition-option-custom-${bdcId}`}
          value="custom"
          disabled={true}
          selected={true}
        >
          Personnalisée
        </option>
        : null}
      {CAROUSEL_TRANSITION_OPTIONS.map((option) => <option
        id={`${idPrefix}-card-transition-option-${bdcId}-${option.value}`}
        key={option.value}
        value={option.value}
        selected={option.value === preset}
      >
        {option.label}
      </option>)}
    </select>
  </label>
}

/** Renders the layout selector for one identified Card BDC. */
function renderCardLayoutSelect(bdcId: BdcId, presetId: string, card: CardContent, actions: ElceCardEditorActions, idPrefix: string): RemixNode {
  return <label
    id={`${idPrefix}-card-layout-label-${bdcId}`}
    className="elce-carousel-editor__setting elce-carousel-editor__setting--card-layout"
  >
    <span
      id={`${idPrefix}-card-layout-caption-${bdcId}`}
    >
      Disposition
    </span>
    <select
      id={`${idPrefix}-card-layout-${bdcId}`}
      mix={on<HTMLSelectElement, 'change'>('change', (event) => actions.setCardLayout(bdcId, event.currentTarget.value as CardLayoutId))}
    >
      {[...CARD_LAYOUT_OPTIONS, ...(card.list === null || presetId !== CARD_PRESET_ID.LIST ? [] : [CARD_LIST_LAYOUT_OPTION])].map((option) => <option
        id={`${idPrefix}-card-layout-option-${bdcId}-${option.value}`}
        key={option.value}
        value={option.value}
        selected={option.value === presetId}
      >
        {option.label}
      </option>)}
    </select>
  </label>
}

/** Renders image fit and placement settings supported by the active layout. */
function renderCardPresentationSettings(
  bdcId: BdcId,
  presetId: string,
  card: CardContent,
  mediaById: RemixCardEditorFieldsProps['mediaById'],
  actions: ElceCardEditorActions,
  idPrefix: string,
): RemixNode[] {
  const media = card.mediaId === null ? undefined : mediaById[card.mediaId]
  switch (media?.type) {
    case MEDIA_TYPE.VIDEO:
      switch (presetId) {
        case CARD_PRESET_ID.TEXT_IMAGE:
          return [renderImagePositionSetting(bdcId, card, actions, idPrefix)]
        default:
          return []
      }
    default:
      switch (presetId) {
        case CARD_PRESET_ID.PHOTO:
        case CARD_PRESET_ID.IMAGE_CAPTION:
        case CARD_PRESET_ID.IMAGE_TITLE:
          return [renderImageFitSetting(bdcId, card, actions, idPrefix)]
        case CARD_PRESET_ID.TEXT_IMAGE:
          return [
            renderImageFitSetting(bdcId, card, actions, idPrefix),
            renderImagePositionSetting(bdcId, card, actions, idPrefix),
          ]
        default:
          return []
      }
  }
}

/** Renders the image-fit control shared by image layouts. */
function renderImageFitSetting(bdcId: BdcId, card: CardContent, actions: ElceCardEditorActions, idPrefix: string): RemixNode {
  const imageFitIcons = {
    [CARD_IMAGE_FIT.CONTAIN]: Minimize2,
    [CARD_IMAGE_FIT.COVER]: Maximize2,
  }
  return <div
    id={`${idPrefix}-image-fit-label-${bdcId}`}
    className="elce-carousel-editor__setting elce-carousel-editor__setting--image-fit"
  >
    <span
      id={`${idPrefix}-image-fit-caption-${bdcId}`}
    >
      Ajustement
    </span>
    <div
      id={`${idPrefix}-image-fit-${bdcId}`}
      className="elce-card-image-fit-options"
      role="group"
      aria-labelledby={`${idPrefix}-image-fit-caption-${bdcId}`}
    >
      {CARD_IMAGE_FIT_OPTIONS.map((option) => <button
        id={`${idPrefix}-image-fit-option-${bdcId}-${option.value}`}
        key={option.value}
        className="elce-bdc-icon-button elce-card-image-fit-option"
        type="button"
        aria-label={option.value === CARD_IMAGE_FIT.CONTAIN
          ? 'Contenir toute l’image dans le cadre'
          : 'Couvrir le cadre avec l’image'}
        title={option.label}
        aria-pressed={option.value === card.imageFit}
        mix={on<HTMLButtonElement, 'click'>('click', () => actions.setImageFit(bdcId, option.value))}
      >
        {renderLucideIcon(imageFitIcons[option.value], `${idPrefix}-image-fit-icon-${bdcId}-${option.value}`)}
      </button>)}
    </div>
  </div>
}

/** Renders the image-position control used by the Text with image layout. */
function renderImagePositionSetting(bdcId: BdcId, card: CardContent, actions: ElceCardEditorActions, idPrefix: string): RemixNode {
  return <label
    id={`${idPrefix}-image-position-label-${bdcId}`}
    className="elce-carousel-editor__setting elce-carousel-editor__setting--image-position"
  >
    <span
      id={`${idPrefix}-image-position-caption-${bdcId}`}
    >
      Position de l’image
    </span>
    <select
      id={`${idPrefix}-image-position-${bdcId}`}
      aria-label="Position de l’image"
      mix={on<HTMLSelectElement, 'change'>('change', (event) => actions.setImagePosition(bdcId, event.currentTarget.value as typeof card.imagePosition))}
    >
      {CAROUSEL_IMAGE_POSITION_OPTIONS.map((option) => <option
        id={`${idPrefix}-image-position-option-${bdcId}-${option.value}`}
        key={option.value}
        value={option.value}
        selected={option.value === card.imagePosition}
      >
        {option.label}
      </option>)}
    </select>
  </label>
}

/** Renders fields selected by the active Card layout without dropping hidden data. */
function renderCardContent(
  bdcId: BdcId,
  presetId: string,
  card: CardContent,
  mediaById: RemixCardEditorFieldsProps['mediaById'],
  actions: ElceCardEditorActions,
  idPrefix: string,
  imageAspectRatio: RemixCardEditorFieldsProps['imageAspectRatio'],
  allowMultipleMediaFiles: boolean,
  importMediaFiles: RemixCardEditorFieldsProps['importMediaFiles'],
  textFieldAttributes: RemixCardEditorFieldsProps['textFieldAttributes'],
  textFieldFeature: ResourceTextFieldFeature | undefined,
  listBdcContents?: RemixCardEditorFieldsProps['listBdcContents'],
): RemixNode {
  switch (presetId) {
    case CARD_PRESET_ID.TEXT_SHORT:
      return renderShortTextFields(bdcId, card, actions, idPrefix, textFieldAttributes, textFieldFeature, listBdcContents)
    case CARD_PRESET_ID.LIST:
      if (card.list === null) throw new Error(`La Carte Liste ${bdcId} ne contient pas son sous-module.`)
      return <div id={`${idPrefix}-list-card-fields-${bdcId}`} className="elce-carousel-text-fields elce-card-list-editor-fields">
        {renderCardTextFields(bdcId, card, actions, idPrefix, textFieldAttributes, textFieldFeature, true, renderListEditor({
          list: card.list,
          idPrefix: `${idPrefix}-card-list-${bdcId}`,
          createId: () => createStableId('list-row'),
          actions: actions.listEditorActions,
          onChange: (list) => actions.setList(bdcId, list),
        }), listBdcContents, false)}
      </div>
    case CARD_PRESET_ID.PHOTO:
      return renderCardMediaEditor(bdcId, presetId, card, mediaById, actions, idPrefix, imageAspectRatio, allowMultipleMediaFiles, importMediaFiles)
    case CARD_PRESET_ID.IMAGE_CAPTION:
      return <div
        id={`${idPrefix}-image-caption-fields-${bdcId}`}
        className="elce-carousel-image-caption-fields"
      >
        {renderCardMediaEditor(bdcId, presetId, card, mediaById, actions, idPrefix, imageAspectRatio, allowMultipleMediaFiles, importMediaFiles)}
        {renderCardTextField(bdcId, 'caption', 'Légende', card.caption, actions, idPrefix, textFieldFeature, false, textFieldAttributes)}
      </div>
    case CARD_PRESET_ID.IMAGE_TITLE:
      return <div
        id={`${idPrefix}-image-title-fields-${bdcId}`}
        className="elce-carousel-text-fields"
      >
        {renderCardMediaEditor(bdcId, presetId, card, mediaById, actions, idPrefix, imageAspectRatio, allowMultipleMediaFiles, importMediaFiles)}
        {renderCardTextField(bdcId, 'title', 'Titre', card.title, actions, idPrefix, textFieldFeature, false, textFieldAttributes)}
      </div>
    case CARD_PRESET_ID.TEXT_IMAGE:
      return <div
        id={`${idPrefix}-text-image-fields-${bdcId}`}
        className={`elce-carousel-text-image-fields elce-carousel-text-image-fields--image-${card.imagePosition}`}
      >
        {renderCardMediaEditor(bdcId, presetId, card, mediaById, actions, idPrefix, imageAspectRatio, allowMultipleMediaFiles, importMediaFiles)}
        {renderShortTextFields(bdcId, card, actions, idPrefix, textFieldAttributes, textFieldFeature, listBdcContents)}
      </div>
    default:
      throw new Error(`Représentation de carte inconnue : ${presetId}`)
  }
}

/** Renders every text field of a short-text Card. */
function renderShortTextFields(
  bdcId: BdcId,
  card: CardContent,
  actions: ElceCardEditorActions,
  idPrefix: string,
  textFieldAttributes: RemixCardEditorFieldsProps['textFieldAttributes'],
  textFieldFeature: ResourceTextFieldFeature | undefined,
  listBdcContents?: RemixCardEditorFieldsProps['listBdcContents'],
): RemixNode {
  return renderCardTextFields(bdcId, card, actions, idPrefix, textFieldAttributes, textFieldFeature, false, undefined, listBdcContents)
}

/** Renders the requested shared Card text fields for Short Text and List layouts. */
function renderCardTextFields(
  bdcId: BdcId,
  card: CardContent,
  actions: CardTextFieldActions,
  idPrefix: string,
  textFieldAttributes: RemixCardEditorFieldsProps['textFieldAttributes'],
  textFieldFeature: ResourceTextFieldFeature | undefined,
  includeCaption: boolean,
  inlineListEditor?: RemixNode,
  listBdcContents?: RemixCardEditorFieldsProps['listBdcContents'],
  allowListBdc = true,
  renderMessageField?: (options: ResourceTextFieldOptions) => RemixNode,
): RemixNode {
  const fields: readonly Readonly<{ field: CardTextField; label: string }>[] = [
    { field: 'overline', label: 'Surtitre' },
    { field: 'title', label: 'Titre' },
    { field: 'description', label: 'Description' },
    { field: 'message', label: 'Message' },
    { field: 'note', label: 'Note' },
    ...(includeCaption ? [{ field: 'caption' as const, label: 'Légende' }] : []),
  ]
  return <div
    id={`${idPrefix}-text-fields-${bdcId}`}
    className="elce-carousel-text-fields"
  >
    {fields.flatMap(({ field, label }) => {
      const cardTextField = renderCardTextField(
          bdcId,
          field,
          label,
          card[field],
          actions,
          idPrefix,
          textFieldFeature,
          field === 'message',
          textFieldAttributes,
          listBdcContents,
          allowListBdc,
          field === 'message' ? renderMessageField : undefined,
        )
      return [
        field === 'message' && !includeCaption ? <div
          id={`${idPrefix}-message-field-${bdcId}`}
          className="elce-card-message-field"
        >
          {cardTextField}
          <small id={`${idPrefix}-message-count-${bdcId}`}>
            {`${countAuthoredTextCharacters(card.message)} / ${CAROUSEL_CONFIG.textShortMessageMaxLength}`}
          </small>
        </div> : cardTextField,
        ...(field === 'message' && inlineListEditor !== undefined ? [inlineListEditor] : []),
      ]
    })}
  </div>
}

/** Renders one Card text value through the mod contribution or its native default. */
function renderCardTextField(
  bdcId: BdcId,
  field: CardTextField,
  label: string,
  value: CardContent[CardTextField],
  actions: CardTextFieldActions,
  idPrefix: string,
  feature: ResourceTextFieldFeature | undefined,
  multiline: boolean,
  textFieldAttributes: RemixCardEditorFieldsProps['textFieldAttributes'],
  listBdcContents?: RemixCardEditorFieldsProps['listBdcContents'],
  allowListBdc = true,
  renderField?: (options: ResourceTextFieldOptions) => RemixNode,
): RemixNode {
  const id = `${idPrefix}-${field}-${bdcId}`
  const maxLength = field === 'message' ? CAROUSEL_CONFIG.textShortMessageMaxLength : undefined
  const createDefaultList = actions.createDefaultList
  const listEditorActions = actions.listEditorActions
  const update = (next: import('../../../document/rich-text-types').ElceTextValue): void => actions.setCardText(bdcId, field, next)
  if (feature !== undefined) {
    const options: ResourceTextFieldOptions = {
      id,
      value,
      ariaLabel: label,
      placeholder: label,
      multiline,
      allowBoldItalic: field === 'message',
      allowListBdc: allowListBdc && field === 'message'
        && actions.insertListBdc !== undefined && createDefaultList !== undefined && listEditorActions !== undefined,
      ...(allowListBdc && field === 'message' && actions.insertListBdc !== undefined && createDefaultList !== undefined ? {
        onInsertListBdc: (listBdcId, message) => actions.insertListBdc?.(
          bdcId,
          listBdcId,
          message,
          createDefaultList(),
        ),
      } : {}),
      ...(allowListBdc && field === 'message' && listBdcContents !== undefined && listEditorActions !== undefined ? {
        listBdcContents,
        listEditorActions,
        onUpdateListBdc: (listBdcId, list) => actions.updateListBdc?.(listBdcId, list),
      } : {}),
      maxLength,
      onChange: update,
    }
    return renderField?.(options) ?? feature.render(options)
  }
  const plainValue = typeof value === 'string' ? value : ''
  return multiline
    ? <textarea
      id={id}
      placeholder={label}
      aria-label={label}
      maxLength={maxLength}
      value={plainValue}
      {...textFieldAttributes}
      mix={on<HTMLTextAreaElement, 'input'>('input', (event) => update(event.currentTarget.value))}
    />
    : <input
      id={id}
      placeholder={label}
      aria-label={label}
      value={plainValue}
      {...textFieldAttributes}
      mix={on<HTMLInputElement, 'input'>('input', (event) => update(event.currentTarget.value))}
    />
}

/** Renders the media selector, native file input, preview and catalogue drop target. */
function renderCardMediaEditor(
  bdcId: BdcId,
  presetId: string,
  card: CardContent,
  mediaById: RemixCardEditorFieldsProps['mediaById'],
  actions: ElceCardEditorActions,
  idPrefix: string,
  imageAspectRatio: RemixCardEditorFieldsProps['imageAspectRatio'],
  allowMultipleMediaFiles: boolean,
  importMediaFiles: RemixCardEditorFieldsProps['importMediaFiles'],
): RemixNode {
  const media = card.mediaId === null ? undefined : mediaById[card.mediaId]
  const canUseVideo = presetId === CARD_PRESET_ID.PHOTO
  const multiple = allowMultipleMediaFiles && importMediaFiles !== undefined
  const acceptedTypes = canUseVideo ? MEDIA_FILE_ACCEPT.IMAGE_AND_VIDEO : MEDIA_FILE_ACCEPT.IMAGE
  const pickerLabel = canUseVideo ? 'Choisir une ou plusieurs images ou vidéos' : 'Choisir une ou plusieurs images'
  const isVideoPreview = media?.type === MEDIA_TYPE.VIDEO && media.source !== null
  const fileTriggerContent = renderFileTriggerContent(bdcId, card, media, idPrefix)

  /** Imports only media accepted by the active layout through its Card actions. */
  const importFiles = (files: readonly File[]): void => {
    const acceptedFiles = files.filter((file) => cardLayoutAcceptsFile(presetId as CardLayoutId, file))
    switch (acceptedFiles.length) {
      case 0:
        return
      default:
        switch (multiple && acceptedFiles.length > 1) {
          case true:
            switch (importMediaFiles) {
              case undefined:
                actions.importMediaFile(bdcId, acceptedFiles[0]!)
                return
              default:
                importMediaFiles(bdcId, acceptedFiles)
                return
            }
          default:
            actions.importMediaFile(bdcId, acceptedFiles[0]!)
        }
    }
  }

  /** Routes a native file or catalogue media drop through existing Card actions. */
  const handleDrop = (event: DragEvent): void => {
    switch (event.dataTransfer) {
      case null:
        return
      default: {
        const files = Array.from(event.dataTransfer.files)
        switch (files.length) {
          case 0: {
            const reference = parseCardMediaReference(event.dataTransfer.getData(CATALOG_REFERENCE.MIME_TYPE))
            switch (reference?.kind) {
              case CATALOG_REFERENCE.MEDIA:
                switch (cardLayoutAcceptsMedia(presetId as CardLayoutId, mediaById[reference.mediaId]?.type)) {
                  case true:
                    event.preventDefault()
                    actions.attachCatalogReference(bdcId, reference)
                    return
                  default:
                    event.preventDefault()
                    return
                }
              default:
                return
            }
          }
          default:
            event.preventDefault()
            importFiles(files)
        }
      }
    }
  }

  return <div
    id={`${idPrefix}-media-editor-${bdcId}`}
    className="elce-carousel-media-editor"
  >
    <div
      id={`${idPrefix}-media-drop-${bdcId}`}
      className={imageAspectRatio === null
        ? 'elce-carousel-media-drop'
        : 'elce-carousel-media-drop elce-carousel-media-drop--proportional'}
      style={imageAspectRatio === null ? undefined : { aspectRatio: `${imageAspectRatio.width} / ${imageAspectRatio.height}` }}
      mix={[
        on<HTMLDivElement, 'dragover'>('dragover', (event) => {
          switch (event.dataTransfer) {
            case null:
              return
            default:
              {
                const types = Array.from(event.dataTransfer.types)
                switch (types.includes('Files') || types.includes(CATALOG_REFERENCE.MIME_TYPE)) {
                  case true:
                    event.preventDefault()
                    event.dataTransfer.dropEffect = 'copy'
                    return
                  default:
                    return
                }
              }
          }
        }),
        on<HTMLDivElement, 'drop'>('drop', handleDrop),
      ]}
    >
      <input
        id={`${idPrefix}-media-file-${bdcId}`}
        className="elce-visually-hidden"
        type="file"
        multiple={multiple}
        accept={acceptedTypes}
        aria-label={multiple ? pickerLabel : canUseVideo ? 'Choisir une image ou une vidéo' : 'Choisir une image'}
        mix={on<HTMLInputElement, 'change'>('change', (event) => {
          importFiles(Array.from(event.currentTarget.files ?? []))
          event.currentTarget.value = ''
        })}
      />
      {isVideoPreview
        ? <div
          id={`${idPrefix}-media-video-wrap-${bdcId}`}
          className="elce-carousel-media-drop__video-wrap"
        >
          {fileTriggerContent}
          {presetId === CARD_PRESET_ID.PHOTO
            ? null
            : <small
              id={`${idPrefix}-media-hidden-${bdcId}`}
            >
              Vidéo conservée, masquée par cette représentation.
            </small>}
          <label
            id={`${idPrefix}-media-select-${bdcId}`}
            className="elce-carousel-media-drop__file-trigger"
            htmlFor={`${idPrefix}-media-file-${bdcId}`}
            title="Cliquer pour remplacer le média"
          >
            Remplacer le média
          </label>
        </div>
        : <label
          id={`${idPrefix}-media-select-${bdcId}`}
          className="elce-carousel-media-drop__file-trigger"
          htmlFor={`${idPrefix}-media-file-${bdcId}`}
          title={media === undefined ? 'Cliquer pour choisir un fichier ou le déposer' : 'Cliquer pour remplacer le média'}
        >
          {fileTriggerContent}
        </label>}
      {media === undefined
        ? null
        : <button
          id={`${idPrefix}-media-clear-${bdcId}`}
          className="elce-carousel-editor__media-clear"
          type="button"
          aria-label="Retirer le média de cette carte"
          title="Retirer le média"
          mix={on<HTMLButtonElement, 'click'>('click', () => actions.clearMedia(bdcId))}
        >
          {renderLucideIcon(Trash2, `${idPrefix}-media-clear-icon-${bdcId}`)}
        </button>}
    </div>
  </div>
}

/** Renders a preview or the icon and prompt inside a native file-input label. */
function renderFileTriggerContent(
  bdcId: BdcId,
  card: CardContent,
  media: RemixCardEditorFieldsProps['mediaById'][string] | undefined,
  idPrefix: string,
): RemixNode {
  switch (media) {
    case undefined:
      return renderMediaAddPrompt(bdcId, idPrefix, 'Déposer ici')
    default:
      switch (media.source) {
        case null:
          return renderMediaAddPrompt(bdcId, idPrefix, media.name)
        default:
          switch (media.type) {
            case MEDIA_TYPE.IMAGE:
              return <img
                id={`${idPrefix}-media-image-${bdcId}`}
                className={card.imageFit === CARD_IMAGE_FIT.CONTAIN
                  ? 'elce-carousel-media-drop__preview elce-carousel-media-drop__preview--contain'
                  : 'elce-carousel-media-drop__preview'}
                src={media.source}
                alt=""
              />
            default:
              return <video
                id={`${idPrefix}-media-video-${bdcId}`}
                className="elce-carousel-media-drop__preview"
                src={media.source}
                controls={true}
              />
          }
      }
  }
}

/** Renders the short label and drop hint for an empty media selection target. */
function renderMediaAddPrompt(bdcId: BdcId, idPrefix: string, hint: string): RemixNode {
  return <span
    id={`${idPrefix}-media-add-prompt-${bdcId}`}
    className="elce-media-add-prompt"
  >
    {renderLucideIcon(ImagePlus, `${idPrefix}-media-add-icon-${bdcId}`)}
    <span
      id={`${idPrefix}-media-add-label-${bdcId}`}
      className="elce-media-add-prompt__label"
    >
      Média
    </span>
    <span
      id={`${idPrefix}-media-add-hint-${bdcId}`}
      className="elce-media-add-prompt__hint"
    >
      {hint}
    </span>
  </span>
}
