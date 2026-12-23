import { CATALOG_TAB as CATALOG_RESOURCE_TAB } from '../../../core/catalog/catalog-config'

export { BDC_TYPE } from '../learning-definition'
export { PAGE_LOCATION } from '../organization/learning-page-placement'
export { LEARNING_PROFILE_TEXT_FIELD_ATTRIBUTES } from '../profile/authoring/learning-profile-text-field-attributes'
export { INLINE_TEXT_LABEL_SELECTION_EVENT } from '../profile/authoring/profile-token-events'

export const CATALOG_TAB = {
  ...CATALOG_RESOURCE_TAB,
  PROFILE: 'profile',
} as const

export const CLIPBOARD_TAB = {
  PAGES: 'pages',
  BDCS: 'bdcs',
  MEDIA: 'media',
} as const

export const LEARNING_AUTHORING_CONFIG = {
  summaryProfileEditing: true,
} as const

export type CatalogTabType = typeof CATALOG_TAB[keyof typeof CATALOG_TAB]
export type ClipboardTab = typeof CLIPBOARD_TAB[keyof typeof CLIPBOARD_TAB]
