import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { useBeforePhysicsStep, useRapier, type RapierRigidBody } from '@react-three/rapier'
import * as THREE from 'three'
import { CLAW, DIFFICULTY, GRIP, PHYSICS, TIMING } from '../config/gameConfig'
import { useGameStore } from '../store/gameStore'
import { refs, type GrabPhase } from '../store/refs'
import { toyRegistry } from './Toys'
import { sound } from '../audio/soundManager'
import { AIM_REACH, findAimTarget, startDescent, updateDescent, type DescentState } from './prizeAim'
import { findPrizeRecoveryPosition, isLooseBelowPrizeBed, isOutOfReachAtWall, prizeChutePosition } from './prizeChute'
import { createPrizeGrip, stepPrizeGrip, type PrizeGrip, type SlipReason } from './gripPhysics'

const easeInOut = (t: number) => t * t * (3 - 2 * t)
const clamp01 = (t: number) => THREE.MathUtils.clamp(t, 0, 1)

const chuteQuietMs = 600
const recoveryEveryMs = 200
const wallQuietMs = 850
const recoveryStatuses = ['UNPAID', 'TUTORIAL', 'COIN', 'READY', 'MOVING', 'CAMERA_SNAP', 'RESULT']
type Store = ReturnType<typeof useGameStore.getState>

