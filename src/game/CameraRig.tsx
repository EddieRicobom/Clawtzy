import { useEffect, useLayoutEffect, useRef } from 'react'
import { OrbitControls } from '@react-three/drei'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib'
import { PHYSICS, RENDER, TIMING } from '../config/gameConfig'
import { useGameStore } from '../store/gameStore'
import { refs } from '../store/refs'
import { prefersReducedMotion } from '../utils/capabilities'
import { COIN_SLOT } from './Machine'
import { toyRegistry } from './Toys'

const HALF_PI = Math.PI / 2

function normalizeAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a))
}

/** Small camera shake when the toy slips (380ms decay) */
function applyShake(cam: THREE.Camera) {
  if (refs.shakeAt <= 0 || prefersReducedMotion()) return
  const e = performance.now() - refs.shakeAt
  if (e >= 380) return
  const a = 0.05 * (1 - e / 380)
  cam.position.x += Math.sin(e * 0.11) * a
  cam.position.y += Math.sin(e * 0.147 + 1.7) * a * 0.7
}

type CineMode = 'none' | 'coin' | 'carry'
const releaseFollowMs = 520

function isCapturePhase(phase: typeof refs.grabPhase) {
  return phase === 'ascend' || phase === 'toExit' || phase === 'release' || phase === 'settle'
}

/**
 * Orbit camera: limited rotate/zoom + four-way snap (FR-301~303),
 * Push in for the coin and follow the captured prize from the lift to the drop.
 */
