import type { TabSpec } from '../../ui/tab-strip'

/**
 * Tabs of the left menu: the stories of the scene (direct access, with the graph), the scenes (which moves to the
 * File menu), the creation of elements, and the media bin.
 */
export const MENU_TABS = [
  { id: 'stories', label: 'Scène' },
  { id: 'scene', label: 'Scènes' },
  { id: 'create', label: 'Créer' },
  { id: 'bin', label: 'Chutier' },
] as const satisfies readonly TabSpec[]

export type MenuTabId = typeof MENU_TABS[number]['id']
