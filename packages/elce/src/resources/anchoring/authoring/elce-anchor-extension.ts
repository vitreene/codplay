import { mergeAttributes, Node } from '@tiptap/core'
import { Settings2 } from 'lucide-static'
import { NodeSelection, Plugin, PluginKey } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import { dropPoint } from '@tiptap/pm/transform'
import { Fragment, Slice, type Node as ProseMirrorNode } from '@tiptap/pm/model'
import { ANCHOR, ANCHOR_RETURN } from '../anchor-config'
import { CARD_IMAGE_FIT } from '../../bdcs/card/card-config'
import { CAROUSEL_IMAGE_POSITION } from '../../bdcs/carousel/carousel-config'
import { CARD_PRESET_ID } from '../../bdcs/card/card-config'
import { STATISTICAL_GRAPH_RENDERING } from '../../bdcs/statistical-graph/statistical-graph-config'
import { CATALOG_REFERENCE } from '../../../core/catalog/catalog-config'
import { MEDIA_TYPE } from '../../../core/media/media-config'
import type { BdcId } from '../../../core/document/content-document-types'
import type { ElceCatalogDropTarget, ElceCatalogReference } from '../../../core/catalog/catalog-types'
import type {
  ElceAnchorAttributes,
  ElceAnchorCardPreview,
  ElceAnchorExtensionOptions,
  ElceAnchorTransaction,
} from './anchor-types'
import { anchorEditorBlockPositionFor, anchorEditorReservationFor, anchorIllustrationBlockSizeFor, anchorNameFor, statisticalGraphAnchorPaddingBottom } from '../domain/anchor-position'
import { ElceAnchorRatioService } from '../domain/anchor-ratio-service'
import { ElceStatisticalGraphSceneBuilder } from '../../bdcs/statistical-graph/reading/statistical-graph-scene-builder'
import { authoredTextToPlainText } from '../../../core/document/rich-text-utils'
import {
  CARD_ANCHOR_WIDTH,
  DEFAULT_CARD_ANCHOR_PLACEMENT,
  cardAnchorFrameStyleFor,
  cardAnchorSideFrom,
  cardAnchorSlotStyleFor,
  cardAnchorWidthFrom,
} from '../card-placement/card-anchor-placement'
import type { CardAnchorSide, CardAnchorWidth } from '../card-placement/card-anchor-placement'

export const ELCE_ANCHOR_TRANSACTION_META = 'elceAnchorAction'

const ELCE_ANCHOR_PLUGIN_KEY = new PluginKey('elceAnchorInteractions')
const anchorRatioService = new ElceAnchorRatioService()
const statisticalGraphSceneBuilder = new ElceStatisticalGraphSceneBuilder()

type ElceAnchorExtensionRuntimeOptions = Omit<ElceAnchorExtensionOptions, 'presetBuilder'> & {
  readonly presetBuilder: ElceAnchorExtensionOptions['presetBuilder'] | undefined
}

/** Creates the attributes shared by the editable anchor and its static export. */
export function createElceAnchorAttributes(
  bdcId: BdcId,
  partId: string,
  paddingBottom: string = ANCHOR.DEFAULT_PADDING_BOTTOM,
  placementWidth: CardAnchorWidth = DEFAULT_CARD_ANCHOR_PLACEMENT.width,
  placementSide: CardAnchorSide = DEFAULT_CARD_ANCHOR_PLACEMENT.side,
): ElceAnchorAttributes {
  return { bdcId, partId, paddingBottom, placementWidth, placementSide }
}

