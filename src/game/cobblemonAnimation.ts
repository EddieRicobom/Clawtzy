import type { buildCobblemonRig } from './cobblemonGeometry'
import { compileCobblemonExpression } from './cobblemonExpression'

type Triple = [number, number, number]
type Axis = (time: number) => number
type Vector = [Axis, Axis, Axis]
type Channel = 'position' | 'rotation' | 'scale'
type Frame = { time: number; before: Vector; after: Vector }
type Clip = {
  animation_length?: number
  bones?: Record<string, Partial<Record<Channel, unknown>>>
}

const channels = ['position', 'rotation', 'scale'] as const
const radians = Math.PI / 180

function vector(value: unknown): Vector | undefined {
  const axes = (Array.isArray(value) ? value : [value]).map((axis) => {
    if (typeof axis === 'number' && Number.isFinite(axis)) return () => axis
    if (typeof axis === 'string') return compileCobblemonExpression(axis)
  })
  const [x, y, z] = axes
  if (axes.length === 1 && x) return [x, x, x]
  if (axes.length === 3 && x && y && z) return [x, y, z]
}

function keyframes(value: unknown): Frame[] {
  const constant = vector(value)
  if (constant) return [{ time: 0, before: constant, after: constant }]
  if (!value || typeof value !== 'object' || Array.isArray(value)) return []
  const frames: Frame[] = []
  for (const [key, point] of Object.entries(value)) {
    const time = Number(key)
    if (!Number.isFinite(time)) continue
    const inline = vector(point)
    const { pre, post } = (point ?? {}) as { pre?: unknown; post?: unknown }
    const before = inline ?? vector(pre ?? post)
    const after = inline ?? vector(post ?? pre)
    // Keep the bind pose for channels requiring the mod's runtime expression evaluator.
    if (!before || !after) return []
    frames.push({ time, before, after })
  }
  return frames.sort((a, b) => a.time - b.time)
}

function sample(frames: Frame[], time: number, result: Triple) {
  const index = frames.findIndex((frame) => frame.time > time)
  const next = frames[index]
  const last = frames[index === -1 ? frames.length - 1 : index - 1]
  if (!last || !next) {
    const value = last ? last.after : next.before
    for (let axis = 0; axis < 3; axis++) result[axis] = value[axis](time)
    return
  }
  const t = (time - last.time) / (next.time - last.time)
  for (let axis = 0; axis < 3; axis++) {
    const start = last.after[axis](time)
    result[axis] = start + (next.before[axis](time) - start) * t
  }
}

export function prepareCobblemonIdle(
  document: unknown,
  name: string,
  rig: ReturnType<typeof buildCobblemonRig>,
) {
  const clip = (document as { animations?: Record<string, Clip> }).animations?.[name]
  if (!clip?.bones) return
  const tracks = Object.entries(clip.bones).flatMap(([bone, data]) => {
    const joint = rig.joints.get(bone)
    if (!joint) return []
    return channels.flatMap((channel) => {
      const frames = keyframes(data[channel])
      return frames.length ? [{ joint, channel, frames, position: joint.group.position.clone() }] : []
    })
  })
  if (!tracks.length) return
  const duration = clip.animation_length ?? Math.max(...tracks.map(({ frames }) => frames[frames.length - 1].time))
  const value: Triple = [0, 0, 0]
  return (elapsed: number) => {
    const time = duration > 0 ? elapsed % duration : elapsed
    for (const { joint, channel, frames, position } of tracks) {
      sample(frames, time, value)
      const [x, y, z] = value
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue
      if (channel === 'position') joint.group.position.set(position.x - x, position.y + y, position.z + z)
      if (channel === 'rotation') {
        const rest = joint.rotation
        joint.group.rotation.set(rest.x - x * radians, rest.y - y * radians, rest.z + z * radians, 'ZYX')
      }
      if (channel === 'scale') joint.group.scale.set(x, y, z)
    }
  }
}
