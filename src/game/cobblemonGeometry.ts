import {
  Box3,
  BoxGeometry,
  BufferGeometry,
  Euler,
  Group,
  Matrix4,
  Mesh,
  Vector3,
  type Material,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

type Pair = [number, number]
type Triple = [number, number, number]
type Face = 'east' | 'west' | 'up' | 'down' | 'south' | 'north'
type FaceUV = { uv: Pair; uv_size?: Pair; uv_rotation?: number }
type UvRect = [number, number, number, number, number?]

interface Cube {
  origin: Triple
  size: Triple
  pivot?: Triple
  rotation?: Triple
  inflate?: number
  mirror?: boolean
  uv: Pair | Partial<Record<Face, FaceUV>>
}

interface Bone {
  name: string
  pivot: Triple
  parent?: string
  rotation?: Triple
  mirror?: boolean
  inflate?: number
  cubes?: Cube[]
}

interface BedrockGeometry {
  description: { texture_width: number; texture_height: number }
  bones: Bone[]
}

const FACES: Face[] = ['east', 'west', 'up', 'down', 'south', 'north']
const ANGLE = Math.PI / 180

function aroundPivot(pivot: Triple = [0, 0, 0], rotation?: Triple): Matrix4 {
  const matrix = new Matrix4()
  if (!rotation) return matrix

  const [x, y, z] = pivot
  const [rx, ry, rz] = rotation
  return matrix.makeTranslation(-x, y, z)
    .multiply(new Matrix4().makeRotationFromEuler(new Euler(-rx * ANGLE, -ry * ANGLE, rz * ANGLE, 'ZYX')))
    .multiply(new Matrix4().makeTranslation(x, -y, -z))
}

function cubeUV(cube: Cube, bone: Bone): Partial<Record<Face, UvRect>> {
  const { size: [w, h, d], uv } = cube
  if (!Array.isArray(uv)) {
    return Object.fromEntries(FACES.flatMap((face) => {
      const data = uv[face]
      if (!data) return []
      const horizontal = face === 'up' || face === 'down'
      const [u, v] = data.uv
      const [du, dv] = data.uv_size ?? [face === 'east' || face === 'west' ? d : w, horizontal ? d : h]
      const angle = data.uv_rotation ?? 0
      return [[face, horizontal ? [u + du, v + dv, u, v, angle] : [u, v, u + du, v + dv, angle]]]
    }))
  }

  const [u, v] = uv
  const rects: Record<Face, UvRect> = {
    east: [u, v + d, u + d, v + d + h],
    west: [u + d + w, v + d, u + 2 * d + w, v + d + h],
    up: [u + d + w, v + d, u + d, v],
    down: [u + d + 2 * w, v, u + d + w, v + d],
    south: [u + 2 * d + w, v + d, u + 2 * d + 2 * w, v + d + h],
    north: [u + d, v + d, u + d + w, v + d + h],
  }
  if (cube.mirror ?? bone.mirror) {
    for (const face of FACES) {
      const [left, top, right, bottom] = rects[face]
      rects[face] = [right, top, left, bottom]
    }
    const east = rects.east
    rects.east = rects.west
    rects.west = east
  }
  return rects
}

function buildCube(cube: Cube, bone: Bone, width: number, height: number): BufferGeometry | undefined {
  const [x, y, z] = cube.origin
  const [w, h, d] = cube.size
  const inflate = cube.inflate ?? bone.inflate ?? 0
  const dimensions: Triple = [w + inflate * 2, h + inflate * 2, d + inflate * 2]
  const flatAxis = dimensions.indexOf(0)
  if (flatAxis !== dimensions.lastIndexOf(0)) return
  const [boxW, boxH, boxD] = dimensions.map(Math.abs)
  const [signX, signY, signZ] = dimensions.map((size) => size < 0 ? -1 : 1)
  const reverseWinding = signX * signY * signZ < 0
  const box = new BoxGeometry(boxW, boxH, boxD)
  const rects = cubeUV(cube, bone)
  const visibleRects = FACES.map((face) => {
    const rect = rects[face]
    return rect && rect[0] !== rect[2] && rect[1] !== rect[3] ? rect : undefined
  })
  const uv = box.getAttribute('uv')
  const normals = box.getAttribute('normal')
  const original = box.getIndex()!
  const indices: number[] = []
  visibleRects.forEach((faceRect, faceIndex) => {
    const axis = Math.floor(faceIndex / 2)
    if (flatAxis >= 0 && axis !== flatAxis) return
    // Front-face culling keeps coincident sides from competing in the depth buffer.
    const rect = faceRect ?? (axis === flatAxis ? visibleRects[faceIndex ^ 1] : undefined)
    if (!rect) return

    const [left, top, right, bottom, rotation = 0] = rect
    const uMargin = Math.sign(right - left) / 64
    const vMargin = Math.sign(bottom - top) / 64
    const corners: Pair[] = [
      [(left + uMargin) / width, 1 - (top + vMargin) / height],
      [(right - uMargin) / width, 1 - (top + vMargin) / height],
      [(left + uMargin) / width, 1 - (bottom - vMargin) / height],
      [(right - uMargin) / width, 1 - (bottom - vMargin) / height],
    ]
    const turns = ((rotation / 90) % 4 + 4) % 4
    const clockwise = [0, 1, 3, 2]
    // A plane with a single UV face reuses it on the reverse side at the same positions.
    const oppositeCorner = faceRect ? 0 : axis === 1 ? 2 : 1
    clockwise.forEach((vertex, corner) => {
      const sample = corners[clockwise[(corner - turns + 4) % 4]]
      uv.setXY(faceIndex * 4 + (vertex ^ oppositeCorner), ...sample)
      if (axis === flatAxis) normals.setComponent(faceIndex * 4 + vertex, axis, faceIndex % 2 === 0 ? 1 : -1)
    })
    const firstIndex = faceIndex * 6
    for (let offset = firstIndex; offset < firstIndex + 6; offset += 3) {
      const a = original.getX(offset)
      const b = original.getX(offset + 1)
      const c = original.getX(offset + 2)
      indices.push(a, reverseWinding ? c : b, reverseWinding ? b : c)
    }
  })

  box.scale(signX, signY, signZ)
  box.translate(-x - w / 2, y + h / 2, z + d / 2)
  box.applyMatrix4(aroundPivot(cube.pivot, cube.rotation))
  box.setIndex(indices)
  const geometry = indices.length > 0 ? box.toNonIndexed() : undefined
  box.dispose()
  return geometry
}

/** Bake the static pose into one textured mesh so each species can use one instanced draw. */
export function buildCobblemonGeometry(document: unknown, diameter: number): BufferGeometry {
  const model = (document as { 'minecraft:geometry'?: BedrockGeometry[] })['minecraft:geometry']?.[0]
  const width = model?.description.texture_width
  const height = model?.description.texture_height
  if (!model || !width || !height || !model.bones.length) throw new Error('Invalid Bedrock prize model')

  const bones = new Map(model.bones.map((bone) => [bone.name, bone]))
  const transforms = new Map<string, Matrix4>()
  function transform(bone: Bone): Matrix4 {
    const cached = transforms.get(bone.name)
    if (cached) return cached

    const matrix = aroundPivot(bone.pivot, bone.rotation)
    const parent = bone.parent ? bones.get(bone.parent) : undefined
    if (parent) matrix.premultiply(transform(parent))
    transforms.set(bone.name, matrix)
    return matrix
  }

  const parts = model.bones.flatMap((bone) => (bone.cubes ?? []).flatMap((cube) => {
    const part = buildCube(cube, bone, width, height)
    return part ? [part.applyMatrix4(transform(bone))] : []
  }))
  const combined = parts.length ? mergeGeometries(parts) : null
  for (const part of parts) part.dispose()
  if (!combined) throw new Error('Bedrock prize model has no visible cubes')

  combined.center()
  combined.computeBoundingSphere()
  const radius = combined.boundingSphere!.radius
  if (radius <= 0 || !Number.isFinite(radius)) throw new Error('Bedrock prize model has invalid bounds')

  const scale = diameter / (2 * radius)
  combined.scale(scale, scale, scale)
  combined.computeBoundingSphere()
  return combined
}

/** Preserve the bone hierarchy for the Pokédex viewer. The playfield keeps its batched meshes. */
export function buildCobblemonRig(document: unknown, material: Material) {
  const model = (document as { 'minecraft:geometry': BedrockGeometry[] })['minecraft:geometry'][0]
  const { texture_width: width, texture_height: height } = model.description
  const object = new Group()
  const root = new Group()
  object.add(root)
  const joints = new Map(model.bones.map((bone) => {
    const [x, y, z] = bone.pivot ?? [0, 0, 0]
    const [rx, ry, rz] = bone.rotation ?? [0, 0, 0]
    return [bone.name, {
      group: new Group(),
      pivot: new Vector3(-x, y, z),
      rotation: new Euler(-rx * ANGLE, -ry * ANGLE, rz * ANGLE, 'ZYX'),
    }] as const
  }))
  const geometries: BufferGeometry[] = []
  for (const bone of model.bones) {
    const joint = joints.get(bone.name)!
    const parent = bone.parent ? joints.get(bone.parent) : undefined
    joint.group.position.copy(joint.pivot)
    if (parent) joint.group.position.sub(parent.pivot)
    joint.group.rotation.copy(joint.rotation)
    const container = parent?.group ?? root
    container.add(joint.group)

    const parts = (bone.cubes ?? []).flatMap((cube) => {
      const part = buildCube(cube, bone, width, height)
      return part ? [part.translate(-joint.pivot.x, -joint.pivot.y, -joint.pivot.z)] : []
    })
    const merged = parts.length ? mergeGeometries(parts) : null
    for (const part of parts) part.dispose()
    if (!merged) continue
    geometries.push(merged)
    joint.group.add(new Mesh(merged, material))
  }
  const bounds = new Box3().setFromObject(root)
  const size = bounds.getSize(new Vector3())
  if (!geometries.length || size.length() <= 0 || !Number.isFinite(size.length())) {
    for (const geometry of geometries) geometry.dispose()
    throw new Error('Invalid Bedrock rig bounds')
  }
  const scale = 2 / size.length()
  root.scale.setScalar(scale)
  root.position.copy(bounds.getCenter(new Vector3())).multiplyScalar(-scale)
  return { object, joints, dispose: () => geometries.forEach((geometry) => geometry.dispose()) }
}