/** Renders a Card's existing layout and fields inside its authoring anchor. */
function renderAnchorCardPreview(
  container: HTMLElement,
  preview: ElceAnchorCardPreview,
  bdcId: string,
  presetBuilder: ElceAnchorExtensionOptions['presetBuilder'],
  toPlainText: NonNullable<ElceAnchorExtensionOptions['toPlainText']>,
  onPhotoImage: (image: HTMLImageElement) => void,
): void {
  if (preview.kind === 'statistical-graph') {
    const graphBuild = statisticalGraphSceneBuilder.buildContent(preview.content, preview.layoutId, `${bdcId}-anchor-preview`, undefined, undefined, false)
    container.innerHTML = graphBuild.markup
    const graph = container.firstElementChild
    if (graph instanceof HTMLElement) graph.classList.add('elce-anchor-card-preview')
    return
  }
  const preset = presetBuilder.getPreset(preview.layoutId)
  if (preset === undefined) return
  const rootId = `${bdcId}-anchor-preview`
  const partPrefix = `${bdcId}:anchor-preview`
  const layout = presetBuilder.build(preview.layoutId, rootId, partPrefix)
  let markup = layout.markup
  const textFields: Readonly<Record<string, string>> = {
    overline: toPlainText(preview.content.overline),
    title: toPlainText(preview.content.title),
    description: toPlainText(preview.content.description),
    message: toPlainText(preview.content.message),
    note: toPlainText(preview.content.note),
    caption: toPlainText(preview.content.caption),
  }
  for (const zone of preset.zones) {
    const target = layout.zonePartIds[zone.id]
    if (target === undefined) continue
    const value = textFields[zone.id]
    if (zone.content === 'text' && value !== undefined && value.trim().length > 0) {
      const tagName = zone.id === 'title' ? 'h2' : zone.id === 'note' ? 'footer' : 'p'
      const className = zone.className === undefined ? '' : ` class="${escapeHtmlAttribute(zone.className)}"`
      const textMarkup = `<${tagName} id="${escapeHtmlAttribute(`${rootId}-${zone.id}`)}"${className}>${escapeHtmlText(value)}</${tagName}>`
      markup = markup.replace(`<!-- data-part="${target}" -->`, textMarkup)
      continue
    }
    if (zone.content === 'media') {
      const mediaMarkup = createAnchorCardMediaMarkup(preview, bdcId)
      if (mediaMarkup !== null) markup = markup.replace(`<!-- data-part="${target}" -->`, mediaMarkup)
    }
  }
  container.innerHTML = markup
  const root = container.firstElementChild
  if (!(root instanceof HTMLElement)) return
  root.classList.add('elce-anchor-card-preview')
  if (preview.appearanceClassName !== undefined) {
    root.classList.add(...preview.appearanceClassName.split(' ').filter(Boolean))
  }
  if (preview.layoutId === CARD_PRESET_ID.TEXT_IMAGE) {
    root.classList.add(`elce-card--image-position-${preview.content.imagePosition}`)
    if (preview.content.imagePosition === CAROUSEL_IMAGE_POSITION.RIGHT) {
      root.classList.add('elce-carousel-view--image-right')
    }
  }
  root.dataset.elceCardPreview = 'true'
  if (preview.appearanceStyleSheet !== undefined) {
    const style = document.createElement('style')
    style.id = `${rootId}-appearance-style`
    style.textContent = preview.appearanceStyleSheet
    root.append(style)
  }
  if (preview.layoutId === CARD_PRESET_ID.PHOTO) {
    const image = root.querySelector('.elce-anchor-media-preview')
    if (image instanceof HTMLImageElement) onPhotoImage(image)
  }
}

/** Builds media markup only for the source types supported by the selected Card layout. */
function createAnchorCardMediaMarkup(preview: ElceAnchorCardPreview, bdcId: string): string | null {
  if (preview.kind === 'statistical-graph') return null
  const media = preview.media
  if (media === null) return null
  const mediaId = `${bdcId}-anchor-preview-media`
  const photoLayout = preview.layoutId === CARD_PRESET_ID.PHOTO
  if (media.type === 'image') {
    const className = photoLayout
      ? 'elce-anchor-media-preview'
      : `elce-anchor-card-media-preview${preview.content.imageFit === CARD_IMAGE_FIT.CONTAIN ? ' elce-anchor-card-media-preview--contain' : ''}`
    return `<img id="${escapeHtmlAttribute(mediaId)}" class="${className}" src="${escapeHtmlAttribute(media.source)}" draggable="false">`
  }
  if (media.type === 'video' && photoLayout) return `<video id="${escapeHtmlAttribute(mediaId)}" class="elce-anchor-media-preview" src="${escapeHtmlAttribute(media.source)}" controls></video>`
  return null
}

