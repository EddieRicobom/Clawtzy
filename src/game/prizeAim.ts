import type { RapierRigidBody } from '@react-three/rapier'
import { CLAW, TIMING } from '../config/gameConfig'
import type { ToyMeta } from '../store/gameStore'

export const AIM_REACH = { center: 0.105, edge: 0.19 }

export interface AimTarget {
  id: number
  x: number
  z: number
  surface: number
  gripY: number
  zone: 'center' | 'edge'
}

type PhysicsRay = Parameters<ReturnType<RapierRigidBody['collider']>['castRay']>[0]

/** Samples the axis and the nearest point underneath the jaws on each nearby prize. */
export function findAimTarget(
  toys: readonly ToyMeta[],
  bodies: ReadonlyMap<number, RapierRigidBody>,
  ray: PhysicsRay,
  x: number,
  z: number,
  maxGripY = CLAW.restY,
): AimTarget | undefined {
  let target: AimTarget | undefined
  let bestScore = -Infinity
  for (const { id, status } of toys) {
    if (status !== 'inBox') continue
    const body = bodies.get(id)
    if (!body) continue
    const p = body.translation()
    const distance = Math.hypot(p.x - x, p.z - z)
    if (distance > AIM_REACH.edge) continue
    const gripY = Math.max(CLAW.bottomY, p.y - CLAW.heldOffsetY)
    if (gripY > maxGripY) continue
    const collider = body.collider(0)
    ray.origin.x = x
    ray.origin.z = z
    const axisHit = collider.castRay(ray, 3, true)
    // A small inset catches the top even when the axis misses a narrow prize.
    ray.origin.x = p.x + (x - p.x) * 0.15
    ray.origin.z = p.z + (z - p.z) * 0.15
    const jawHit = collider.castRay(ray, 3, true)
    const time = Math.min(axisHit < 0 ? Infinity : axisHit, jawHit < 0 ? Infinity : jawHit)
    if (!Number.isFinite(time)) continue
    const zone = distance <= AIM_REACH.center ? 'center' : 'edge'
    const surface = ray.origin.y - time
    const score = surface - distance * 0.16 - (zone === 'edge' ? 0.018 : 0)
    if (score <= bestScore) continue
    bestScore = score
    target = { id, x: p.x, z: p.z, surface, gripY, zone }
  }
  return target
}

export interface DescentState {
  y: number
  elapsed: number
  targetId: number
  contactY: number
  contactAt: number
  ready: boolean
}

const approachY = 0.012
const contactStableMs = 85
const extraDescentMs = 500
const ease = (t: number) => t * t * (3 - 2 * t)

export function startDescent(): DescentState {
  return { y: CLAW.restY, elapsed: 0, targetId: -1, contactY: CLAW.bottomY, contactAt: -1, ready: false }
}

/** Re-evaluate contact until it settles. The motor can keep lowering, but never jumps back upwards. */
export function updateDescent(
  previous: DescentState,
  target: AimTarget | undefined,
  elapsed: number,
): DescentState {
  const targetId = target?.id ?? -1
  const goal = target?.gripY ?? CLAW.bottomY
  const t = Math.min(1, elapsed / TIMING.descendDuration)
  const previousT = Math.min(1, previous.elapsed / TIMING.descendDuration)
  const travel = Math.max(
    (CLAW.restY - CLAW.bottomY) * (ease(t) - ease(previousT)),
    Math.min(elapsed - previous.elapsed, 50) * 0.00042,
  )
  const y = Math.min(previous.y, Math.max(goal, previous.y - travel))
  const reached = y <= goal + approachY
  const sameContact = previous.targetId === targetId && Math.abs(previous.contactY - goal) <= 0.025
  const stable = reached && sameContact && previous.contactAt >= 0
  const contactAt = stable ? previous.contactAt : reached ? elapsed : -1
  return {
    y,
    elapsed,
    targetId,
    contactY: stable ? previous.contactY : goal,
    contactAt,
    ready: (contactAt >= 0 && elapsed - contactAt >= contactStableMs)
      || elapsed >= TIMING.descendDuration + extraDescentMs,
  }
}
