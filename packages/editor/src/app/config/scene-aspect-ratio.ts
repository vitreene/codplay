/** Width and height of the scene frame's aspect ratio, until the document settings persist a configurable one. */
export const SCENE_ASPECT = { width: 16, height: 9 } as const

/** Width over height of the scene frame. */
export const SCENE_ASPECT_RATIO = SCENE_ASPECT.width / SCENE_ASPECT.height

/** Height of the scene frame in cqw (the unit of the authored lengths), its width being 100. */
export const SCENE_HEIGHT_CQW = 100 / SCENE_ASPECT_RATIO