/** Escapes authored plain text before placing it in preset-generated markup. */
function escapeHtmlText(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

/** Escapes an attribute value before placing it in preset-generated markup. */
function escapeHtmlAttribute(value: string): string {
  return escapeHtmlText(value).replaceAll('"', '&quot;').replaceAll("'", '&#39;')
}

/** Builds the Elcé anchor node with the editor-specific drop and move hooks. */
const ElceAnchorNode = Node.create<ElceAnchorExtensionRuntimeOptions>({
  name: ANCHOR.NODE_NAME,
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,

  addOptions() {
    return {
      presetBuilder: undefined,
      createFileDropTarget: undefined,
      createCatalogDropTarget: undefined,
      resolveCard: undefined,
      onEditCard: undefined,
      registerNodeViewRefresh: undefined,
    }
  },

  addAttributes() {
    return {
      bdcId: { default: null },
      partId: { default: null },
      paddingBottom: { default: ANCHOR.DEFAULT_PADDING_BOTTOM },
      placementWidth: { default: DEFAULT_CARD_ANCHOR_PLACEMENT.width },
      placementSide: { default: DEFAULT_CARD_ANCHOR_PLACEMENT.side },
    }
  },

  parseHTML() {
    return [{
      tag: `span[${ANCHOR.DATA_ATTRIBUTE}]`,
      getAttrs: (node) => {
        const element = node as HTMLElement
        return {
          bdcId: element.getAttribute('data-bdc-id'),
          partId: element.getAttribute('data-part'),
          paddingBottom: element.style.getPropertyValue(ANCHOR.PADDING_VARIABLE).trim() || element.style.paddingBottom || ANCHOR.DEFAULT_PADDING_BOTTOM,
          placementWidth: cardAnchorWidthFrom(element.dataset.elceAnchorWidth),
          placementSide: cardAnchorSideFrom(element.dataset.elceAnchorSide),
        }
      },
    }]
  },

  renderHTML({ HTMLAttributes }) {
    const { bdcId, partId, paddingBottom, placementWidth, placementSide, ...editableAttributes } = HTMLAttributes
    const resolvedPartId = String(partId ?? '')
    const anchorName = anchorNameFor(resolvedPartId)
    const configuredPadding = String(paddingBottom ?? ANCHOR.DEFAULT_PADDING_BOTTOM)
    return [
      'span',
      mergeAttributes(editableAttributes, {
        id: resolvedPartId,
        [ANCHOR.DATA_ATTRIBUTE]: 'true',
        'data-bdc-id': String(bdcId ?? ''),
        'data-part': resolvedPartId,
        'data-elce-anchor-width': cardAnchorWidthFrom(placementWidth),
        'data-elce-anchor-side': cardAnchorSideFrom(placementSide),
        class: ANCHOR.CLASS_NAME,
        style: `display:inline-block;width:0;position:static;vertical-align:top;${ANCHOR.PADDING_VARIABLE}:${configuredPadding};anchor-name:${anchorName};`,
      }),
    ]
  },

  addNodeView() {
    return ({ node, view, getPos }) => {
      let currentNode = node
      const dom = document.createElement('span')
      dom.className = `${ANCHOR.CLASS_NAME} elce-anchor-placeholder`
      dom.id = String(node.attrs.partId ?? '')
      dom.dataset.elceAnchor = 'true'
      dom.dataset.bdcId = String(node.attrs.bdcId ?? '')
      dom.dataset.part = String(node.attrs.partId ?? '')
      dom.draggable = true
      dom.contentEditable = 'false'
      dom.setAttribute('aria-label', 'Bloc de contenu ancré')
      dom.style.display = 'inline-block'
      dom.style.position = 'static'
      dom.style.width = '0px'
      dom.style.height = '0px'
      dom.style.verticalAlign = 'top'
      const bdcId = String(node.attrs.bdcId ?? '')

      const bdc = document.createElement('span')
      bdc.className = 'elce-anchor-bdc'
      bdc.id = `${bdcId}-editor-bdc`
      bdc.dataset.elceBdc = 'true'
      bdc.dataset.bdcId = bdcId
      bdc.style.paddingBottom = '0px'
      bdc.style.setProperty('position-anchor', anchorNameFor(String(node.attrs.partId ?? '')))
      bdc.style.setProperty('inset-inline-start', '0')
      bdc.style.setProperty('inset-inline-end', '0')
      bdc.style.setProperty('inset-block-start', anchorEditorBlockPositionFor())
      bdc.style.width = '100%'

      let renderedCard = ''
      /** Renders the selected Card layout while retaining the text-flow anchor DOM. */
      const renderCard = () => {
        const configuredPadding = String(currentNode.attrs.paddingBottom ?? ANCHOR.DEFAULT_PADDING_BOTTOM)
        const placement = {
          width: cardAnchorWidthFrom(currentNode.attrs.placementWidth),
          side: cardAnchorSideFrom(currentNode.attrs.placementSide),
        } as const
        const currentBdcId = String(currentNode.attrs.bdcId ?? '')
        const card = this.options.resolveCard?.(currentBdcId) ?? null
        const layoutId = card?.layoutId ?? CARD_PRESET_ID.PHOTO
        const mediaType = card === null || card.kind === 'statistical-graph' ? null : card.media?.type ?? null
        const isGraph = card?.kind === 'statistical-graph'
        const reservationPadding = card?.kind === 'statistical-graph'
          ? statisticalGraphAnchorPaddingBottom(card.content.rendering)
          : mediaType === MEDIA_TYPE.VIDEO && layoutId === CARD_PRESET_ID.PHOTO
            ? ANCHOR.VIDEO_BLOCK_SIZE
            : configuredPadding
        const aspectRatio = mediaType === MEDIA_TYPE.VIDEO && layoutId === CARD_PRESET_ID.PHOTO
          ? '16 / 9'
          : anchorRatioService.imageAspectRatio(reservationPadding)
        const fixedBlockSize = layoutId === CARD_PRESET_ID.PHOTO
          ? null
          : anchorIllustrationBlockSizeFor(layoutId, reservationPadding)
        const signature = JSON.stringify([configuredPadding, placement, card])
        dom.id = String(currentNode.attrs.partId ?? '')
        dom.dataset.bdcId = currentBdcId
        dom.dataset.part = String(currentNode.attrs.partId ?? '')
        dom.style.setProperty(ANCHOR.PADDING_VARIABLE, reservationPadding)
        dom.style.setProperty('anchor-name', anchorNameFor(String(currentNode.attrs.partId ?? '')))
        bdc.id = `${currentBdcId}-editor-bdc`
        bdc.dataset.bdcId = currentBdcId
        bdc.dataset.cardLayout = layoutId
        bdc.style.setProperty('anchor-name', anchorNameFor(`${String(currentNode.attrs.partId ?? '')}-editor-frame`))
        if (isGraph) {
          dom.style.display = 'inline-block'
          dom.style.float = 'none'
          dom.style.width = '0px'
          dom.style.height = '0px'
          dom.style.paddingBottom = anchorEditorReservationFor(reservationPadding, layoutId)
        } else {
          dom.dataset.elceAnchorWidth = placement.width
          dom.dataset.elceAnchorSide = placement.side
          Object.assign(dom.style, cardAnchorSlotStyleFor(
            placement,
            layoutId === CARD_PRESET_ID.PHOTO ? aspectRatio : null,
            fixedBlockSize,
          ))
          Object.assign(bdc.style, cardAnchorFrameStyleFor(
            placement,
            layoutId === CARD_PRESET_ID.PHOTO ? aspectRatio : null,
            fixedBlockSize,
          ))
          bdc.style.setProperty('position-anchor', anchorNameFor(String(currentNode.attrs.partId ?? '')))
          const editingState = this.options.getEditingAnchorCardState?.(currentBdcId)
          if (editingState === undefined || editingState === null) delete bdc.dataset.editingCard
          else bdc.dataset.editingCard = 'true'
          if (editingState !== undefined && editingState !== null) {
            Object.assign(dom.style, cardAnchorSlotStyleFor(
              { ...placement, width: CARD_ANCHOR_WIDTH.FULL },
              editingState.blockSize === null && layoutId === CARD_PRESET_ID.PHOTO ? aspectRatio : null,
              editingState.blockSize === null ? fixedBlockSize : `${editingState.blockSize}px`,
            ))
          }
        }
        if (mediaType === null) delete bdc.dataset.mediaType
        else bdc.dataset.mediaType = mediaType
        bdc.setAttribute('aria-label', 'Aperçu du bloc illustratif ancré')
        if (card?.kind === 'statistical-graph') {
          bdc.style.height = 'auto'
          if (card.content.rendering === STATISTICAL_GRAPH_RENDERING.TABLE) bdc.style.removeProperty('aspect-ratio')
          else bdc.style.aspectRatio = '16 / 9'
        } else if (layoutId === CARD_PRESET_ID.PHOTO) {
          bdc.style.aspectRatio = mediaType === 'video'
            ? '16 / 9'
            : anchorRatioService.imageAspectRatio(configuredPadding)
        } else {
          bdc.style.height = fixedBlockSize ?? ANCHOR.TEXT_CARD_BLOCK_SIZE
          bdc.style.removeProperty('aspect-ratio')
        }
        if (mediaType === MEDIA_TYPE.VIDEO && layoutId === CARD_PRESET_ID.PHOTO && configuredPadding !== ANCHOR.VIDEO_BLOCK_SIZE) {
          queueMicrotask(() => updateAnchorPadding(
            ANCHOR.VIDEO_BLOCK_SIZE,
            '16 / 9',
            dom,
            bdc,
            view,
            getPos,
            layoutId,
          ))
        }
        if (signature === renderedCard) return
        renderedCard = signature
        bdc.replaceChildren()
        if (card === null) return
        const presetBuilder = this.options.presetBuilder
        if (presetBuilder === undefined) throw new Error('Le constructeur de presets doit être fourni à l’éditeur d’ancre.')
        renderAnchorCardPreview(bdc, card, currentBdcId, presetBuilder, this.options.toPlainText ?? authoredTextToPlainText, (image) => {
          image.addEventListener('load', () => {
            const latestCard = this.options.resolveCard?.(String(currentNode.attrs.bdcId ?? ''))
            if (latestCard?.layoutId === CARD_PRESET_ID.PHOTO) {
              updateAnchorImageRatio(image, dom, bdc, view, getPos, latestCard.layoutId)
            }
          }, { once: true })
          if (image.complete && image.naturalWidth > 0 && layoutId === CARD_PRESET_ID.PHOTO) {
            queueMicrotask(() => updateAnchorImageRatio(image, dom, bdc, view, getPos, layoutId))
          }
        })
      }
      renderCard()
      const unregisterRefresh = this.options.registerNodeViewRefresh?.(bdcId, renderCard)

      const handle = document.createElement('span')
      handle.className = 'elce-bdc-drag-handle elce-anchor-handle'
      handle.dataset.elceAnchorHandle = 'true'
      handle.draggable = true
      handle.setAttribute('role', 'button')
      handle.setAttribute('aria-label', 'Déplacer le bloc de contenu')
      handle.style.setProperty('position-anchor', anchorNameFor(String(node.attrs.partId ?? '')))
      handle.textContent = '↕'
      // Selects this anchor before ProseMirror serializes its native drag.
      handle.addEventListener('dragstart', () => {
        const position = getPos()
        if (typeof position !== 'number') return
        const draggedNode = view.state.doc.nodeAt(position)
        if (draggedNode?.type.name !== ANCHOR.NODE_NAME) return
        view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, position)))
      }, { capture: true })
      const editPosition = document.createElement('span')
      editPosition.className = 'elce-anchor-edit-position'
      editPosition.id = `${bdcId}-anchor-edit-position`
      editPosition.contentEditable = 'false'
      editPosition.style.setProperty('position-anchor', anchorNameFor(`${String(node.attrs.partId ?? '')}-editor-frame`))
      const editButton = document.createElement('button')
      editButton.className = 'elce-bdc-mode-toggle elce-anchor-edit'
      editButton.type = 'button'
      editButton.draggable = false
      editButton.contentEditable = 'false'
      editButton.id = `${bdcId}-anchor-edit`
      editButton.setAttribute('aria-label', 'Modifier le bloc illustratif ancré')
      editButton.title = 'Modifier le bloc illustratif'
      editButton.append(createAnchorEditIcon(`${bdcId}-anchor-edit-icon`))
      editButton.addEventListener('mousedown', (event) => event.preventDefault())
      editButton.addEventListener('click', (event) => {
        event.preventDefault()
        event.stopPropagation()
        this.options.onEditCard?.(String(node.attrs.bdcId ?? ''))
      })
      editPosition.append(editButton)
      dom.append(bdc, handle, editPosition)
      return {
        dom,
        update: (updatedNode) => {
          if (updatedNode.type.name !== ANCHOR.NODE_NAME) return false
          currentNode = updatedNode
          renderCard()
          return true
        },
        destroy: () => unregisterRefresh?.(),
        ignoreMutation: () => true,
      }
    }
  },

  addProseMirrorPlugins() {
    const createCatalogDropTarget = this.options.createCatalogDropTarget
    let draggedAnchorPosition: number | null = null
    let draggedAnchorBdcId: BdcId | null = null

    return [new Plugin({
      key: ELCE_ANCHOR_PLUGIN_KEY,
      props: {
        transformPasted: (slice) => {
          const isInternalAnchorDrag = draggedAnchorPosition !== null && sliceContainsAnchor(slice)
          switch (isInternalAnchorDrag) {
            case true:
              return slice
            case false:
              return removeAnchorNodes(slice)
          }
        },
        handleDOMEvents: {
          drop: (view, event) => {
            const dragEvent = event as DragEvent
            const file = dragEvent.dataTransfer?.files[0]
            if (file === undefined) return false

            event.preventDefault()
            const bdcElement = event.target instanceof Element
              ? event.target.closest<HTMLElement>('.elce-anchor-bdc')
              : null
            const bdcId = bdcElement?.dataset.bdcId
            if (bdcId !== undefined) {
              const card = this.options.resolveCard?.(bdcId) ?? null
              if (card !== null && card.kind !== 'statistical-graph') {
                this.options.onCardMediaFileDrop?.(bdcId, file)
              }
              return true
            }

            const coordinates = view.posAtCoords({ left: dragEvent.clientX, top: dragEvent.clientY })
            if (coordinates === null) return true
            const target = this.options.createFileDropTarget?.(file) ?? null
            if (target === null) return true
            insertMediaAnchor(view, coordinates.pos, { kind: 'file-drop', file, target })
            return true
          },
          dragstart: (view, event) => {
            draggedAnchorPosition = readDraggedAnchorPosition(view, event)
            draggedAnchorBdcId = readAnchorBdcId(view, draggedAnchorPosition)
            return false
          },
          dragend: (view, event) => {
            returnDraggedAnchorToCatalog(view, event, draggedAnchorPosition, draggedAnchorBdcId)
            draggedAnchorPosition = null
            draggedAnchorBdcId = null
            return false
          },
        },
        handleKeyDown: (view, event) => {
          if ((event.key !== 'Backspace' && event.key !== 'Delete') || !(view.state.selection instanceof NodeSelection)) return false
          const selection = view.state.selection
          if (selection.node.type.name !== ANCHOR.NODE_NAME) return false
          const bdcId = String(selection.node.attrs.bdcId ?? '')
          if (bdcId === '') return false
          const transaction = view.state.tr
            .deleteSelection()
            .setMeta(ELCE_ANCHOR_TRANSACTION_META, { kind: 'remove', bdcId } satisfies ElceAnchorTransaction)
          view.dispatch(transaction)
          return true
        },
        handleDrop: (view, event, slice, moved) => {
          switch (hasCatalogReference(event.dataTransfer)) {
            case true: {
              const reference = readCatalogReference(event.dataTransfer)
              switch (reference) {
                case null:
                  return true
                default: {
                  const target = createCatalogDropTarget?.(reference) ?? null
                  switch (target) {
                    case null:
                      return true
                    default:
                      return insertDroppedCatalogAnchor(view, event, target)
                  }
                }
              }
            }
            case false:
              break
          }
          if (!sliceContainsAnchor(slice)) return false
          if (!moved) return true
          const sourcePosition = draggedAnchorPosition ?? readSelectedAnchorPosition(view)
          if (sourcePosition === null) return true
          const sourceNode = view.state.doc.nodeAt(sourcePosition)
          if (sourceNode === null || sourceNode.type.name !== ANCHOR.NODE_NAME) return true
          moveDroppedAnchor(view, event, slice, sourcePosition, sourceNode)
          draggedAnchorPosition = null
          draggedAnchorBdcId = null
          return true
        },
      },
      view: (view) => {
        const addReturnReference = (event: Event) => writeAnchorReturnReference(event, draggedAnchorBdcId)
        view.dom.addEventListener('dragstart', addReturnReference)
        return { destroy: () => view.dom.removeEventListener('dragstart', addReturnReference) }
      },
    })]
  },
})

