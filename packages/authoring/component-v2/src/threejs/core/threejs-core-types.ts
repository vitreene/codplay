import type { Camera, Object3D, Scene, WebGLRenderer } from 'three'

/** Runtime namespace prepared once by the CodPlay engine. */
export type ThreeRuntime = typeof import('three')

/** Serializable color form shared by the generic Three.js components. */
export type ThreeColorValue = string | number

/** Opaque scene target published by the generic Three.js host. */
export type ThreeSceneTarget = Readonly<{
  scene: Scene
  renderer: WebGLRenderer
  /** Returns the camera currently selected by the host, if one exists. */
  getCamera: () => Camera | null
  /** Makes the native object of a perso known to the other persos of the host, under the perso's id. */
  registerObject: (persoId: string, object: Object3D) => void
  /** Forgets the object of a perso; a newer registration under the same id is left alone. */
  unregisterObject: (persoId: string, object: Object3D) => void
  /** The object a perso registered, if it has registered one. */
  getObject: (persoId: string) => Object3D | null
  setCamera: (camera: Camera | null) => void
  resize: (width: number, height: number) => void
  render: () => void
}>
