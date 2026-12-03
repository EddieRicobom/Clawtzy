import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useRapier, type RapierRigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { CLAW, DIFFICULTY, GRIP, PHYSICS, TIMING } from '../config/gameConfig'
import { useGameStore } from '../store/gameStore'
import { refs, type GrabPhase } from '../store/refs'
import { toyRegistry } from './Toys'
import { sound } from '../audio/soundManager'
import { AIM_REACH, findAimTarget, startDescent, updateDescent, type DescentState } from './prizeAim'
import { findPrizeRecoveryPosition, isLooseBelowPrizeBed, isOutOfReachAtWall, prizeChutePosition } from './prizeChute'

const easeInOut = (t: number) => t * t * (3 - 2 * t)
const clamp01 = (t: number) => THREE.MathUtils.clamp(t, 0, 1)

const _tiltE = new THREE.Euler()
const _tiltQ = new THREE.Quaternion()
const chuteQuietMs = 600
const recoveryEveryMs = 200
const wallQuietMs = 850
const recoveryStatuses = ['UNPAID', 'TUTORIAL', 'COIN', 'READY', 'MOVING', 'CAMERA_SNAP', 'RESULT']
type Store = ReturnType<typeof useGameStore.getState>

interface HeldPrize {
  id: number
  off: { x: number; y: number; z: number }
  rotation: THREE.Quaternion
}

interface Anchor {
  descent: DescentState
  x: number
  z: number
  prizes: HeldPrize[]
  exitOffset: { x: number; z: number }
  enteredChute: Set<number>
  chuteBlockedAtStart: Set<number>
  round: number
  lastChuteAt: number
  slipped: boolean
  slippedAt: number
  slipReason: 'eccentric' | 'fastMove' | 'weakGrip' | null
  grip: { pressure: number; creep: number; eccentricity: number }
  bite: { id: number; since: number }
  jaw: number
  swing: { x: number; z: number; vx: number; vz: number }
  prev: { x: number; z: number }
  vel: { x: number; z: number }
}

const PHASE_DURATION: Record<GrabPhase, number> = {
  idle: 0,
  descend: TIMING.descendDuration,
  close: TIMING.closeDuration,
  judge: 50,
  ascend: TIMING.ascendDuration,
  toExit: TIMING.moveExitDuration,
  release: TIMING.releaseDuration,
  settle: TIMING.settleDuration,
  return: TIMING.returnDuration,
}

function setPhase(p: GrabPhase, delay = 0) {
  refs.grabPhase = p
  refs.phaseStart = performance.now() + delay
}

