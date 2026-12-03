import {
  BoxGeometry,
  BufferGeometry,
  Euler,
  Matrix4,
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
  const box = new BoxGeometry(w + inflate * 2, h + inflate * 2, d + inflate * 2)
  box.translate(-x - w / 2, y + h / 2, z + d / 2)
  box.applyMatrix4(aroundPivot(cube.pivot, cube.rotation))

  const rects = cubeUV(cube, bone)
  const uv = box.getAttribute('uv')
  const indices: number[] = []
  FACES.forEach((face, faceIndex) => {
    const rect = rects[face]
    if (!rect) return

    const [left, top, right, bottom, rotation = 0] = rect
    if (left === right || top === bottom) return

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
    clockwise.forEach((vertex, corner) => {
      const sample = corners[clockwise[(corner - turns + 4) % 4]]
      uv.setXY(faceIndex * 4 + vertex, ...sample)
    })
    const firstIndex = faceIndex * 6
    const original = box.getIndex()!
    for (let offset = 0; offset < 6; offset++) indices.push(original.getX(firstIndex + offset))
  })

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
