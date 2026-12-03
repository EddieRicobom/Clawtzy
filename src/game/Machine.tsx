import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { useGLTF } from '@react-three/drei'
import { createPortal, useFrame, useLoader } from '@react-three/fiber'
import { RigidBody, CuboidCollider } from '@react-three/rapier'
import * as THREE from 'three'
import { ASSETS, PHYSICS } from '../config/gameConfig'
import { refs } from '../store/refs'
import { useGameStore } from '../store/gameStore'
import { supportsWebP } from '../utils/capabilities'
import { CabinetSkin } from './CabinetSkin'
import { CABINET_GLASS_LAYER, makeCabinetGlass } from './cabinetGlass'
import { JoystickBall } from './JoystickBall'
import { PrizeGrass } from './PrizeGrass'

export function boxModelUrl(): string {
  return supportsWebP() ? ASSETS.box.webp : ASSETS.box.fallback
}

const W = PHYSICS
const meadowArt = `${import.meta.env.BASE_URL}art/meadow-floor.png`

/** Apply one continuous print to the original floor mesh, including its cut-out for the chute. */
function mapFloor(geometry: THREE.BufferGeometry) {
  const mapped = geometry.clone()
  mapped.computeBoundingBox()
  const { min, max } = mapped.boundingBox!
  const points = mapped.getAttribute('position')
  const uv = new Float32Array(points.count * 2)
  for (let i = 0; i < points.count; i++) {
    uv[i * 2] = (points.getX(i) - min.x) / (max.x - min.x)
    uv[i * 2 + 1] = (max.z - points.getZ(i)) / (max.z - min.z)
  }
  mapped.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return mapped
}
/** Coin slot: aligned with the coin-slot texture on the cabinet's front panel (below the red button) */
export const COIN_SLOT = { x: -0.21, y: -0.655, z: 1.365 }