/** Drives joystick movement and the entire grab timeline (FR-401~409) */
export function GrabController() {
  const { rapier } = useRapier()
  const aimRay = useMemo(() => new rapier.Ray({ x: 0, y: PHYSICS.wallTop, z: 0 }, { x: 0, y: -1, z: 0 }), [rapier])
  const recovery = useRef({ lastCheck: -Infinity, settledAt: new Map<number, number>() })
  const grabAnchor = useRef<Anchor>({
    descent: startDescent(),
    x: 0,
    z: 0,
    prizes: [],
    exitOffset: { x: 0, z: 0 },
    enteredChute: new Set(),
    chuteBlockedAtStart: new Set(),
    round: -1,
    lastChuteAt: 0,
    slipped: false,
    slippedAt: 0,
    slipReason: null,
    grip: { pressure: 0, creep: 0, eccentricity: 0 },
    bite: { id: -1, since: 0 },
    jaw: 1,
    swing: { x: 0, z: 0, vx: 0, vz: 0 },
    prev: { x: 0, z: 0 },
    vel: { x: 0, z: 0 },
  })

  function releasePrizes(a: Anchor, slipped: boolean) {
    for (const { id, off } of a.prizes) {
      const body = toyRegistry.get(id)
      if (!body?.isKinematic()) continue
      body.setBodyType(rapier.RigidBodyType.Dynamic, true)
      body.setLinvel({
        x: (slipped ? a.vel.x * 0.5 : 0) + a.swing.vx * 0.5,
        y: slipped ? -0.4 : 0,
        z: (slipped ? a.vel.z * 0.5 : 0) + a.swing.vz * 0.5,
      }, true)
      body.setAngvel({ x: a.swing.vz * 2.4, y: off.x * 2, z: -a.swing.vx * 2.4 }, true)
    }
  }

  function slipToy(a: Anchor, reason: NonNullable<Anchor['slipReason']>) {
    a.slipped = true
    a.slippedAt = performance.now()
    a.slipReason = reason
    useGameStore.getState().flashSlip(reason)
    refs.slipStreak += 1
    sound.play('slip')
    sound.vibrate(60)
    releasePrizes(a, true)
  }

  useFrame((_, delta) => {
    const store = useGameStore.getState()
    const status = store.status
    const now = performance.now()
    const { grabPhase, clawPos } = refs
    const aiming = status === 'READY' || status === 'MOVING' || status === 'CAMERA_SNAP'
      || (status === 'GRABBING' && (grabPhase === 'descend' || grabPhase === 'close'))
    refs.aimVisible = aiming && store.settings.aimAssist && !store.photoMode && store.overlay === 'none'
    refs.aimTarget = undefined

    const maintenance = recovery.current
    if (recoveryStatuses.includes(status) && now - maintenance.lastCheck >= recoveryEveryMs) {
      maintenance.lastCheck = now
      recoverLoosePrizes(store, now, maintenance.settledAt)
    }

    function updateAim() {
      const descending = status === 'GRABBING' && grabPhase === 'descend'
      if (!refs.aimVisible && !descending) return
      const target = findAimTarget(
        store.toys, toyRegistry, aimRay, clawPos.x, clawPos.z,
        status === 'GRABBING' ? clawPos.y + 0.10 : undefined,
      )
      if (refs.aimVisible) refs.aimTarget = target
      return target
    }

    // — Coin animation: unlock controls when done —
    if (status === 'COIN') {
      if (now - refs.coinStart >= refs.coinDuration) store.setStatus('READY')
      return
    }

    // — Movement (READY / MOVING; suspended when an overlay is open) —
    if (status === 'READY' || status === 'MOVING') {
      if (store.overlay !== 'none') {
        if (status === 'MOVING') store.setStatus('READY')
        refs.moveVec.x = 0
        refs.moveVec.z = 0
        return
      }
      const jx = refs.joystick.x || refs.keyboard.x
      const jy = refs.joystick.y || refs.keyboard.y
      const inputLength = Math.hypot(jx, jy)
      const mag = Math.min(1, inputLength)
      if (mag > 0.05) {
        const az = refs.snappedAzimuth
        // Screen right = (cos az, -sin az), screen up = (-sin az, -cos az)
        const right = jx / Math.max(1, inputLength)
        const up = -jy / Math.max(1, inputLength)
        const wx = right * Math.cos(az) - up * Math.sin(az)
        const wz = -right * Math.sin(az) - up * Math.cos(az)
        refs.moveVec.x = wx
        refs.moveVec.z = wz
        const speedFactor = DIFFICULTY[store.settings.difficulty].speedFactor
        // Precision mode: slow down while hovering over a catchable toy
        let precision = 1
        if (store.settings.precisionSlow) {
          for (const toy of store.toys) {
            if (toy.status !== 'inBox') continue
            const b = toyRegistry.get(toy.id)
            if (!b) continue
            const p = b.translation()
            if (Math.hypot(p.x - refs.clawPos.x, p.z - refs.clawPos.z) < 0.14) {
              precision = 0.5
              break
            }
          }
        }
        const speed =
          CLAW.baseMoveSpeed *
          speedFactor *
          precision *
          THREE.MathUtils.lerp(CLAW.minSpeedFactor, 1, mag)
        refs.clawPos.x = THREE.MathUtils.clamp(
          refs.clawPos.x + wx * speed * delta,
          CLAW.boundsX[0],
          CLAW.boundsX[1],
        )
        refs.clawPos.z = THREE.MathUtils.clamp(
          refs.clawPos.z + wz * speed * delta,
          CLAW.boundsZ[0],
          CLAW.boundsZ[1],
        )
        if (status === 'READY') store.setStatus('MOVING')
      } else {
        refs.moveVec.x = 0
        refs.moveVec.z = 0
        if (status === 'MOVING') store.setStatus('READY')
      }
      updateAim()
      return
    }

    if (status === 'CAMERA_SNAP') updateAim()
    if (status !== 'GRABBING') return

    const a = grabAnchor.current
    if (a.round !== refs.roundStartedAt) {
      a.round = refs.roundStartedAt
      a.descent = startDescent()
      a.prizes = []
      a.slipped = false
      a.slipReason = null
      a.enteredChute.clear()
      a.chuteBlockedAtStart.clear()
      a.lastChuteAt = 0
      for (const { id, status } of store.toys) {
        const body = toyRegistry.get(id)
        if (status !== 'out' && body && prizeChutePosition(body.translation()) === 'inside') {
          a.chuteBlockedAtStart.add(id)
        }
      }
      // Cover a grab started between maintenance ticks without crediting old arrivals to it.
      recoverLoosePrizes(store, now)
      maintenance.settledAt.clear()
    }
    const target = updateAim()
    const chuteBusy = updateChute(a, store, now)
    const chuteQuiet = now - a.lastChuteAt >= chuteQuietMs

    function finish() {
      const caught = [...a.enteredChute]
      setPhase('idle')
      store.finishRound({
        timeMs: now - refs.roundStartedAt,
        prizeIds: caught,
        bounced: caught.length === 0 && a.prizes.length > 0 && !a.slipped,
        slipped: a.slipped,
        slipReason: a.slipReason,
      })
      if (caught.length > 0) {
        refs.slipStreak = 0
        sound.play(caught.length > 1 ? 'multiCatch' : 'success')
        sound.vibrate(caught.length > 1 ? [55, 35, 55, 35, 90] : [60, 40, 120])
      } else {
        sound.play('fail')
        sound.vibrate(80)
      }
    }

    function returnHome() {
      const missed = a.prizes.filter(({ id }) => !a.enteredChute.has(id)).map(({ id }) => id)
      if (missed.length > 0) store.setToysStatus(missed, 'inBox')
      refs.candidateToyId = -1
      a.x = refs.clawPos.x
      a.z = refs.clawPos.z
      setPhase('return')
    }

    // — Timeout protection (FR-408) —
    let phaseDur = PHASE_DURATION[refs.grabPhase]
    if (refs.grabPhase === 'ascend' && refs.candidateToyId < 0) {
      phaseDur = TIMING.failAscendDuration // accelerated recall when nothing was caught
    } else if (refs.grabPhase === 'settle' && (a.slipped || a.prizes.length === 0) && !chuteBusy) {
      phaseDur = TIMING.slipSettleDuration
    } else if (refs.grabPhase === 'return' && a.enteredChute.size === 0) {
      phaseDur = TIMING.failReturnDuration
    }
    const elapsed = now - refs.phaseStart
    if (refs.grabPhase !== 'return' && elapsed > phaseDur + TIMING.phaseTimeoutExtra) {
      console.error('[claw] Grab phase timeout, force reset', refs.grabPhase)
      releasePrizes(a, false)
      returnHome()
      refs.closeProgress = 0
      refs.clawPos.y = CLAW.restY
      finish()
      return
    }
    const t = clamp01(phaseDur === 0 ? 1 : elapsed / phaseDur)

    switch (refs.grabPhase) {
      case 'descend': {
        a.descent = updateDescent(a.descent, target, Math.max(0, elapsed))
        refs.clawPos.y = a.descent.y
        if (a.descent.ready) {
          a.bite.id = -1
          setPhase('close')
          sound.play('close')
        }
        break
      }
      case 'close': {
        refs.closeProgress = 1 - (1 - t) ** 2
        if (refs.closeProgress >= 0.78) {
          const id = judgeCandidates(store)[0]?.id ?? -1
          if (a.bite.id !== id) a.bite = { id, since: now }
          if (id >= 0 && now - a.bite.since >= 65) {
            setPhase('judge')
            break
          }
        }
        if (t >= 1) setPhase('judge')
        break
      }
      case 'judge': {
        if (t >= 1) {
          const candidates = judgeCandidates(store, true)
          const primary = candidates[0]
          refs.candidateToyId = primary?.id ?? -1
          if (!primary) {
            setPhase('ascend')
            break
          }
          a.prizes = candidates.map(({ id, body }) => {
            const pos = body.translation()
            const rot = body.rotation()
            body.setBodyType(rapier.RigidBodyType.KinematicPositionBased, true)
            body.setNextKinematicTranslation(pos)
            body.setNextKinematicRotation(rot)
            return {
              id,
              off: { x: pos.x - refs.clawPos.x, y: pos.y - refs.clawPos.y, z: pos.z - refs.clawPos.z },
              rotation: new THREE.Quaternion(rot.x, rot.y, rot.z, rot.w),
            }
          })
          const offsets = a.prizes.map(({ off }) => off)
          a.exitOffset = {
            x: offsets.reduce((sum, off) => sum + off.x, 0) / offsets.length,
            z: offsets.reduce((sum, off) => sum + off.z, 0) / offsets.length,
          }
          a.swing.x = a.swing.z = a.swing.vx = a.swing.vz = 0
          a.prev.x = refs.clawPos.x
          a.prev.z = refs.clawPos.z
          a.vel.x = a.vel.z = 0
          a.jaw = refs.closeProgress
          a.grip = { pressure: primary.pressure, eccentricity: primary.eccentricity, creep: 0 }
          store.setToysStatus(candidates.map(({ id }) => id), 'held')
          refs.clawShakeAt = now
          sound.play('grip')
          sound.vibrate(30)
          setPhase('ascend', TIMING.gripHoldDuration)
        }
        break
      }
      case 'ascend': {
        refs.clawPos.y = THREE.MathUtils.lerp(a.descent.y, CLAW.restY, easeInOut(t))
        const held = refs.candidateToyId >= 0 && !a.slipped
        if (refs.candidateToyId < 0) refs.closeProgress = 1 - easeInOut(clamp01(t * 2.5))
        if (held) {
          updateSwing(a, delta)
          if (updateGrip(a, delta, store, 0.1 * Math.sin(t * Math.PI))) slipToy(a, gripFailure(a))
          else followPrizes(a)
        }
        if (a.slipped) refs.closeProgress = a.jaw * (1 - easeInOut(clamp01((now - a.slippedAt) / 240)))
        if (t >= 1) {
          if (a.slipped) setPhase('settle')
          else if (held) {
            a.x = refs.clawPos.x
            a.z = refs.clawPos.z
            setPhase('toExit')
          } else {
            setPhase('settle')
          }
        }
        break
      }
      case 'toExit': {
        refs.clawPos.x = THREE.MathUtils.lerp(a.x, CLAW.exitX - a.exitOffset.x, easeInOut(t))
        refs.clawPos.z = THREE.MathUtils.lerp(a.z, CLAW.exitZ - a.exitOffset.z, easeInOut(t))
        updateSwing(a, delta)
        if (updateGrip(a, delta, store)) {
          slipToy(a, gripFailure(a))
          setPhase('settle')
        } else {
          followPrizes(a)
          if (t >= 1) setPhase('release')
        }
        break
      }
      case 'release': {
        const opening = easeInOut(clamp01(t * 2))
        refs.closeProgress = a.jaw * (1 - opening)
        if (opening < 0.78) {
          updateSwing(a, delta)
          followPrizes(a)
        } else {
          releasePrizes(a, false)
        }
        if (t >= 1) setPhase('settle')
        break
      }
      case 'settle': {
        if (a.slipped) refs.closeProgress = a.jaw * (1 - easeInOut(clamp01((now - a.slippedAt) / 240)))
        const anyMoving = a.prizes.some(({ id }) => {
          if (a.enteredChute.has(id)) return false
          const body = toyRegistry.get(id)
          return body && !body.isSleeping()
        })
        if (t >= 1 || (elapsed >= chuteQuietMs && chuteQuiet && !chuteBusy && !anyMoving)) returnHome()
        break
      }
      case 'return': {
        const tr = refs.skipAnim ? 1 : t
        refs.clawPos.x = THREE.MathUtils.lerp(grabAnchor.current.x, CLAW.homeX, easeInOut(tr))
        refs.clawPos.z = THREE.MathUtils.lerp(grabAnchor.current.z, CLAW.homeZ, easeInOut(tr))
        if (tr >= 1 && ((!chuteBusy && chuteQuiet) || elapsed >= phaseDur + 1200)) finish()
        break
      }
      case 'idle':
        break
    }
  }, -2)

  return null
}

