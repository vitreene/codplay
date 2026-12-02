import type { TabSpec } from '../../ui/tab-strip'

/** Tabs of the left menu: the scenes, the creation of elements, and the media bin. */
export const MENU_TABS = [
  { id: 'scene', label: 'Scène' },
  { id: 'create', label: 'Créer' },
  { id: 'bin', label: 'Chutier' },
] as const satisfies readonly TabSpec[]

export type MenuTabId = typeof MENU_TABS[number]['id']