export function CameraRig() {
  const { width, height } = useThree((state) => state.size)
  const framing = Math.max(1, (0.56 * height) / Math.max(1, width))
  const previousFraming = useRef(1)
  const controls = useRef<OrbitControlsImpl>(null)
  const snap = useRef<{ active: boolean; from: number; to: number; start: number } | null>(null)
  const viewAnim = useRef<{ active: boolean; from: THREE.Vector3; to: THREE.Vector3; start: number } | null>(null)
  const cine = useRef<{
    mode: CineMode
    saved: { pos: THREE.Vector3; target: THREE.Vector3 } | null
    returning: boolean
  }>({ mode: 'none', saved: null, returning: false })
  const tmpPos = useRef(new THREE.Vector3())
  const tmpTgt = useRef(new THREE.Vector3())
  const trackedPrize = useRef({ id: -1, round: -1, releasedAt: 0 })

  useLayoutEffect(() => {
    const orbit = controls.current
    if (!orbit || framing === previousFraming.current) return
    const ratio = framing / previousFraming.current
    previousFraming.current = framing
    const saved = cine.current.saved
    if (saved) {
      saved.pos.sub(saved.target).multiplyScalar(ratio).add(saved.target)
    } else {
      orbit.object.position.sub(orbit.target).multiplyScalar(ratio).add(orbit.target)
      orbit.update()
    }
  }, [framing])

  useEffect(() => {
    const c = controls.current
    if (!c) return
    const onEnd = () => {
      if (snap.current?.active) return // Ignore during snap animation (FR-303)
      if (cine.current.mode !== 'none' || cine.current.returning) return
      const az = c.getAzimuthalAngle()
      const target = Math.round(az / HALF_PI) * HALF_PI
      const dur = prefersReducedMotion() ? 0 : TIMING.cameraSnapDuration
      snap.current = { active: true, from: az, to: target, start: performance.now() + (dur === 0 ? -1 : 0) }
      const st = useGameStore.getState()
      if (st.status === 'READY' || st.status === 'MOVING') st.setStatus('CAMERA_SNAP')
    }
    c.addEventListener('end', onEnd)
    return () => c.removeEventListener('end', onEnd)
  }, [])

  useFrame((state, delta) => {
    const c = controls.current
    if (!c) return
    refs.cameraAzimuth = c.getAzimuthalAngle()
    const cam = state.camera

    // — Cinematic director —
    const store = useGameStore.getState()
    const tracking = trackedPrize.current
    const now = performance.now()
    const automatic = store.settings.autoCamera && !prefersReducedMotion() && !store.photoMode
    if (tracking.round !== refs.roundStartedAt || store.status !== 'GRABBING') {
      tracking.id = -1
      tracking.releasedAt = 0
      tracking.round = refs.roundStartedAt
    }

    let want: CineMode = 'none'
    let prizePosition: THREE.Vector3Like | undefined
    if (automatic) {
      if (store.status === 'COIN') want = 'coin'
      else if (store.status === 'GRABBING' && isCapturePhase(refs.grabPhase)) {
        const heldId = refs.candidateToyId
        if (heldId >= 0) {
          tracking.id = heldId
          tracking.releasedAt = 0
        } else if (tracking.id >= 0 && !tracking.releasedAt) {
          tracking.releasedAt = now
        }
        const body = tracking.id >= 0 ? toyRegistry.get(tracking.id) : undefined
        if (body?.isDynamic() && (!tracking.releasedAt || now - tracking.releasedAt <= releaseFollowMs)) {
          const center = body.worldCom()
          if (center.y >= PHYSICS.floorY) {
            prizePosition = center
            want = 'carry'
          } else {
            tracking.id = -1
          }
        }
      }
    }
    const dt = Math.min(delta, 0.05)
    const k = 1 - Math.exp(-5 * dt)

    if (want !== 'none') {
      if (cine.current.mode === 'none' && !cine.current.returning) {
        cine.current.saved = { pos: cam.position.clone(), target: c.target.clone() }
        c.enabled = false
      }
      cine.current.mode = want
      cine.current.returning = false
      if (want === 'coin') {
        tmpTgt.current.set(COIN_SLOT.x, COIN_SLOT.y + 0.05, COIN_SLOT.z)
        tmpPos.current.set(COIN_SLOT.x + 0.28, COIN_SLOT.y + 0.42, COIN_SLOT.z + 1.3)
      } else if (prizePosition) {
        const origin = cine.current.saved
        const az = origin
          ? Math.atan2(origin.pos.x - origin.target.x, origin.pos.z - origin.target.z)
          : refs.snappedAzimuth
        const portraitFit = Math.max(1, (0.64 * height) / Math.max(1, width))
        const distance = 1.03 * portraitFit
        const heightOffset = 0.31 * portraitFit
        tmpTgt.current.copy(prizePosition)
        tmpTgt.current.y += 0.06
        tmpPos.current.set(
          tmpTgt.current.x + Math.sin(az) * distance,
          tmpTgt.current.y + heightOffset,
          tmpTgt.current.z + Math.cos(az) * distance,
        )
      }
      const follow = want === 'carry' ? 1 - Math.exp(-6.8 * dt) : k
      cam.position.lerp(tmpPos.current, follow)
      c.target.lerp(tmpTgt.current, follow)
      cam.lookAt(c.target)
      return
    }

    if (cine.current.mode !== 'none') {
      cine.current.mode = 'none'
      cine.current.returning = true
    }
    if (cine.current.returning) {
      const saved = cine.current.saved
      if (!saved) {
        cine.current.returning = false
        c.enabled = true
      } else {
        cam.position.lerp(saved.pos, k)
        c.target.lerp(saved.target, k)
        cam.lookAt(c.target)
        if (cam.position.distanceTo(saved.pos) < 0.04) {
          cam.position.copy(saved.pos)
          c.target.copy(saved.target)
          cine.current.saved = null
          cine.current.returning = false
          c.enabled = true
          c.update()
        }
      }
      return
    }

    // — View preset request: front / side / top —
    if (refs.viewRequest >= 0 && cine.current.mode === 'none' && !cine.current.returning) {
      const req = refs.viewRequest
      refs.viewRequest = -1
      const target = c.target
      const dist = cam.position.distanceTo(target)
      if (req === 0) tmpPos.current.set(target.x, target.y + 0.6, target.z + dist)
      else if (req === 1) tmpPos.current.set(target.x + dist, target.y + 0.6, target.z)
      else tmpPos.current.set(target.x + 0.001, target.y + dist, target.z + 0.001)
      viewAnim.current = { active: true, from: cam.position.clone(), to: tmpPos.current.clone(), start: performance.now() }
    }
    if (viewAnim.current?.active) {
      const va = viewAnim.current
      const k = Math.min(1, (performance.now() - va.start) / 450)
      cam.position.lerpVectors(va.from, va.to, 1 - (1 - k) ** 3)
      cam.lookAt(c.target)
      c.update()
      if (k >= 1) {
        va.active = false
        refs.snappedAzimuth = normalizeAngle(c.getAzimuthalAngle())
      }
      return
    }

    // — Four-way snap —
    const s = snap.current
    if (s?.active) {
      const dur = prefersReducedMotion() ? 1 : TIMING.cameraSnapDuration
      const t = Math.min(1, (performance.now() - s.start) / dur)
      const diff = normalizeAngle(s.to - s.from)
      const az = s.from + diff * (1 - (1 - t) ** 3)
      c.minAzimuthAngle = az
      c.maxAzimuthAngle = az
      c.update()
      if (t >= 1) {
        c.minAzimuthAngle = -Infinity
        c.maxAzimuthAngle = Infinity
        s.active = false
        refs.snappedAzimuth = normalizeAngle(s.to)
        // Direction index: 0 front(+z) 1 right(+x) 2 back(-z) 3 left(-x)
        const idx = ((Math.round(s.to / HALF_PI) % 4) + 4) % 4
        const dir = ([0, 1, 2, 3] as const)[idx]
        const st = useGameStore.getState()
        st.setCameraDirection(dir)
        if (st.status === 'CAMERA_SNAP') st.setStatus('READY')
      }
    }
    applyShake(cam)
  })

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      target={RENDER.cameraTarget}
      enablePan={false}
      minDistance={RENDER.cameraMinDistance}
      maxDistance={RENDER.cameraMaxDistance * framing}
      minPolarAngle={RENDER.cameraPolar[0]}
      maxPolarAngle={RENDER.cameraPolar[1]}
      enableDamping
      dampingFactor={0.12}
    />
  )
}
