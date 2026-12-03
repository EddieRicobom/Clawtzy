import { CLAW, PHYSICS, TOY } from '../config/gameConfig'
import { AIM_REACH } from './prizeAim'

type Point = { x: number; y: number; z: number }

export function prizeChutePosition({ x, y, z }: Point): 'inside' | 'above' | 'elsewhere' {
  const { hole, floorY, chuteFloorY } = PHYSICS
  if (x <= hole.minX || x >= hole.maxX || z <= hole.minZ || z >= hole.maxZ || y < chuteFloorY - TOY.radius) {
    return 'elsewhere'
  }
  return y < floorY - TOY.radius * 0.5 ? 'inside' : 'above'
}

export function isLooseBelowPrizeBed({ y }: Point): boolean {
  // Include bodies wedged at the edge of the chute or pushed through a seam.
  return y < PHYSICS.floorY - TOY.radius * 0.5
}

export function isOutOfReachAtWall({ x, z }: Point): boolean {
  const { wallX, wallZBack, wallZFront } = PHYSICS
  const wallGap = Math.min(wallX - Math.abs(x), z - wallZBack, wallZFront - z)
  if (wallGap > TOY.radius) return false
  const outsideX = Math.max(CLAW.boundsX[0] - x, 0, x - CLAW.boundsX[1])
  const outsideZ = Math.max(CLAW.boundsZ[0] - z, 0, z - CLAW.boundsZ[1])
  return Math.hypot(outsideX, outsideZ) > AIM_REACH.edge - 0.02
}

const recoveryPoints = [-0.44, -0.22, 0, 0.22, 0.44].flatMap((x) =>
  [-0.46, -0.22, 0.02, 0.26, 0.43].flatMap((z) =>
    x < PHYSICS.hole.minX - TOY.radius || z < PHYSICS.hole.minZ - TOY.radius ? [{ x, z }] : [],
  ),
)

/** Drop the loose prize above the closest clear part of the playable bed. */
export function findPrizeRecoveryPosition(from: Point, occupied: readonly Point[]): Point {
  let best: Point | undefined
  let bestScore = Infinity
  for (const { x, z } of recoveryPoints) {
    let y = PHYSICS.floorY + 0.23
    for (const p of occupied) {
      if (Math.hypot(p.x - x, p.z - z) < TOY.radius * 1.9) y = Math.max(y, p.y + 0.34)
    }
    const score = Math.hypot(from.x - x, from.z - z) + (y - PHYSICS.floorY) * 2.4
    if (score < bestScore) {
      bestScore = score
      best = { x, y, z }
    }
  }
  return best!
}
