/** Tabs of the left menu: the scene, the tools that create and undo, and the media bin. */
export const MENU_TABS = [
  { id: 'scene', label: 'Scène' },
  { id: 'tools', label: 'Outils' },
  { id: 'bin', label: 'Chutier' },
] as const

export type MenuTabId = typeof MENU_TABS[number]['id']
