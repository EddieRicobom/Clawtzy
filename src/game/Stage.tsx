import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type { Group } from 'three'
import { useGameStore } from '../store/gameStore'
import { refs } from '../store/refs'

const floor = -1.7
const wallRadius = 10
const roomSections = Array.from({ length: 8 }, (_, index) => (index * Math.PI) / 4)

// Hide the arcade scenery during the minimap render.
export const stageGroupRef: { current: Group | null } = { current: null }

export function Stage() {
  return (
    <group ref={stageGroupRef}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, floor, 0]} receiveShadow>
        <circleGeometry args={[24, 64]} />
        <meshStandardMaterial color="#121926" roughness={0.92} />
      </mesh>
      {roomSections.map((angle, index) => (
        <group key={angle} rotation={[0, angle, 0]}>
          {/* Single-sided panels let a zoomed-out camera look through the near wall. */}
          <mesh position={[0, 1.2, -wallRadius]}>
            <planeGeometry args={[8.29, 5.8]} />
            <meshStandardMaterial color={index % 2 ? '#29263a' : '#202b3a'} roughness={0.85} />
          </mesh>
          <mesh position={[0, -0.95, -wallRadius + 0.012]}>
            <planeGeometry args={[8.28, 0.10]} />
            <meshBasicMaterial color={index % 2 ? '#493549' : '#2d454d'} toneMapped={false} />
          </mesh>
          <mesh position={[-3.8, 1.22, -wallRadius + 0.014]}>
            <planeGeometry args={[0.064, 4.2]} />
            <meshBasicMaterial color={index % 2 ? '#684751' : '#3c5d62'} toneMapped={false} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, floor + 0.035, 0]} receiveShadow>
        <cylinderGeometry args={[1.51, 1.56, 0.07, 64]} />
        <meshStandardMaterial color="#26313c" roughness={0.7} metalness={0.15} />
      </mesh>
      <mesh position={[0, floor + 0.073, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[1.43, 1.46, 64]} />
        <meshBasicMaterial color="#7eb4a8" toneMapped={false} />
      </mesh>
      <mesh position={[0, floor + 0.004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[2.14, 2.157, 96]} />
        <meshBasicMaterial color="#334851" toneMapped={false} />
      </mesh>
      <pointLight position={[-2.6, -0.9, -3.4]} color="#719da9" intensity={22} distance={12} />
      <pointLight position={[4.1, 2.3, -3.7]} color="#ad6f87" intensity={25} distance={13} />
    </group>
  )
}

/** Sample render stats for the performance panel every 500ms. */
export function PerfMonitor() {
  const enabled = useGameStore((s) => s.settings.perfPanel)
  const acc = useRef({ frames: 0, last: performance.now(), calls: 0, tris: 0 })

  useFrame(({ gl }) => {
    if (!enabled) {
      gl.info.autoReset = true
      return
    }
    gl.info.autoReset = false
    const a = acc.current
    a.frames++
    a.calls = gl.info.render.calls
    a.tris = gl.info.render.triangles
    gl.info.reset()
    const now = performance.now()
    const span = now - a.last
    if (span >= 500) {
      refs.perf.fps = Math.round((a.frames * 1000) / span)
      refs.perf.ms = Math.round(span / a.frames)
      refs.perf.drawCalls = a.calls
      refs.perf.triangles = a.tris
      a.frames = 0
      a.last = now
    }
  }, 2)
  return null
}