/** Builds the anchor edit icon from its static Lucide asset as native SVG markup. */
function createAnchorEditIcon(id: string): SVGSVGElement {
  const root = new DOMParser().parseFromString(Settings2, 'image/svg+xml').documentElement
  if (root.localName !== 'svg') throw new Error('Lucide asset is not an SVG element.')
  const icon = document.importNode(root, true) as unknown as SVGSVGElement
  icon.id = id
  icon.removeAttribute('width')
  icon.removeAttribute('height')
  icon.classList.add('elce-ui-icon')
  icon.setAttribute('aria-hidden', 'true')
  return icon
}

/** Creates an anchor extension configured with the current editor's file-drop policy. */
export function createElceAnchorExtension(options: ElceAnchorExtensionOptions) {
  return ElceAnchorNode.configure(options)
}

/** Stores a loaded image's natural ratio on its anchor through a Tiptap transaction. */
function updateAnchorImageRatio(
  image: HTMLImageElement,
  anchor: HTMLSpanElement,
  bdc: HTMLSpanElement,
  view: EditorView,
  getPos: () => number | undefined,
  layoutId: string,
): void {
  const paddingBottom = anchorRatioService.imagePaddingBottom(image.naturalWidth, image.naturalHeight)
  updateAnchorPadding(
    paddingBottom,
    anchorRatioService.imageAspectRatio(paddingBottom),
    anchor,
    bdc,
    view,
    getPos,
    layoutId,
  )
}

