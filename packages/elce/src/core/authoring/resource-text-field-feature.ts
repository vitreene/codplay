import type { RemixNode } from 'remix/component'
import type { AuthoredTextValue } from '../document/rich-text-types'
import type { RichTextDocument } from '../document/rich-text-types'
import type { ListContent } from '../../resources/list/domain/list-types'
import type { ListEditorActions } from '../../resources/list/authoring/list-editor-actions'

export interface ResourceTextFieldOptions {
  readonly id: string
  readonly value: AuthoredTextValue
  readonly ariaLabel: string
  readonly placeholder?: string
  readonly className?: string
  readonly multiline?: boolean
  readonly deferPlainChanges?: boolean
  readonly required?: boolean
  readonly allowPageLinks?: boolean
  readonly allowBoldItalic?: boolean
  readonly allowListBdc?: boolean
  readonly onInsertListBdc?: (bdcId: string, message: RichTextDocument) => void
  readonly listBdcContents?: Readonly<Record<string, ListContent>>
  readonly listEditorActions?: ListEditorActions
  readonly onUpdateListBdc?: (bdcId: string, list: ListContent) => void
  readonly maxLength?: number
  readonly onFocus?: () => void
  readonly onKeyDown?: (event: KeyboardEvent) => void
  readonly onChange: (value: AuthoredTextValue) => void
}

/** Lets a mod provide rich text editing while resources retain native fields by default. */
export interface ResourceTextFieldFeature {
  /** Projects a value to the plain text shown by resource-owned controls. */
  readonly toPlainText: (value: AuthoredTextValue) => string
  render(options: ResourceTextFieldOptions): RemixNode
}
