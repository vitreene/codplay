import { Store } from '../app/store/store'
import type { SelectionFrameValue } from '../decor-editor/types'
import type { MotionGeometryPose } from './geometry'
import type { MotionOverlayGhost, MotionOverlaySegment } from './overlay'

export type MotionGeometryProjection = Readonly<{
  selection: Readonly<{
    geometry: MotionGeometryPose
    enabled: boolean
  }> | null
  segments: readonly MotionOverlaySegment[]
  ghosts: readonly MotionOverlayGhost[]
  initialGhost: SelectionFrameValue | null
}>

export type MotionGeometryStore = Readonly<{
  get: () => MotionGeometryProjection
  publish: (projection: MotionGeometryProjection) => void
  subscribe: (listener: (projection: MotionGeometryProjection) => void) => () => void
}>

const EMPTY_PROJECTION: MotionGeometryProjection = Object.freeze({
  selection: null,
  segments: [],
  ghosts: [],
  initialGhost: null,
})

/** Creates the one published geometry projection consumed by the frame and motion overlay. */
export function createMotionGeometryStore(): MotionGeometryStore {
  const store = new Store<MotionGeometryProjection>(EMPTY_PROJECTION)

  return {
    get: () => store.getState(),
    publish: (next) => store.setState(next),
    subscribe: (listener) => {
      listener(store.getState())
      return store.subscribe((projection) => listener(projection))
    },
  }
}