/** Cabinet model + static colliders (walls / floor / exit chute / guard rails), control panel joystick/button linked to input */
export function Machine() {
  const { scene } = useGLTF(boxModelUrl())
  const meadow = useLoader(THREE.TextureLoader, meadowArt)
  const btn = useRef<THREE.Object3D | null>(null)
  const btnBaseY = useRef(0)
  const coin = useRef<THREE.Mesh>(null)

  useLayoutEffect(() => {
    meadow.colorSpace = THREE.SRGBColorSpace
    meadow.magFilter = THREE.NearestFilter
    meadow.needsUpdate = true
  }, [meadow])

  const { model, hand, floorGeometry, shellMaterials } = useMemo(() => {
    const model = scene.clone(true)
    const body = new THREE.MeshStandardMaterial({ color: '#ded7c8', roughness: 0.62, metalness: 0.08 })
    const floor = new THREE.MeshStandardMaterial({ map: meadow, color: '#b7c0a5', roughness: 0.9 })
    const button = new THREE.MeshStandardMaterial({ color: '#fa6a70', roughness: 0.42 })
    const stick = new THREE.MeshStandardMaterial({ color: '#49304c', roughness: 0.46 })
    const glass = makeCabinetGlass(1)
    const chuteGlass = makeCabinetGlass(0.48)
    let floorGeometry: THREE.BufferGeometry | undefined
    model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      if (object.name === 'body') object.material = body
      if (object.name === 'dimian') {
        floorGeometry = mapFloor(object.geometry)
        object.geometry = floorGeometry
        object.material = floor
      }
      if (object.name === 'btn' || object.name === 'btn.001') object.material = button
      if (object.name === 'hand') object.material = stick
      if (object.name === 'other' || object.name === 'box' || object.name === 'Plane') {
        object.material = object.name === 'other' ? glass : chuteGlass
        object.layers.set(CABINET_GLASS_LAYER)
      }
      const materials = Array.isArray(object.material) ? object.material : [object.material]
      if (materials.every((material) => material.transparent && material.opacity === 0)) object.visible = false
      object.castShadow = false
      // The roof and side glass should stay clear when a prize passes behind them.
      object.receiveShadow = materials.some((material) => !material.transparent)
    })
    const hand = model.getObjectByName('hand')
    btn.current = model.getObjectByName('btn') ?? null
    if (btn.current) btnBaseY.current = btn.current.position.y
    return { model, hand, floorGeometry, shellMaterials: [body, floor, button, stick, glass, chuteGlass] }
  }, [scene, meadow])
  useEffect(() => () => {
    floorGeometry?.dispose()
    shellMaterials.forEach((material) => material.dispose())
  }, [floorGeometry, shellMaterials])

  useFrame((_, delta) => {
    const damp = 1 - Math.exp(-12 * delta)
    // Control panel joystick tilts toward the movement direction
    if (hand) {
      const targetX = refs.moveVec.z * 0.38
      const targetZ = -refs.moveVec.x * 0.38
      hand.rotation.x += (targetX - hand.rotation.x) * damp
      hand.rotation.z += (targetZ - hand.rotation.z) * damp
    }
    // Red button presses down briefly when coin finishes and descent begins
    if (btn.current) {
      const grabbing = useGameStore.getState().status === 'GRABBING'
      const sinceDescend = performance.now() - refs.phaseStart
      const pressed = grabbing && refs.grabPhase === 'descend' && sinceDescend < 350
      const targetY = btnBaseY.current - (pressed ? 0.018 : 0)
      btn.current.position.y += (targetY - btn.current.position.y) * damp
    }
    // Coin animation: on entry / replay the coin flies toward the front-panel coin slot and inserts horizontally
    if (coin.current) {
      if (useGameStore.getState().status === 'COIN') {
        const t = THREE.MathUtils.clamp(
          (performance.now() - refs.coinStart) / refs.coinDuration,
          0,
          1,
        )
        coin.current.visible = t < 0.9
        if (t < 0.6) {
          const k = t / 0.6
          coin.current.position.set(
            COIN_SLOT.x,
            THREE.MathUtils.lerp(COIN_SLOT.y + 0.5, COIN_SLOT.y, k) + Math.sin(k * Math.PI) * 0.2,
            THREE.MathUtils.lerp(COIN_SLOT.z + 0.6, COIN_SLOT.z + 0.09, k),
          )
          coin.current.rotation.x = k * Math.PI * 2.5
        } else {
          const k = (t - 0.6) / 0.3
          coin.current.position.set(
            COIN_SLOT.x,
            COIN_SLOT.y,
            THREE.MathUtils.lerp(COIN_SLOT.z + 0.09, COIN_SLOT.z - 0.05, Math.min(1, k)),
          )
          coin.current.rotation.x = 0
        }
      } else {
        coin.current.visible = false
      }
    }
  })

  const wallH = (W.wallTop - W.floorY) / 2
  const wallCY = W.floorY + wallH
  const holeCX = (W.hole.minX + W.hole.maxX) / 2
  const holeW = (W.hole.maxX - W.hole.minX) / 2
  const chuteWallH = (W.guardWallTop - W.chuteFloorY) / 2
  const chuteWallCY = (W.guardWallTop + W.chuteFloorY) / 2

  return (
    <>
      <primitive object={model} />
      {hand && createPortal(<JoystickBall />, hand)}
      <CabinetSkin />
      <PrizeGrass />
      {/* Coin slot: golden panel over the model's coin-slot texture + vertical coin slit */}
      <mesh position={[COIN_SLOT.x, COIN_SLOT.y, COIN_SLOT.z - 0.006]}>
        <boxGeometry args={[0.14, 0.26, 0.012]} />
        <meshStandardMaterial color="#25464a" metalness={0.25} roughness={0.52} />
      </mesh>
      <mesh position={[COIN_SLOT.x, COIN_SLOT.y, COIN_SLOT.z + 0.002]}>
        <boxGeometry args={[0.1, 0.22, 0.014]} />
        <meshStandardMaterial color="#d8b461" metalness={0.6} roughness={0.36} />
      </mesh>
      <mesh position={[COIN_SLOT.x, COIN_SLOT.y, COIN_SLOT.z + 0.012]}>
        <boxGeometry args={[0.02, 0.104, 0.006]} />
        <meshStandardMaterial color="#17120a" roughness={0.9} />
      </mesh>
      <mesh ref={coin} visible={false} rotation={[0, 0, Math.PI / 2]}>
        <cylinderGeometry args={[0.044, 0.044, 0.013, 24]} />
        <meshStandardMaterial
          color="#ffd257"
          metalness={0.85}
          roughness={0.25}
          emissive="#8a6a10"
          emissiveIntensity={0.4}
        />
      </mesh>
      <RigidBody type="fixed" colliders={false}>
        {/* Floor: three panels avoiding the exit hole */}
        <CuboidCollider
          args={[W.wallX, 0.05, (W.hole.minZ - W.wallZBack) / 2]}
          position={[0, W.floorY - 0.05, (W.hole.minZ + W.wallZBack) / 2]}
        />
        <CuboidCollider
          args={[(W.hole.minX + W.wallX) / 2, 0.05, (W.wallZFront - W.hole.minZ) / 2]}
          position={[(W.hole.minX - W.wallX) / 2, W.floorY - 0.05, (W.wallZFront + W.hole.minZ) / 2]}
        />
        <CuboidCollider
          args={[(W.wallX - W.hole.maxX) / 2, 0.05, (W.wallZFront - W.hole.minZ) / 2]}
          position={[(W.wallX + W.hole.maxX) / 2, W.floorY - 0.05, (W.wallZFront + W.hole.minZ) / 2]}
        />
        {/* Four walls */}
        <CuboidCollider args={[0.05, wallH, (W.wallZFront - W.wallZBack) / 2]} position={[-W.wallX - 0.05, wallCY, 0]} />
        <CuboidCollider args={[0.05, wallH, (W.wallZFront - W.wallZBack) / 2]} position={[W.wallX + 0.05, wallCY, 0]} />
        <CuboidCollider args={[W.wallX + 0.1, wallH, 0.05]} position={[0, wallCY, W.wallZBack - 0.05]} />
        <CuboidCollider args={[W.wallX + 0.1, wallH, 0.05]} position={[0, wallCY, W.wallZFront + 0.05]} />
        {/* Exit chute: four walls from the slot bottom to the guard-rail top (matching model box2/3/4/6), floor at the slot bottom */}
        <CuboidCollider
          args={[holeW + 0.06, 0.03, (0.93 - W.hole.minZ) / 2 + 0.06]}
          position={[holeCX, W.chuteFloorY - 0.03, (0.93 + W.hole.minZ) / 2]}
        />
        <CuboidCollider
          args={[0.03, chuteWallH, (0.93 - W.hole.minZ) / 2]}
          position={[W.hole.minX - 0.03, chuteWallCY, (0.93 + W.hole.minZ) / 2]}
        />
        <CuboidCollider
          args={[0.03, chuteWallH, (0.93 - W.hole.minZ) / 2]}
          position={[W.hole.maxX + 0.03, chuteWallCY, (0.93 + W.hole.minZ) / 2]}
        />
        <CuboidCollider args={[holeW, chuteWallH, 0.03]} position={[holeCX, chuteWallCY, W.hole.minZ - 0.03]} />
        <CuboidCollider args={[holeW, chuteWallH, 0.03]} position={[holeCX, chuteWallCY, 0.96]} />
      </RigidBody>
    </>
  )
}
