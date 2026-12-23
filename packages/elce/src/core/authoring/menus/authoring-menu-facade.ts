import { installOutsideMenuDismissal } from './outside-menu-dismissal'

/** Installs the outside-dismissal interactions for the mounted authoring menus. */
export function followAuthoringMenus(...menus: Parameters<typeof installOutsideMenuDismissal>[0][]): () => void {
  const dispose = menus.map(installOutsideMenuDismissal)
  return () => dispose.forEach((remove) => remove())
}
