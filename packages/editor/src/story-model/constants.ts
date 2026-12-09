import { SCENE_HEIGHT_CQW } from '../app/config/scene-aspect-ratio'
/** Reserved id of the layout story: the scene frame, whose root is the implicit root capsule. */
export const LAYOUT_STORY_ID = 'scene-layout'

/** The box of a new story block: the whole surface of the scene, which the author may then reduce or move like any item's. */
export const STORY_BLOCK_GEOMETRY = {
  translate: { x: 0, y: 0 },
  width: 100,
  height: SCENE_HEIGHT_CQW,
} as const
