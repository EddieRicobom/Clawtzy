import type { RapierRigidBody } from '@react-three/rapier'
import { Quaternion, Vector3, type Vector3Like } from 'three'
import { GRIP, PHYSICS, TOY, type Difficulty } from '../config/gameConfig'

export interface PrizeGrip {
  id: number
  attached: boolean
  pressure: number
  eccentricity: number
  localContact: Vector3
  offset: Vector3
  separatedFor: number
}

export type SlipReason = 'eccentric' | 'fastMove' | 'weakGrip'

const orientation = new Quaternion()
const lever = new Vector3()
const contactPoint = new Vector3()
const error = new Vector3()
const relativeVelocity = new Vector3()
const impulse = new Vector3()
const gravity = -PHYSICS.gravity[1]

export function createPrizeGrip(
  id: number,
  body: RapierRigidBody,
  fingersContact: Vector3Like,
  claw: Vector3Like,
  pressure: number,
  eccentricity: number,
): PrizeGrip {
  const rotation = body.rotation()
  orientation.set(rotation.x, rotation.y, rotation.z, rotation.w)
  const center = body.worldCom()
  // The soft grip is distributed around the measured contact. Put its effective point
  // inside the prize to avoid applying the whole load to one thin corner.
  const contact = new Vector3().copy(center).lerp(fingersContact, 0.55)
  return {
    id, pressure, eccentricity,
    attached: true,
    localContact: contact.clone().sub(center).applyQuaternion(orientation.invert()),
    offset: contact.sub(claw),
    separatedFor: 0,
  }
}

/** Run at the physics timestep. A limited force holds the contact, while Rapier handles the body and collisions. */
export function stepPrizeGrip(
  grip: PrizeGrip,
  body: RapierRigidBody,
  claw: Vector3Like,
  clawVelocity: Vector3Like,
  dt: number,
  difficulty: Difficulty,
  supportedPrizes: number,
  steady: boolean,
): SlipReason | null {
  const rotation = body.rotation()
  orientation.set(rotation.x, rotation.y, rotation.z, rotation.w)
  lever.copy(grip.localContact).applyQuaternion(orientation)
  contactPoint.copy(body.worldCom()).add(lever)
  error.copy(claw).add(grip.offset).sub(contactPoint)
  const separation = steady ? 0.27 : 0.14 - grip.eccentricity * 0.03
  grip.separatedFor = error.lengthSq() > separation * separation
    ? grip.separatedFor + dt
    : Math.max(0, grip.separatedFor - dt * 2)

  relativeVelocity.copy(body.angvel()).cross(lever).add(body.linvel()).sub(clawVelocity)
  impulse.copy(error).multiplyScalar(108).addScaledVector(relativeVelocity, -19)
  impulse.y += gravity
  if (grip.separatedFor >= 0.14) {
    if (Math.hypot(clawVelocity.x, clawVelocity.z) > 0.48 && Math.hypot(error.x, error.z) > 0.055) return 'fastMove'
    return grip.eccentricity > 0.45 ? 'eccentric' : 'weakGrip'
  }

  const sharedLoad = 1 + Math.max(0, supportedPrizes - 1) * 0.09
  const maxForce = TOY.mass * (steady ? 44 : grip.pressure * 18.5 / (GRIP.difficultyFactor[difficulty] * sharedLoad))
  impulse.multiplyScalar(body.mass() * dt).clampLength(0, maxForce * dt)
  body.applyImpulseAtPoint(impulse, contactPoint, true)
  return null
}