interface Anchor {
  descent: DescentState
  x: number
  z: number
  prizes: PrizeGrip[]
  exitOffset: { x: number; z: number }
  enteredChute: Set<number>
  chuteBlockedAtStart: Set<number>
  round: number
  lastChuteAt: number
  slipped: boolean
  slippedAt: number
  slipReason: SlipReason | null
  assisted: boolean
  bite: { id: number; since: number; closure: number }
  jaw: number
  driver: THREE.Vector3
  driverVelocity: THREE.Vector3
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
    assisted: false,
    bite: { id: -1, since: 0, closure: 0 },
    jaw: 1,
    driver: new THREE.Vector3(),
    driverVelocity: new THREE.Vector3(),
  })

  function releasePrizes(a: Anchor) {
    for (const prize of a.prizes) prize.attached = false
    refs.candidateToyId = -1
  }

  function reportSlip(a: Anchor, reason: SlipReason) {
    if (a.slipped) return
    a.slipped = true
    a.slippedAt = performance.now()
    a.slipReason = reason
    useGameStore.getState().flashSlip(reason)
    refs.slipStreak += 1
    sound.play('slip')
    sound.vibrate(60)
  }

  useBeforePhysicsStep(() => {
    const a = grabAnchor.current
    const store = useGameStore.getState()
    if (store.status !== 'GRABBING') return
    const attached = a.prizes.filter((prize) => prize.attached)
    if (attached.length === 0) return

    const dt = PHYSICS.timeStep
    a.driverVelocity.copy(a.driver).negate()
    a.driver.lerp(refs.clawPos, 1 - Math.exp(-29 * dt))
    a.driverVelocity.add(a.driver).divideScalar(dt)
    for (const grip of attached) {
      const body = toyRegistry.get(grip.id)
      if (!body?.isDynamic()) {
        grip.attached = false
        continue
      }
      const reason = stepPrizeGrip(grip, body, a.driver, a.driverVelocity, dt, store.settings.difficulty, attached.length, a.assisted)
      if (reason) {
        grip.attached = false
        if (refs.grabPhase !== 'release') reportSlip(a, reason)
      }
    }
    refs.candidateToyId = attached.find((prize) => prize.attached)?.id ?? -1
  })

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
    if (refs.grabPhase === 'ascend' && a.prizes.length === 0) {
      phaseDur = TIMING.failAscendDuration // accelerated recall when nothing was caught
    } else if (refs.grabPhase === 'settle' && (a.slipped || a.prizes.length === 0) && !chuteBusy) {
      phaseDur = TIMING.slipSettleDuration
    } else if (refs.grabPhase === 'return' && a.enteredChute.size === 0) {
      phaseDur = TIMING.failReturnDuration
    }
    const elapsed = now - refs.phaseStart
    if (refs.grabPhase !== 'return' && elapsed > phaseDur + TIMING.phaseTimeoutExtra) {
      console.error('[claw] Grab phase timeout, force reset', refs.grabPhase)
      releasePrizes(a)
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
        const closure = Math.min(1 - (1 - t) ** 2, refs.closeProgress + Math.min(delta, 0.05) * 3)
        if (refs.closeProgress >= 0.52) {
          const id = judgeCandidates(store)[0]?.id ?? -1
          if (a.bite.id !== id) a.bite = { id, since: now, closure: refs.closeProgress }
          // Slow the motor when the fingers meet a stable load.
          refs.closeProgress = id >= 0 ? Math.min(closure, a.bite.closure + 0.075) : closure
          if (id >= 0 && now - a.bite.since >= 65) {
            setPhase('judge')
            break
          }
        } else {
          refs.closeProgress = closure
        }
        if (t >= 1) setPhase('judge')
        break
      }
      case 'judge': {
        if (t >= 1) {
          const candidates = judgeCandidates(store, true)
          const primary = candidates[0]
          a.jaw = refs.closeProgress
          refs.candidateToyId = primary?.id ?? -1
          if (!primary) {
            setPhase('ascend')
            break
          }
          a.prizes = candidates.map(({ id, body, contactPoint, pressure, eccentricity }) =>
            createPrizeGrip(id, body, contactPoint, refs.clawPos, pressure, eccentricity))
          a.assisted = store.settings.steadyGrip || refs.slipStreak >= GRIP.pityAfter
          a.driver.copy(refs.clawPos)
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
        const held = a.prizes.filter((prize) => prize.attached)
        if (held.length === 0) {
          const opening = a.slipped ? (now - a.slippedAt) / 240 : t * 2.5
          refs.closeProgress = a.jaw * (1 - easeInOut(clamp01(opening)))
        }
        if (t >= 1) {
          if (held.length > 0) {
            a.x = refs.clawPos.x
            a.z = refs.clawPos.z
            a.exitOffset = getExitOffset(held, refs.clawPos)
            setPhase('toExit')
          } else {
            setPhase('settle')
          }
        }
        break
      }
      case 'toExit': {
        if (!a.prizes.some((prize) => prize.attached)) {
          setPhase('settle')
          break
        }
        const exitX = THREE.MathUtils.clamp(CLAW.exitX - a.exitOffset.x, ...CLAW.boundsX)
        const exitZ = THREE.MathUtils.clamp(CLAW.exitZ - a.exitOffset.z, ...CLAW.boundsZ)
        refs.clawPos.x = THREE.MathUtils.lerp(a.x, exitX, easeInOut(t))
        refs.clawPos.z = THREE.MathUtils.lerp(a.z, exitZ, easeInOut(t))
        if (t >= 1) setPhase('release')
        break
      }
      case 'release': {
        const opening = easeInOut(clamp01(t * 2))
        refs.closeProgress = a.jaw * (1 - opening)
        if (opening >= 0.53) releasePrizes(a)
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
        refs.closeProgress = Math.max(0, refs.closeProgress - delta * 4)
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
      const grip = a.prizes.find((prize) => prize.id === id)
      if (grip) grip.attached = false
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
  contactPoint: THREE.Vector3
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
    const contactPoint = new THREE.Vector3()
    let support = 0
    let weight = 0
    let liftSupport = 0
    let normalX = 0
    let normalZ = 0
    for (let index = 0; index < tips.length; index++) {
      const tip = tips[index]
      const contact = tip?.contactCollider(prize, reach)
      if (!contact) continue
      const { x, z } = contact.normal1
      directions.push({ tip: index, x, z })
      const compression = 1 - clamp01(contact.distance / reach)
      const contactWeight = 0.2 + compression
      contactPoint.addScaledVector(contact.point2, contactWeight)
      weight += contactWeight
      support += compression
      liftSupport += Math.max(0, contact.normal1.y) * compression
      normalX += contact.normal1.x
      normalZ += contact.normal1.z
    }
    const fingers = directions.length
    if (fingers === 0) continue
    const opposing = directions.some((left, index) => directions.slice(index + 1).some((right) => opposingContact(left, right)))
    const balanced = opposing || Math.hypot(normalX, normalZ) / fingers <= 0.61
    const stable = balanced && (fingers === 3 || (fingers === 2 && offset <= AIM_REACH.center))
    const eccentricity = clamp01(offset / 0.145)
    const pressure = 0.38 + fingers * 0.18 + (support / fingers) * 0.28 + liftSupport * 0.08 - eccentricity * 0.30
    candidates.push({ id, body, pressure, eccentricity, stable, directions, contactPoint: contactPoint.divideScalar(weight) })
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

function getExitOffset(held: PrizeGrip[], claw: { x: number; z: number }) {
  const offset = { x: 0, z: 0 }
  for (const { id } of held) {
    const center = toyRegistry.get(id)?.worldCom()
    if (!center) continue
    offset.x += (center.x - claw.x) / held.length
    offset.z += (center.z - claw.z) / held.length
  }
  return offset
}
