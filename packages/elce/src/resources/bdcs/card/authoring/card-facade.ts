import { CATALOG_REFERENCE } from '../../../../core/catalog/catalog-config'
import type { CardLayoutId } from '../card-config'
import type { ElceCardEditorActions, ElceCardFacadeOptions } from './card-facade-types'
import type { CardContent, CardTextField } from '../domain/card-types'
import type { ElceCatalogReference } from '../../../../core/catalog/catalog-types'
import type { BdcId } from '../../../../core/document/content-document-types'
import { ElceMediaResourceService } from '../../../../domain/media/media-resource-service'
import { ElceCardService } from '../domain/card-service'
import type { ElceTextValue } from '../../../document/rich-text-types'
import type { RevelationTransitionOverrides } from '../../../revelation/revelation-types'
import type { ListContent } from '../../../list/domain/list-types'
import { ListService } from '../../../list/domain/list-service'
import { createListEditorActions } from '../../../list/authoring/list-editor-actions'
import { createStableId } from '../../../../core/document/stable-id'

/** Routes shared standalone and Carousel Card edits through document commands. */
export class ElceCardFacade {
  /** Submits Card commands to the consuming document. */
  private readonly dispatch: ElceCardFacadeOptions['dispatch']
  /** Creates the List insertion command for the consuming document. */
  private readonly insertListBdcCommand: ElceCardFacadeOptions['insertListBdc']
  /** Reads the latest Card before applying an editor change. */
  private readonly getCard: ElceCardFacadeOptions['getCard']
  /** Submits a prepared Card media import. */
  private readonly importMedia: ElceCardFacadeOptions['importMedia']
  /** Checks and prepares files dropped on a Card. */
  private readonly mediaService = new ElceMediaResourceService()
  /** Applies Card content rules to field updates. */
  private readonly cardService = new ElceCardService()
  /** Supplies the List rules used by embedded editors. */
  private readonly listService = new ListService()
  /** Edits a List embedded in Card content. */
  private readonly listEditorActions = createListEditorActions(this.listService)

  /** Receives the document ports used by the shared Card editor. */
  public constructor(options: ElceCardFacadeOptions) {
    this.dispatch = options.dispatch
    this.insertListBdcCommand = options.insertListBdc
    this.getCard = options.getCard
    this.importMedia = options.importMedia
  }

  /** Creates editing actions that read each Card from the current document. */
  public createEditorActions(): ElceCardEditorActions {
    /** Applies one Card field transformation to the latest stored content. */
    const updateCard = (bdcId: BdcId, transform: (current: CardContent) => CardContent): void => {
      const card = this.getCard(bdcId)
      if (card == null) return
      this.dispatch({ type: 'bdc.card.update', bdcId, card: transform(card) })
    }
    return {
      setCardLayout: (targetBdcId, layoutId: CardLayoutId) => this.dispatch({ type: 'bdc.card.layout.set', bdcId: targetBdcId, layoutId }),
      setCardText: (targetBdcId, field: CardTextField, value: ElceTextValue) => {
        updateCard(targetBdcId, (current) => this.cardService.setTextField(current, field, value))
      },
      setCaption: (targetBdcId, value) => {
        updateCard(targetBdcId, (current) => ({ ...current, caption: value }))
      },
      setImagePosition: (targetBdcId, imagePosition) => {
        updateCard(targetBdcId, (current) => this.cardService.setImagePosition(current, imagePosition))
      },
      setImageFit: (targetBdcId, imageFit) => {
        updateCard(targetBdcId, (current) => this.cardService.setImageFit(current, imageFit))
      },
      setRevelation: (targetBdcId, revelation: RevelationTransitionOverrides) => {
        updateCard(targetBdcId, (current) => this.cardService.setRevelation(current, revelation))
      },
      setList: (targetBdcId, list: ListContent) => {
        updateCard(targetBdcId, (current) => this.cardService.setList(current, list))
      },
      listEditorActions: this.listEditorActions,
      createDefaultList: () => this.listService.createDefault(createStableId('list-row')),
      ...(this.insertListBdcCommand === undefined ? {} : {
        insertListBdc: (targetBdcId: BdcId, listBdcId: BdcId, message: import('../../../document/rich-text-types').RichTextDocument, list: ListContent) => {
          this.insertListBdcCommand?.({ type: 'bdc.list.insert', bdcId: listBdcId, ownerBdcId: targetBdcId, content: message, list })
        },
      }),
      ...(this.insertListBdcCommand === undefined ? {} : {
        updateListBdc: (listBdcId: BdcId, list: ListContent) => {
          this.insertListBdcCommand?.({ type: 'bdc.list.update', bdcId: listBdcId, list })
        },
      }),
      attachCatalogReference: (targetBdcId, reference: ElceCatalogReference) => {
        this.attachCatalogReference(targetBdcId, reference)
      },
      importMediaFile: (targetBdcId, file) => {
        const mediaImport = this.mediaService.createImport(file)
        if (mediaImport !== null) this.importMedia(targetBdcId, mediaImport)
      },
      clearMedia: (targetBdcId) => this.dispatch({ type: 'bdc.card.media.set', bdcId: targetBdcId, mediaId: null }),
    }
  }

  /** Attaches an existing reusable media resource to the selected Card. */
  private attachCatalogReference(bdcId: BdcId, reference: ElceCatalogReference): void {
    if (reference.kind === CATALOG_REFERENCE.MEDIA) {
      this.dispatch({ type: 'bdc.card.media.set', bdcId, mediaId: reference.mediaId })
    }
  }
}