/** Stores a configured media frame ratio on its anchor through a Tiptap transaction. */
function updateAnchorPadding(
  paddingBottom: string,
  aspectRatio: string,
  anchor: HTMLSpanElement,
  bdc: HTMLSpanElement,
  view: EditorView,
  getPos: () => number | undefined,
  layoutId: string,
): void {
  let position: number | undefined
  try {
    position = getPos()
  } catch {
    return
  }
  if (typeof position !== 'number') return

  const currentNode = view.state.doc.nodeAt(position)
  if (currentNode === null || currentNode.type.name !== ANCHOR.NODE_NAME) return
  if (layoutId !== CARD_PRESET_ID.PHOTO) return
  anchor.style.setProperty(ANCHOR.PADDING_VARIABLE, paddingBottom)
  if (anchor.dataset.elceAnchorWidth !== undefined) anchor.style.aspectRatio = aspectRatio
  else anchor.style.paddingBottom = anchorEditorReservationFor(paddingBottom, layoutId)
  bdc.style.aspectRatio = aspectRatio
  if (currentNode.attrs.paddingBottom === paddingBottom) return

  view.dispatch(view.state.tr
    .setNodeMarkup(position, undefined, { ...currentNode.attrs, paddingBottom })
    .setMeta(ELCE_ANCHOR_TRANSACTION_META, {
      kind: 'ratio-update',
      bdcId: String(currentNode.attrs.bdcId ?? ''),
    } satisfies ElceAnchorTransaction))
}

