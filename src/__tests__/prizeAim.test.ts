import { describe, expect, it } from 'vitest'
import { CLAW, PHYSICS, TIMING } from '../config/gameConfig'
import { startDescent, updateDescent, type AimTarget } from '../game/prizeAim'
import { findPrizeRecoveryPosition, isLooseBelowPrizeBed, isOutOfReachAtWall, prizeChutePosition } from '../game/prizeChute'

const target = (id: number, gripY: number): AimTarget => ({ id, x: 0, z: 0, gripY, surface: gripY + 0.2, zone: 'center' })

describe('adaptive claw descent', () => {
  it('hovers at contact while it stabilizes and keeps descending if the prize moves away', () => {
    const high = target(1, CLAW.restY - 0.16)
    let state = startDescent()
    while (state.contactAt < 0) state = updateDescent(state, high, state.elapsed + 16)
    expect(state.ready).toBe(false)
    expect(state.y).toBeCloseTo(high.gripY, 1)
    const contactY = state.y
    state = updateDescent(state, target(2, CLAW.restY - 0.1), state.elapsed + 16)
    expect(state.y).toBe(contactY)
    expect(state.ready).toBe(false)
    while (!state.ready) state = updateDescent(state, undefined, state.elapsed + 16)
    expect(state.y).toBeCloseTo(CLAW.bottomY, 1)
    expect(state.elapsed).toBeLessThanOrEqual(TIMING.descendDuration + 516)
  })
})

describe('loose prize recovery', () => {
  it('returns a prize from the chute to a clear spot within claw range', () => {
    const from = { x: PHYSICS.hole.maxX - 0.05, y: PHYSICS.chuteFloorY + 0.05, z: PHYSICS.hole.maxZ - 0.05 }
    expect(prizeChutePosition(from)).toBe('inside')
    expect(isLooseBelowPrizeBed(from)).toBe(true)
    const first = findPrizeRecoveryPosition(from, [])
    const second = findPrizeRecoveryPosition(from, [first])
    expect(prizeChutePosition(first)).toBe('elsewhere')
    expect(isOutOfReachAtWall(first)).toBe(false)
    expect(isLooseBelowPrizeBed(first)).toBe(false)
    expect([second.x, second.z]).not.toEqual([first.x, first.z])
  })
})