function recoverLoosePrizes(store: Store, now: number, settledAt?: Map<number, number>) {
  for (const { id, status } of store.toys) {
    if (status !== 'inBox') continue
    const body = toyRegistry.get(id)
    if (!body?.isDynamic()) continue
    const p = body.translation()
    if (!isLooseBelowPrizeBed(p)) {
      if (!settledAt) continue
      const v = body.linvel()
      const w = body.angvel()
      const still = body.isSleeping() || (Math.hypot(v.x, v.y, v.z) < 0.035 && Math.hypot(w.x, w.y, w.z) < 0.20)
      if (!still || !isOutOfReachAtWall(p)) {
        settledAt.delete(id)
        continue
      }
      const since = settledAt.get(id) ?? now
      settledAt.set(id, since)
      if (now - since < wallQuietMs) continue
    }

    const occupied = store.toys.flatMap((toy) => {
      const other = toy.id === id ? undefined : toyRegistry.get(toy.id)
      if (!other || toy.status !== 'inBox') return []
      const position = other.translation()
      return isLooseBelowPrizeBed(position) ? [] : [position]
    })
    body.setTranslation(findPrizeRecoveryPosition(p, occupied), true)
    const stopped = { x: 0, y: 0, z: 0 }
    body.setLinvel(stopped, true)
    body.setAngvel(stopped, true)
    settledAt?.delete(id)
  }
}

