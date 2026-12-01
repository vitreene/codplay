/** Stacking order of the editing overlays drawn above the scene, from back to front. */
export const OVERLAY_LAYERS = {
  /** Motion overlay root: paths and ghosts. */
  motionOverlay: '1050',
  /** Selection Frame and the block move control. */
  selectionFrame: '1160',
  /** Path orientation toggle, above the Selection Frame. */
  orientationToggle: '1161',
  /** Entry and exit transition controls of an item, above the Selection Frame. */
  transitionControl: '1162',
  /** Framing icon of a selected image, in the corner of its frame. */
  imageFraming: '1163',
  /** Easing cursor of the active segment, above the Selection Frame like the other controls. */
  easingCursor: '1164',
  /**
   * Path curve handle, the front-most: it often lies over the item, where the Selection Frame
   * would otherwise cover it and take its pointer events.
   */
  motionControl: '1165',
} as const