/** Inserts a Photo anchor for both the toolbar and file drop through one Tiptap transaction. */
export function insertMediaAnchor(
  view: EditorView,
  position: number,
  change: Extract<ElceAnchorTransaction, { kind: 'file-drop' | 'card-create' }>,
): boolean {
  const { target } = change
  const anchorType = view.state.schema.nodes[ANCHOR.NODE_NAME]
  if (anchorType === undefined) return true
  const anchor = anchorType.create({
    bdcId: target.bdcId,
    partId: target.partId,
    paddingBottom: target.paddingBottom,
  })
  const transaction = view.state.tr.replaceRangeWith(position, position, anchor)
  transaction
    .setSelection(new NodeSelection(transaction.doc.resolve(position)))
    .setMeta(ELCE_ANCHOR_TRANSACTION_META, change)
  if (change.kind === 'file-drop') transaction.setMeta('uiEvent', 'drop')
  view.dispatch(transaction)
  view.focus()
  return true
}

/** Inserts a catalogue reference at the drop point and records its command intent. */
function insertDroppedCatalogAnchor(
  view: EditorView,
  event: DragEvent,
  target: ElceCatalogDropTarget,
): boolean {
  const coordinates = view.posAtCoords({ left: event.clientX, top: event.clientY })
  if (coordinates === null) return true
  const anchorType = view.state.schema.nodes[ANCHOR.NODE_NAME]
  if (anchorType === undefined) return true
  const anchor = anchorType.create({
    bdcId: target.bdcId,
    partId: target.partId,
    paddingBottom: target.paddingBottom,
  })
  const transaction = view.state.tr.replaceRangeWith(coordinates.pos, coordinates.pos, anchor)
  transaction
    .setSelection(new NodeSelection(transaction.doc.resolve(coordinates.pos)))
    .setMeta(ELCE_ANCHOR_TRANSACTION_META, { kind: 'catalog-drop', target } satisfies ElceAnchorTransaction)
    .setMeta('uiEvent', 'drop')
  view.dispatch(transaction)
  view.focus()
  return true
}