function updateChute(a: Anchor, store: Store, now: number): boolean {
  let busy = false
  const arrivals: number[] = []
  for (const { id, status } of store.toys) {
    if (status === 'out' || a.enteredChute.has(id)) continue
    const body = toyRegistry.get(id)
    if (!body?.isDynamic()) continue
    const position = prizeChutePosition(body.translation())
    if (position !== 'inside') a.chuteBlockedAtStart.delete(id)
    if (a.chuteBlockedAtStart.has(id)) continue
    if (position === 'inside') {
      arrivals.push(id)
      a.enteredChute.add(id)
    } else if (position === 'above' && !body.isSleeping() && body.linvel().y < -0.04) {
      busy = true
    }
  }
  if (arrivals.length > 0) {
    store.setToysStatus(arrivals, 'out')
    a.lastChuteAt = now
    refs.successPulseAt = now
    refs.chutePulseCount += arrivals.length
    sound.play('drop')
  }
  return busy
}

interface Candidate {
  id: number
  body: RapierRigidBody
  pressure: number
  eccentricity: number
  stable: boolean
  directions: { tip: number; x: number; z: number }[]
}

function opposingContact(a: { x: number; z: number }, b: { x: number; z: number }): boolean {
  const horizontal = Math.hypot(a.x, a.z) * Math.hypot(b.x, b.z)
  return horizontal > 0.15 && a.x * b.x + a.z * b.z < -0.35 * horizontal
}

