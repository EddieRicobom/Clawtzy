import { useEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Physics } from '@react-three/rapier'
import { CLAW, PHYSICS } from '../config/gameConfig'
import { useGameStore } from '../store/gameStore'
import { refs } from '../store/refs'
import { CameraRig } from './CameraRig'
import { Claw } from './Claw'
import { GrabController } from './GrabController'
import { Machine } from './Machine'
import { MinimapRenderer } from './MinimapRenderer'
import { PerfMonitor, Stage } from './Stage'
import { Toys, toyRegistry } from './Toys'
import { AimAssist } from './AimAssist'
import { ChuteLight } from './ChuteLight'

/** Notify the state machine once all 3D assets are loaded (Suspense resolved) */
function LoadedSignal() {
  const status = useGameStore((s) => s.status)
  const finishLoading = useGameStore((s) => s.finishLoading)
  useEffect(() => {
    if (status === 'LOADING') finishLoading()
  }, [status, finishLoading])
  return null
}

/** RESETTING: reset the claw and notify that rebuild is complete (FR-106 / FR-505) */
function ResetHandler() {
  const status = useGameStore((s) => s.status)
  const finishReset = useGameStore((s) => s.finishReset)
  useEffect(() => {
    if (status === 'RESETTING') {
      refs.clawPos.x = CLAW.homeX
      refs.clawPos.y = CLAW.restY
      refs.clawPos.z = CLAW.homeZ
      refs.closeProgress = 0
      const id = window.setTimeout(finishReset, 300)
      return () => window.clearTimeout(id)
    }
  }, [status, finishReset])
  return null
}

/** Freeze shadow map updates when the scene is idle (no movement/grab and all toys sleeping) */
function ShadowController() {
  const lastActive = useRef(performance.now())
  useFrame(({ gl }) => {
    if (!gl.shadowMap.enabled) return
    const status = useGameStore.getState().status
    let active =
      status === 'GRABBING' || status === 'MOVING' || status === 'RESETTING' || status === 'LOADING'
    if (!active) {
      for (const body of toyRegistry.values()) {
        // Skip kinematic bodies: carried toys are covered by the GRABBING status,
        // and parked collected toys must never keep the shadow map alive
        if (body.isKinematic()) continue
        if (!body.isSleeping()) {
          active = true
          break
        }
      }
    }
    const now = performance.now()
    if (active) lastActive.current = now
    gl.shadowMap.autoUpdate = now - lastActive.current < 2000
  })
  return null
}

export function Scene() {
  const quality = useGameStore((s) => s.settings.quality)
  const debug = useGameStore((s) => s.settings.debug)
  const status = useGameStore((s) => s.status)
  const resetNonce = useGameStore((s) => s.resetNonce)

  return (
    <>
      <color attach="background" args={['#101623']} />
      <fog attach="fog" args={['#101623', 10, 24]} />
      <hemisphereLight args={['#dceeed', '#394150', 1.6]} />
      <directionalLight
        position={[1.1, 5.1, 0.95]}
        color="#fff1df"
        intensity={2.85}
        castShadow={quality === 'high'}
        shadow-mapSize={[512, 512]}
        shadow-bias={-0.00025}
        shadow-normalBias={0.012}
        shadow-radius={2}
      >
        {/* Fit the shadow map to the claw, prize bed, and chute. */}
        <orthographicCamera attach="shadow-camera" args={[-1.5, 1.5, 1.9, -1.55, 2.55, 6.4]} />
      </directionalLight>
      <pointLight position={[-0.45, 1.7, 0.95]} color="#d2f5eb" intensity={2.1} distance={3.5} />
      <Stage />
      <PerfMonitor />
      <ShadowController />

      <Physics
        key={resetNonce}
        gravity={PHYSICS.gravity}
        timeStep={PHYSICS.timeStep}
        paused={status === 'PAUSED' || status === 'RESETTING'}
        debug={debug}
      >
        <Machine />
        <Toys />
        <Claw />
        <GrabController />
        <AimAssist />
      </Physics>

      <LoadedSignal />
      <ChuteLight />
      <ResetHandler />
      <CameraRig />
      <MinimapRenderer />
    </>
  )
}
