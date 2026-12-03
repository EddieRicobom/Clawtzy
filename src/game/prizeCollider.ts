import type { Box3 } from 'three'
import { TOY } from '../config/gameConfig'

/** Fit the padded core of the toy rather than using its longest limb as the sphere radius. */
export function prizeColliderArgs(bounds: Box3): [number, number, number, number] {
  const padding = 0.012
  const halfExtent = (min: number, max: number) =>
    Math.min(TOY.radius * 0.88, Math.max(0.031, (max - min) * 0.43)) - padding
  return [
    halfExtent(bounds.min.x, bounds.max.x),
    halfExtent(bounds.min.y, bounds.max.y),
    halfExtent(bounds.min.z, bounds.max.z),
    padding,
  ]
}