/** Keep directly gripped pieces and pieces squeezed between a tip and the primary prize. */
function judgeCandidates(store: Store, includeCompanions = false): Candidate[] {
  const tips = refs.clawTips
  const reach = DIFFICULTY[store.settings.difficulty].gripReach
  const { x, y, z } = refs.clawPos
  const candidates: Candidate[] = []
  for (const { id, status } of store.toys) {
    if (status !== 'inBox') continue
    const body = toyRegistry.get(id)
    if (!body) continue
    const p = body.translation()
    const offset = Math.hypot(p.x - x, p.z - z)
    if (offset > AIM_REACH.edge || Math.abs(p.y - y - CLAW.heldOffsetY) > 0.18) continue
    const prize = body.collider(0)
    const directions: Candidate['directions'] = []
    let support = 0
    let normalX = 0
    let normalZ = 0
    for (let index = 0; index < tips.length; index++) {
      const tip = tips[index]
      const contact = tip?.contactCollider(prize, reach)
      if (!contact) continue
      const { x, z } = contact.normal1
      directions.push({ tip: index, x, z })
      support += 1 - clamp01(contact.distance / reach)
      normalX += contact.normal1.x
      normalZ += contact.normal1.z
    }
    const fingers = directions.length
    if (fingers === 0) continue
    const stable = fingers >= 3 || (fingers === 2 && offset <= AIM_REACH.center && Math.hypot(normalX, normalZ) <= 1.55)
    const eccentricity = clamp01(offset / 0.145)
    const pressure = 0.38 + fingers * 0.18 + (support / fingers) * 0.28 - eccentricity * 0.30
    candidates.push({ id, body, pressure, eccentricity, stable, directions })
  }
  const primary = candidates.filter(({ stable }) => stable).sort((a, b) => b.pressure - a.pressure)[0]
  if (!primary) {
    // Two small toys can support each other across the jaws even if neither has two tips on it.
    for (let i = 0; i < candidates.length; i++) {
      const first = candidates[i]
      for (const second of candidates.slice(i + 1)) {
        const pin = first.body.collider(0).contactCollider(second.body.collider(0), reach * 0.55)
        if (!pin) continue
        const squeezed = first.directions.some((left) => opposingContact(left, pin.normal2)
          && second.directions.some((right) => left.tip !== right.tip && opposingContact(right, pin.normal1)))
        if (squeezed) {
          const pressure = Math.min(1.02, 0.18 + (first.pressure + second.pressure) / 2)
          return [{ ...first, pressure }, second]
        }
      }
    }
    return []
  }
  if (!includeCompanions) return [primary]
  const primaryCollider = primary.body.collider(0)
  const companions = candidates.filter((candidate) => {
    if (candidate === primary) return false
    if (candidate.stable) return true
    const pin = primaryCollider.contactCollider(candidate.body.collider(0), reach * 0.55)
    if (!pin) return false
    // Contacts facing one another support a wedged piece; touching on one side does not.
    return candidate.directions.some((direction) => opposingContact(direction, pin.normal1))
  })
  return [primary, ...companions]
}

