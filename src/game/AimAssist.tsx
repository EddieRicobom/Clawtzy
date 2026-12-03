import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { CLAW, PHYSICS } from '../config/gameConfig'
import { refs } from '../store/refs'
import { toyRegistry } from './Toys'

const COLOR_IDLE = new THREE.Color('#9fd8ff')
const COLOR_CENTER = new THREE.Color('#91f7bc')
const COLOR_EDGE = new THREE.Color('#ffd257')

/** Projects the claw's aim onto the pile using the same estimate as the descent. */
export function AimAssist() {
  const ring = useRef<THREE.Mesh>(null)
  const dot = useRef<THREE.Mesh>(null)
  const bite = useRef<THREE.Mesh>(null)

  useFrame(() => {
    const mesh = ring.current
    const dotMesh = dot.current
    if (!mesh || !dotMesh) return
    const gripRing = bite.current
    if (gripRing) {
      const age = (performance.now() - refs.clawShakeAt) / 240
      const held = refs.grabPhase === 'ascend' && refs.clawShakeAt > 0 && age >= 0 && age < 1
        ? toyRegistry.get(refs.candidateToyId)
        : undefined
      gripRing.visible = Boolean(held)
      if (held) {
        const p = held.translation()
        gripRing.position.set(p.x, p.y + 0.03, p.z)
        gripRing.scale.setScalar(1 + age * 0.20)
        const material = gripRing.material as THREE.MeshBasicMaterial
        material.opacity = (1 - age) * 0.42
      }
    }
    mesh.visible = refs.aimVisible
    dotMesh.visible = refs.aimVisible
    if (!refs.aimVisible) return

    const { x, z, y } = refs.clawPos
    const target = refs.aimTarget
    const aimY = target?.surface ?? PHYSICS.floorY
    mesh.position.set(x, aimY + 0.015, z)
    dotMesh.position.set(x, aimY + 0.016, z)

    // Fade in as the claw gets closer to the floor
    const drop = 1 - THREE.MathUtils.clamp((y - CLAW.bottomY) / (CLAW.restY - CLAW.bottomY), 0, 1)
    const mat = mesh.material as THREE.MeshBasicMaterial
    const dotMat = dotMesh.material as THREE.MeshBasicMaterial
    mat.opacity = 0.3 + drop * 0.45

    const color = target?.zone === 'center' ? COLOR_CENTER : target ? COLOR_EDGE : COLOR_IDLE
    mat.color.copy(color)
    dotMat.color.copy(color)
    dotMat.opacity = target ? 0.65 : 0.3
  })

  return (
    <>
      <mesh ref={ring} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[0.15, 0.19, 48]} />
        <meshBasicMaterial transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh ref={dot} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <circleGeometry args={[0.03, 24]} />
        <meshBasicMaterial transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh ref={bite} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[0.142, 0.153, 48]} />
        <meshBasicMaterial color={COLOR_EDGE} transparent depthWrite={false} toneMapped={false} />
      </mesh>
    </>
  )
}
