/** Decor style property that places an image inside its frame; the decor animates it between keyframes. */
export const IMAGE_FRAMING_PROPERTY = 'object-position'

/** Path of that property in a Decor, as the palette addresses it. */
export const IMAGE_FRAMING_DECOR_PATH = `style.${IMAGE_FRAMING_PROPERTY}`

/** Position, in percent of the free space, of an image whose decor does not place it: centered. */
export const IMAGE_FRAMING_CENTER = { x: 50, y: 50 } as const

/** Decimals kept when the position is written: it is stored as a percent string. */
export const IMAGE_FRAMING_DECIMALS = 2

/** Side of the framing icon, in pixels (a transient projection onto the screen, never saved). */
export const IMAGE_FRAMING_ICON_SIZE_PX = 24

/** Distance between the framing icon and the corner of the item frame it sits in, in pixels. */
export const IMAGE_FRAMING_ICON_INSET_PX = 6

export const IMAGE_FRAMING_LABELS = {
  enter: 'Cadrer l’image',
  leave: 'Terminer le cadrage',
} as const