/** Spring-damper swing: claw acceleration drives the hanging toy sway */
function updateSwing(a: Anchor, delta: number) {
  const frameTime = Math.max(delta, 1e-4)
  const dt = Math.min(frameTime, 0.05)
  const vx = (refs.clawPos.x - a.prev.x) / frameTime
  const vz = (refs.clawPos.z - a.prev.z) / frameTime
  const ax = (vx - a.vel.x) / frameTime
  const az = (vz - a.vel.z) / frameTime
  a.vel.x = vx
  a.vel.z = vz
  a.prev.x = refs.clawPos.x
  a.prev.z = refs.clawPos.z
  const s = a.swing
  s.vx += (-26 * s.x - 4.2 * s.vx - ax * 0.045) * dt
  s.vz += (-26 * s.z - 4.2 * s.vz - az * 0.045) * dt
  s.x = THREE.MathUtils.clamp(s.x + s.vx * dt, -0.09, 0.09)
  s.z = THREE.MathUtils.clamp(s.z + s.vz * dt, -0.09, 0.09)
}

/** Insufficient support produces visible downward creep before the toy comes loose. */
function updateGrip(a: Anchor, delta: number, store: ReturnType<typeof useGameStore.getState>, lifting = 0) {
  if (store.settings.steadyGrip || refs.slipStreak >= GRIP.pityAfter) return false
  const capacity = a.grip.pressure / GRIP.difficultyFactor[store.settings.difficulty]
  const load = 0.48 + lifting + 0.06 * (a.prizes.length - 1) + Math.hypot(a.swing.x, a.swing.z) * 3.4
    + Math.hypot(a.vel.x, a.vel.z) * 0.11
  a.grip.creep += Math.max(0, load - capacity) * Math.min(delta, 0.05) * 0.44
  return a.grip.creep >= GRIP.slipDistance
}

function gripFailure(a: Anchor): NonNullable<Anchor['slipReason']> {
  if (Math.hypot(a.swing.x, a.swing.z) > GRIP.swingThreshold) return 'fastMove'
  return a.grip.eccentricity > 0.45 ? 'eccentric' : 'weakGrip'
}

function followPrizes(a: Anchor) {
  const s = a.swing
  _tiltE.set(s.z * 2.4, 0, -s.x * 2.4)
  for (const { id, off, rotation } of a.prizes) {
    const body = toyRegistry.get(id)
    if (!body?.isKinematic()) continue
    body.wakeUp()
    body.setNextKinematicTranslation({
      x: refs.clawPos.x + off.x + s.x,
      y: refs.clawPos.y + off.y - a.grip.creep - (Math.abs(s.x) + Math.abs(s.z)) * 0.18,
      z: refs.clawPos.z + off.z + s.z,
    })
    _tiltQ.setFromEuler(_tiltE).multiply(rotation)
    body.setNextKinematicRotation(_tiltQ)
  }
}