/** Checks whether the transfer advertises Elcé's private catalogue payload. */
function hasCatalogReference(dataTransfer: DataTransfer | null): boolean {
  return Array.from(dataTransfer?.types ?? []).includes(CATALOG_REFERENCE.MIME_TYPE)
}

/** Reads and validates a catalogue reference without accepting text fallbacks. */
function readCatalogReference(dataTransfer: DataTransfer | null): ElceCatalogReference | null {
  switch (dataTransfer) {
    case null:
      return null
    default:
      try {
        const parsed = JSON.parse(dataTransfer.getData(CATALOG_REFERENCE.MIME_TYPE)) as {
          readonly kind?: unknown
          readonly bdcId?: unknown
          readonly mediaId?: unknown
        }
        switch (parsed.kind) {
          case CATALOG_REFERENCE.BDC:
            return typeof parsed.bdcId === 'string' && parsed.bdcId.length > 0
              ? { kind: CATALOG_REFERENCE.BDC, bdcId: parsed.bdcId }
              : null
          case CATALOG_REFERENCE.MEDIA:
            return typeof parsed.mediaId === 'string' && parsed.mediaId.length > 0
              ? { kind: CATALOG_REFERENCE.MEDIA, mediaId: parsed.mediaId }
              : null
          default:
            return null
        }
      } catch {
        return null
      }
  }
}

