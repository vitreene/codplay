import {
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  MeshBasicMaterial,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
} from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'

/** Builds one skinned triangle with a single `smile` morph target bound to the shared skeleton. */
function createSkinnedMesh(name: string, skeleton: Skeleton): SkinnedMesh {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0], 4))
  geometry.setAttribute('skinWeight', new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4))
  geometry.morphAttributes.position = [new Float32BufferAttribute([0, 0, 0, 0, 0, 0.1, 0, 0, 0], 3)]
  const mesh = new SkinnedMesh(geometry, new MeshBasicMaterial())
  mesh.name = name
  mesh.updateMorphTargets()
  mesh.morphTargetDictionary = { smile: 0 }
  mesh.bind(skeleton)
  return mesh
}

const GLB_HEADER_BYTES = 12
const GLB_CHUNK_HEADER_BYTES = 8

/** Points every mesh node at the first skin, as exporters of real avatars do for a shared skeleton. */
function shareFirstSkin(glb: ArrayBuffer): ArrayBuffer {
  const view = new DataView(glb)
  const jsonLength = view.getUint32(GLB_HEADER_BYTES, true)
  const jsonStart = GLB_HEADER_BYTES + GLB_CHUNK_HEADER_BYTES
  const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, jsonStart, jsonLength)))
  json.skins = [json.skins[0]]
  for (const node of json.nodes) if (node.skin !== undefined) node.skin = 0

  const encoded = new TextEncoder().encode(JSON.stringify(json))
  const paddedLength = Math.ceil(encoded.length / 4) * 4
  const jsonChunk = new Uint8Array(paddedLength).fill(0x20)
  jsonChunk.set(encoded)
  const rest = new Uint8Array(glb, jsonStart + jsonLength)

  const out = new Uint8Array(jsonStart + paddedLength + rest.length)
  out.set(new Uint8Array(glb, 0, jsonStart))
  out.set(jsonChunk, jsonStart)
  out.set(rest, jsonStart + paddedLength)
  const outView = new DataView(out.buffer)
  outView.setUint32(8, out.length, true)
  outView.setUint32(GLB_HEADER_BYTES, paddedLength, true)
  return out.buffer
}

/** Exports a GLB whose two skinned meshes share one skeleton, like a Ready Player Me avatar. */
export async function createSharedSkeletonGlb(): Promise<ArrayBuffer> {
  const hips = new Bone()
  hips.name = 'Hips'
  const spine = new Bone()
  spine.name = 'Spine'
  hips.add(spine)
  const skeleton = new Skeleton([hips, spine])

  const scene = new Group()
  scene.add(hips, createSkinnedMesh('Head', skeleton), createSkinnedMesh('Body', skeleton))
  const exported = await new GLTFExporter().parseAsync(scene, { binary: true }) as ArrayBuffer
  return shareFirstSkin(exported)
}
