import RAPIER from '@dimforge/rapier3d-compat'
import { beforeAll, describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { PHYSICS, TOY } from '../config/gameConfig'
import { createPrizeGrip, stepPrizeGrip } from '../game/gripPhysics'

beforeAll(async () => { await RAPIER.init() })

describe('dynamic claw grip', () => {
  it('lifts a centered prize and lets it fall with its own velocity after release', () => {
    const world = new RAPIER.World({ x: 0, y: -10, z: 0 })
    try {
      const body = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setLinearDamping(0.4))
      world.createCollider(RAPIER.ColliderDesc.ball(0.08).setMass(TOY.mass), body)
      const claw = new Vector3()
      const rise = new Vector3(0, 0.55, 0)
      const grip = createPrizeGrip(1, body, { x: 0, y: 0.06, z: 0 }, claw, 1.03, 0.1)
      for (let i = 0; i < 120; i++) {
        const velocity = i < 100 ? rise : new Vector3()
        claw.addScaledVector(velocity, PHYSICS.timeStep)
        expect(stepPrizeGrip(grip, body, claw, velocity, PHYSICS.timeStep, 'normal', 1, false)).toBeNull()
        world.step()
      }
      expect(body.isDynamic()).toBe(true)
      const height = body.translation().y
      expect(height).toBeCloseTo(claw.y, 1)
      for (let i = 0; i < 25; i++) world.step()
      expect(body.translation().y).toBeLessThan(height - 0.6)
    } finally {
      world.free()
    }
  })

  it('drops an off-center heavy prize without forcing a second prize to drop', () => {
    const world = new RAPIER.World({ x: 0, y: -10, z: 0 })
    try {
      const heavy = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(-0.25, 0, 0))
      const light = world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(0.25, 0, 0))
      world.createCollider(RAPIER.ColliderDesc.ball(0.09).setMass(TOY.mass * 1.25), heavy)
      world.createCollider(RAPIER.ColliderDesc.ball(0.07).setMass(TOY.mass * 0.82), light)
      const claw = new Vector3()
      const rise = new Vector3(0, 0.48, 0)
      const poor = createPrizeGrip(1, heavy, { x: -0.20, y: 0.04, z: 0 }, claw, 0.58, 0.83)
      const solid = createPrizeGrip(2, light, { x: 0.25, y: 0.055, z: 0 }, claw, 1.10, 0.17)
      let failure = null
      for (let i = 0; i < 105; i++) {
        claw.addScaledVector(rise, PHYSICS.timeStep)
        failure ??= stepPrizeGrip(poor, heavy, claw, rise, PHYSICS.timeStep, 'normal', 2, false)
        expect(stepPrizeGrip(solid, light, claw, rise, PHYSICS.timeStep, 'normal', failure ? 1 : 2, false)).toBeNull()
        world.step()
      }
      expect(failure).toBe('eccentric')
      expect(heavy.translation().y).toBeLessThan(0)
      expect(light.translation().y).toBeGreaterThan(0.7)
    } finally {
      world.free()
    }
  })
})