/** Moves the dragged anchor through one ProseMirror transaction and records its bdc id. */
function moveDroppedAnchor(
  view: EditorView,
  event: DragEvent,
  slice: Slice,
  sourcePosition: number,
  sourceNode: ProseMirrorNode,
): void {
  const coordinates = view.posAtCoords({ left: event.clientX, top: event.clientY })
  if (coordinates === null) return
  const sourceEnd = sourcePosition + sourceNode.nodeSize
  if (coordinates.pos >= sourcePosition && coordinates.pos <= sourceEnd) return
  const insertPosition = dropPoint(view.state.doc, coordinates.pos, slice) ?? coordinates.pos
  const transaction = view.state.tr.delete(sourcePosition, sourceEnd)
  const mappedPosition = transaction.mapping.map(insertPosition)
  transaction
    .replaceRangeWith(mappedPosition, mappedPosition, sourceNode)
    .setSelection(new NodeSelection(transaction.doc.resolve(mappedPosition)))
    .setMeta(ELCE_ANCHOR_TRANSACTION_META, {
      kind: 'move',
      bdcId: String(sourceNode.attrs.bdcId ?? ''),
    } satisfies ElceAnchorTransaction)
    .setMeta('uiEvent', 'drop')
  view.dispatch(transaction)
  view.focus()
}

/** Finds the document position represented by a dragged anchor DOM node. */
function readDraggedAnchorPosition(view: EditorView, event: Event): number | null {
  const target = event.target
  if (!(target instanceof HTMLElement)) return null
  const anchor = target.closest(`.${ANCHOR.CLASS_NAME}`)
  if (!(anchor instanceof HTMLElement)) return null
  return view.posAtDOM(anchor, 0)
}

/** Marks a dragged anchored bdc so the available-bdc catalogue can accept it. */
function readAnchorBdcId(view: EditorView, position: number | null): BdcId | null {
  switch (position) {
    case null:
      return null
    default: {
      const node = view.state.doc.nodeAt(position)
      switch (node?.type.name) {
        case ANCHOR.NODE_NAME:
          return String(node.attrs.bdcId ?? '') || null
        default:
          return null
      }
    }
  }
}

/** Marks a dragged anchored bdc so the available-bdc catalogue can accept it. */
function writeAnchorReturnReference(event: Event, bdcId: BdcId | null): void {
  const dataTransfer = (event as DragEvent).dataTransfer
  if (dataTransfer === null || dataTransfer === undefined || bdcId === null) return
  dataTransfer.effectAllowed = 'copyMove'
  dataTransfer.setData(ANCHOR_RETURN.MIME_TYPE, bdcId)
}

/** Removes the source anchor only after the available-bdc catalogue accepts the drop. */
function returnDraggedAnchorToCatalog(
  view: EditorView,
  event: Event,
  position: number | null,
  draggedBdcId: BdcId | null,
): void {
  const dataTransfer = (event as DragEvent).dataTransfer
  if (dataTransfer === null || dataTransfer === undefined || position === null || draggedBdcId === null) return
  if (dataTransfer.dropEffect !== 'move') return
  const node = view.state.doc.nodeAt(position)
  if (node === null || node.type.name !== ANCHOR.NODE_NAME || node.attrs.bdcId !== draggedBdcId) return
  const transaction = view.state.tr
    .delete(position, position + node.nodeSize)
    .setMeta(ELCE_ANCHOR_TRANSACTION_META, { kind: 'return', bdcId: draggedBdcId } satisfies ElceAnchorTransaction)
    .setMeta('uiEvent', 'drop')
  view.dispatch(transaction)
}

/** Uses the current node selection as a fallback for synthetic and keyboard-driven drops. */
function readSelectedAnchorPosition(view: EditorView): number | null {
  const selection = view.state.selection
  if (!(selection instanceof NodeSelection) || selection.node.type.name !== ANCHOR.NODE_NAME) return null
  return selection.from
}

/** Checks the dropped slice without accepting arbitrary rich-text content as an anchor move. */
function sliceContainsAnchor(slice: Slice): boolean {
  let found = false
  slice.content.descendants((node) => {
    if (node.type.name === ANCHOR.NODE_NAME) found = true
  })
  return found
}

/** Keeps copied text while omitting unique bdc anchors from pasted content. */
function removeAnchorNodes(slice: Slice): Slice {
  return new Slice(removeAnchorsFromFragment(slice.content), slice.openStart, slice.openEnd)
}

/** Recursively removes anchor atoms from a copied ProseMirror fragment. */
function removeAnchorsFromFragment(fragment: Fragment): Fragment {
  const nodes: ProseMirrorNode[] = []
  fragment.forEach((node) => {
    switch (node.type.name) {
      case ANCHOR.NODE_NAME:
        break
      default:
        nodes.push(node.isLeaf ? node : node.copy(removeAnchorsFromFragment(node.content)))
    }
  })
  return Fragment.fromArray(nodes)
}
